"""Insert a verified restricted sportsbook pre-capture batch (migration 008) on a pinned staging connection only."""
import argparse
import json
import os
from decimal import Decimal
from pathlib import Path
import psycopg
from psycopg.conninfo import conninfo_to_dict
from ingest_nba_boxscores import protected_window

RECORD = {"archive_key", "archive_sha256", "manifest_key", "manifest_sha256", "capture_date", "capture_slot", "sport",
          "sport_key", "event_id", "home_team", "away_team", "commence_time", "observed_at", "requested_markets",
          "quote_rows", "provider", "quotes"}
QUOTE = {"bookmaker", "market", "player_name", "line", "over_price", "under_price", "source_updated_at"}
RIGHTS = "restricted_archive_research"


def check_role(cur, user="pn_esports_archive_ingest"):
    cur.execute("""SELECT current_user=%s
        AND pg_has_role(current_user,'pn_sportsbook_quotes_writer','MEMBER')
        AND NOT pg_has_role(current_user,'pn_website_read','MEMBER')
        AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb))
        AND NOT has_schema_privilege('pn_website_read','sportsbook_quotes','USAGE')
        AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                       WHERE n.nspname='sportsbook_quotes' AND c.relkind='r'
                         AND has_table_privilege(current_user,c.oid,'UPDATE,DELETE,TRUNCATE'))
        AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                       WHERE n.nspname='props' AND c.relkind='r'
                         AND has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))""", (user,))
    if cur.fetchone()[0] is not True:
        raise ValueError("invalid staging permissions")


def load_batch(path):
    # Decimal keeps archived prices and lines exactly as written; no float rounding reaches Neon.
    d = json.loads(Path(path).read_text(), parse_float=Decimal)
    if d["kind"] != "restricted_neon_sportsbook_precapture_batch_v1" or d["paidRequests"] != 0 or d["rejected"]:
        raise ValueError("unverified batch")
    records = d["records"]
    if len(records) > 100 or len(records) != d["eligible"]:
        raise ValueError("invalid record count")
    if len({x["archive_key"] for x in records}) != len(records):
        raise ValueError("duplicate document")
    for x in records:
        keys = {(q["bookmaker"], q["market"], q["player_name"], q["line"]) for q in x["quotes"]}
        if (set(x) != RECORD or len(x["quotes"]) != x["quote_rows"] or len(keys) != x["quote_rows"]
                or x["capture_date"] != d["date"]
                or any(set(q) != QUOTE or q["market"] not in x["requested_markets"] for q in x["quotes"])):
            raise ValueError("invalid document")
    if sum(x["quote_rows"] for x in records) != d["quoteRows"]:
        raise ValueError("invalid summary")
    return records


def write_batch(conn, records, *, role_user="pn_esports_archive_ingest"):
    """One transaction. A document already present must match exactly; any divergence aborts the whole batch."""
    inserted = identical = 0
    with conn.transaction(), conn.cursor() as cur:
        check_role(cur, role_user)
        for r in records:
            cur.execute("""INSERT INTO sportsbook_quotes.precapture_events(archive_key,archive_sha256,manifest_key,manifest_sha256,
                capture_date,capture_slot,sport,sport_key,event_id,home_team,away_team,commence_time,observed_at,requested_markets,
                quote_rows,provider,rights_label) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
                ON CONFLICT (archive_key) DO NOTHING""",
                        (r["archive_key"], r["archive_sha256"], r["manifest_key"], r["manifest_sha256"], r["capture_date"],
                         r["capture_slot"], r["sport"], r["sport_key"], r["event_id"], r["home_team"], r["away_team"],
                         r["commence_time"], r["observed_at"], r["requested_markets"], r["quote_rows"], r["provider"], RIGHTS))
            if cur.rowcount == 1:
                inserted += 1
                cur.executemany("""INSERT INTO sportsbook_quotes.player_prop_quotes(archive_key,sport,event_id,bookmaker,market,
                    player_name,line,over_price,under_price,source_updated_at,observed_at,archive_sha256,rights_label)
                    VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                                [(r["archive_key"], r["sport"], r["event_id"], q["bookmaker"], q["market"], q["player_name"],
                                  q["line"], q["over_price"], q["under_price"], q["source_updated_at"], r["observed_at"],
                                  r["archive_sha256"], RIGHTS) for q in r["quotes"]])
            else:
                identical += 1
            # Readback: header identity, exact quote count and exact sums of lines and prices for this document.
            cur.execute("""SELECT e.archive_sha256=%s AND e.manifest_sha256=%s AND e.observed_at=%s::timestamptz
                AND e.commence_time=%s::timestamptz AND e.event_id=%s AND e.sport=%s AND e.quote_rows=%s
                AND (SELECT count(*) FROM sportsbook_quotes.player_prop_quotes q WHERE q.archive_key=e.archive_key)=e.quote_rows
                AND (SELECT coalesce(sum(line),0)=%s AND coalesce(sum(over_price),0)=%s AND coalesce(sum(under_price),0)=%s
                     FROM sportsbook_quotes.player_prop_quotes q WHERE q.archive_key=e.archive_key)
                FROM sportsbook_quotes.precapture_events e WHERE e.archive_key=%s""",
                        (r["archive_sha256"], r["manifest_sha256"], r["observed_at"], r["commence_time"], r["event_id"],
                         r["sport"], r["quote_rows"], sum(Decimal(q["line"]) for q in r["quotes"]),
                         sum(Decimal(q["over_price"]) for q in r["quotes"]),
                         sum(Decimal(q["under_price"]) for q in r["quotes"]), r["archive_key"]))
            got = cur.fetchone()
            if not got or got[0] is not True:
                raise ValueError("conflicting archived document")
    return {"inserted": inserted, "identical_existing": identical}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("batch")
    args = p.parse_args()
    try:
        if protected_window() or os.environ.get("ESPORTS_NEON_STAGING_WRITE_ENABLED") != "1":
            raise ValueError("staging writes disabled")
        rows = load_batch(args.batch)
        if not rows:
            print(json.dumps({"status": "nothing_to_ingest", "paidRequests": 0}))
            return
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
        print(json.dumps({"status": "staging_ingested", "validated": len(rows), **n,
                          "quoteRows": sum(x["quote_rows"] for x in rows), "paidRequests": 0}))
    except Exception:
        raise SystemExit("Sportsbook pre-capture staging intake failed; no credentials or source rows logged") from None


if __name__ == "__main__":
    main()
