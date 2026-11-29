"""Join the public nflverse weekly position to the exact archived opportunity."""
import collections
import csv
import hashlib
import io
import json
import sys
import runpy
from pathlib import Path

NATIVE = "0026b5503334d22d9e314bd047b02fbc127f57cdb1721c247cc65d592070e626"
SOURCE = "9d5937483303e925c5ad092d33bca7ebb7f0d8ec7844a57fe913f7f7db50ff01"
FIELDS = ("attempts", "carries", "targets", "receptions", "passing_yards", "receiving_yards", "rushing_yards")


def pinned(path, digest):
    data = Path(path).read_bytes()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError("Source revision changed. Review the upstream digest before reuse.")
    return data


def build(raw, doc):
    team = runpy.run_path(str(Path(__file__).with_name('public-nfl-native-history.py')))['team']
    index = collections.defaultdict(list)
    for row in csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))):
        if row["season"] == "2026" and row["season_type"] == "REG":
            index[(int(row["week"]), row["player_id"])].append(row)
    games = {g["gameId"]: g for g in doc["games"] if g["completedScoreObserved"] is True}
    groups = collections.defaultdict(set)
    missing = collections.Counter()
    unique = collections.Counter((p["week"], p["playerId"]) for p in doc["playerRows"])
    for p in doc["playerRows"]:
        s = p["stats"]
        if not any((s.get(k) or 0) > 0 for k in ("targets", "attempts", "carries")):
            continue
        k = (p["week"], p["playerId"])
        g = games.get(p["gameId"])
        if unique[k] != 1 or len(index[k]) != 1 or not g:
            missing["ambiguous_or_missing"] += 1
            continue
        row = index[k][0]
        if (g["season"] != 2026 or g["week"] != p["week"] or g["startAt"] != p["gameStartAt"]
            or {g["home"], g["away"]} != {p["team"], p["opponent"]}
            or team(row["team"]) != p["team"] or team(row["opponent_team"]) != p["opponent"]
            or (row.get("game_id") and row["game_id"] != g["gameId"])):
            missing["game_or_team_conflict"] += 1
            continue
        if row["position"] not in {"QB", "WR", "TE", "RB", "FB"}:
            missing["outside_model_positions"] += 1
            continue
        if any(s.get(f) is None or not row[f] or float(row[f]) != s[f] for f in FIELDS):
            missing["weekly_stat_conflict"] += 1
            continue
        groups[(p["playerId"], p["team"], row["position"])].add(p["week"])
    return {"kind": "independent_nfl_weekly_positions_v1", "season": 2026,
            "source": "nflverse contributors, stats_player_week_2026.csv, CC BY 4.0",
            "url": "https://github.com/nflverse/nflverse-data/releases/tag/stats_player",
            "sourceDigest": SOURCE, "nativeDigest": NATIVE,
            "upstreamPublishedAt": "2026-11-28T19:21:26Z",
            "excluded": dict(sorted(missing.items())),
            "groups": [[*k, sorted(v)] for k, v in sorted(groups.items())]}


if __name__ == "__main__":
    doc = json.loads(pinned(sys.argv[2], NATIVE))
    packet = build(pinned(sys.argv[1], SOURCE), doc)
    if not packet["groups"]:
        raise ValueError("No exact eligible positional matches.")
    Path(sys.argv[3]).write_text(json.dumps(packet, separators=(",", ":")) + "\n")
