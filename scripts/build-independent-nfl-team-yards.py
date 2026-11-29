"""Retain reconciled team-game yardage for independent opponent-rank features."""
import csv
import io
import json
import runpy
import sys
from collections import Counter
from pathlib import Path

base = runpy.run_path(str(Path(__file__).with_name("build-independent-nfl-positions.py")))
team = runpy.run_path(str(Path(__file__).with_name("public-nfl-native-history.py")))["team"]
source = "f02248f5ffff32faa10ddcab077083c22a5d910693954a20df50c5e02dc2c2f4"
fields = ("passing_yards", "rushing_yards", "receiving_yards")


def build(raw, doc):
    games = [g for g in doc["games"] if g["completedScoreObserved"] is True]
    scopes = {(g["week"], t): (g, opp) for g in games for t, opp in [(g["home"], g["away"]), (g["away"], g["home"])]}
    if len(scopes) != 2 * len(games):
        raise ValueError("Ambiguous native team-week schedule.")
    rows = [r for r in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))) if r["season"] == "2026" and r["season_type"] == "REG"]
    counts = Counter((int(r["week"]), team(r["team"])) for r in rows)
    native = {}
    for p in doc["playerRows"]:
        native.setdefault((p["gameId"], p["team"]), []).append(p)
    retained = []
    for r in rows:
        t = team(r["team"])
        k = (int(r["week"]), t)
        if counts[k] != 1 or k not in scopes:
            continue
        g, opp = scopes[k]
        if team(r["opponent_team"]) != opp or r.get("game_id") and r["game_id"] != g["gameId"]:
            continue
        a = native.get((g["gameId"], t), [])
        if not a or len({p["playerId"] for p in a}) != len(a) or any(p["opponent"] != opp or p["gameStartAt"] != g["startAt"] or p["week"] != k[0] for p in a):
            continue
        values = []
        for f in fields:
            eligible = r[f] and all(type(p["stats"].get(f)) is int for p in a)
            value = sum(p["stats"][f] for p in a) if eligible else None
            values.append(value if eligible and value == float(r[f]) else None)
        retained.append([g["gameId"], t, opp, *values])
    return {"sourceDigest": source, "nativeDigest": base["NATIVE"], "source": "nflverse contributors, stats_team_week_2026.csv, CC BY 4.0",
            "url": "https://github.com/nflverse/nflverse-data/releases/tag/stats_team",
            "columns": ["gameId", "offense", "defense", *fields], "rows": sorted(retained)}


if __name__ == "__main__":
    data = build(base["pinned"](sys.argv[1], source), json.loads(base["pinned"](sys.argv[2], base["NATIVE"])))
    if not data["rows"]:
        raise ValueError("No matched team games.")
    Path(sys.argv[3]).write_text(json.dumps(data, separators=(",", ":")) + "\n")
