"""Disposable local PostgreSQL only (never Neon). Applies 001+002, creates a login in pn_props_writer (as staging's
pn_props_ingest), then proves: first write inserts the batch; an identical rerun inserts nothing; a batch whose
prediction differs is quarantined and changes nothing; the writer cannot update or delete; numbers loaded by COPY are
rounded exactly as PostgreSQL's float8 -> numeric cast, so rows stored before the COPY change still compare equal.
Usage: PGHOST=... PGPORT=... PGUSER=postgres python3 checks/props_writer_local.py <empty-db> <batch.json>"""
import copy, json, sys
from pathlib import Path
import psycopg
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ingest_props_batch import load_batch, write_batch, counts, GRADE_COLS, GRADE_EVIDENCE_COLS, numeric_text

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
# A later archive contains exactly the same grade, but a different receipt.
replay = copy.deepcopy(d)
grade = replay["documents"][0]["grades"][0]
prior = {k: grade[k] for k in GRADE_EVIDENCE_COLS}
grade["alternate_evidence"] = [prior]
grade["settlement_r2_key"] = "morning/paper-cal-v1/assessments/2026-12-12-recovery.json"
grade["settlement_sha256"] = "a" * 64
grade["graded_at"] = "2026-12-12T12:00:00Z"
unverified = copy.deepcopy(replay)
unverified["documents"][0]["grades"][0]["alternate_evidence"][0]["settlement_sha256"] = "b" * 64
changed = copy.deepcopy(replay)
changed["documents"][0]["grades"][0]["actual"] += 1 if grade["outcome"] == "higher" else -1
missing = copy.deepcopy(replay)
del missing["documents"][0]["grades"][0]["alternate_evidence"]
with psycopg.connect(dbname=db, user="props_writer_local", autocommit=True) as conn:
    first = write_batch(conn, d)
    with conn.cursor() as cur:
        after_first = counts(cur)
        cur.execute("SELECT offer_pk," + ",".join(GRADE_COLS) + " FROM props.grades ORDER BY offer_pk")
        grades_before = cur.fetchall()
    second = write_batch(conn, d)
    third = write_batch(conn, bad)
    fourth = write_batch(conn, replay)
    fifth = write_batch(conn, unverified)
    sixth = write_batch(conn, changed)
    seventh = write_batch(conn, missing)
    with conn.cursor() as cur:
        after_all = counts(cur)
        cur.execute("SELECT offer_pk," + ",".join(GRADE_COLS) + " FROM props.grades ORDER BY offer_pk")
        grades_after = cur.fetchall()
        cur.execute("SELECT p_higher FROM props.predictions ORDER BY id LIMIT 1")
        kept = float(cur.fetchone()[0])
    refused = 0
    for stmt in ("UPDATE props.predictions SET p_higher=0.5", "DELETE FROM props.grades", "UPDATE props.offers SET line=0"):
        try:
            with conn.transaction():
                conn.execute(stmt)
        except psycopg.Error:
            refused += 1
samples = [0.1, 1 / 3, 2 / 3, 0.5234567890123456, 0.9999999999999999, 1e-7, 1.2345678901234567e-05, 0.1 + 0.2, 27.5, 100.0]
with psycopg.connect(dbname=db) as conn:
    rounding = all(conn.execute("SELECT %s::float8::numeric = %s::text::numeric", (v, numeric_text(v))).fetchone()[0] for v in samples)
c = d["counts"]
ok = (rounding and first["inserted"]["predictions"] == c["predictions"] and first["inserted"]["grades"] == c["grades"] and first["inserted"]["offers"] == c["offers"]
      and not first["quarantined"] and all(v == 0 for v in second["inserted"].values()) and not second["quarantined"]
      and third["quarantined"] == {"prediction_mismatch": 1} and after_all == after_first and grades_before == grades_after
      and not fourth["quarantined"] and fourth["verified_prior_grade_receipts"] == 1 and all(v == 0 for v in fourth["inserted"].values())
      and fifth["quarantined"] == {"grade_mismatch": 1} and fifth["grade_mismatch_details"]["unverified_receipt"] == 1
      and sixth["quarantined"] == {"grade_mismatch": 1} and sixth["grade_mismatch_details"]["changed_value"] == 1
      and seventh["quarantined"] == {"grade_mismatch": 1} and seventh["grade_mismatch_details"]["unverified_receipt"] == 1
      and kept == d["documents"][0]["predictions"][0]["p_higher"] and refused == 3)
print(json.dumps({"status": "props_writer_local_ok" if ok else "props_writer_local_failed", "first": first, "second": second, "conflict": third, "verified_replay": fourth, "wrong_digest": fifth, "changed_value": sixth, "missing_receipt": seventh, "refused": refused, "rounding": rounding}))
sys.exit(0 if ok else 1)
