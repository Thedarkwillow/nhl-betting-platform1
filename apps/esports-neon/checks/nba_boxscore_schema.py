"""Disposable PostgreSQL only. Never connects to Neon. Synthetic fixture rows; no source data."""
from pathlib import Path
import copy
import json
import os
import sys
import psycopg

base = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(base))
from ingest_nba_boxscores import write_batch  # noqa: E402

dsn = "host=127.0.0.1 port=" + os.environ.get("CI_STATS_PGPORT", "5432") + " dbname=ci_esports user=postgres password=ci"


def record(n, away=1610612737, home=1610612738):
    gid = "00226" + str(n).zfill(5)
    players = []
    for i, team in enumerate([away] * 3 + [home] * 3):
        players.append({"personId": 1000 + n * 10 + i, "teamId": team, "played": i != 2, "starter": i in (0, 3),
                        "position": "G" if i in (0, 3) else None, "secondsPlayed": None if i == 2 else 1500.5,
                        "fga": 10, "fgm": 4, "fta": 2, "ftm": 2, "tpa": 3, "tov": 1, "pts": 11, "reb": 5, "ast": 2})
    teams = [{"teamId": t, "isHome": h, "fga": 30, "fta": 6, "tov": None if h else 3, "pts": 33, "reconciledFga": True,
              "reconciledFta": True, "reconciledPts": True, "reconciledTov": None if h else True}
             for t, h in ((away, False), (home, True))]
    return {"game_id": gid, "archive_key": f"morning/nba-official-boxscore/v1/{gid}.json",
            "archive_sha256": format(n, "x").rjust(64, "a"), "source": "cdn.nba.com liveData boxscore",
            "source_digest": "b" * 64, "observed_at": "2026-12-14T09:41:00Z", "game_time_utc": "2026-12-14T00:30:00Z",
            "away_team_id": away, "home_team_id": home, "player_rows": len(players), "teams": teams, "players": players}


def expect_error(conn, sql, kinds=(psycopg.Error,)):
    try:
        conn.execute(sql)
    except kinds:
        conn.rollback()
    else:
        raise AssertionError("expected failure: " + sql)


with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("001_esports.sql", "002_player_props.sql", "003_restricted_esports_archive.sql",
                "004_public_sport_summary.sql", "005_esports_valorant_stats.sql", "006_sports_nba_boxscores.sql"):
        with admin.transaction():
            admin.execute((base / "sql" / sql).read_text())
    admin.execute("CREATE ROLE ci_nba_ingest LOGIN PASSWORD 'ci' IN ROLE pn_sports_stats_writer")
    admin.execute("CREATE ROLE ci_web LOGIN PASSWORD 'ci' IN ROLE pn_website_read")
    for role in ("public", "pn_website_read", "pn_props_read", "pn_esports_stats_writer"):
        assert admin.execute("SELECT NOT has_schema_privilege(%s,'sports_stats','USAGE')", (role,)).fetchone()[0], role

ingest = dsn.replace("user=postgres password=ci", "user=ci_nba_ingest password=ci")
with psycopg.connect(ingest) as w:
    r = write_batch(w, [record(1), record(2)], role_user="ci_nba_ingest")
    assert r == {"inserted": 2, "identical_existing": 0}, r
    r = write_batch(w, [record(2), record(3)], role_user="ci_nba_ingest")  # idempotent replay plus one new game
    assert r == {"inserted": 1, "identical_existing": 1}, r
    counts = w.execute("""SELECT (SELECT count(*) FROM sports_stats.nba_games),(SELECT count(*) FROM sports_stats.nba_team_games),
        (SELECT count(*) FROM sports_stats.nba_player_games),
        (SELECT count(*) FROM sports_stats.nba_player_games WHERE seconds_played IS NULL),
        (SELECT count(*) FROM sports_stats.nba_player_games WHERE position_label IS NOT NULL AND NOT starter),
        (SELECT count(*) FROM sports_stats.nba_team_games WHERE is_home AND reconciled_tov IS NULL)""").fetchone()
    assert counts == (3, 6, 18, 3, 0, 3), counts
    # A divergent copy of an existing game aborts the whole batch, including the new game in it.
    bad = copy.deepcopy(record(1)); bad["archive_sha256"] = "c" * 64
    try:
        write_batch(w, [record(4), bad], role_user="ci_nba_ingest")
    except ValueError:
        pass
    else:
        raise AssertionError("divergent copy accepted")
    assert w.execute("SELECT count(*) FROM sports_stats.nba_games").fetchone()[0] == 3
    w.rollback()
    # A player whose team is not in the game is refused by the foreign key; the batch rolls back.
    stray = record(5); stray["players"][0]["teamId"] = 99
    try:
        write_batch(w, [stray], role_user="ci_nba_ingest")
    except psycopg.Error:
        w.rollback()
    else:
        raise AssertionError("stray team accepted")
    assert w.execute("SELECT count(*) FROM sports_stats.nba_games").fetchone()[0] == 3
    w.rollback()
    for sql in ("UPDATE sports_stats.nba_player_games SET pts=0", "DELETE FROM sports_stats.nba_games",
                "TRUNCATE sports_stats.nba_team_games CASCADE",
                "INSERT INTO esports_stats.source_teams(source) VALUES ('vlr')"):
        expect_error(w, sql, kinds=(psycopg.errors.InsufficientPrivilege,))

with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("UPDATE sports_stats.nba_player_games SET pts=0", "DELETE FROM sports_stats.nba_team_games",
                "TRUNCATE sports_stats.nba_player_games"):
        expect_error(admin, sql, kinds=(psycopg.errors.RaiseException,))
    # Shape guards: made cannot exceed attempts; archive key must name the same game.
    expect_error(admin, """INSERT INTO sports_stats.nba_player_games(game_id,team_id,person_id,played,starter,fga,fgm,
        observed_at,archive_sha256,rights_label) SELECT game_id,away_team_id,9,true,false,1,2,observed_at,archive_sha256,rights_label
        FROM sports_stats.nba_games LIMIT 1""", kinds=(psycopg.errors.CheckViolation,))
    expect_error(admin, """INSERT INTO sports_stats.nba_games(game_id,away_team_id,home_team_id,final_observed,player_rows,source,
        source_digest,observed_at,archive_key,archive_sha256,rights_label) VALUES ('0022600009',1,2,true,1,
        'cdn.nba.com liveData boxscore','""" + "b" * 64 + """','2026-12-14T09:00:00Z',
        'morning/nba-official-boxscore/v1/0022600008.json','""" + "a" * 64 + """','restricted_archive_research')""",
                 kinds=(psycopg.errors.CheckViolation,))

with psycopg.connect(dsn.replace("user=postgres password=ci", "user=ci_web password=ci")) as web:
    expect_error(web, "SELECT * FROM sports_stats.nba_player_games", kinds=(psycopg.errors.InsufficientPrivilege,))

print(json.dumps({"status": "nba_boxscore_schema_guards_ok", "paidRequests": 0}))
