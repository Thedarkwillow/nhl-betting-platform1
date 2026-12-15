"""Insert a verified restricted NBA box-score batch (migration 006) on a pinned staging connection only."""
import argparse
import json
import os
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import psycopg
from psycopg.conninfo import conninfo_to_dict

RECORD = {"game_id","archive_key","archive_sha256","source","source_digest","observed_at","game_time_utc",
          "away_team_id","home_team_id","player_rows","teams","players"}
STATS = ("fga","fgm","fta","ftm","tpa","tov","pts","reb","ast")
RIGHTS = "restricted_archive_research"


def protected_window(now=None):
    t = now or datetime.now(ZoneInfo("America/Los_Angeles"))
    minute = t.hour * 60 + t.minute
    return 350 <= minute <= 460 or 530 <= minute <= 640


def load_batch(path):
    d = json.loads(Path(path).read_text())
    if d["kind"] != "restricted_neon_nba_boxscore_batch_v1" or d["paidRequests"] != 0 or d["rejected"]:
        raise ValueError("unverified batch")
    records = d["records"]
    if len(records) > 100 or len(records) != d["eligible"]:
        raise ValueError("invalid record count")
    if len({x["game_id"] for x in records}) != len(records):
        raise ValueError("duplicate game")
    for x in records:
        if (set(x) != RECORD or len(x["teams"]) != 2 or len(x["players"]) != x["player_rows"]
                or [t["isHome"] for t in x["teams"]] != [False, True]
                or [t["teamId"] for t in x["teams"]] != [x["away_team_id"], x["home_team_id"]]
                or len({p["personId"] for p in x["players"]}) != x["player_rows"]
                or any(p["teamId"] not in (x["away_team_id"], x["home_team_id"]) for p in x["players"])):
            raise ValueError("invalid document")
    if sum(x["player_rows"] for x in records) != d["playerRows"]:
        raise ValueError("invalid summary")
    return records


def check_role(cur, user="pn_esports_archive_ingest"):
    cur.execute("""SELECT current_user=%s
        AND pg_has_role(current_user,'pn_sports_stats_writer','MEMBER')
        AND NOT pg_has_role(current_user,'pn_website_read','MEMBER')
        AND NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolsuper OR rolcreaterole OR rolcreatedb))
        AND NOT has_schema_privilege('pn_website_read','sports_stats','USAGE')
        AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                       WHERE n.nspname='sports_stats' AND c.relkind='r'
                         AND has_table_privilege(current_user,c.oid,'UPDATE,DELETE,TRUNCATE'))
        AND NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                       WHERE n.nspname='props' AND c.relkind='r'
                         AND has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE'))""", (user,))
    if cur.fetchone()[0] is not True:
        raise ValueError("invalid staging permissions")


def write_batch(conn, records, *, role_user="pn_esports_archive_ingest"):
    """One transaction. A game already present must match exactly; any divergence aborts the whole batch."""
    inserted = identical = 0
    with conn.transaction(), conn.cursor() as cur:
        check_role(cur, role_user)
        for r in records:
            cur.execute("""INSERT INTO sports_stats.nba_games(game_id,game_time_utc,away_team_id,home_team_id,final_observed,
                player_rows,source,source_digest,observed_at,archive_key,archive_sha256,rights_label)
                VALUES (%s,%s,%s,%s,true,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (game_id) DO NOTHING""",
                        (r["game_id"], r["game_time_utc"], r["away_team_id"], r["home_team_id"], r["player_rows"],
                         r["source"], r["source_digest"], r["observed_at"], r["archive_key"], r["archive_sha256"], RIGHTS))
            if cur.rowcount == 1:
                inserted += 1
                for t in r["teams"]:
                    cur.execute("""INSERT INTO sports_stats.nba_team_games(game_id,team_id,is_home,fga,fta,tov,pts,reconciled_fga,
                        reconciled_fta,reconciled_pts,reconciled_tov,observed_at,archive_sha256,rights_label)
                        VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                                (r["game_id"], t["teamId"], t["isHome"], t["fga"], t["fta"], t["tov"], t["pts"],
                                 t["reconciledFga"], t["reconciledFta"], t["reconciledPts"], t["reconciledTov"],
                                 r["observed_at"], r["archive_sha256"], RIGHTS))
                cur.executemany("""INSERT INTO sports_stats.nba_player_games(game_id,team_id,person_id,played,starter,position_label,
                    seconds_played,""" + ",".join(STATS) + """,observed_at,archive_sha256,rights_label)
                    VALUES (""" + ",".join(["%s"] * (10 + len(STATS))) + ")",
                                [(r["game_id"], p["teamId"], p["personId"], p["played"], p["starter"], p["position"],
                                  p["secondsPlayed"], *[p[k] for k in STATS], r["observed_at"], r["archive_sha256"], RIGHTS)
                                 for p in r["players"]])
            else:
                identical += 1
            # Readback: header identity and exact child counts and point totals for this game.
            cur.execute("""SELECT g.archive_sha256=%s AND g.source_digest=%s AND g.observed_at=%s::timestamptz
                AND g.away_team_id=%s AND g.home_team_id=%s AND g.player_rows=%s
                AND (SELECT count(*) FROM sports_stats.nba_team_games t WHERE t.game_id=g.game_id)=2
                AND (SELECT count(*) FROM sports_stats.nba_player_games p WHERE p.game_id=g.game_id)=g.player_rows
                AND (SELECT coalesce(sum(pts),0) FROM sports_stats.nba_player_games p WHERE p.game_id=g.game_id)=%s
                FROM sports_stats.nba_games g WHERE g.game_id=%s""",
                        (r["archive_sha256"], r["source_digest"], r["observed_at"], r["away_team_id"], r["home_team_id"],
                         r["player_rows"], sum(p["pts"] or 0 for p in r["players"]), r["game_id"]))
            got = cur.fetchone()
            if not got or got[0] is not True:
                raise ValueError("conflicting archived game")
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
                          "playerRows": sum(x["player_rows"] for x in rows), "paidRequests": 0}))
    except Exception:
        raise SystemExit("Restricted NBA staging intake failed; no credentials or source rows logged") from None


if __name__ == "__main__":
    main()
