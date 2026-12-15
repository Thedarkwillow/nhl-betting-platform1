"""Insert a verified restricted Odds API DFS-region batch (migration 009) on a pinned staging connection only."""
import argparse
import json
import os
from decimal import Decimal
from pathlib import Path
import psycopg
from psycopg.conninfo import conninfo_to_dict
from ingest_nba_boxscores import protected_window
from ingest_sportsbook_precapture import check_role

RECORD = {"archive_key", "archive_sha256", "receipt_key", "receipt_sha256", "run_receipt_key", "run_receipt_sha256",
          "capture_date", "capture_slot", "sport", "sport_key", "event_id", "home_team", "away_team", "commence_time",
          "observed_at", "requested_markets", "quote_rows", "prizepicks_rows", "underdog_rows", "provider",
          "native_offer_verified", "quotes"}
QUOTE = {"provider_book", "market", "player_name", "side", "line", "price", "multiplier", "source_updated_at"}
RIGHTS = "restricted_archive_research"


def load_batch(path):
    # Decimal keeps archived prices and lines exactly as written; no float rounding reaches Neon.
    d = json.loads(Path(path).read_text(), parse_float=Decimal)
    if d["kind"] != "restricted_neon_odds_dfs_batch_v1" or d["paidRequests"] != 0 or d["rejected"]:
        raise ValueError("unverified batch")
    records = d["records"]
    if len(records) > 100 or len(records) != d["eligible"]:
        raise ValueError("invalid record count")
    if len({x["archive_key"] for x in records}) != len(records):
        raise ValueError("duplicate document")
    for x in records:
        keys = {(q["provider_book"], q["market"], q["player_name"], q["side"], q["line"]) for q in x["quotes"]}
        if (set(x) != RECORD or len(x["quotes"]) != x["quote_rows"] or len(keys) != x["quote_rows"]
                or x["capture_date"] != d["date"] or x["native_offer_verified"] is not False
                or x["prizepicks_rows"] != sum(q["provider_book"] == "prizepicks" for q in x["quotes"])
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
            cur.execute("""INSERT INTO sportsbook_quotes.odds_api_dfs_events(archive_key,archive_sha256,receipt_key,
                receipt_sha256,run_receipt_key,run_receipt_sha256,capture_date,capture_slot,sport,sport_key,event_id,home_team,
                away_team,commence_time,observed_at,requested_markets,quote_rows,prizepicks_rows,underdog_rows,provider,
                native_offer_verified,rights_label)
                VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,false,%s)
                ON CONFLICT (archive_key) DO NOTHING""",
                        (r["archive_key"], r["archive_sha256"], r["receipt_key"], r["receipt_sha256"], r["run_receipt_key"],
                         r["run_receipt_sha256"], r["capture_date"], r["capture_slot"], r["sport"], r["sport_key"],
                         r["event_id"], r["home_team"], r["away_team"], r["commence_time"], r["observed_at"],
                         r["requested_markets"], r["quote_rows"], r["prizepicks_rows"], r["underdog_rows"], r["provider"], RIGHTS))
            if cur.rowcount == 1:
                inserted += 1
                cur.executemany("""INSERT INTO sportsbook_quotes.odds_api_dfs_quotes(archive_key,sport,event_id,provider_book,
                    market,player_name,side,line,price,multiplier,source_updated_at,observed_at,archive_sha256,rights_label)
                    VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                                [(r["archive_key"], r["sport"], r["event_id"], q["provider_book"], q["market"], q["player_name"],
                                  q["side"], q["line"], q["price"], q["multiplier"], q["source_updated_at"], r["observed_at"],
                                  r["archive_sha256"], RIGHTS) for q in r["quotes"]])
            else:
                identical += 1
            # Readback: header identity, exact quote count and exact sums of lines, prices and multipliers for this document.
            cur.execute("""SELECT e.archive_sha256=%s AND e.receipt_sha256=%s AND e.run_receipt_sha256=%s
                AND e.observed_at=%s::timestamptz AND e.commence_time=%s::timestamptz AND e.event_id=%s AND e.sport=%s
                AND e.quote_rows=%s AND e.prizepicks_rows=%s
                AND (SELECT count(*) FROM sportsbook_quotes.odds_api_dfs_quotes q WHERE q.archive_key=e.archive_key)=e.quote_rows
                AND (SELECT coalesce(sum(line),0)=%s AND coalesce(sum(price),0)=%s AND coalesce(sum(multiplier),0)=%s
                     AND count(multiplier)=%s
                     FROM sportsbook_quotes.odds_api_dfs_quotes q WHERE q.archive_key=e.archive_key)
                FROM sportsbook_quotes.odds_api_dfs_events e WHERE e.archive_key=%s""",
                        (r["archive_sha256"], r["receipt_sha256"], r["run_receipt_sha256"], r["observed_at"],
                         r["commence_time"], r["event_id"], r["sport"], r["quote_rows"], r["prizepicks_rows"],
                         sum(Decimal(q["line"]) for q in r["quotes"]), sum(Decimal(q["price"]) for q in r["quotes"]),
                         sum(Decimal(q["multiplier"]) for q in r["quotes"] if q["multiplier"] is not None),
                         sum(q["multiplier"] is not None for q in r["quotes"]), r["archive_key"]))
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
        raise SystemExit("Odds API DFS staging intake failed; no credentials or source rows logged") from None


if __name__ == "__main__":
    main()
