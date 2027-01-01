#!/usr/bin/env python3
"""NFL playoff games from nflverse, archived apart from the regular season.

The regular-season archive (public-nfl-native-history.py) keeps game type REG only and checks for 272 games. This
collector applies the same identity, clock and regression checks to playoff games (WC, DIV, CON, SB) and writes them to
their own immutable folder. Free public source; no odds or prop calls."""
import hashlib, importlib.util, json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("nfl_native", ROOT / "scripts/public-nfl-native-history.py")
NATIVE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(NATIVE)
OUT = ROOT / "research/pickfinder-public-nfl-v1/postseason"
KIND = "nflverse_public_native_postseason_v1"
WEEKS = {"WC": 19, "DIV": 20, "CON": 21, "SB": 22}
ATTRIBUTION = {**NATIVE.ATTRIBUTION, "changes": "Selected playoff schedule, weekly GSIS/ESPN roster IDs, and player-game statistics; validated and normalized."}


def schedule(rows, season):
    """Playoff games through the regular-season validation, each labelled with its round."""
    source = [r for r in rows if r.get("season") == season and WEEKS.get(r.get("game_type")) == r.get("week") and r.get("week") is not None]
    if not source:
        return {}
    kinds = {r.get("game_id"): r for r in source}
    try:
        games = NATIVE.schedule([{**r, "game_type": "REG"} for r in source], season)
    except ValueError as e:
        if str(e) == "no native games":  # teams or kickoff times not published yet
            return {}
        raise
    for k, g in games.items():
        g["gameType"] = kinds[k]["game_type"]
        # The listed home team of a neutral-site game (the Super Bowl) has no home field.
        g["neutralSite"] = str(kinds[k].get("location") or "").lower() == "neutral"
    return games


def playoff_stats(rows, season):
    return [{**r, "season_type": "REG"} for r in rows if r.get("season") == season and r.get("season_type") == "POST"]


def build(old, schedule_rows, roster_rows, weekly_rows, season, at):
    """Returns (document or None, status, detail). None keeps the newest archived document."""
    games = schedule(schedule_rows, season)
    if not games:
        if old:
            return None, "retained_prior_source_regression", {"regression": {"priorGamesMissing": len(old["games"])}}
        return None, "no_playoff_games_published", {}
    weekly = playoff_stats(weekly_rows, season)
    rows = NATIVE.history(weekly, games, season, at)
    rosters = [r for r in NATIVE.roster(roster_rows, season) if r["week"] >= 19]
    removals = {}
    regression = NATIVE.prior_regression(old, games, rows, weekly=weekly, removals=removals)
    if regression:
        return None, "retained_prior_source_regression", {"regression": regression}
    facts = {"games": sorted(games.values(), key=lambda g: g["gameId"]),
             "rosters": sorted(rosters, key=lambda r: (r["week"], r["gsisId"])),
             "playerRows": sorted(rows, key=lambda r: (r["gameId"], r["playerId"]))}
    detail = {"games": len(games), "finalGames": sum(g["completedScoreObserved"] for g in games.values()),
              "gamesWithPlayerRows": len({r["gameId"] for r in rows}), "playerRows": len(rows), "rosterIds": len(rosters), "sourceRemovals": removals}
    if old and all(old.get(k) == v for k, v in facts.items()):
        return None, "unchanged", detail
    return {"kind": KIND, "season": season, "observedAt": at, "attribution": ATTRIBUTION, **facts,
            "pregameRosterStatusVerified": False, "originalPlatformSettlementVerified": False}, "observed", detail


def prior(season, folder=None):
    found = []
    for p in (folder or OUT).glob("*.json"):
        raw = p.read_bytes()
        if hashlib.sha256(raw).hexdigest() != p.stem:
            continue
        x = json.loads(raw)
        if x.get("kind") == KIND and x.get("season") == season:
            found.append(x)
    return max(found, key=lambda x: NATIVE.iso(x["observedAt"]), default=None)


def save(doc, folder=None):
    raw = (json.dumps(doc, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False) + "\n").encode()
    digest = hashlib.sha256(raw).hexdigest()
    p = (folder or OUT) / (digest + ".json")
    p.parent.mkdir(parents=True, exist_ok=True)
    if not p.exists():
        with p.open("xb") as f:
            f.write(raw)
    return digest


def main(season=None, folder=None):
    import nflreadpy as nfl
    at = NATIVE.now()
    season = season or NATIVE.nfl_season(at)
    rows = nfl.load_schedules(seasons=[season]).to_dicts()
    old = prior(season, folder)
    rosters = weekly = []
    if schedule(rows, season):
        rosters = nfl.load_rosters_weekly(seasons=season).to_dicts()
        weekly = nfl.load_player_stats(seasons=season, summary_level="week").to_dicts()
    doc, status, detail = build(old, rows, rosters, weekly, season, at)
    out = {"status": status, "season": season, **detail, "paidRequests": 0}
    if doc:
        out["archiveDigest"] = save(doc, folder)
    print(json.dumps(out))
    # A refused refresh keeps the earlier archive but must be seen.
    return 1 if status == "retained_prior_source_regression" else 0


if __name__ == "__main__":
    # Optional season and output folder: a check against a finished season, outside the archive.
    if len(sys.argv) == 3:
        sys.exit(main(int(sys.argv[1]), Path(sys.argv[2])))
    sys.exit(main())
