"""Disposable PostgreSQL only. Never connects to Neon. Synthetic fixture rows; no source data."""
from pathlib import Path
import copy
import json
import os
import sys
import psycopg

base = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(base))
from ingest_nhl_player_games import write_batch  # noqa: E402

dsn = "host=127.0.0.1 port=" + os.environ.get("CI_STATS_PGPORT", "5432") + " dbname=ci_esports user=postgres password=ci"
DIR = "research/pickfinder-public-identity-v1/nhl-final-stat-facts"


def record(n, away="EDM", home="UTA"):
    gid = f"202502{str(n).zfill(4)}"
    sha = format(n, "x").rjust(64, "a")
    skaters, goalies = [], []
    for i, (team, opp) in enumerate([(away, home)] * 3 + [(home, away)] * 2):
        skaters.append({"playerId": str(8470000 + n * 100 + i), "team": team, "opponent": opp,
                        "position": None if i == 2 else "C", "toiSeconds": 1124, "goals": 1, "assists": 1,
                        "points": 2, "shotsOnGoal": 0 if i == 1 else 3, "hits": 2, "blockedShots": 1})
    for i, (team, opp) in enumerate([(away, home), (home, away)]):
        goalies.append({"playerId": str(8480000 + n * 100 + i), "team": team, "opponent": opp, "toiSeconds": 3600,
                        "saves": 28, "goalsAgainst": 2})
    return {"game_id": gid, "season": 2025, "away_team": away, "home_team": home, "start_at": "2026-03-25T01:30:00Z",
            "source": "api-web.nhle.com gamecenter boxscore", "source_response_sha256": "b" * 64,
            "observed_at": "2026-12-04T01:30:25.606Z", "archive_key": f"{DIR}/{sha}.json", "archive_sha256": sha,
            "player_rows": 7,
            "teams": [{"team": away, "isHome": False, "skaterRows": 3, "goalieRows": 1},
                      {"team": home, "isHome": True, "skaterRows": 2, "goalieRows": 1}],
            "skaters": skaters, "goalies": goalies}


def expect_error(conn, sql, kinds=(psycopg.Error,)):
    try:
        conn.execute(sql)
    except kinds:
        conn.rollback()
    else:
        raise AssertionError("expected failure: " + sql)


def expect_batch_error(w, records, kinds):
    try:
        write_batch(w, records, role_user="ci_nhl_ingest")
    except kinds:
        w.rollback()
    else:
        raise AssertionError("batch accepted")
    assert w.execute("SELECT count(*) FROM sports_stats.nhl_games").fetchone()[0] == 3
    w.rollback()


with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("001_esports.sql", "002_player_props.sql", "003_restricted_esports_archive.sql",
                "004_public_sport_summary.sql", "005_esports_valorant_stats.sql", "006_sports_nba_boxscores.sql",
                "007_sports_nfl_player_games.sql", "008_sportsbook_precapture_quotes.sql", "009_odds_api_dfs_quotes.sql",
                "010_sports_nhl_player_games.sql"):
        with admin.transaction():
            admin.execute((base / "sql" / sql).read_text())
    admin.execute("CREATE ROLE ci_nhl_ingest LOGIN PASSWORD 'ci' IN ROLE pn_sports_stats_writer")
    admin.execute("CREATE ROLE ci_web LOGIN PASSWORD 'ci' IN ROLE pn_website_read")
    for role in ("public", "pn_website_read", "pn_props_read", "pn_esports_stats_writer"):
        assert admin.execute("SELECT NOT has_schema_privilege(%s,'sports_stats','USAGE')", (role,)).fetchone()[0], role

ingest = dsn.replace("user=postgres password=ci", "user=ci_nhl_ingest password=ci")
with psycopg.connect(ingest) as w:
    r = write_batch(w, [record(1), record(2)], role_user="ci_nhl_ingest")
    assert r == {"inserted": 2, "identical_existing": 0}, r
    r = write_batch(w, [record(2), record(3)], role_user="ci_nhl_ingest")  # idempotent replay plus one new game
    assert r == {"inserted": 1, "identical_existing": 1}, r
    counts = w.execute("""SELECT (SELECT count(*) FROM sports_stats.nhl_games),(SELECT count(*) FROM sports_stats.nhl_team_games),
        (SELECT count(*) FROM sports_stats.nhl_skater_games),(SELECT count(*) FROM sports_stats.nhl_goalie_games),
        (SELECT count(*) FROM sports_stats.nhl_skater_games WHERE listed_position IS NULL),
        (SELECT count(*) FROM sports_stats.nhl_skater_games WHERE goals>shots_on_goal),
        (SELECT sum(saves) FROM sports_stats.nhl_goalie_games)""").fetchone()
    assert counts == (3, 6, 15, 6, 3, 3, 168), counts
    # A divergent copy of an existing game (later stat correction) aborts the whole batch, including the new game.
    bad = copy.deepcopy(record(1)); bad["skaters"][0]["assists"] = 2; bad["skaters"][0]["points"] = 3
    expect_batch_error(w, [record(4), bad], ValueError)
    bad = copy.deepcopy(record(1)); bad["goalies"][0]["saves"] = 29
    expect_batch_error(w, [record(4), bad], ValueError)
    # A player whose team is not in the game is refused by the foreign key; the batch rolls back.
    stray = record(5); stray["skaters"][0]["team"] = "NYR"
    expect_batch_error(w, [stray], psycopg.Error)
    # Points must equal goals plus assists.
    pts = record(6); pts["skaters"][0]["points"] = 3
    expect_batch_error(w, [pts], psycopg.errors.CheckViolation)
    # Observed less than 72 hours after the start is refused.
    early = record(7); early["observed_at"] = "2026-03-26T01:30:00Z"
    expect_batch_error(w, [early], psycopg.errors.CheckViolation)
    for sql in ("UPDATE sports_stats.nhl_skater_games SET goals=0", "DELETE FROM sports_stats.nhl_games",
                "TRUNCATE sports_stats.nhl_goalie_games CASCADE", "UPDATE sports_stats.nfl_games SET player_rows=1",
                "INSERT INTO esports_stats.source_teams(source) VALUES ('vlr')"):
        expect_error(w, sql, kinds=(psycopg.errors.InsufficientPrivilege,))

with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("UPDATE sports_stats.nhl_skater_games SET goals=0", "DELETE FROM sports_stats.nhl_team_games",
                "TRUNCATE sports_stats.nhl_goalie_games", "DELETE FROM sports_stats.nhl_games"):
        expect_error(admin, sql, kinds=(psycopg.errors.RaiseException,))
    # Shape guards: archive key must name the same digest; game ID must be a regular-season ID of the same season.
    for gid, season, key in (("2025020999", 2025, f"{DIR}/{'c' * 64}.json"), ("2025030111", 2025, None),
                             ("2025020999", 2024, None)):
        sha = "a" * 64
        key = key or f"{DIR}/{sha}.json"
        expect_error(admin, f"""INSERT INTO sports_stats.nhl_games(game_id,season,game_type,away_team,home_team,start_at,
            final_observed,player_rows,source,source_response_sha256,observed_at,archive_key,archive_sha256,rights_label)
            VALUES ('{gid}',{season},'REG','NYR','BOS','2026-03-01T00:00:00Z',true,1,'api-web.nhle.com gamecenter boxscore',
            '{'b' * 64}','2026-12-04T01:30:25Z','{key}','{sha}','restricted_archive_research')""",
                     kinds=(psycopg.errors.CheckViolation,))
    expect_error(admin, """INSERT INTO sports_stats.nhl_skater_games(game_id,player_id,team,opponent,listed_position,toi_seconds,
        goals,assists,points,shots_on_goal,hits,blocked_shots,observed_at,archive_sha256,rights_label)
        SELECT game_id,'8499999',away_team,home_team,'G',60,0,0,0,0,0,0,observed_at,archive_sha256,rights_label
        FROM sports_stats.nhl_games LIMIT 1""", kinds=(psycopg.errors.CheckViolation,))

with psycopg.connect(dsn.replace("user=postgres password=ci", "user=ci_web password=ci")) as web:
    expect_error(web, "SELECT * FROM sports_stats.nhl_skater_games", kinds=(psycopg.errors.InsufficientPrivilege,))

print(json.dumps({"status": "nhl_player_game_schema_guards_ok", "paidRequests": 0}))
