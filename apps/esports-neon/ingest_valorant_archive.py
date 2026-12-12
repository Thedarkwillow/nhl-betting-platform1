"""Insert a verified restricted Valorant archive batch on a pinned staging connection only."""
import argparse
import json
import os
from pathlib import Path
from zoneinfo import ZoneInfo
from datetime import datetime
import psycopg
from psycopg.conninfo import conninfo_to_dict
from psycopg.types.json import Jsonb

FIELDS = ("source_match_id","archive_key","archive_sha256","index_key","index_sha256",
          "response_sha256","scheduled_at","observed_at","match_clock","map_count",
          "player_map_count","document")

def protected_window(now=None):
    t = now or datetime.now(ZoneInfo("America/Los_Angeles"))
    minute = t.hour * 60 + t.minute
    return 350 <= minute <= 460 or 530 <= minute <= 640

def load_batch(path):
    d = json.loads(Path(path).read_text())
    if d["kind"] != "restricted_neon_valorant_batch_v1" or d["paidRequests"] != 0 or d["rejected"]:
        raise ValueError("unverified batch")
    records = d["records"]
    if not records or len(records) > 100 or len(records) != d["eligible"]:
        raise ValueError("invalid record count")
    if len({x["source_match_id"] for x in records}) != len(records):
        raise ValueError("duplicate match")
    if any(set(x) != set(FIELDS) or x["document"]["kind"] != "restricted_normalized_vlr_match_v1"
           or x["document"]["sourceMatchId"] != x["source_match_id"]
           or x["document"]["finalObserved"] is not True
           or len(x["document"]["maps"]) != x["map_count"]
           or len(x["document"]["players"]) != x["player_map_count"] for x in records):
        raise ValueError("invalid document")
    if sum(x["map_count"] for x in records) != d["maps"] or sum(x["player_map_count"] for x in records) != d["playerMaps"]:
        raise ValueError("invalid summary")
    return records

def write_batch(conn, records, *, enforce_role=True):
    inserted = 0
    with conn.transaction(), conn.cursor() as cur:
        if enforce_role:
            cur.execute("""SELECT current_user='pn_esports_archive_ingest'
                AND NOT pg_has_role(current_user,'pn_website_read','MEMBER')
                AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user
                               AND (rolsuper OR rolcreaterole OR rolcreatedb))
                AND NOT has_schema_privilege('pn_website_read','esports_archive','USAGE')
                AND NOT has_table_privilege(current_user,'esports_archive.valorant_match_documents','UPDATE,DELETE,TRUNCATE')
                AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                               WHERE n.nspname='props' AND c.relkind='r'
                                 AND has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))""")
            if cur.fetchone()[0] is not True:
                raise ValueError("invalid staging permissions")
        for row in records:
            # Repeated indexes can reference identical content. The first receipt stays immutable.
            vals = tuple(Jsonb(row[x]) if x == "document" else row[x] for x in FIELDS)
            cur.execute("""INSERT INTO esports_archive.valorant_match_documents ("""
                        + ",".join(FIELDS) + ") VALUES (" + ",".join(["%s"] * len(vals))
                        + ") ON CONFLICT (source_match_id) DO NOTHING", vals)
            inserted += cur.rowcount
            compare = [x for x in FIELDS if x not in ("source_match_id","index_key","index_sha256")]
            checks = [x+" IS NOT DISTINCT FROM %s" for x in compare]
            cur.execute("SELECT " + " AND ".join(checks)
                        + " AND (index_key<>%s OR index_sha256=%s)"
                        + " FROM esports_archive.valorant_match_documents WHERE source_match_id=%s",
                        tuple(Jsonb(row[x]) if x == "document" else row[x] for x in compare)
                        + (row["index_key"],row["index_sha256"],row["source_match_id"]))
            got = cur.fetchone()
            if not got or got[0] is not True:
                raise ValueError("conflicting archived match")
    return inserted

def main():
    p = argparse.ArgumentParser()
    p.add_argument("batch")
    args = p.parse_args()
    try:
        if protected_window() or os.environ.get("ESPORTS_NEON_STAGING_WRITE_ENABLED") != "1":
            raise ValueError("staging writes disabled")
        rows = load_batch(args.batch)
        dsn = os.environ["ESPORTS_NEON_STAGING_WRITER_DATABASE_URL"]
        params = conninfo_to_dict(dsn)
        if (params.get("host") != os.environ["ESPORTS_NEON_STAGING_HOST"]
            or not params["host"].endswith(".neon.tech")
            or params.get("dbname") != "neondb"
            or params.get("user") != "pn_esports_archive_ingest"):
            raise ValueError("wrong staging target")
        with psycopg.connect(dsn, sslmode="verify-full", sslrootcert="/etc/ssl/certs/ca-certificates.crt",
                             channel_binding="require", connect_timeout=15) as conn:
            n = write_batch(conn, rows)
        print(json.dumps({"status":"staging_ingested","validated":len(rows),"inserted":n,
                          "identical_existing":len(rows)-n,"paidRequests":0}))
    except Exception:
        raise SystemExit("Restricted staging intake failed; no credentials or source rows logged") from None

if __name__ == "__main__":
    main()
