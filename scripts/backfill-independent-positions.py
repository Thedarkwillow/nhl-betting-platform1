#!/usr/bin/env python3
"""Join historical positions and workload, with no bettor or provider secrets."""
import argparse
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
import csv
from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import urllib.request

NATIVE = "0026b5503334d22d9e314bd047b02fbc127f57cdb1721c247cc65d592070e626"
ROLES = "0b86e42e5b90e3cf264c920b23a908928195a00124040bea3214ca4a4ae01aa4"
NHL_ARCHIVE = "research/pickfinder-public-identity-v1/nhl-final-stat-facts"
SNAPS = "https://github.com/nflverse/nflverse-data/releases/download/snap_counts/snap_counts_2026.csv"
PLAYERS = "https://github.com/nflverse/nflverse-data/releases/download/players/players.csv"

def digest(b):
    return hashlib.sha256(b).hexdigest()

def stamp(t):
    try:
        d = datetime.fromisoformat(t.replace("Z","+00:00"))
        return d.timestamp() if d.tzinfo is not None else None
    except (ValueError, AttributeError):
        return None

def get(url):
    request = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0","Accept":"*/*"})
    with urllib.request.urlopen(request, timeout=15) as response:
        raw = response.read(8_000_001)
    if len(raw)>8_000_000:
        raise ValueError("oversized_source")
    return raw

def pinned(root, path, ref, expected):
    raw = subprocess.check_output(["git","show",ref+":"+path],cwd=root)
    if digest(raw)!=expected:
        raise ValueError("pinned_digest_mismatch")
    return json.loads(raw)

def nhl_game(entry, box):
    event=entry["event"]
    eid=str(event["eventId"])
    start=stamp(event.get("startAt"))
    if (event.get("namespace")!="nhl:official" or event.get("completed") is not True or
        box.get("gameState") not in ("OFF","FINAL") or str(box.get("id"))!=eid or not start or stamp(box.get("startTimeUTC"))!=start):
        raise ValueError("game_scope_mismatch")
    teams={s:box[s]["abbrev"] for s in ("homeTeam","awayTeam")}
    if set(teams.values())!={t["abbr"] for t in event["teams"]} or len(set(teams.values()))!=2:
        raise ValueError("game_team_mismatch")
    old=defaultdict(list)
    for p in entry["rows"]:
        if p.get("appeared") is True:
            old[(str(p["playerId"]),p["team"])].append(p)
    out={}
    for side,team in teams.items():
        opponent=next(x for x in teams.values() if x!=team)
        for group,allowed in (("forwards",{"C","L","R"}),("defense",{"D"})):
            for p in box["playerByGameStats"][side][group]:
                ident=str(p["playerId"]); role=p.get("position")
                prev=old[(ident,team)]
                if len(prev)!=1 or role not in allowed or type(p.get("sog")) is not int or p["sog"]!=prev[0]["stats"].get("sog"):
                    continue
                if ident in out:
                    raise ValueError("duplicate_source_player")
                metrics={"sog":"sog","points":"points","goals":"goals","assists":"assists","hits":"hits","blockedShots":"blockedShots"}
                values={m:p[k] for m,k in metrics.items() if type(p.get(k)) is int and p[k]>=0 and prev[0]["stats"].get(m)==p[k]}
                out[ident]=dict(sport="NHL",event=eid,id=ident,team=team,opponent=opponent,start=int(start*1000),role=role,
                                roleNamespace="nhl:gamecenter-listed-position",identityNamespace="nhl:official",values=values)
    return list(out.values())

def nhl(root, ref, limit, fetch=get):
    paths=subprocess.check_output(["git","ls-tree","-r","--name-only",ref,NHL_ARCHIVE],cwd=root,text=True).splitlines()
    lookup=defaultdict(list)
    for path in paths:
        h=Path(path).stem
        doc=pinned(root,path,ref,h)
        if doc.get("kind")!="nhl_official_recent_final_stats_v1":
            continue
        for g in doc["games"]:
            if re.fullmatch(r"\d{4}02\d{4}",str(g["event"]["eventId"])) and stamp(g.get("observedAt")):
                lookup[str(g["event"]["eventId"])].append((g,h))
    ids=sorted(lookup,key=lambda k:max(len(g[0]["rows"]) for g in lookup[k]),reverse=True)[:limit]
    def one(eid):
        try:
            raw=fetch(f"https://api-web.nhle.com/v1/gamecenter/{eid}/boxscore")
            box=json.loads(raw)
            roles=defaultdict(list)
            for entry,archive in lookup[eid]:
                for p in nhl_game(entry,box):
                    roles[p["id"]].append((p,archive))
            out=[]
            for matches in roles.values():
                p=matches[0][0]
                if any((row["team"],row["role"])!=(p["team"],p["role"]) for row,_ in matches):continue
                sources=sorted({h for _,h in matches})
                merged=defaultdict(set)
                for row,_ in matches:
                    for metric,value in row["values"].items():merged[metric].add(value)
                for metric,values in merged.items():
                    if len(values)!=1:continue
                    out.append({**{k:v for k,v in p.items() if k!="values"},"metric":metric,"value":next(iter(values)),
                                "retainedArchiveDigests":sources,"roleDigest":digest(raw),"archiveDigest":digest(raw)})
            return out,None
        except Exception as e:
            return [],"http_"+str(e.code) if getattr(e,"code",None) else type(e).__name__
    with ThreadPoolExecutor(max_workers=3) as pool:
        samples=list(pool.map(one,ids))
    out=[r for rs,_ in samples for r in rs]
    appearances={(r["event"],r["id"]):r["role"] for r in out}
    return out,{"gamesRequested":len(ids),"matchedGames":len({g for g,_ in appearances}),"matchedAppearances":len(appearances),
                "byPosition":dict(Counter(appearances.values())),"fieldMatches":dict(Counter(r["metric"] for r in out)),
                "errors":dict(Counter(e for _,e in samples if e))}

def nfl(native, positions, snap_bytes, player_bytes):
    if native.get("kind")!="nflverse_public_native_history_v1" or native.get("season")!=2026 or positions.get("nativeDigest")!=NATIVE:
        raise ValueError("wrong NFL evidence")
    aliases={"LA":"LAR","JAC":"JAX","WSH":"WAS","AZ":"ARI"}
    team=lambda t:aliases.get(t,t)
    ids=defaultdict(set)
    for r in csv.DictReader(io.StringIO(player_bytes.decode("utf-8-sig"))):
        if r["pfr_id"] and r["gsis_id"]:ids[r["pfr_id"]].add(r["gsis_id"])
    roles=defaultdict(set)
    for ident,club,role,weeks in positions["groups"]:
        for week in weeks:roles[(ident,team(club),week)].add(role)
    games=defaultdict(list)
    for g in native["games"]:
        if g.get("completedScoreObserved") is True:games[g["gameId"]].append(g)
    stats=defaultdict(list)
    for p in native["playerRows"]:
        stats[(p["gameId"],p["playerId"])].append(p)
    out={}
    bad=set()
    counts=Counter()
    sd,pd=digest(snap_bytes),digest(player_bytes)
    for s in csv.DictReader(io.StringIO(snap_bytes.decode("utf-8-sig"))):
        eid=s["game_id"]
        lookup=games[eid]
        if s["season"]!="2026" or s["game_type"]!="REG" or len(lookup)!=1:continue
        g=lookup[0]
        matches=ids[s["pfr_player_id"]]
        if len(matches)!=1: counts["no_unique_crosswalk"]+=1;continue
        ident=next(iter(matches)); key=(eid,ident)
        if len(stats[key])!=1:continue
        p=stats[key][0]; club,opp=team(s["team"]),team(s["opponent"])
        if (g["week"]!=p["week"] or str(g["week"])!=s["week"] or
            {team(g["home"]),team(g["away"])}!={club,opp} or club==opp or
            team(p["team"])!=club or team(p["opponent"])!=opp or stamp(g["startAt"]) is None or stamp(g["startAt"])!=stamp(p["gameStartAt"])):
            counts["scope_conflict"]+=1;continue
        role=s["position"]
        if roles[(ident,club,g["week"])]!={role}:counts["no_pinned_role" if not roles[(ident,club,g["week"])] else "position_disagrees"]+=1;continue
        if not s["offense_snaps"].isdigit() or not s["st_snaps"].isdigit() or int(s["offense_snaps"])>150 or int(s["st_snaps"])>100:
            counts["invalid_snap_count"]+=1;continue
        if key in out:bad.add(key);continue
        out[key]=dict(sport="NFL",event=eid,id=ident,team=club,opponent=opp,start=int(stamp(g["startAt"])*1000),
                      season=2026,week=g["week"],role=role,roleNamespace="nflverse:weekly-position",identityNamespace="nfl:gsis",
                      roleDigest=ROLES,archiveDigest=NATIVE,snapDigest=sd,crosswalkDigest=pd,
                      offenseSnaps=int(s["offense_snaps"]),specialTeamsSnaps=int(s["st_snaps"]),
                      values={m:p["stats"][m] for m in ("receiving_yards","receptions","rushing_yards","passing_yards") if type(p["stats"].get(m)) is int and p["stats"][m]>=0})
    rows=[r for k,r in out.items() if k not in bad]
    return rows,{"matchedGames":len({r["event"] for r in rows}),"matchedAppearances":len(rows),"players":len({r["id"] for r in rows}),
                 "byPosition":dict(Counter(r["role"] for r in rows)),"duplicateKeysExcluded":len(bad),"exclusions":dict(counts),
                 "snapSourceDigest":sd,"crosswalkSourceDigest":pd,"routesRunVerified":False}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("sport",choices=["nhl","nfl"])
    p.add_argument("--ref",default="HEAD")
    p.add_argument("--limit",type=int,default=16,choices=range(1,25))
    p.add_argument("--output",type=Path)
    p.add_argument("--snap-file",type=Path)
    p.add_argument("--players-file",type=Path)
    a=p.parse_args(); root=Path(__file__).resolve().parents[1]
    if a.output and a.output.resolve().is_relative_to(root):p.error("keep row-level evidence outside the checkout")
    if a.sport=="nhl":rows,receipt=nhl(root,a.ref,a.limit)
    else:
        doc=pinned(root,f"research/pickfinder-public-nfl-v1/season/{NATIVE}.json",a.ref,NATIVE)
        positions=pinned(root,"research/independent-native/nfl-weekly-positions-2026.json",a.ref,ROLES)
        rows,receipt=nfl(doc,positions,a.snap_file.read_bytes() if a.snap_file else get(SNAPS),a.players_file.read_bytes() if a.players_file else get(PLAYERS))
    observed=datetime.now(timezone.utc)
    known=int(observed.timestamp()*1000)
    output=[]
    for r in rows:
        metrics=r.get("values") if a.sport=="nfl" else {r["metric"]:r["value"]}
        for metric,value in metrics.items():
            row={k:v for k,v in r.items() if k!="values"}
            output.append(dict(row,metric=metric,value=value,period="full_game",appeared=True,roleVerified=True,roleKnownAt=known,knownAt=known))
    if a.output:
        import os
        with os.fdopen(os.open(a.output,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w") as f:
            json.dump({"kind":"independent_backfilled_role_rows_v1","observedAt":observed.isoformat(),"rows":output},f)
    print(json.dumps({"kind":"independent_role_backfill_receipt_v1","sport":a.sport.upper(),"observedAt":observed.isoformat(),
                      **receipt,"exportableMetricRows":len(output),"rawRowsPublished":0,"paidRequests":0,"modelApproved":False}))

if __name__=="__main__":main()
