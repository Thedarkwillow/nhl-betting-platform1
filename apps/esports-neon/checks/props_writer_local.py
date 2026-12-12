"""Disposable local PostgreSQL only (never Neon). Applies 001+002, creates a login in pn_props_writer (as staging's
pn_props_ingest), then proves: first write inserts the batch; an identical rerun inserts nothing; a batch whose
prediction differs is quarantined and changes nothing; the writer cannot update or delete.
Usage: PGHOST=... PGPORT=... PGUSER=postgres python3 checks/props_writer_local.py <empty-db> <batch.json>"""
import copy, json, sys
from pathlib import Path
import psycopg
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ingest_props_batch import load_batch, write_batch, counts

db, batch_path = sys.argv[1], sys.argv[2]
root = Path(__file__).resolve().parents[1]
with psycopg.connect(dbname=db, autocommit=True) as admin:
    for f in ("sql/001_esports.sql", "sql/002_player_props.sql"):
        with admin.transaction():
            admin.execute((root / f).read_text())
    admin.execute("CREATE ROLE props_writer_local LOGIN IN ROLE pn_props_writer")
d = load_batch(batch_path)
bad = copy.deepcopy(d)
bad["documents"][0]["predictions"][0]["p_higher"] = 0.42
with psycopg.connect(dbname=db, user="props_writer_local", autocommit=True) as conn:
    first = write_batch(conn, d)
    with conn.cursor() as cur:
        after_first = counts(cur)
    second = write_batch(conn, d)
    third = write_batch(conn, bad)
    with conn.cursor() as cur:
        after_all = counts(cur)
        cur.execute("SELECT p_higher FROM props.predictions ORDER BY id LIMIT 1")
        kept = float(cur.fetchone()[0])
    refused = 0
    for stmt in ("UPDATE props.predictions SET p_higher=0.5", "DELETE FROM props.grades", "UPDATE props.offers SET line=0"):
        try:
            with conn.transaction():
                conn.execute(stmt)
        except psycopg.Error:
            refused += 1
c = d["counts"]
ok = (first["inserted"]["predictions"] == c["predictions"] and first["inserted"]["grades"] == c["grades"] and first["inserted"]["offers"] == c["offers"]
      and not first["quarantined"] and all(v == 0 for v in second["inserted"].values()) and not second["quarantined"]
      and third["quarantined"] == {"prediction_mismatch": 1} and after_all == after_first
      and kept == d["documents"][0]["predictions"][0]["p_higher"] and refused == 3)
print(json.dumps({"status": "props_writer_local_ok" if ok else "props_writer_local_failed", "first": first, "second": second, "conflict": third, "refused": refused}))
sys.exit(0 if ok else 1)
