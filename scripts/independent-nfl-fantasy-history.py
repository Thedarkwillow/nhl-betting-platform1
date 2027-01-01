#!/usr/bin/env python3
"""Derived current published PrizePicks scoring components from nflverse weekly stats.
Use only exact archived native identities and explicit components. No original settlement.
Also refresh the independently reconciled historical weekly position index.
"""
import hashlib,json,math,runpy
from collections import defaultdict,Counter
from datetime import datetime,timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
N=runpy.run_path(str(ROOT/"scripts/public-nfl-native-history.py"))
OUT=ROOT/"research/independent-nfl-fantasy-v1"
# Playoff games have their own native archive and their own folder here; regular-season documents never include them.
P=runpy.run_path(str(ROOT/"scripts/nfl-postseason-history.py"))
POSITIONS=ROOT/"research/independent-native/nfl-weekly-position-history"
ROLES={"QB","RB","FB","WR","TE"}
CORE=("attempts","carries","targets","receptions","passing_yards","rushing_yards","receiving_yards","passing_tds","rushing_tds","receiving_tds","passing_interceptions")
KICK=("fg_made","fg_att","pat_made","pat_att")
BUCKETS=("fg_made_0_19","fg_made_20_29","fg_made_30_39","fg_made_40_49","fg_made_50_59","fg_made_60_")
EXTRA=("sack_fumbles_lost","rushing_fumbles_lost","receiving_fumbles_lost","fumbles_lost_total","passing_2pt_conversions","rushing_2pt_conversions","receiving_2pt_conversions","fumble_recovery_tds","special_teams_tds","def_tds")
def number(v):return type(v) in (int,float) and math.isfinite(v) and int(v)==v
def integral(row,keys):return all(number(row.get(k)) and (k.endswith("_yards") or row[k]>=0) for k in keys)
def equal(row,stats,keys):return integral(row,keys) and all(number(stats.get(k)) and row[k]==stats[k] for k in keys)
def canonical(d):return (json.dumps(d,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False)+"\n").encode()
def digest(b):return hashlib.sha256(b).hexdigest()
def now():return datetime.now(timezone.utc).isoformat().replace("+00:00","Z")
def save(folder,d):
    b=canonical(d);h=digest(b);folder.mkdir(parents=True,exist_ok=True);p=folder/(h+".json")
    if not p.exists():
        with p.open("xb") as f:f.write(b)
    if digest(p.read_bytes())!=h:raise ValueError("component_digest")
    return h
def derive(weekly,doc):
    finals={g["gameId"]:g for g in doc["games"] if g["completedScoreObserved"] is True}
    games=defaultdict(list)
    for g in finals.values():
        for t,o in [(g["home"],g["away"]),(g["away"],g["home"])]:games[(g["week"],t,o)].append(g)
    native=defaultdict(list)
    for p in doc["playerRows"]:native[(p["gameId"],p["playerId"])].append(p)
    found=defaultdict(list);exclusions=Counter();groups=defaultdict(set);out=[]
    for w in weekly:
        if w.get("season")!=doc["season"] or w.get("season_type")!="REG" or not N["gsis"](w.get("player_id")):continue
        t,o=N["team"](w.get("team") or w.get("recent_team")),N["team"](w.get("opponent_team"))
        gg=games[(w.get("week"),t,o)]
        if len(gg)!=1 or w.get("game_id") not in (None,"",gg[0]["gameId"]):continue
        found[(gg[0]["gameId"],w["player_id"])].append((w,gg[0],t,o))
    for k,rs in found.items():
        if len(rs)!=1 or len(native[k])!=1:exclusions["ambiguous_identity"]+=1;continue
        w,g,t,o=rs[0];p=native[k][0];s=p["stats"];role=w.get("position")
        if p["team"]!=t or p["opponent"]!=o or p["week"]!=g["week"] or p["gameStartAt"]!=g["startAt"]:exclusions["scope_conflict"]+=1;continue
        base={"gameId":g["gameId"],"playerId":p["playerId"],"startAt":g["startAt"],"team":t,"opponent":o,"position":role}
        if role in ROLES and equal(w,s,CORE) and any(w[x]>0 for x in ("attempts","carries","targets","receptions")):
            groups[(p["playerId"],t,role)].add(g["week"])
            if not integral(w,EXTRA):exclusions["offense_components_missing"]+=1;continue
            # Any-unit fumble recovery and special-teams TD totals cannot distinguish the exact operator scoring event.
            lost=sum(int(w[x]) for x in EXTRA[:3])
            if lost!=w["fumbles_lost_total"] or any(w[x]!=0 for x in ("fumble_recovery_tds","special_teams_tds","def_tds")):
                exclusions["mixed_unit_event_withheld"]+=1;continue
            keys=CORE+EXTRA
            v={x:int(w[x]) for x in keys}
            val=4*v["passing_yards"]+400*v["passing_tds"]-100*v["passing_interceptions"]+10*v["rushing_yards"]+600*v["rushing_tds"]+100*v["receptions"]+10*v["receiving_yards"]+600*v["receiving_tds"]-100*lost+200*sum(v[x] for x in EXTRA[4:7])
            out.append({**base,"market":"ppOffensiveFantasyHundredths","value":val,"components":v,"participationBasis":"recorded_offensive_opportunity"})
        elif role=="K" and equal(w,s,KICK) and w["fg_att"]+w["pat_att"]>0:
            keys=KICK+BUCKETS+("fg_missed","fg_blocked","pat_missed","pat_blocked")
            if not integral(w,keys):exclusions["kicker_components_missing"]+=1;continue
            v={x:int(w[x]) for x in keys}
            if v["fg_blocked"] or v["pat_blocked"] or sum(v[x] for x in BUCKETS)!=v["fg_made"] or v["fg_made"]+v["fg_missed"]!=v["fg_att"] or v["pat_made"]+v["pat_missed"]!=v["pat_att"]:
                exclusions["kicker_reconciliation_or_blocked_attempt"]+=1;continue
            val=3*sum(v[x] for x in BUCKETS[:3])+4*v[BUCKETS[3]]+5*sum(v[x] for x in BUCKETS[4:])+v["pat_made"]-v["fg_missed"]-v["pat_missed"]
            out.append({**base,"market":"ppKickerFantasyHundredths","value":100*val,"components":v,"participationBasis":"recorded_kick_attempt"})
    return out,[[*k,sorted(v)] for k,v in sorted(groups.items())],dict(exclusions)
def main():
    import nflreadpy as nfl
    t=datetime.now(timezone.utc);y=t.year if t.month>=8 else t.year-1;summary={}
    for year,post in [(x,q) for x in range(y-3,y+1) for q in (False,True)]:
        d=(P if post else N)["prior"](year);name=str(year)+"_postseason" if post else year
        if post and not d:continue
        native,folder=(P["OUT"],OUT/"postseason") if post else (N["OUT"]/"season",OUT)
        if not d:summary[name]={"status":"native_missing"};continue
        h=digest(canonical(d))
        if not (native/(h+".json")).exists():summary[name]={"status":"native_digest_unavailable"};continue
        old=[]
        for p in folder.glob("*.json"):
            raw=p.read_bytes()
            if digest(raw)!=p.stem:raise ValueError("component_archive_digest")
            x=json.loads(raw)
            if x.get("nativeDigest")==h and x.get("kind")=="independent_nfl_fantasy_components_v1":old.append((p.stem,x))
        if old:
            k,x=max(old,key=lambda x:x[1]["observedAt"])
            summary[name]={"status":"reused","rows":len(x["rows"]),"digest":k};continue
        try:
            frame=nfl.load_player_stats(seasons=year,summary_level="week")
            needed=set(CORE+KICK+BUCKETS+EXTRA+("fg_missed","fg_blocked","pat_missed","pat_blocked","season","season_type","week","position","player_id","team","recent_team","opponent_team","game_id"))
            cols=sorted(needed.intersection(frame.columns))
            raw=frame.select(cols).write_csv().encode()
            source=digest(raw);weekly=frame.select(cols).to_dicts()
            if post:weekly=P["playoff_stats"](weekly,year)
            rows,groups,excluded=derive(weekly,d);at=now()
            common={"season":year,"observedAt":at,"sourceDigest":source,"nativeDigest":h,"sourceUrl":"https://github.com/nflverse/nflverse-data","licenseUrl":"https://creativecommons.org/licenses/by/4.0/"}
            # Readers take the newest position document as the whole season, so playoff weeks never write one.
            pos=save(POSITIONS,{**common,"kind":"independent_nfl_weekly_positions_v1","upstreamPublishedAt":at,"groups":groups}) if groups and not post else None
            if not rows:summary[name]={"status":"no_exact_fantasy_components","positionGroups":len(groups),"positionDigest":pos,"excluded":excluded};continue
            k=save(folder,{**common,"kind":"independent_nfl_fantasy_components_v1","ruleSource":"https://www.prizepicks.com/playbook-article/how-to-play-prizepicks-nfl-fantasy-scoring-system","rows":rows,"excluded":excluded,"modelApproved":False,"originalSettlementVerified":False,**({"postseason":True} if post else {})})
            summary[name]={"status":"derived","digest":k,"rows":len(rows),"markets":dict(Counter(r["market"] for r in rows)),"positionGroups":len(groups),"positionDigest":pos,"excluded":excluded}
        except Exception as e:summary[name]={"status":"source_unverified","reason":type(e).__name__}
    print(json.dumps({"kind":"independent_nfl_fantasy_component_report_v1","seasons":summary,"paidRequests":0,"rawSourceRowsPublished":0,"modelApproved":False}))
if __name__=="__main__":main()
