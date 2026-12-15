"""Insert a verified NFL player-game batch (migration 007) on a pinned staging connection only."""
import argparse
import json
import os
from pathlib import Path
import psycopg
from psycopg.conninfo import conninfo_to_dict
from ingest_nba_boxscores import check_role, protected_window

RECORD = {"game_id", "season", "week", "away_team", "home_team", "start_at", "espn_event_id", "source", "observed_at",
          "archive_key", "archive_sha256", "player_rows", "teams", "players"}
STATS = ("completions", "attempts", "passing_yards", "passing_tds", "passing_interceptions", "carries", "rushing_yards",
         "rushing_tds", "receptions", "targets", "receiving_yards", "receiving_tds", "fg_made", "fg_att", "pat_made", "pat_att")
RIGHTS = "cc_by_4_0_nflverse_attributed"
YARDS = ("passing_yards", "rushing_yards", "receiving_yards")


def load_batch(path):
    d = json.loads(Path(path).read_text())
    if d["kind"] != "restricted_neon_nfl_player_game_batch_v1" or d["paidRequests"] != 0 or d["rejected"]:
        raise ValueError("unverified batch")
    records = d["records"]
    if len(records) > 100 or len(records) != d["eligible"]:
        raise ValueError("invalid record count")
    if len({x["game_id"] for x in records}) != len(records):
        raise ValueError("duplicate game")
    for x in records:
        teams = [t["team"] for t in x["teams"]]
        if (set(x) != RECORD or teams != [x["away_team"], x["home_team"]]
                or [t["isHome"] for t in x["teams"]] != [False, True]
                or len(x["players"]) != x["player_rows"]
                or sum(t["playerRows"] for t in x["teams"]) != x["player_rows"]
                or len({p["gsisId"] for p in x["players"]}) != x["player_rows"]
                or any({p["team"], p["opponent"]} != set(teams) for p in x["players"])):
            raise ValueError("invalid document")
    if sum(x["player_rows"] for x in records) != d["playerRows"]:
        raise ValueError("invalid summary")
    return records


def write_batch(conn, records, *, role_user="pn_esports_archive_ingest"):
    """One transaction. A game already present must match exactly; any divergence aborts the whole batch."""
    inserted = identical = 0
    with conn.transaction(), conn.cursor() as cur:
        check_role(cur, role_user)
        for r in records:
            cur.execute("""INSERT INTO sports_stats.nfl_games(game_id,season,week,season_type,away_team,home_team,start_at,
                espn_event_id,completed_score_observed,player_rows,source,observed_at,archive_key,archive_sha256,rights_label)
                VALUES (%s,%s,%s,'REG',%s,%s,%s,%s,true,%s,%s,%s,%s,%s,%s) ON CONFLICT (game_id) DO NOTHING""",
                        (r["game_id"], r["season"], r["week"], r["away_team"], r["home_team"], r["start_at"],
                         r["espn_event_id"], r["player_rows"], r["source"], r["observed_at"], r["archive_key"],
                         r["archive_sha256"], RIGHTS))
            if cur.rowcount == 1:
                inserted += 1
                cur.executemany("""INSERT INTO sports_stats.nfl_team_games(game_id,team,is_home,player_rows,observed_at,
                    archive_sha256,rights_label) VALUES (%s,%s,%s,%s,%s,%s,%s)""",
                                [(r["game_id"], t["team"], t["isHome"], t["playerRows"], r["observed_at"],
                                  r["archive_sha256"], RIGHTS) for t in r["teams"]])
                cur.executemany("""INSERT INTO sports_stats.nfl_player_games(game_id,gsis_id,team,opponent,""" + ",".join(STATS)
                                + """,observed_at,archive_sha256,rights_label) VALUES (""" + ",".join(["%s"] * (7 + len(STATS))) + ")",
                                [(r["game_id"], p["gsisId"], p["team"], p["opponent"], *[p[k] for k in STATS],
                                  r["observed_at"], r["archive_sha256"], RIGHTS) for p in r["players"]])
            else:
                identical += 1
            # Readback: header identity, exact child counts and yardage totals for this game.
            cur.execute("""SELECT g.archive_sha256=%s AND g.observed_at=%s::timestamptz AND g.away_team=%s AND g.home_team=%s
                AND g.start_at=%s::timestamptz AND g.player_rows=%s
                AND (SELECT count(*) FROM sports_stats.nfl_team_games t WHERE t.game_id=g.game_id)=2
                AND (SELECT count(*) FROM sports_stats.nfl_player_games p WHERE p.game_id=g.game_id)=g.player_rows
                AND (SELECT coalesce(sum(passing_yards+rushing_yards+receiving_yards),0)
                     FROM sports_stats.nfl_player_games p WHERE p.game_id=g.game_id)=%s
                FROM sports_stats.nfl_games g WHERE g.game_id=%s""",
                        (r["archive_sha256"], r["observed_at"], r["away_team"], r["home_team"], r["start_at"],
                         r["player_rows"], sum(p[k] for p in r["players"] for k in YARDS), r["game_id"]))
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
        raise SystemExit("NFL staging intake failed; no credentials or source rows logged") from None


if __name__ == "__main__":
    main()
