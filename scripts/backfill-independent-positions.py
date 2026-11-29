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
NFL_SEASON_ARCHIVES = {
    2024: "4e468af29f7eb1c35ce6f38d79900d499f02e4716386af686def51e0347bc3a1",
    2025: "93024c47c1e6b6227f5ebfa3a3f40418bc18b0de352567071133f3daaa1be23a",
    2026: NATIVE,
}
NFL_ROSTERS = "https://github.com/nflverse/nflverse-data/releases/download/weekly_rosters/roster_weekly_{}.csv"
NFL_PASS = ("attempts","completions","passing_yards","passing_tds","passing_interceptions")
NFL_RUSH = ("carries","rushing_yards","rushing_tds")
NFL_RECEIVE = ("targets","receptions","receiving_yards","receiving_tds")
NFL_MARKETS = {"QB":NFL_PASS+NFL_RUSH,"RB":NFL_RUSH+NFL_RECEIVE,"FB":NFL_RUSH+NFL_RECEIVE,
               "WR":NFL_RUSH+NFL_RECEIVE,"TE":NFL_RECEIVE,"K":("fg_made","fg_att","pat_made","pat_att","kicking_points")}
PLAYERS = "https://github.com/nflverse/nflverse-data/releases/download/players/players.csv"

def digest(b):
    return hashlib.sha256(b).hexdigest()

def stamp(t):
    try:
        d = datetime.fromisoformat(t.replace("Z","+00:00"))
        return d.timestamp() if d.tzinfo is not None else None
    except (ValueError, AttributeError):
        return None

def get(url, maximum=8_000_000):
    request = urllib.request.Request(url, headers={"User-Agent":"Mozilla/5.0","Accept":"*/*"})
    with urllib.request.urlopen(request, timeout=15) as response:
        raw = response.read(maximum+1)
    if len(raw)>maximum:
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

def balanced_nhl_ids(lookup, limit, focus=None):
    candidates={}
    for eid,entries in lookup.items():
        scopes={tuple(sorted({t["abbr"] for t in g["event"]["teams"]})) for g,_ in entries}
        if len(scopes)==1:
            teams=next(iter(scopes))
            if len(teams)==2:candidates[eid]=teams
    if focus and not any(focus in t for t in candidates.values()):
        raise ValueError("opponent_not_in_archive")
    used=Counter(); ids=[]
    while candidates and len(ids)<limit:
        def rank(eid):
            teams=candidates[eid]
            return (bool(focus in teams and used[focus]<8),sum(max(0,8-used[t]) for t in teams),
                    -max(used[t] for t in teams),eid)
        best=max(candidates,key=rank)
        used.update(candidates.pop(best))
        ids.append(best)
    return ids

def nhl_stat_report(doc, eid, metrics):
    data=doc.get("data")
    if not isinstance(data,list) or doc.get("total")!=len(data) or not data:
        raise ValueError("incomplete_skater_report")
    out={}
    for r in data:
        ident=str(r.get("playerId"))
        if (ident in out or not ident.isdigit() or str(r.get("gameId"))!=eid or
                r.get("gamesPlayed")!=1):
            raise ValueError("ambiguous_skater_report")
        out[ident]=(r,{name:r[field] for name,field in metrics.items()
                       if type(r.get(field)) is int and r[field]>=0})
    return out

def nhl_extended(entry, box, summary, realtime):
    # Archive establishes exact event and independent, previously retained game scope.
    nhl_game(entry,box)
    event=entry["event"]; eid=str(event["eventId"])
    if box.get("gameType")!=2 or not box.get("gameDate"):
        raise ValueError("invalid_regular_season_scope")
    retained=defaultdict(list)
    for r in entry["rows"]:
        if r.get("appeared") is True:retained[(str(r["playerId"]),r["team"])].append(r["stats"])
    out=[]
    seen=set()
    for home,away,loc in (("homeTeam","awayTeam","H"),("awayTeam","homeTeam","R")):
        club,opp=box[home]["abbrev"],box[away]["abbrev"]
        for group,roles in (("forwards",{"C","L","R"}),("defense",{"D"})):
            for p in box["playerByGameStats"][home][group]:
                ident=str(p["playerId"]); role=p.get("position")
                if ident in seen:raise ValueError("duplicate_source_player")
                seen.add(ident)
                if role not in roles or not re.fullmatch(r"\d{1,3}:[0-5]\d",str(p.get("toi"))) or p["toi"]=="00:00":continue
                def matches(proof):
                    rec=proof[0]
                    return (rec.get("gameDate")==box["gameDate"] and rec.get("teamAbbrev")==club and
                            rec.get("opponentTeamAbbrev")==opp and rec.get("homeRoad")==loc and rec.get("positionCode")==role)
                stats={}
                for report in (summary,realtime):
                    proof=report.get(ident)
                    if proof and matches(proof):
                        stats.update({m:v for m,v in proof[1].items() if type(p.get(m)) is int and p[m]==v})
                older=retained[(ident,club)]
                stats={k:v for k,v in stats.items() if all(x.get(k,v)==v for x in older)}
                if not stats:continue
                out.append(dict(sport="NHL",event=eid,id=ident,team=club,opponent=opp,
                                start=int(stamp(event["startAt"])*1000),role=role,
                                roleNamespace="nhl:gamecenter-listed-position",identityNamespace="nhl:official",values=stats))
    return out

def retained_nhl_metrics(entries):
    known=defaultdict(set)
    for entry,_ in entries:
        for r in entry["rows"]:
            if r.get("appeared") is True:
                for m,v in r["stats"].items():
                    if type(v) is int:
                        known[(str(r["playerId"]),r["team"],m)].add(v)
    return known

def nhl(root, ref, limit, fetch=get, *, expanded=False, focus=None):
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
    ids=(balanced_nhl_ids(lookup,limit,focus) if expanded else
         sorted(lookup,key=lambda k:max(len(g[0]["rows"]) for g in lookup[k]),reverse=True)[:limit])
    def one(eid):
        try:
            raw=fetch(f"https://api-web.nhle.com/v1/gamecenter/{eid}/boxscore")
            box=json.loads(raw)
            roles=defaultdict(list)
            proofs={}
            if expanded:
                reports={}
                for slug,metrics in (("summary",{"sog":"shots","points":"points","goals":"goals","assists":"assists"}),
                                     ("realtime",{"hits":"hits","blockedShots":"blockedShots"})):
                    url=f"https://api.nhle.com/stats/rest/en/skater/{slug}?isAggregate=false&isGame=true&limit=50&cayenneExp=gameId%3D{eid}"
                    source=fetch(url)
                    proofs[slug]=digest(source)
                    reports[slug]=nhl_stat_report(json.loads(source),eid,metrics)
            for entry,archive in lookup[eid]:
                matches=(nhl_extended(entry,box,reports["summary"],reports["realtime"]) if expanded else nhl_game(entry,box))
                for p in matches:
                    roles[p["id"]].append((p,archive))
            retained=retained_nhl_metrics(lookup[eid]) if expanded else {}
            out=[]
            for matches in roles.values():
                p=matches[0][0]
                if any((row["team"],row["role"])!=(p["team"],p["role"]) for row,_ in matches):continue
                sources=sorted({h for _,h in matches})
                merged=defaultdict(set)
                for row,_ in matches:
                    for metric,value in row["values"].items():merged[metric].add(value)
                for metric,values in merged.items():
                    if len(values)!=1 or retained.get((p["id"],p["team"],metric),set())-values:continue
                    out.append({**{k:v for k,v in p.items() if k!="values"},"metric":metric,"value":next(iter(values)),
                                "retainedArchiveDigests":sources,"roleDigest":digest(raw),"archiveDigest":digest(raw),
                                **({"corroborationDigest":proofs["realtime" if metric in ("hits","blockedShots") else "summary"]} if expanded else {})})
            return out,None
        except Exception as e:
            return [],"http_"+str(e.code) if getattr(e,"code",None) else type(e).__name__
    with ThreadPoolExecutor(max_workers=5 if expanded else 3) as pool:
        samples=list(pool.map(one,ids))
    out=[r for rs,_ in samples for r in rs]
    appearances={(r["event"],r["id"]):r["role"] for r in out}
    return out,{"gamesRequested":len(ids),"matchedGames":len({g for g,_ in appearances}),"matchedAppearances":len(appearances),
                "byPosition":dict(Counter(appearances.values())),"fieldMatches":dict(Counter(r["metric"] for r in out)),
                "errors":dict(Counter(e for _,e in samples if e))}

def nfl_roles(weekly, season, native_digest):
    groups=defaultdict(set)
    for r in csv.DictReader(io.StringIO(weekly.decode("utf-8-sig"))):
        if (r["season"]==str(season) and r["game_type"]=="REG" and re.fullmatch(r"\d{2}-\d{7}",r["gsis_id"]) and
            re.fullmatch("[A-Z]{2,3}",r["team"]) and  r["week"].isdigit() and r["position"] in NFL_MARKETS):
            groups[(r["gsis_id"],r["team"],r["position"])].add(int(r["week"]))
    if not groups:raise ValueError("empty_weekly_roster")
    return {"nativeDigest":native_digest,"groups":[(*k,sorted(v)) for k,v in groups.items()]}

def nfl(native, positions, snap_bytes, player_bytes, *, season=2026, native_digest=NATIVE, role_digest=ROLES, expanded=False, allow_signed_yards=False):
    if native.get("kind")!="nflverse_public_native_history_v1" or native.get("season")!=season or positions.get("nativeDigest")!=native_digest:
        raise ValueError("wrong NFL evidence")
    if season<2026 and (native.get("completeHistoricalSeason") is not True or len(native["games"])!=272):
        raise ValueError("incomplete_prior_regular_season")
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
        if s["season"]!=str(season) or s["game_type"]!="REG" or len(lookup)!=1:continue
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
        slots=int(s["offense_snaps"]); special=int(s["st_snaps"])
        if expanded and (role not in NFL_MARKETS or (special if role=="K" else slots)==0):
            counts["no_eligible_phase_appearance"]+=1;continue
        if key in out:bad.add(key);continue
        markets=NFL_MARKETS[role] if expanded else ("receiving_yards","receptions","rushing_yards","passing_yards")
        values={m:p["stats"][m] for m in markets if type(p["stats"].get(m)) is int and (p["stats"][m]>=0 or (allow_signed_yards and m in ("passing_yards","rushing_yards","receiving_yards")))}
        if expanded and role=="K" and {"fg_att","fg_made","pat_att","pat_made"}<=values.keys():
            if values["fg_made"]>values["fg_att"] or values["pat_made"]>values["pat_att"]:continue
            values["kicking_points"]=3*values["fg_made"]+values["pat_made"]
        out[key]=dict(sport="NFL",event=eid,id=ident,team=club,opponent=opp,start=int(stamp(g["startAt"])*1000),
                      season=season,week=g["week"],role=role,roleNamespace="nflverse:weekly-position",identityNamespace="nfl:gsis",
                      roleDigest=role_digest,archiveDigest=native_digest,snapDigest=sd,crosswalkDigest=pd,
                      offenseSnaps=slots,specialTeamsSnaps=special,values=values)
    rows=[r for k,r in out.items() if k not in bad]
    return rows,{"matchedGames":len({r["event"] for r in rows}),"matchedAppearances":len(rows),"players":len({r["id"] for r in rows}),
                 "byPosition":dict(Counter(r["role"] for r in rows)),"duplicateKeysExcluded":len(bad),"exclusions":dict(counts),
                 "snapSourceDigest":sd,"crosswalkSourceDigest":pd,"routesRunVerified":False}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("sport",choices=["nhl","nfl"])
    p.add_argument("--ref",default="HEAD")
    p.add_argument("--limit",type=int,default=16)
    p.add_argument("--expanded",action="store_true",help="cross-check all NHL skater roles with two league stats reports")
    p.add_argument("--multi-season",action="store_true",help="join three independent NFL regular seasons")
    p.add_argument("--nfl-input-dir",type=Path,help="optional cached roster-YEAR.csv and snap-YEAR.csv files")
    p.add_argument("--opponent",help="exact NHL abbreviation to prioritize")
    p.add_argument("--output",type=Path)
    p.add_argument("--snap-file",type=Path)
    p.add_argument("--players-file",type=Path)
    a=p.parse_args(); root=Path(__file__).resolve().parents[1]
    if not 1<=a.limit<=(96 if a.expanded else 24):p.error("limit outside the bounded batch size")
    if a.expanded and a.sport!="nhl":p.error("expanded reports are NHL-only")
    if a.multi_season and a.sport!="nfl":p.error("multi-season is NFL-only")
    if a.nfl_input_dir and not a.multi_season:p.error("NFL input directory requires multi-season")
    if a.opponent and (not a.expanded or not re.fullmatch(r"[A-Z]{2,3}",a.opponent)):p.error("opponent requires expanded NHL and an exact abbreviation")
    if a.output and a.output.resolve().is_relative_to(root):p.error("keep row-level evidence outside the checkout")
    if a.sport=="nhl":rows,receipt=nhl(root,a.ref,a.limit,expanded=a.expanded,focus=a.opponent)
    elif a.multi_season:
        rows=[];by_season={}
        players=a.players_file.read_bytes() if a.players_file else get(PLAYERS)
        for year,archive in NFL_SEASON_ARCHIVES.items():
            path=f"research/pickfinder-public-nfl-v1/season/{archive}.json"
            doc=pinned(root,path,a.ref,archive)
            weekly=((a.nfl_input_dir/f"roster-{year}.csv").read_bytes() if a.nfl_input_dir
                    else get(NFL_ROSTERS.format(year),24_000_000))
            snapshots=(a.snap_file.read_bytes() if year==2026 and a.snap_file else
                       (a.nfl_input_dir/f"snap-{year}.csv").read_bytes() if a.nfl_input_dir else get(SNAPS.replace("2026",str(year))))
            r,meta=nfl(doc,nfl_roles(weekly,year,archive),snapshots,players,season=year,
                       native_digest=archive,role_digest=digest(weekly),expanded=True)
            if not r:raise ValueError(f"no_exact_nfl_join_{year}")
            rows.extend(r)
            by_season[str(year)]=meta
        receipt={"bySeason":by_season,"matchedGames":len({r["event"] for r in rows}),
                 "matchedAppearances":len(rows),"players":len({r["id"] for r in rows}),
                 "byPosition":dict(Counter(r["role"] for r in rows)),"routesRunVerified":False}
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
