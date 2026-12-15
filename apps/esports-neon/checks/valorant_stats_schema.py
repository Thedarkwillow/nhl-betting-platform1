"""Disposable PostgreSQL only. Never connects to Neon. Synthetic fixture rows; no source data."""
from pathlib import Path
import json
import os
import psycopg
from psycopg.types.json import Jsonb

base = Path(__file__).resolve().parents[1]
dsn = "host=127.0.0.1 port=" + os.environ.get("CI_STATS_PGPORT", "5432") + " dbname=ci_esports user=postgres password=ci"


def doc(match_id, team1, team2, maps, base_player, acs=1.0):
    players = []
    for gn in range(1, maps + 1):
        for i in range(10):
            players.append({"archiveGameNum": gn, "sourcePlayerId": base_player + i, "playerTag": f"p{base_player + i}",
                            "sourceTeamId": team1 if i < 5 else team2, "agent": "jett", "kills": 10 + i,
                            "deaths": 9, "assists": 3, "acs": None if i == 0 else acs * 200})
    return {"kind": "restricted_normalized_vlr_match_v1", "sourceMatchId": match_id, "sourceEventId": 7,
            "team1Id": team1, "team2Id": team2, "finalObserved": True,
            "maps": [{"archiveGameNum": gn, "sourceMapId": match_id * 10 + gn, "map": "Ascent", "team1Id": team1,
                      "team2Id": team2, "team1Score": 13, "team2Score": 7 + gn} for gn in range(1, maps + 1)],
            "players": players}


def archive(cur, match_id, d):
    sha = format(match_id, "x").rjust(64, "a")
    cur.execute("""INSERT INTO esports_archive.valorant_match_documents(source_match_id,archive_key,archive_sha256,index_key,
        index_sha256,response_sha256,scheduled_at,observed_at,match_clock,map_count,player_map_count,document)
        VALUES (%s,%s,%s,'morning/esports-vlr-valorant-v1/index/1.json',%s,%s,'2026-12-11T20:00:00Z','2026-12-11T23:00:00Z',
        'utc_from_eastern',%s,%s,%s)""",
                (match_id, f"morning/esports-vlr-valorant-v1/matches/2026-12-11/{match_id}-{sha[:16]}.json", sha,
                 "b" * 64, "c" * 64, len(d["maps"]), len(d["players"]), Jsonb(d)))


def expect_error(conn, sql, params=(), kinds=(psycopg.Error,)):
    try:
        conn.execute(sql, params)
    except kinds:
        conn.rollback()
    else:
        raise AssertionError("expected failure: " + sql)


with psycopg.connect(dsn, autocommit=True) as admin:
    for sql in ("001_esports.sql", "002_player_props.sql", "003_restricted_esports_archive.sql",
                "004_public_sport_summary.sql", "005_esports_valorant_stats.sql"):
        with admin.transaction():
            admin.execute((base / "sql" / sql).read_text())
    admin.execute("CREATE ROLE ci_stats_ingest LOGIN PASSWORD 'ci' IN ROLE pn_esports_stats_writer")
    admin.execute("CREATE ROLE ci_web LOGIN PASSWORD 'ci' IN ROLE pn_website_read")
    for role in ("pn_website_read", "pn_props_read"):
        assert admin.execute("SELECT NOT has_schema_privilege(%s,'esports_stats','USAGE')", (role,)).fetchone()[0]
    assert admin.execute("""SELECT NOT has_schema_privilege('public','esports_stats','USAGE')""").fetchone()[0]
    with admin.cursor() as cur:
        archive(cur, 101, doc(101, 1, 2, 1, 1000))
        archive(cur, 102, doc(102, 2, 3, 2, 1005))  # shares team 2 and players 1005-1009 with match 101

with psycopg.connect(dsn.replace("user=postgres", "user=ci_stats_ingest")) as w:
    for bad in (0, 101, None):
        expect_error(w, "SELECT esports_stats.load_valorant_from_archive(%s)", (bad,))
    r = w.execute("SELECT esports_stats.load_valorant_from_archive(1)").fetchone()[0]; w.commit()
    assert r == {"documents": 1, "maps": 1, "player_maps": 10, "new_teams": 2, "new_players": 10, "remaining": 1}, r
    r = w.execute("SELECT esports_stats.load_valorant_from_archive(100)").fetchone()[0]; w.commit()
    assert r == {"documents": 1, "maps": 2, "player_maps": 20, "new_teams": 1, "new_players": 5, "remaining": 0}, r
    r = w.execute("SELECT esports_stats.load_valorant_from_archive(100)").fetchone()[0]; w.commit()
    assert r["documents"] == 0 and r["remaining"] == 0, r
    counts = w.execute("""SELECT (SELECT count(*) FROM esports_stats.matches),(SELECT count(*) FROM esports_stats.match_maps),
        (SELECT count(*) FROM esports_stats.player_map_stats),(SELECT count(*) FROM esports_stats.source_teams),
        (SELECT count(*) FROM esports_stats.source_players),
        (SELECT count(*) FROM esports_stats.player_map_stats WHERE average_combat_score IS NULL),
        (SELECT count(*) FROM esports_stats.player_map_stats WHERE archive_sha256 IS NULL OR rights_label IS NULL)""").fetchone()
    assert counts == (2, 3, 30, 3, 15, 3, 0), counts
    for sql in ("UPDATE esports_stats.player_map_stats SET kills=0", "DELETE FROM esports_stats.matches",
                "TRUNCATE esports_stats.source_players CASCADE",
                "INSERT INTO esports_archive.valorant_match_documents(source_match_id) VALUES (999)"):
        expect_error(w, sql, kinds=(psycopg.errors.InsufficientPrivilege,))

with psycopg.connect(dsn, autocommit=True) as admin:
    # Owner mutations are refused by the insert-only triggers.
    for sql in ("UPDATE esports_stats.player_map_stats SET kills=0", "DELETE FROM esports_stats.source_teams",
                "TRUNCATE esports_stats.player_map_stats"):
        expect_error(admin, sql, kinds=(psycopg.errors.RaiseException,))
    # A document with a player on a foreign team aborts the whole batch.
    bad = doc(103, 4, 5, 1, 2000)
    bad["players"][0]["sourceTeamId"] = 99
    with admin.cursor() as cur:
        archive(cur, 103, bad)
        archive(cur, 104, doc(104, 4, 5, 1, 2100))

with psycopg.connect(dsn.replace("user=postgres", "user=ci_stats_ingest")) as w:
    expect_error(w, "SELECT esports_stats.load_valorant_from_archive(100)", kinds=(psycopg.errors.RaiseException,))
    assert w.execute("SELECT count(*) FROM esports_stats.matches").fetchone()[0] == 2

with psycopg.connect(dsn.replace("user=postgres", "user=ci_web")) as web:
    expect_error(web, "SELECT * FROM esports_stats.player_map_stats", kinds=(psycopg.errors.InsufficientPrivilege,))

print(json.dumps({"status": "valorant_stats_schema_guards_ok", "paidRequests": 0}))
