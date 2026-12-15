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
from ingest_odds_dfs import load_batch, write_batch  # noqa: E402
import tempfile  # noqa: E402

dsn = "host=127.0.0.1 port=" + os.environ.get("CI_STATS_PGPORT", "5432") + " dbname=ci_esports user=postgres password=ci"


def record(n, sport="NBA", slot="06"):
    eid = format(n, "x").rjust(32, "e")
    sha = format(n, "x").rjust(64, "b")
    root = f"morning/2026-12-15/{slot}/odds-dfs-scheduled/{sport}/{eid}"
    quotes = [{"provider_book": b, "market": "player_points", "player_name": "Fixture Player " + str(i), "side": side,
               "line": Decimal("24.5"), "price": Decimal("1.87"), "multiplier": m,
               "source_updated_at": "2026-12-15T14:00:00Z"}
              for i, (b, side, m) in enumerate([("prizepicks", "Over", None), ("prizepicks", "Under", None),
                                                 ("underdog", "Over", Decimal("1.03"))])]
    return {"archive_key": root + ".json", "archive_sha256": sha, "receipt_key": root + "-receipt.json",
            "receipt_sha256": "c" * 64, "run_receipt_key": f"morning/2026-12-15/{slot}/odds-dfs-scheduled/run-receipt.json",
            "run_receipt_sha256": "d" * 64, "capture_date": "2026-12-15", "capture_slot": slot, "sport": sport,
            "sport_key": {"NBA": "basketball_nba", "NHL": "icehockey_nhl", "NFL": "americanfootball_nfl"}.get(sport, "esports_x"),
            "event_id": eid, "home_team": "Home Club", "away_team": "Away Club", "commence_time": "2026-12-16T00:00:00Z",
            "observed_at": "2026-12-15T14:06:00Z", "requested_markets": ["player_points"], "quote_rows": len(quotes),
            "prizepicks_rows": 2, "underdog_rows": 1, "provider": "The Odds API", "native_offer_verified": False,
            "quotes": quotes}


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
    assert w.execute("SELECT count(*) FROM sportsbook_quotes.odds_api_dfs_events").fetchone()[0] == 3
    w.rollback()


def batch_file(records):
    body = {"kind": "restricted_neon_odds_dfs_batch_v1", "date": "2026-12-15", "paidRequests": 0, "rejected": {},
            "eligible": len(records), "quoteRows": sum(x["quote_rows"] for x in records), "records": records}
    f = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
    json.dump(body, f, default=str)
    f.close()
    return f.name


assert len(load_batch(batch_file([record(1)]))) == 1
for change in ({"native_offer_verified": True}, {"prizepicks_rows": 3}):
    try:
        load_batch(batch_file([{**record(1), **change}]))
    except ValueError:
        pass
    else:
        raise AssertionError("loader accepted " + str(change))

with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("001_esports.sql", "002_player_props.sql", "003_restricted_esports_archive.sql",
                "004_public_sport_summary.sql", "005_esports_valorant_stats.sql", "006_sports_nba_boxscores.sql",
                "007_sports_nfl_player_games.sql", "008_sportsbook_precapture_quotes.sql", "009_odds_api_dfs_quotes.sql"):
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
    r = write_batch(w, [record(2, "NHL"), record(3, "CS2", "09")], role_user="ci_quotes_ingest")  # replay plus one new
    assert r == {"inserted": 1, "identical_existing": 1}, r
    counts = w.execute("""SELECT (SELECT count(*) FROM sportsbook_quotes.odds_api_dfs_events),
        (SELECT count(*) FROM sportsbook_quotes.odds_api_dfs_quotes),
        (SELECT sum(multiplier) FROM sportsbook_quotes.odds_api_dfs_quotes),
        (SELECT count(*) FROM sportsbook_quotes.odds_api_dfs_quotes WHERE multiplier IS NULL)""").fetchone()
    assert counts == (3, 9, Decimal("3.09"), 6), counts
    # A divergent copy of an existing document (different price or multiplier) aborts the whole batch.
    for change in (("price", Decimal("1.88")), ("multiplier", Decimal("1.5"))):
        bad = copy.deepcopy(record(1)); bad["quotes"][0][change[0]] = change[1]
        expect_batch_error(w, [record(4), bad], ValueError)
    # A quote updated more than 30 minutes before observation is refused; the batch rolls back.
    stale = record(5); stale["quotes"][0]["source_updated_at"] = "2026-12-15T13:00:00Z"
    expect_batch_error(w, [stale], psycopg.errors.CheckViolation)
    late = record(6); late["observed_at"] = "2026-12-16T00:00:00Z"
    for q in late["quotes"]:
        q["source_updated_at"] = "2026-12-15T23:50:00Z"
    expect_batch_error(w, [late], psycopg.errors.CheckViolation)
    wrong = record(7); wrong["archive_key"] = wrong["archive_key"].replace("/06/", "/09/")
    expect_batch_error(w, [wrong], psycopg.errors.CheckViolation)
    book = record(8); book["quotes"][0]["provider_book"] = "draftkings"; book["prizepicks_rows"] = 1; book["underdog_rows"] = 2
    expect_batch_error(w, [book], psycopg.errors.CheckViolation)
    side = record(9); side["quotes"][0]["side"] = "Higher"
    expect_batch_error(w, [side], psycopg.errors.CheckViolation)
    for sql in ("UPDATE sportsbook_quotes.odds_api_dfs_quotes SET line=0", "DELETE FROM sportsbook_quotes.odds_api_dfs_events",
                "TRUNCATE sportsbook_quotes.odds_api_dfs_quotes",
                "INSERT INTO sports_stats.nba_games(game_id) VALUES ('0022600001')"):
        expect_error(w, sql, kinds=(psycopg.errors.InsufficientPrivilege,))

with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("UPDATE sportsbook_quotes.odds_api_dfs_quotes SET line=0", "DELETE FROM sportsbook_quotes.odds_api_dfs_events",
                "TRUNCATE sportsbook_quotes.odds_api_dfs_quotes"):
        expect_error(admin, sql, kinds=(psycopg.errors.RaiseException,))
    expect_error(admin, """INSERT INTO sportsbook_quotes.odds_api_dfs_quotes(archive_key,sport,event_id,provider_book,market,
        player_name,side,line,price,multiplier,source_updated_at,observed_at,archive_sha256,rights_label)
        SELECT archive_key,sport,'ffffffffffffffffffffffffffffffff','underdog','player_points','X','Over',1.5,1.9,NULL,observed_at,
        observed_at,archive_sha256,rights_label FROM sportsbook_quotes.odds_api_dfs_events LIMIT 1""",
                 kinds=(psycopg.errors.ForeignKeyViolation,))
    expect_error(admin, """UPDATE sportsbook_quotes.odds_api_dfs_events SET native_offer_verified=true""",
                 kinds=(psycopg.errors.RaiseException, psycopg.errors.CheckViolation))
    # NBA must carry the NBA sport key; native-offer verification can never be asserted.
    expect_error(admin, """INSERT INTO sportsbook_quotes.odds_api_dfs_events SELECT archive_key||'x',repeat('a',64),receipt_key||'x',
        receipt_sha256,run_receipt_key,run_receipt_sha256,capture_date,capture_slot,sport,'icehockey_nhl',event_id,home_team,away_team,
        commence_time,observed_at,requested_markets,quote_rows,prizepicks_rows,underdog_rows,provider,false,rights_label,now()
        FROM sportsbook_quotes.odds_api_dfs_events WHERE sport='NBA'""", kinds=(psycopg.errors.CheckViolation,))

with psycopg.connect(dsn.replace("user=postgres password=ci", "user=ci_web password=ci")) as web:
    expect_error(web, "SELECT * FROM sportsbook_quotes.odds_api_dfs_quotes", kinds=(psycopg.errors.InsufficientPrivilege,))

print(json.dumps({"status": "odds_dfs_schema_guards_ok", "paidRequests": 0}))
