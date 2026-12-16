"""Insert a verified NHL skater/goalie game batch (migration 010) on a pinned staging connection only."""
import argparse
import json
import os
from pathlib import Path
import psycopg
from psycopg.conninfo import conninfo_to_dict
from ingest_nba_boxscores import check_role, protected_window

RECORD = {"game_id", "season", "away_team", "home_team", "start_at", "source", "source_response_sha256", "observed_at",
          "archive_key", "archive_sha256", "player_rows", "teams", "skaters", "goalies"}
SKATER = ("toiSeconds", "goals", "assists", "points", "shotsOnGoal", "hits", "blockedShots")
SKATER_COLS = ("toi_seconds", "goals", "assists", "points", "shots_on_goal", "hits", "blocked_shots")
RIGHTS = "restricted_archive_research"


def load_batch(path):
    d = json.loads(Path(path).read_text())
    if d["kind"] != "restricted_neon_nhl_player_game_batch_v1" or d["paidRequests"] != 0 or d["rejected"]:
        raise ValueError("unverified batch")
    records = d["records"]
    if len(records) > 100 or len(records) != d["eligible"]:
        raise ValueError("invalid record count")
    if len({x["game_id"] for x in records}) != len(records):
        raise ValueError("duplicate game")
    for x in records:
        teams = [t["team"] for t in x["teams"]]
        ids = [p["playerId"] for p in x["skaters"] + x["goalies"]]
        if (set(x) != RECORD or teams != [x["away_team"], x["home_team"]]
                or [t["isHome"] for t in x["teams"]] != [False, True]
                or len(ids) != x["player_rows"] or len(set(ids)) != len(ids)
                or sum(t["skaterRows"] for t in x["teams"]) != len(x["skaters"])
                or sum(t["goalieRows"] for t in x["teams"]) != len(x["goalies"])
                or any({p["team"], p["opponent"]} != set(teams) for p in x["skaters"] + x["goalies"])):
            raise ValueError("invalid document")
    if (sum(len(x["skaters"]) for x in records) != d["skaterRows"]
            or sum(len(x["goalies"]) for x in records) != d["goalieRows"]):
        raise ValueError("invalid summary")
    return records


def write_batch(conn, records, *, role_user="pn_esports_archive_ingest"):
    """One transaction. A game already present must match exactly; any divergence aborts the whole batch."""
    inserted = identical = 0
    with conn.transaction(), conn.cursor() as cur:
        check_role(cur, role_user)
        for r in records:
            cur.execute("""INSERT INTO sports_stats.nhl_games(game_id,season,game_type,away_team,home_team,start_at,
                final_observed,player_rows,source,source_response_sha256,observed_at,archive_key,archive_sha256,rights_label)
                VALUES (%s,%s,'REG',%s,%s,%s,true,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (game_id) DO NOTHING""",
                        (r["game_id"], r["season"], r["away_team"], r["home_team"], r["start_at"], r["player_rows"],
                         r["source"], r["source_response_sha256"], r["observed_at"], r["archive_key"], r["archive_sha256"],
                         RIGHTS))
            if cur.rowcount == 1:
                inserted += 1
                cur.executemany("""INSERT INTO sports_stats.nhl_team_games(game_id,team,is_home,skater_rows,goalie_rows,
                    observed_at,archive_sha256,rights_label) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)""",
                                [(r["game_id"], t["team"], t["isHome"], t["skaterRows"], t["goalieRows"], r["observed_at"],
                                  r["archive_sha256"], RIGHTS) for t in r["teams"]])
                cur.executemany("""INSERT INTO sports_stats.nhl_skater_games(game_id,player_id,team,opponent,listed_position,"""
                                + ",".join(SKATER_COLS) + """,observed_at,archive_sha256,rights_label)
                    VALUES (""" + ",".join(["%s"] * (8 + len(SKATER_COLS))) + ")",
                                [(r["game_id"], p["playerId"], p["team"], p["opponent"], p["position"],
                                  *[p[k] for k in SKATER], r["observed_at"], r["archive_sha256"], RIGHTS)
                                 for p in r["skaters"]])
                cur.executemany("""INSERT INTO sports_stats.nhl_goalie_games(game_id,player_id,team,opponent,toi_seconds,saves,
                    goals_against,observed_at,archive_sha256,rights_label) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
                                [(r["game_id"], p["playerId"], p["team"], p["opponent"], p["toiSeconds"], p["saves"],
                                  p["goalsAgainst"], r["observed_at"], r["archive_sha256"], RIGHTS) for p in r["goalies"]])
            else:
                identical += 1
            # Readback: header identity, exact child counts and stat totals for this game.
            cur.execute("""SELECT g.archive_sha256=%s AND g.source_response_sha256=%s AND g.observed_at=%s::timestamptz
                AND g.away_team=%s AND g.home_team=%s AND g.start_at=%s::timestamptz AND g.player_rows=%s
                AND (SELECT count(*) FROM sports_stats.nhl_team_games t WHERE t.game_id=g.game_id)=2
                AND (SELECT count(*) FROM sports_stats.nhl_skater_games p WHERE p.game_id=g.game_id)=%s
                AND (SELECT count(*) FROM sports_stats.nhl_goalie_games p WHERE p.game_id=g.game_id)=%s
                AND (SELECT coalesce(sum(goals*1000+assists*100+shots_on_goal),0)+coalesce(sum(toi_seconds),0)
                     FROM sports_stats.nhl_skater_games p WHERE p.game_id=g.game_id)=%s
                AND (SELECT coalesce(sum(saves*100+goals_against),0)+coalesce(sum(toi_seconds),0)
                     FROM sports_stats.nhl_goalie_games p WHERE p.game_id=g.game_id)=%s
                FROM sports_stats.nhl_games g WHERE g.game_id=%s""",
                        (r["archive_sha256"], r["source_response_sha256"], r["observed_at"], r["away_team"],
                         r["home_team"], r["start_at"], r["player_rows"], len(r["skaters"]), len(r["goalies"]),
                         sum(p["goals"] * 1000 + p["assists"] * 100 + p["shotsOnGoal"] + p["toiSeconds"] for p in r["skaters"]),
                         sum(p["saves"] * 100 + p["goalsAgainst"] + p["toiSeconds"] for p in r["goalies"]), r["game_id"]))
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
                          "skaterRows": sum(len(x["skaters"]) for x in rows),
                          "goalieRows": sum(len(x["goalies"]) for x in rows), "paidRequests": 0}))
    except Exception:
        raise SystemExit("NHL staging intake failed; no credentials or source rows logged") from None


if __name__ == "__main__":
    main()
