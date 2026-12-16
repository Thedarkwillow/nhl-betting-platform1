"""Insert a verified NBA official-web final batch (migration 011) on a pinned staging connection only."""
import argparse
import json
import os
from pathlib import Path
import psycopg
from psycopg.conninfo import conninfo_to_dict
from ingest_nba_boxscores import check_role, protected_window

RECORD = {"game_id", "season", "away_team", "home_team", "start_at", "source", "source_response_sha256",
          "schedule_route_sha256", "schedule_independent_sha256", "observed_at", "archive_key", "archive_sha256",
          "player_rows", "teams", "players"}
STATS = ("secondsPlayed", "points", "rebounds", "assists", "threesMade", "steals", "blocks", "turnovers",
         "fgm", "fga", "twoPm", "twoPa", "threePa", "ftm", "fta")
COLS = ("seconds_played", "points", "rebounds", "assists", "threes_made", "steals", "blocks", "turnovers",
        "fgm", "fga", "two_pm", "two_pa", "three_pa", "ftm", "fta")
RIGHTS = "restricted_archive_research"


def load_batch(path):
    d = json.loads(Path(path).read_text())
    if d["kind"] != "restricted_neon_nba_web_final_batch_v1" or d["paidRequests"] != 0 or d["rejected"]:
        raise ValueError("unverified batch")
    records = d["records"]
    if len(records) > 100 or len(records) != d["eligible"]:
        raise ValueError("invalid record count")
    if len({x["game_id"] for x in records}) != len(records):
        raise ValueError("duplicate game")
    for x in records:
        teams = [t["team"] for t in x["teams"]]
        ids = [p["playerId"] for p in x["players"]]
        if (set(x) != RECORD or teams != [x["away_team"], x["home_team"]]
                or [t["isHome"] for t in x["teams"]] != [False, True]
                or len(ids) != x["player_rows"] or len(set(ids)) != len(ids)
                or sum(t["playerRows"] for t in x["teams"]) != len(ids)
                or any(sum(p["points"] for p in x["players"] if p["team"] == t["team"]) != t["points"] for t in x["teams"])
                or any({p["team"], p["opponent"]} != set(teams) for p in x["players"])):
            raise ValueError("invalid document")
    if sum(len(x["players"]) for x in records) != d["playerRows"]:
        raise ValueError("invalid summary")
    return records


def checksum(p):
    return (p["secondsPlayed"] + p["points"] * 1000 + p["rebounds"] * 100 + p["assists"] * 10 + p["threesMade"] * 7
            + p["steals"] * 5 + p["blocks"] * 3 + p["turnovers"] * 2 + (p["fga"] or 0) * 11 + (p["fta"] or 0) * 13)


def write_batch(conn, records, *, role_user="pn_esports_archive_ingest"):
    """One transaction. A game already present must match exactly; any divergence aborts the whole batch."""
    inserted = identical = 0
    with conn.transaction(), conn.cursor() as cur:
        check_role(cur, role_user)
        for r in records:
            cur.execute("""INSERT INTO sports_stats.nba_web_games(game_id,season,away_team,home_team,start_at,final_observed,
                player_rows,source,source_response_sha256,schedule_route_sha256,schedule_independent_sha256,observed_at,
                archive_key,archive_sha256,rights_label)
                VALUES (%s,%s,%s,%s,%s,true,%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (game_id) DO NOTHING""",
                        (r["game_id"], r["season"], r["away_team"], r["home_team"], r["start_at"], r["player_rows"],
                         r["source"], r["source_response_sha256"], r["schedule_route_sha256"],
                         r["schedule_independent_sha256"], r["observed_at"], r["archive_key"], r["archive_sha256"], RIGHTS))
            if cur.rowcount == 1:
                inserted += 1
                cur.executemany("""INSERT INTO sports_stats.nba_web_team_games(game_id,team,is_home,won,points,player_rows,
                    observed_at,archive_sha256,rights_label) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                                [(r["game_id"], t["team"], t["isHome"], t["won"], t["points"], t["playerRows"],
                                  r["observed_at"], r["archive_sha256"], RIGHTS) for t in r["teams"]])
                cur.executemany("INSERT INTO sports_stats.nba_web_player_games(game_id,player_id,team,opponent,"
                                + ",".join(COLS) + ",observed_at,archive_sha256,rights_label) VALUES ("
                                + ",".join(["%s"] * (7 + len(COLS))) + ")",
                                [(r["game_id"], p["playerId"], p["team"], p["opponent"], *[p[k] for k in STATS],
                                  r["observed_at"], r["archive_sha256"], RIGHTS) for p in r["players"]])
            else:
                identical += 1
            # Readback: header identity, exact child counts, team totals and a stat checksum for this game.
            cur.execute("""SELECT g.archive_sha256=%s AND g.source_response_sha256=%s AND g.observed_at=%s::timestamptz
                AND g.away_team=%s AND g.home_team=%s AND g.start_at=%s::timestamptz AND g.player_rows=%s
                AND (SELECT count(*) FROM sports_stats.nba_web_team_games t WHERE t.game_id=g.game_id)=2
                AND (SELECT sum(points) FROM sports_stats.nba_web_team_games t WHERE t.game_id=g.game_id)=%s
                AND (SELECT count(*) FROM sports_stats.nba_web_player_games p WHERE p.game_id=g.game_id)=%s
                AND (SELECT coalesce(sum(seconds_played+points*1000+rebounds*100+assists*10+threes_made*7+steals*5
                     +blocks*3+turnovers*2+coalesce(fga,0)*11+coalesce(fta,0)*13),0)
                     FROM sports_stats.nba_web_player_games p WHERE p.game_id=g.game_id)=%s
                FROM sports_stats.nba_web_games g WHERE g.game_id=%s""",
                        (r["archive_sha256"], r["source_response_sha256"], r["observed_at"], r["away_team"],
                         r["home_team"], r["start_at"], r["player_rows"], sum(t["points"] for t in r["teams"]),
                         len(r["players"]), sum(checksum(p) for p in r["players"]), r["game_id"]))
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
                          "playerRows": sum(len(x["players"]) for x in rows), "paidRequests": 0}))
    except Exception:
        raise SystemExit("NBA web-final staging intake failed; no credentials or source rows logged") from None


if __name__ == "__main__":
    main()
