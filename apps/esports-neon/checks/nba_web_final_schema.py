"""Disposable PostgreSQL only. Never connects to Neon. Synthetic fixture rows; no source data."""
from pathlib import Path
import copy
import json
import os
import sys
import psycopg

base = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(base))
from ingest_nba_web_finals import write_batch  # noqa: E402

dsn = "host=127.0.0.1 port=" + os.environ.get("CI_STATS_PGPORT", "5432") + " dbname=ci_esports user=postgres password=ci"
DIR = "research/pickfinder-public-validation-v1/nba-final-history"


def player(pid, team, opp, detail=True, **o):
    p = {"playerId": pid, "team": team, "opponent": opp, "secondsPlayed": 2087, "points": 12, "rebounds": 5, "assists": 3,
         "threesMade": 2, "steals": 1, "blocks": 0, "turnovers": 2, "fgm": 4, "fga": 9, "twoPm": 2, "twoPa": 4,
         "threePa": 5, "ftm": 2, "fta": 2}
    if not detail:
        for k in ("fgm", "fga", "twoPm", "twoPa", "threePa", "ftm", "fta"):
            p[k] = None
    p.update(o)
    return p


def record(n, away="LAL", home="SAS"):
    gid = f"00225{str(n).zfill(5)}"
    sha = format(n, "x").rjust(64, "a")
    players = [player(1630000 + n * 10 + i, away, home, detail=i != 2) for i in range(3)]
    players += [player(1640000 + n * 10 + i, home, away) for i in range(2)]
    players[3]["points"] = 32; players[3]["twoPm"] = 12; players[3]["fgm"] = 14; players[3]["twoPa"] = 16
    players[3]["fga"] = 21
    return {"game_id": gid, "season": 2025, "away_team": away, "home_team": home, "start_at": "2026-03-25T01:30:00Z",
            "source": "nba.com official game box score", "source_response_sha256": "b" * 64,
            "schedule_route_sha256": "c" * 64, "schedule_independent_sha256": "d" * 64,
            "observed_at": "2026-12-04T01:30:25.606Z", "archive_key": f"{DIR}/{sha}.json", "archive_sha256": sha,
            "player_rows": 5,
            "teams": [{"team": away, "isHome": False, "won": False, "points": 36, "playerRows": 3},
                      {"team": home, "isHome": True, "won": True, "points": 44, "playerRows": 2}],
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
        write_batch(w, records, role_user="ci_nba_web_ingest")
    except kinds:
        w.rollback()
    else:
        raise AssertionError("batch accepted")
    assert w.execute("SELECT count(*) FROM sports_stats.nba_web_games").fetchone()[0] == 3
    w.rollback()


with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("001_esports.sql", "002_player_props.sql", "003_restricted_esports_archive.sql",
                "004_public_sport_summary.sql", "005_esports_valorant_stats.sql", "006_sports_nba_boxscores.sql",
                "007_sports_nfl_player_games.sql", "008_sportsbook_precapture_quotes.sql", "009_odds_api_dfs_quotes.sql",
                "010_sports_nhl_player_games.sql", "011_sports_nba_web_finals.sql"):
        with admin.transaction():
            admin.execute((base / "sql" / sql).read_text())
    admin.execute("CREATE ROLE ci_nba_web_ingest LOGIN PASSWORD 'ci' IN ROLE pn_sports_stats_writer")
    admin.execute("CREATE ROLE ci_web LOGIN PASSWORD 'ci' IN ROLE pn_website_read")
    for role in ("public", "pn_website_read", "pn_props_read", "pn_esports_stats_writer"):
        assert admin.execute("SELECT NOT has_schema_privilege(%s,'sports_stats','USAGE')", (role,)).fetchone()[0], role

ingest = dsn.replace("user=postgres password=ci", "user=ci_nba_web_ingest password=ci")
with psycopg.connect(ingest) as w:
    r = write_batch(w, [record(1), record(2)], role_user="ci_nba_web_ingest")
    assert r == {"inserted": 2, "identical_existing": 0}, r
    r = write_batch(w, [record(2), record(3)], role_user="ci_nba_web_ingest")  # idempotent replay plus one new game
    assert r == {"inserted": 1, "identical_existing": 1}, r
    counts = w.execute("""SELECT (SELECT count(*) FROM sports_stats.nba_web_games),
        (SELECT count(*) FROM sports_stats.nba_web_team_games),(SELECT count(*) FROM sports_stats.nba_web_player_games),
        (SELECT count(*) FROM sports_stats.nba_web_player_games WHERE fga IS NULL),
        (SELECT sum(threes_made) FROM sports_stats.nba_web_player_games),
        (SELECT sum(points) FROM sports_stats.nba_web_team_games WHERE won)""").fetchone()
    assert counts == (3, 6, 15, 3, 30, 132), counts
    # A divergent copy of an existing game (later stat correction) aborts the whole batch, including the new game.
    bad = copy.deepcopy(record(1)); bad["players"][0]["rebounds"] = 6
    expect_batch_error(w, [record(4), bad], ValueError)
    bad = copy.deepcopy(record(1)); bad["players"][0]["secondsPlayed"] = 2088
    expect_batch_error(w, [record(4), bad], ValueError)
    # A player whose team is not in the game is refused by the foreign key; the batch rolls back.
    stray = record(5); stray["players"][0]["team"] = "NYK"
    expect_batch_error(w, [stray], psycopg.Error)
    # Shooting splits must reconcile with points and be all-or-none.
    pts = record(6); pts["players"][0]["points"] = 13
    expect_batch_error(w, [pts], psycopg.errors.CheckViolation)
    part = record(7); part["players"][0]["fta"] = None
    expect_batch_error(w, [part], psycopg.errors.CheckViolation)
    made = record(8); made["players"][0]["threesMade"] = 6; made["players"][0]["threePa"] = 5
    expect_batch_error(w, [made], psycopg.errors.CheckViolation)
    # Two winners in one game are refused.
    two = record(9); two["teams"][0]["won"] = True
    expect_batch_error(w, [two], psycopg.errors.UniqueViolation)
    # Observed less than 72 hours after the start is refused.
    early = record(10); early["observed_at"] = "2026-03-26T01:30:00Z"
    expect_batch_error(w, [early], psycopg.errors.CheckViolation)
    for sql in ("UPDATE sports_stats.nba_web_player_games SET points=0", "DELETE FROM sports_stats.nba_web_games",
                "TRUNCATE sports_stats.nba_web_team_games CASCADE", "UPDATE sports_stats.nhl_games SET player_rows=1",
                "INSERT INTO esports_stats.source_teams(source) VALUES ('vlr')"):
        expect_error(w, sql, kinds=(psycopg.errors.InsufficientPrivilege,))

with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("UPDATE sports_stats.nba_web_player_games SET points=0", "DELETE FROM sports_stats.nba_web_team_games",
                "TRUNCATE sports_stats.nba_web_player_games", "DELETE FROM sports_stats.nba_web_games"):
        expect_error(admin, sql, kinds=(psycopg.errors.RaiseException,))
    # Shape guards: archive key must name the same digest; game ID must be a regular-season ID of the same season.
    for gid, season, key in (("0022500999", 2025, f"{DIR}/{'c' * 64}.json"), ("0042500111", 2025, None),
                             ("0022500999", 2024, None)):
        sha = "a" * 64
        key = key or f"{DIR}/{sha}.json"
        expect_error(admin, f"""INSERT INTO sports_stats.nba_web_games(game_id,season,away_team,home_team,start_at,
            final_observed,player_rows,source,source_response_sha256,schedule_route_sha256,schedule_independent_sha256,
            observed_at,archive_key,archive_sha256,rights_label)
            VALUES ('{gid}',{season},'NYK','BOS','2026-03-01T00:00:00Z',true,1,'nba.com official game box score',
            '{'b' * 64}','{'c' * 64}','{'d' * 64}','2026-12-04T01:30:25Z','{key}','{sha}','restricted_archive_research')""",
                     kinds=(psycopg.errors.CheckViolation,))

with psycopg.connect(dsn.replace("user=postgres password=ci", "user=ci_web password=ci")) as web:
    expect_error(web, "SELECT * FROM sports_stats.nba_web_player_games", kinds=(psycopg.errors.InsufficientPrivilege,))

print(json.dumps({"status": "nba_web_final_schema_guards_ok", "paidRequests": 0}))
