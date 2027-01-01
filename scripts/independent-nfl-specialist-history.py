#!/usr/bin/env python3
"""NFLverse free play-by-play, with weekly native total reconciliation.
No implied zeros or inferred app settlement; only positive completed-play samples.
"""
import importlib.util,hashlib,json,math,re
from collections import defaultdict
from datetime import datetime,timezone
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
SPEC=importlib.util.spec_from_file_location("native",ROOT/"scripts/public-nfl-native-history.py")
NATIVE=importlib.util.module_from_spec(SPEC);SPEC.loader.exec_module(NATIVE)
OUT=ROOT/"research/independent-nfl-specialist-v1"
# Playoff games have their own native archive and their own folder here; regular-season documents never include them.
PSPEC=importlib.util.spec_from_file_location("nfl_postseason",ROOT/"scripts/nfl-postseason-history.py")
POST=importlib.util.module_from_spec(PSPEC);PSPEC.loader.exec_module(POST)
def archives(year):
    """(label, native document, output folder, source season_type) for each archived part of one season."""
    out=[("regular",NATIVE.prior(year),OUT,"REG")];post=POST.prior(year)
    return out+([("postseason",post,OUT/"postseason","POST")] if post else [])
def part(rows,kind):
    """Rows of one source season_type, labelled as the shared validation expects."""
    return [{**r,"season_type":"REG"} for r in rows if r.get("season_type")==kind]
def now():return datetime.now(timezone.utc).isoformat().replace("+00:00","Z")
def number(x):return type(x) in (int,float) and math.isfinite(x) and int(x)==x
def derive(plays,doc):
    finals={g["gameId"]:g for g in doc["games"] if g["completedScoreObserved"]}
    weekly={(p["gameId"],p["playerId"]):p for p in doc["playerRows"] if p["gameId"] in finals}
    if len(weekly)!=len([p for p in doc["playerRows"] if p["gameId"] in finals]):raise ValueError("duplicate weekly")
    groups=defaultdict(list);quarters=defaultdict(list);unknown_quarters=set();seen=set();bad=set()
    for p in plays:
        g=p.get("game_id");play=p.get("play_id")
        if g not in finals or p.get("season_type")!="REG":continue
        if not number(play) or (g,play) in seen:bad.add(g);continue
        seen.add((g,play))
        if p.get("play_type") not in ("pass","run","qb_kneel"):continue
        if p.get("two_point_attempt")!=0 or p.get("no_play") not in (None,0):continue
        t=NATIVE.team(p.get("posteam"))
        if t not in (finals[g]["home"],finals[g]["away"]):continue
        if p.get("complete_pass")==1:
            for pid,m,yards in ((p.get("passer_player_id"),"pass_longest",p.get("passing_yards")),(p.get("receiver_player_id"),"reception_longest",p.get("receiving_yards"))):
                if NATIVE.gsis(pid) and number(yards):
                    k=(g,pid,m,t);groups[k].append(int(yards))
                    if p.get("qtr")==1:quarters[k].append(int(yards))
                    elif not number(p.get("qtr")) or not 1<=p["qtr"]<=5:unknown_quarters.add(k)
        if p.get("rush_attempt")==1 and NATIVE.gsis(p.get("rusher_player_id")) and number(p.get("rushing_yards")):
            k=(g,p["rusher_player_id"],"rush_longest",t);groups[k].append(int(p["rushing_yards"]))
            if p.get("qtr")==1:quarters[k].append(int(p["rushing_yards"]))
            elif not number(p.get("qtr")) or not 1<=p["qtr"]<=5:unknown_quarters.add(k)
    fields={"pass_longest":("completions","passing_yards"),"reception_longest":("receptions","receiving_yards"),"rush_longest":("carries","rushing_yards")}
    rows=[];rejected=0
    for (g,p,m,t),values in sorted(groups.items()):
        w=weekly.get((g,p));n,v=fields[m]
        if g in bad or not w or w["team"]!=t or len(values)!=w["stats"].get(n) or sum(values)!=w["stats"].get(v):rejected+=1;continue
        base={"gameId":g,"playerId":p,"team":t,"opponent":w["opponent"],"opportunityUnit":n,"startAt":finals[g]["startAt"]}
        rows.append({**base,"market":m,"value":max(values),"opportunities":len(values)})
        k=(g,p,m,t);q=quarters[k]
        if q and k not in unknown_quarters:
            rows.append({**base,"market":v+"_q1","value":sum(q),"opportunities":len(q),"fullGameOpportunities":len(values),"fullGameYards":sum(values),"period":"q1"})
    return rows,rejected,len(bad)
# Separate defensive fields retain their native meaning. Require an observed
# defensive action and exact game/GSIS/team binding; missing is not zero.
DEF_COLUMNS=("def_tackles_solo","def_interceptions","def_tackle_assists","def_tackles_with_assist","def_sacks")
DEF_PLAYS=["defteam","solo_tackle","solo_tackle_1_player_id","solo_tackle_2_player_id","interception","interception_player_id","assist_tackle","assist_tackle_1_player_id","assist_tackle_2_player_id","assist_tackle_3_player_id","assist_tackle_4_player_id","tackle_with_assist","tackle_with_assist_1_player_id","tackle_with_assist_2_player_id","sack","sack_player_id","half_sack_1_player_id","half_sack_2_player_id"]
def derive_defense(plays,weekly,doc):
    from collections import Counter
    finals={g["gameId"]:g for g in doc["games"] if g["completedScoreObserved"]}
    native={(p["gameId"],p["playerId"]):p for p in doc["playerRows"] if p["gameId"] in finals}
    lookup=defaultdict(list)
    for g in finals.values():
        lookup[(g["week"],g["home"],g["away"])].append(g)
        lookup[(g["week"],g["away"],g["home"])].append(g)
    counts=defaultdict(Counter);seen=set();bad=set()
    for p in plays:
        g=p.get("game_id");play=p.get("play_id")
        if g not in finals or p.get("season_type")!="REG":continue
        if not number(play) or (g,play) in seen:bad.add(g);continue
        seen.add((g,play))
        if p.get("two_point_attempt")!=0 or p.get("no_play") not in (None,0):continue
        t=NATIVE.team(p.get("defteam"))
        if t not in (finals[g]["home"],finals[g]["away"]):continue
        def add(field,keys,weight=1):
            ids=[p.get(k) for k in keys if NATIVE.gsis(p.get(k))]
            for pid in set(ids):counts[g,pid,t][field]+=weight
        for flag,field,keys in (("solo_tackle","solo_tackles",["solo_tackle_1_player_id","solo_tackle_2_player_id"]),("interception","defensive_interceptions",["interception_player_id"]),("assist_tackle","def_tackle_assists",["assist_tackle_"+str(i)+"_player_id" for i in range(1,5)]),("tackle_with_assist","def_tackles_with_assist",["tackle_with_assist_1_player_id","tackle_with_assist_2_player_id"])):
            if p.get(flag)==1:add(field,keys)
        if p.get("sack")==1:
            if NATIVE.gsis(p.get("sack_player_id")):add("sacksHalfUnits",["sack_player_id"],2)
            else:add("sacksHalfUnits",["half_sack_1_player_id","half_sack_2_player_id"])
    fields=dict(zip(("solo_tackles","defensive_interceptions","def_tackle_assists","def_tackles_with_assist","sacksHalfUnits"),DEF_COLUMNS))
    out=[];conflicts=0;duplicates=set();candidates={}
    for w in weekly:
        t=NATIVE.team(w.get("team") or w.get("recent_team"));o=NATIVE.team(w.get("opponent_team"));pid=w.get("player_id")
        if w.get("season_type")!="REG" or w.get("season")!=doc["season"] or not NATIVE.gsis(pid):continue
        gg=lookup.get((w.get("week"),t,o),[])
        if len(gg)!=1:continue
        g=gg[0]["gameId"];k=(g,pid,t);p=native.get((g,pid));v=counts.get(k)
        if not p or p["team"]!=t or p["opponent"]!=o or w.get("game_id") not in (None,"",g) or g in bad or not v:continue
        if k in candidates:duplicates.add(k);continue
        values={}
        for m,f in fields.items():
            val=w.get(f)
            if type(val) not in (int,float) or not math.isfinite(val) or val<0:continue
            val=val*2 if m=="sacksHalfUnits" else val
            if not number(val) or int(val)!=v[m]:conflicts+=1;continue
            values[m]=int(val)
        if not any(n>0 for n in values.values()):continue
        candidates[k]=[{"gameId":g,"playerId":pid,"team":t,"opponent":o,"market":m,"value":n,"startAt":finals[g]["startAt"],"defenseReconciled":True,"participationBasis":"positive_reconciled_defensive_action","weeklyStat":fields[m]} for m,n in values.items()]
    return [r for k,rs in candidates.items() if k not in duplicates for r in rs],conflicts

def save(doc,folder=OUT):
    b=(json.dumps(doc,sort_keys=True,separators=(",",":"),allow_nan=False)+"\n").encode();d=hashlib.sha256(b).hexdigest();folder.mkdir(parents=True,exist_ok=True);p=folder/(d+".json")
    if not p.exists():
        with p.open("xb") as f:f.write(b)
    if hashlib.sha256(p.read_bytes()).hexdigest()!=d:raise ValueError("archive digest")
    return d
def active_season(at):
    """An NFL season is named after the year it starts in; its regular season ends in January."""
    return at.year if at.month>=8 else at.year-1
def refresh_active(nfl,year):
    old=NATIVE.prior(year);at=now()
    if old and (NATIVE.iso(at)-NATIVE.iso(old["observedAt"])).total_seconds()<6*3600:return {"status":"recent_archive_reused"}
    stage="schedule"
    try:
        g=NATIVE.schedule(nfl.load_schedules(seasons=year).to_dicts(),year)
        stage="weekly_roster"
        r=NATIVE.roster(nfl.load_rosters_weekly(seasons=year).to_dicts(),year)
        stage="weekly_stats"
        rows=NATIVE.history(nfl.load_player_stats(seasons=year,summary_level="week").to_dicts(),g,year,at)
        if not rows or not r:raise ValueError("missing native evidence")
        if old:
            previous={(p["gameId"],p["playerId"]):p for p in old["playerRows"]}
            current={(p["gameId"],p["playerId"]):p for p in rows}
            if not set(previous)<=set(current):raise ValueError("prior_player_games_missing")
            if any(previous[k]!=current[k] for k in previous):raise ValueError("prior_stat_conflict")
            earlier={x["gameId"] for x in old["games"] if x["completedScoreObserved"]}
            if not earlier<={x["gameId"] for x in g.values() if x["completedScoreObserved"]}:raise ValueError("prior_finals_missing")
        stage="archive"
        d={"kind":"nflverse_public_native_history_v1","season":year,"observedAt":now(),"attribution":NATIVE.ATTRIBUTION,"games":list(g.values()),"rosters":r,"playerRows":rows,"completeHistoricalSeason":False,"pregameRosterStatusVerified":False,"originalPlatformSettlementVerified":False}
        digest=NATIVE.save("season",d)
        return {"status":"verified_append","digest":digest,"games":len(g),"finals":sum(x["completedScoreObserved"] for x in g.values()),"rows":len(rows),"rosters":len(r)}
    except Exception as e:
        safe=("no native games","duplicate game","missing native evidence","prior_player_games_missing","prior_stat_conflict","prior_finals_missing")
        return {"status":"preserved_existing_archive","stage":stage,"reason":str(e) if str(e) in safe else type(e).__name__}
def main():
    import nflreadpy as nfl
    current=active_season(datetime.now(timezone.utc));years=range(current-3,current+1);result={}
    refresh=refresh_active(nfl,current)
    for y,(label,doc,folder,kind) in [(y,a) for y in years for a in archives(y)]:
        name=y if label=="regular" else str(y)+"_"+label
        if not doc:result[name]={"status":"weekly_archive_missing"};continue
        weekly_hash=hashlib.sha256((json.dumps(doc,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False)+"\n").encode()).hexdigest()
        # Only skip an unchanged input archive with verified nonempty derived data.
        existing=[]
        for p in folder.glob("*.json"):
            b=p.read_bytes()
            if hashlib.sha256(b).hexdigest()!=p.stem:continue
            d=json.loads(b)
            if d.get("kind")=="independent_nfl_specialist_history_v3" and d.get("weeklyDigest")==weekly_hash and d.get("rows"):existing.append((p.stem,d))
        if existing:
            digest,d=max(existing,key=lambda x:x[1]["observedAt"]);result[name]={"status":"reused","rows":len(d["rows"]),"digest":digest};continue
        try:
            frame=nfl.load_pbp(seasons=y)
            cols=["game_id","play_id","season_type","qtr","play_type","two_point_attempt","complete_pass","passer_player_id","receiver_player_id","passing_yards","receiving_yards","rush_attempt","rusher_player_id","rushing_yards","posteam"]
            if not set(cols)<=set(frame.columns):raise ValueError("pbp_schema")
            if "no_play" in frame.columns:cols.append("no_play")
            defense_cols=all(x in frame.columns for x in DEF_PLAYS)
            if defense_cols:cols+=DEF_PLAYS
            plays=part(frame.select(cols).to_dicts(),kind)
            rows,rejected,bad=derive(plays,doc)
            defense=[];defense_conflicts=0
            if defense_cols:
                weekly=part(nfl.load_player_stats(seasons=y,summary_level="week").to_dicts(),kind)
                defense,defense_conflicts=derive_defense(plays,weekly,doc)
            rows+=defense
            if not rows:raise ValueError("no_reconciled_rows")
            record={"kind":"independent_nfl_specialist_history_v3","season":y,"observedAt":now(),"weeklyDigest":weekly_hash,"source":"nflverse play-by-play (CC BY 4.0, derived)","sourceUrl":"https://github.com/nflverse/nflverse-data","licenseUrl":"https://creativecommons.org/licenses/by/4.0/","rows":rows,"unreconciledGroups":rejected,"conflictingGames":bad,"defenseConflicts":defense_conflicts,"defenseRows":len(defense),"originalOfferVerified":False,"modelApproved":False,**({"postseason":True} if label=="postseason" else {})}
            digest=save(record,folder);result[name]={"status":"archived","rows":len(rows),"q1Rows":sum(r.get("period")=="q1" for r in rows),"defenseRows":len(defense),"defenseConflicts":defense_conflicts,"digest":digest,"excluded":rejected,"conflictingGames":bad}
        except Exception as e:result[name]={"status":"source_unverified","reason":str(e) if str(e) in ("pbp_schema","no_reconciled_rows","duplicate weekly") else type(e).__name__}
    print(json.dumps({"kind":"independent_nfl_longest_history_report_v1","seasons":result,"activeSeasonRefresh":refresh,"paidRequests":0,"rawSourceRowsPublished":0,"modelApproved":False}))
if __name__=="__main__":main()
