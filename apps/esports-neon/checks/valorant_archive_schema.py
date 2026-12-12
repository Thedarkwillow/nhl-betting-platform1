"""Disposable PostgreSQL 17 only. Never connects to Neon."""
from pathlib import Path
from copy import deepcopy
import sys
import psycopg
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ingest_valorant_archive import write_batch

base = Path(__file__).resolve().parents[1]
dsn = "host=127.0.0.1 dbname=ci_esports user=postgres password=ci"
with psycopg.connect(dsn) as admin:
    for sql in ("001_esports.sql","002_player_props.sql","003_restricted_esports_archive.sql"):
        admin.execute((base / "sql" / sql).read_text())
    admin.execute("CREATE ROLE pn_esports_archive_ingest LOGIN PASSWORD 'ci' IN ROLE pn_esports_archive_writer")
    admin.execute("CREATE ROLE fixture_web LOGIN PASSWORD 'ci' IN ROLE pn_website_read")
    assert admin.execute("SELECT NOT has_schema_privilege('pn_website_read','esports_archive','USAGE')").fetchone()[0]
row = dict(source_match_id=123, archive_key="morning/esports-vlr-valorant-v1/matches/2026-12-11/123-"+ "a"*16+".json",
           archive_sha256="a"*64,index_key="morning/esports-vlr-valorant-v1/index/1.json",index_sha256="b"*64,
           response_sha256="c"*64,scheduled_at="2026-12-11T20:00:00Z",observed_at="2026-12-11T23:00:00Z",
           match_clock="utc_from_eastern",map_count=1,player_map_count=10,
           document={"kind":"restricted_normalized_vlr_match_v1","sourceMatchId":123,"finalObserved":True,"maps":[{}],"players":[{}]*10})
with psycopg.connect(dsn.replace("user=postgres","user=pn_esports_archive_ingest")) as writer:
    assert write_batch(writer,[row]) == 1
    assert write_batch(writer,[row]) == 0
    duplicate = {**row,"index_key":"morning/esports-vlr-valorant-v1/index/2.json","index_sha256":"d"*64}
    assert write_batch(writer,[duplicate]) == 0
    for bad in [{**row,"index_sha256":"e"*64},{**row,"document":{**row["document"],"different":True}}]:
        try:
            write_batch(writer,[bad])
        except ValueError:
            pass
        else:
            raise AssertionError("divergent receipt accepted")
    assert writer.execute("SELECT count(*) FROM esports_archive.valorant_match_documents").fetchone()[0] == 1
    writer.rollback()
    try:
        writer.execute("UPDATE esports_archive.valorant_match_documents SET map_count=2")
    except psycopg.errors.InsufficientPrivilege:
        writer.rollback()
    else:
        raise AssertionError("writer may mutate archive")
with psycopg.connect(dsn.replace("user=postgres","user=fixture_web")) as web:
    try:
        web.execute("SELECT * FROM esports_archive.valorant_match_documents")
    except psycopg.errors.InsufficientPrivilege:
        web.rollback()
    else:
        raise AssertionError("website can read restricted archives")
print('{"status":"valorant_archive_schema_guards_ok","paidRequests":0}')
