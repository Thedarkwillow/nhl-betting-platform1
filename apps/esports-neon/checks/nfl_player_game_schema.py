"""Disposable PostgreSQL only. Never connects to Neon. Synthetic fixture rows; no source data."""
from pathlib import Path
import copy
import json
import os
import sys
import psycopg

base = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(base))
from ingest_nfl_player_games import STATS, write_batch  # noqa: E402

dsn = "host=127.0.0.1 port=" + os.environ.get("CI_STATS_PGPORT", "5432") + " dbname=ci_esports user=postgres password=ci"


def record(n, away="BUF", home="KC"):
    gid = f"2025_{str(n).zfill(2)}_{away}_{home}"
    sha = format(n, "x").rjust(64, "a")
    players = []
    for i, (team, opp) in enumerate([(away, home)] * 3 + [(home, away)] * 2):
        p = {"gsisId": f"00-{str(n * 100 + i).zfill(7)}", "team": team, "opponent": opp}
        p.update({k: 0 for k in STATS})
        p.update({"completions": 20, "attempts": 30, "passing_yards": 250, "carries": 4, "rushing_yards": -3})
        players.append(p)
    return {"game_id": gid, "season": 2025, "week": n, "away_team": away, "home_team": home,
            "start_at": "2025-09-07T17:00:00Z", "espn_event_id": None if n == 2 else str(401000000 + n),
            "source": "nflverse-data via nflreadpy", "observed_at": "2026-11-25T13:51:43Z",
            "archive_key": f"research/pickfinder-public-nfl-v1/season/{sha}.json", "archive_sha256": sha,
            "player_rows": len(players),
            "teams": [{"team": away, "isHome": False, "playerRows": 3}, {"team": home, "isHome": True, "playerRows": 2}],
            "players": players}


def expect_error(conn, sql, kinds=(psycopg.Error,)):
    try:
        conn.execute(sql)
    except kinds:
        conn.rollback()
    else:
        raise AssertionError("expected failure: " + sql)


def expect_batch_error(w, records, kinds):
    try:
        write_batch(w, records, role_user="ci_nfl_ingest")
    except kinds:
        w.rollback()
    else:
        raise AssertionError("batch accepted")
    assert w.execute("SELECT count(*) FROM sports_stats.nfl_games").fetchone()[0] == 3
    w.rollback()


with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("001_esports.sql", "002_player_props.sql", "003_restricted_esports_archive.sql",
                "004_public_sport_summary.sql", "005_esports_valorant_stats.sql", "006_sports_nba_boxscores.sql",
                "007_sports_nfl_player_games.sql"):
        with admin.transaction():
            admin.execute((base / "sql" / sql).read_text())
    admin.execute("CREATE ROLE ci_nfl_ingest LOGIN PASSWORD 'ci' IN ROLE pn_sports_stats_writer")
    admin.execute("CREATE ROLE ci_web LOGIN PASSWORD 'ci' IN ROLE pn_website_read")
    for role in ("public", "pn_website_read", "pn_props_read", "pn_esports_stats_writer"):
        assert admin.execute("SELECT NOT has_schema_privilege(%s,'sports_stats','USAGE')", (role,)).fetchone()[0], role

ingest = dsn.replace("user=postgres password=ci", "user=ci_nfl_ingest password=ci")
with psycopg.connect(ingest) as w:
    r = write_batch(w, [record(1), record(2)], role_user="ci_nfl_ingest")
    assert r == {"inserted": 2, "identical_existing": 0}, r
    r = write_batch(w, [record(2), record(3)], role_user="ci_nfl_ingest")  # idempotent replay plus one new game
    assert r == {"inserted": 1, "identical_existing": 1}, r
    counts = w.execute("""SELECT (SELECT count(*) FROM sports_stats.nfl_games),(SELECT count(*) FROM sports_stats.nfl_team_games),
        (SELECT count(*) FROM sports_stats.nfl_player_games),
        (SELECT count(*) FROM sports_stats.nfl_games WHERE espn_event_id IS NULL),
        (SELECT sum(rushing_yards) FROM sports_stats.nfl_player_games)""").fetchone()
    assert counts == (3, 6, 15, 1, -45), counts
    # A divergent copy of an existing game (later stat correction) aborts the whole batch, including the new game.
    bad = copy.deepcopy(record(1)); bad["players"][0]["passing_yards"] = 251
    expect_batch_error(w, [record(4), bad], ValueError)
    # A player whose team is not in the game is refused by the foreign key; the batch rolls back.
    stray = record(5); stray["players"][0]["team"] = "NYJ"
    expect_batch_error(w, [stray], psycopg.Error)
    # Observed less than 72 hours after kickoff is refused.
    early = record(6); early["observed_at"] = "2025-09-08T17:00:00Z"
    expect_batch_error(w, [early], psycopg.errors.CheckViolation)
    for sql in ("UPDATE sports_stats.nfl_player_games SET passing_yards=0", "DELETE FROM sports_stats.nfl_games",
                "TRUNCATE sports_stats.nfl_team_games CASCADE",
                "UPDATE sports_stats.nba_games SET player_rows=1",
                "INSERT INTO esports_stats.source_teams(source) VALUES ('vlr')"):
        expect_error(w, sql, kinds=(psycopg.errors.InsufficientPrivilege,))

with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("UPDATE sports_stats.nfl_player_games SET passing_yards=0", "DELETE FROM sports_stats.nfl_team_games",
                "TRUNCATE sports_stats.nfl_player_games"):
        expect_error(admin, sql, kinds=(psycopg.errors.RaiseException,))
    # Shape guards: completions cannot exceed attempts; archive key must name the same digest; week must match game_id.
    cols = "game_id,gsis_id,team,opponent," + ",".join(STATS) + ",observed_at,archive_sha256,rights_label"
    vals = ["5" if k == "completions" else "0" for k in STATS]
    expect_error(admin, f"""INSERT INTO sports_stats.nfl_player_games({cols}) SELECT game_id,'00-9999999',away_team,home_team,
        {','.join(vals)},observed_at,archive_sha256,rights_label FROM sports_stats.nfl_games LIMIT 1""",
                 kinds=(psycopg.errors.CheckViolation,))
    for key, week in ((f"research/pickfinder-public-nfl-v1/season/{'c' * 64}.json", 9), (None, 8)):
        sha = "a" * 64
        key = key or f"research/pickfinder-public-nfl-v1/season/{sha}.json"
        expect_error(admin, f"""INSERT INTO sports_stats.nfl_games(game_id,season,week,season_type,away_team,home_team,start_at,
            completed_score_observed,player_rows,source,observed_at,archive_key,archive_sha256,rights_label)
            VALUES ('2025_09_NE_NYJ',2025,{week},'REG','NE','NYJ','2025-11-01T17:00:00Z',true,1,'nflverse-data via nflreadpy',
            '2026-11-25T13:51:43Z','{key}','{sha}','cc_by_4_0_nflverse_attributed')""", kinds=(psycopg.errors.CheckViolation,))

with psycopg.connect(dsn.replace("user=postgres password=ci", "user=ci_web password=ci")) as web:
    expect_error(web, "SELECT * FROM sports_stats.nfl_player_games", kinds=(psycopg.errors.InsufficientPrivilege,))

print(json.dumps({"status": "nfl_player_game_schema_guards_ok", "paidRequests": 0}))
