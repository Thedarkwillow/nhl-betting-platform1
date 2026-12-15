"""Disposable PostgreSQL only. Never connects to Neon. Synthetic fixture rows; no source data."""
from decimal import Decimal
from pathlib import Path
import copy
import json
import os
import sys
import psycopg

base = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(base))
from ingest_sportsbook_precapture import write_batch  # noqa: E402

dsn = "host=127.0.0.1 port=" + os.environ.get("CI_STATS_PGPORT", "5432") + " dbname=ci_esports user=postgres password=ci"
PREFIX = "morning/sportsbook-precapture-v1"


def record(n, sport="NBA", slot="06"):
    eid = "evt" + str(n).zfill(8)
    sha = format(n, "x").rjust(64, "b")
    quotes = [{"bookmaker": b, "market": "player_points", "player_name": "Fixture Player " + str(i), "line": Decimal("24.5"),
               "over_price": Decimal("1.87"), "under_price": Decimal("1.952"), "source_updated_at": "2026-12-15T13:30:00Z"}
              for i, b in enumerate(["draftkings", "fanduel", "betmgm"])]
    return {"archive_key": f"{PREFIX}/2026-12-15/{slot}/{sport}-{eid}.json", "archive_sha256": sha,
            "manifest_key": f"{PREFIX}/2026-12-15/{slot}/manifest.json", "manifest_sha256": "c" * 64,
            "capture_date": "2026-12-15", "capture_slot": slot, "sport": sport,
            "sport_key": {"NBA": "basketball_nba", "NHL": "icehockey_nhl", "NFL": "americanfootball_nfl"}[sport],
            "event_id": eid, "home_team": "Home Club", "away_team": "Away Club", "commence_time": "2026-12-16T00:00:00Z",
            "observed_at": "2026-12-15T13:36:00Z", "requested_markets": ["player_points"], "quote_rows": len(quotes),
            "provider": "The Odds API", "quotes": quotes}


def expect_error(conn, sql, kinds=(psycopg.Error,)):
    try:
        conn.execute(sql)
    except kinds:
        conn.rollback()
    else:
        raise AssertionError("expected failure: " + sql)


def expect_batch_error(w, records, kinds):
    try:
        write_batch(w, records, role_user="ci_quotes_ingest")
    except kinds:
        w.rollback()
    else:
        raise AssertionError("batch accepted")
    assert w.execute("SELECT count(*) FROM sportsbook_quotes.precapture_events").fetchone()[0] == 3
    w.rollback()


with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("001_esports.sql", "002_player_props.sql", "003_restricted_esports_archive.sql",
                "004_public_sport_summary.sql", "005_esports_valorant_stats.sql", "006_sports_nba_boxscores.sql",
                "007_sports_nfl_player_games.sql", "008_sportsbook_precapture_quotes.sql"):
        with admin.transaction():
            admin.execute((base / "sql" / sql).read_text())
    admin.execute("CREATE ROLE ci_quotes_ingest LOGIN PASSWORD 'ci' IN ROLE pn_sportsbook_quotes_writer")
    admin.execute("CREATE ROLE ci_web LOGIN PASSWORD 'ci' IN ROLE pn_website_read")
    for role in ("public", "pn_website_read", "pn_props_read", "pn_esports_stats_writer", "pn_sports_stats_writer"):
        assert admin.execute("SELECT NOT has_schema_privilege(%s,'sportsbook_quotes','USAGE')", (role,)).fetchone()[0], role

ingest = dsn.replace("user=postgres password=ci", "user=ci_quotes_ingest password=ci")
with psycopg.connect(ingest) as w:
    r = write_batch(w, [record(1), record(2, "NHL")], role_user="ci_quotes_ingest")
    assert r == {"inserted": 2, "identical_existing": 0}, r
    r = write_batch(w, [record(2, "NHL"), record(3, "NFL", "09")], role_user="ci_quotes_ingest")  # replay plus one new
    assert r == {"inserted": 1, "identical_existing": 1}, r
    counts = w.execute("""SELECT (SELECT count(*) FROM sportsbook_quotes.precapture_events),
        (SELECT count(*) FROM sportsbook_quotes.player_prop_quotes),
        (SELECT sum(under_price) FROM sportsbook_quotes.player_prop_quotes)""").fetchone()
    assert counts == (3, 9, Decimal("17.568")), counts
    # A divergent copy of an existing document (different price) aborts the whole batch, including the new document.
    bad = copy.deepcopy(record(1)); bad["quotes"][0]["over_price"] = Decimal("1.88")
    expect_batch_error(w, [record(4), bad], ValueError)
    # A quote observed more than 6 hours after the provider update is refused; the batch rolls back.
    stale = record(5); stale["quotes"][0]["source_updated_at"] = "2026-12-15T07:00:00Z"
    expect_batch_error(w, [stale], psycopg.errors.CheckViolation)
    # Observed at or after the event start is refused.
    late = record(6); late["observed_at"] = "2026-12-16T00:00:00Z"
    for q in late["quotes"]:
        q["source_updated_at"] = "2026-12-15T23:00:00Z"
    expect_batch_error(w, [late], psycopg.errors.CheckViolation)
    # Archive key must name the same date, slot, sport and event.
    wrong = record(7); wrong["archive_key"] = wrong["archive_key"].replace("/06/", "/09/")
    expect_batch_error(w, [wrong], psycopg.errors.CheckViolation)
    # An unknown book is refused.
    book = record(8); book["quotes"][0]["bookmaker"] = "offshore"
    expect_batch_error(w, [book], psycopg.errors.CheckViolation)
    for sql in ("UPDATE sportsbook_quotes.player_prop_quotes SET line=0", "DELETE FROM sportsbook_quotes.precapture_events",
                "TRUNCATE sportsbook_quotes.player_prop_quotes",
                "INSERT INTO sports_stats.nba_games(game_id) VALUES ('0022600001')",
                "INSERT INTO esports_stats.source_teams(source) VALUES ('vlr')"):
        expect_error(w, sql, kinds=(psycopg.errors.InsufficientPrivilege,))

with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("UPDATE sportsbook_quotes.player_prop_quotes SET line=0", "DELETE FROM sportsbook_quotes.precapture_events",
                "TRUNCATE sportsbook_quotes.player_prop_quotes"):
        expect_error(admin, sql, kinds=(psycopg.errors.RaiseException,))
    # A quote cannot point at another document's event or observation clock.
    expect_error(admin, f"""INSERT INTO sportsbook_quotes.player_prop_quotes(archive_key,sport,event_id,bookmaker,market,player_name,
        line,over_price,under_price,source_updated_at,observed_at,archive_sha256,rights_label)
        SELECT archive_key,sport,'evt99999999','fanduel','player_points','X',1.5,1.9,1.9,observed_at,observed_at,archive_sha256,rights_label
        FROM sportsbook_quotes.precapture_events LIMIT 1""", kinds=(psycopg.errors.ForeignKeyViolation,))
    # Prices are decimal odds above 1; sport and sport key must agree.
    expect_error(admin, """INSERT INTO sportsbook_quotes.player_prop_quotes(archive_key,sport,event_id,bookmaker,market,player_name,
        line,over_price,under_price,source_updated_at,observed_at,archive_sha256,rights_label)
        SELECT archive_key,sport,event_id,'espnbet','player_points','Y',1.5,-110,1.9,observed_at,observed_at,archive_sha256,rights_label
        FROM sportsbook_quotes.precapture_events LIMIT 1""", kinds=(psycopg.errors.CheckViolation,))
    expect_error(admin, f"""INSERT INTO sportsbook_quotes.precapture_events(archive_key,archive_sha256,manifest_key,manifest_sha256,
        capture_date,capture_slot,sport,sport_key,event_id,home_team,away_team,commence_time,observed_at,requested_markets,
        quote_rows,provider,rights_label) VALUES ('{PREFIX}/2026-12-15/06/NBA-evt77777777.json','{'d' * 64}',
        '{PREFIX}/2026-12-15/06/manifest.json','{'c' * 64}','2026-12-15','06','NBA','icehockey_nhl','evt77777777','A Club','B Club',
        '2026-12-16T00:00:00Z','2026-12-15T13:36:00Z',ARRAY['player_points'],1,'The Odds API','restricted_archive_research')""",
                 kinds=(psycopg.errors.CheckViolation,))

with psycopg.connect(dsn.replace("user=postgres password=ci", "user=ci_web password=ci")) as web:
    expect_error(web, "SELECT * FROM sportsbook_quotes.player_prop_quotes", kinds=(psycopg.errors.InsufficientPrivilege,))

print(json.dumps({"status": "sportsbook_precapture_schema_guards_ok", "paidRequests": 0}))
