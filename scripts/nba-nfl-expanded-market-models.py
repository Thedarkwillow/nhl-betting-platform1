#!/usr/bin/env python3
"""Verified-feature, per-market full-game challengers. No changes to live rankings."""
import argparse, json, math, runpy
from collections import Counter, defaultdict
from datetime import datetime,timezone
from pathlib import Path
from statistics import mean

S=Path(__file__).resolve().parent
HOOPS=runpy.run_path(str(S/"nba-points-feature-challenger.py"))
LOC=runpy.run_path(str(S/"nba-shot-position-features.py"))
AUX=runpy.run_path(str(S/"verified-auxiliary-prop-features.py"))
GRID=runpy.run_path(str(S/"backfill-independent-positions.py"))
PROFILE=runpy.run_path(str(S/"nba-profile-research-features.py"))
ROLES=runpy.run_path(str(S/"nba-reconciled-starter-roles.py"))
DAY=86400000
ZONES=LOC["ZONES"]
BASE=("last5","last10","lineGap")
NFL_NATIVE_METRICS={"receiving_targets":"targets","passing_attempts":"attempts",
    "passing_completions":"completions","passing_touchdowns":"passing_tds",
    "rushing_attempts":"carries","rushing_touchdowns":"rushing_tds",
    "receiving_touchdowns":"receiving_tds","fg_attempts":"fg_att","pat_attempts":"pat_att",
    "rush_receive_yards":"rush_plus_receiving_yards"}
CORE=("volume","fga","fta","h2hGap","roleGap")
SPEC=("preciseGap",)+tuple("own_"+z for z in ZONES)+tuple("opposition_"+z for z in ZONES)

def nba(directory,known,*,team_notes=True):
    ds=HOOPS["SOURCE"]
    assets={k:ds["table"](k,directory) for k in ds["ARCHIVES"]}
    chart=LOC["shots"](directory)
    out=[]
    assignments=ROLES["roles"]() if team_notes else {}
    def collect(event,ident,scope,start,known,role,vals,n,e,s):
        pts=vals.get("points")
        volume=HOOPS["supporting"](n,e,pts) if pts is not None else None
        extra=PROFILE["box_markets"](volume)
        vals={**vals,**extra}
        exact=LOC["explicit_position"](n,e)
        note=ROLES["match"](assignments.get((event,scope[0])),ident,scope,n,e,s,exact) if exact is None else None
        if note:exact=note[0]
        zone=LOC["reconciled_chart"](chart[(str(e["game_id"]),str(e["athlete_id"]),str(e["team_id"]))],n) if volume else None
        out.append(dict(sport="NBA",id=ident,event=event,team=scope[0],opp=scope[1],start=start,known=known,role=role,exact=exact,season=n["season"],
                        home=scope[0]==s["home_team_abbreviation"],support=volume,
                        exactLabelSource="nba_team_notes" if note else ("matched_box" if exact else None),exactAfter=note[1] if note else 0,
                        volume=volume["minutes"] if volume else None,fga=volume["fga"] if volume else None,fta=volume["fta"] if volume else None,
                        zone=zone,values=vals))
    ds["build"](assets,known,collect,emit_market_rows=False)
    return out

def nfl(root,ref,directory,players_file,known):
    out=[]
    ids=players_file.read_bytes() if players_file else GRID["get"](GRID["PLAYERS"])
    for year,h in GRID["NFL_SEASON_ARCHIVES"].items():
        native=GRID["pinned"](root,f"research/pickfinder-public-nfl-v1/season/{h}.json",ref,h)
        roster=(directory/f"roster-{year}.csv").read_bytes() if directory else GRID["get"](GRID["NFL_ROSTERS"].format(year),24_000_000)
        snaps=(directory/f"snap-{year}.csv").read_bytes() if directory else GRID["get"](GRID["SNAPS"].replace("2026",str(year)))
        rows,_=GRID["nfl"](native,GRID["nfl_roles"](roster,year,h),snaps,ids,season=year,
                            native_digest=h,role_digest=GRID["digest"](roster),expanded=True,allow_signed_yards=True)
        for r in rows:
            v=r["values"].copy()
            if "rushing_yards" in v and "receiving_yards" in v:
                v["rush_plus_receiving_yards"]=v["rushing_yards"]+v["receiving_yards"]
            out.append(dict(sport="NFL",id=r["id"],event=r["event"],team=r["team"],opp=r["opponent"],start=r["start"],known=known,
                            season=year,week=r["week"],role=r["role"],exact=None,zone=None,
                            volume=r["specialTeamsSnaps"] if r["role"]=="K" else r["offenseSnaps"],fga=None,fta=None,values=v))
    return out

def stable(prior,key,as_of):
    a=[r[key] for r in prior[-10:] if r.get(key) and (key!="exact" or r.get("exactAfter",0)<as_of)]
    return a[-1] if len(a)>=3 and len(set(a[-3:]))==1 else None

def group_gap(target,market,prior,key,index):
    as_of=target.get("featureAt",target["start"])
    selected=stable(prior,key,as_of)
    if not selected:return None
    group=index.get((key,selected),[])
    other=[r for r in group if r["id"]!=target["id"] and r["start"]>=target["start"]-100*DAY and
           (key!="exact" or r.get("exactAfter",0)<as_of)]
    matchup=[r for r in other if r["opp"]==target["opp"]]
    rest=[r for r in other if r["opp"]!=target["opp"]]
    if len({r["event"] for r in matchup})<5 or len({r["event"] for r in rest})<20:return None
    return mean(r["values"][market] for r in matchup)-mean(r["values"][market] for r in rest)

def zone_stats(prior,as_defense=False):
    valid=[r for r in prior if r["zone"] is not None]
    if (not as_defense and len(valid)<5) or (as_defense and len({r["event"] for r in valid})<5):return {}
    n=sum(v for r in valid for k,v in r["zone"].items() if k.endswith("Attempts"))
    prefix="opposition_" if as_defense else "own_"
    result={}
    for z in ZONES:
        attempts=sum(r["zone"].get(z+"Attempts",0) for r in valid)
        if as_defense:
            if attempts>=15:result[prefix+z]=sum(r["zone"].get(z+"Makes",0) for r in valid)/attempts
        elif n:result[prefix+z]=attempts/n
    return result

def sample(r,market,prior,roles,zone_opp,line=None,*,profile=False):
    own=[x for x in prior if x["team"]==r["team"]][-20:]
    if len(own)<8:return None
    vals=[x["values"][market] for x in own]
    line=max(0,math.floor(mean(vals[-5:])))+.5 if line is None else line
    if not math.isfinite(line) or line<0 or line%1 not in (0,.5):return None
    def recent(n):
        a=vals[-n:]
        decided=[v for v in a if v!=line]
        return (sum(v>line for v in decided)+1)/(len(decided)+2)
    def avg(k):
        valid=[x[k] for x in own[-10:] if x[k] is not None]
        return mean(valid) if len(valid)>=5 else None
    head=[x["values"][market] for x in prior if x["opp"]==r["opp"]][-8:]
    f=dict(last5=recent(5),last10=recent(10),lineGap=mean(vals[-10:])-line,
           volume=avg("volume"),fga=avg("fga"),fta=avg("fta"),h2hGap=mean(head)-line if len(head)>=3 else None,
           roleGap=group_gap(r,market,own,"role",roles),preciseGap=group_gap(r,market,own,"exact",roles))
    f.update(zone_stats(own[-10:]))
    f.update(zone_stats([x for x in zone_opp if x["id"]!=r["id"] and r["start"]-x["start"]<=45*DAY],as_defense=True))
    if profile:
        f.update(PROFILE["profile_features"](r,market,line,own,prior,roles,f,stable(own,"exact",r.get("featureAt",r["start"])),ZONES,
                     stable(own,"role",r.get("featureAt",r["start"]))))
    return f,line

def frozen_auxiliary(target,market,aux,known_receipts,as_of,qualified_history):
    """Optional inputs for a future exact-line consumer; a missing value stays null.
    The caller must authenticate archive bytes/first commit and official identity mapping.
    """
    if type(as_of) is not int or type(target.get("start")) is not int or not as_of<target["start"]:return None
    if market!=target.get("market"):return None
    previous=sorted((h for h in qualified_history if h["event"]!=target["eventId"] and h["id"]==target["playerId"]
                     and h["team"]==target["team"] and h["start"]<h["known"]<as_of),key=lambda h:h["start"])[-10:]
    route_values=[]
    if target.get("sport")=="NFL":
        for h in previous:
            event_at=datetime.fromtimestamp(h["start"]/1000,timezone.utc).isoformat().replace("+00:00","Z")
            evidence=dict(sport="NFL",playerId=h["id"],eventId=h["event"],team=h["team"],opponent=h["opp"],period=target["period"],eventAt=event_at)
            q=AUX["route_count"](evidence,aux.get("routes",[]),as_of,known_receipts)
            if q:route_values.append(q)
    return dict(observedPastRoutes=mean(x["routes"] for x in route_values) if len(route_values)>=5 else None,
                routeAppearances=len(route_values),quoteMovement=AUX["odds_movement"](target,aux.get("quotes",[]),as_of,known_receipts))

def frozen_features(target,archive,aux,verified_receipts,as_of):
    # Supports the exact full-game scope only. No partial-period substitution.
    if (type(as_of) is not int or type(target.get("start")) is not int or
        as_of>target["start"]-900_000 or target.get("period")!="full_game" or
        target.get("sport") not in ("NBA","NFL") or target.get("team")==target.get("opponent")):return None
    names=("eventId","playerId","team","opponent","market")
    if not all(isinstance(target.get(k),str) and target[k] for k in names):return None
    line=target.get("line")
    if type(line) not in (int,float) or not math.isfinite(line):return None
    requested=target["market"]
    m=NFL_NATIVE_METRICS.get(requested,requested) if target["sport"]=="NFL" else requested
    prior=sorted((h for h in archive if h.get("sport")==target["sport"] and h["event"]!=target["eventId"] and m in h["values"] and h["start"]<h["known"]<as_of),
                 key=lambda h:h["start"])
    by=defaultdict(list)
    for h in prior:
        for key in ("role","exact"):
            if h.get(key):by[(key,h[key])].append(h)
    scope=dict(id=target["playerId"],team=target["team"],opp=target["opponent"],start=target["start"],featureAt=as_of,event=target["eventId"],season=target.get("season"),home=target.get("home"))
    player_prior=[r for r in prior if r["id"]==scope["id"]][-85:]
    features=sample(scope,m,player_prior,
                    by,[h for h in prior if h["opp"]==scope["opp"] and h["zone"] is not None],line,profile=target["sport"]=="NBA")
    if features is None:return None
    history={}
    if target["sport"] in ("NBA","NFL"):
        summarize=PROFILE["threshold_summary"]
        own=[h for h in player_prior if h["team"]==scope["team"]]
        history={"last5":summarize([r["values"][m] for r in own[-5:]],line),
                 "last10":summarize([r["values"][m] for r in own[-10:]],line),
                 "last15":summarize([r["values"][m] for r in own[-15:]],line),
                 "headToHead":summarize([r["values"][m] for r in player_prior if r["opp"]==scope["opp"]],line)}
        if type(scope["home"]) is bool and scope["season"] is not None:
            history["venueSeason"]=summarize([r["values"][m] for r in own if r.get("home") is scope["home"] and r.get("season")==scope["season"]],line)
        if scope["season"] is not None:
            history["season"]=summarize([r["values"][m] for r in own if r.get("season")==scope["season"]],line)
    return dict(statFeatures=features[0],**({"retrospectiveLineSplits":history} if history else {}),
                **frozen_auxiliary(target,requested,aux,verified_receipts,as_of,prior))

def collect(rows,sport,market):
    days=defaultdict(list)
    for r in rows:
        if market in r["values"]:
            period=r["start"]//DAY if sport=="NBA" else r["season"]*100+r["week"]
            days[period].append(r)
    history=defaultdict(list);roles=defaultdict(list);zones=defaultdict(list)
    for period,group in sorted(days.items()):
        late=(datetime.fromtimestamp(period*DAY/1000,timezone.utc).date().isoformat()>="2026-02-15") if sport=="NBA" else period>=202601
        for r in group:
            x=sample(r,market,history[r["id"]][-85:],roles,zones[r["opp"]],profile=sport=="NBA")
            if x:
                f,line=x
                yield late,r,f,int(r["values"][market]>line)
        for r in sorted(group,key=lambda k:k["start"]):
            history[r["id"]].append(r)
            for k in ("role","exact"):
                if r[k]:roles[(k,r[k])].append(r)
            if r["zone"] is not None:zones[r["opp"]].append(r)
        oldest=max(r["start"] for r in group)-105*DAY
        for v in [*(v for (kind,_),v in roles.items() if sport!="NBA"),*zones.values()]:
            while v and v[0]["start"]<oldest:v.pop(0)

def scores(train,hold,keys):
    import numpy as np
    def frame(rows):
        return np.array([[f.get(k) if f.get(k) is not None else np.nan for k in keys] for _,_,f,_ in rows]),np.array([y for _,_,_,y in rows])
    a,y=frame(train);b,z=frame(hold)
    center=np.array([np.mean(col[np.isfinite(col)]) if np.isfinite(col).any() else 0 for col in a.T])
    scale=np.array([np.std(col[np.isfinite(col)]) if np.isfinite(col).any() else 1 for col in a.T])
    def normalize(x):
        return np.column_stack((np.ones(len(x)),np.clip(np.nan_to_num((x-center)/np.maximum(1e-4,scale)),-6,6)))
    def sigmoid(x):return 1/(1+np.exp(-np.clip(x,-25,25)))
    a,b=normalize(a),normalize(b);w=np.zeros(a.shape[1])
    for _ in range(60):
        penalty=.03*w;penalty[0]=0
        w-=.25*(a.T@(sigmoid(a@w)-y)/len(y)+penalty)
    p=sigmoid(b@w)
    return dict(brier=float(np.mean((p-z)**2)),logLoss=float(-np.mean(np.log(np.where(z==1,p,1-p)))))

def report(rows,sport,only_market=None):
    markets=sorted({m for r in rows for m in r["values"]})
    if only_market is not None:
        if only_market not in markets:raise ValueError("market not present in reconciled archive")
        markets=[only_market]
    reports={}
    for m in markets:
        dev=[];hold=[]
        for x in collect(rows,sport,m):
            (hold if x[0] else dev).append(x)
        if min(len(dev),len(hold))<100:
            reports[m]=dict(status="thin",development=len(dev),holdout=len(hold));continue
        arms={"form":BASE,"context":BASE+CORE}
        if sport=="NBA":arms.update(exact_position=BASE+CORE+("preciseGap",),shot_zones=BASE+CORE+SPEC[1:],all_features=BASE+CORE+SPEC,profile_context=BASE+CORE+SPEC+PROFILE["PROFILE_KEYS"],
                                   profile_role_fallback=BASE+CORE+SPEC+PROFILE["PROFILE_KEYS"]+PROFILE["BROAD_KEYS"])
        reports[m]=dict(status="research",development=len(dev),holdout=len(hold),holdoutGames=len({r["event"] for _,r,_,_ in hold}),
            holdoutPlayers=len({r["id"] for _,r,_,_ in hold}),
            exactPositionUsable=sum(f["preciseGap"] is not None for _,_,f,_ in hold),
            shotZoneUsable=sum(any(k.startswith("own_") for k in f) for _,_,f,_ in hold),
            opponentZonesUsable=sum(any(k.startswith("opposition_") for k in f) for _,_,f,_ in hold),
            profileFeatureCoverage={k:sum(f.get(k) is not None for _,_,f,_ in hold) for k in PROFILE["PROFILE_KEYS"]+PROFILE["BROAD_KEYS"]} if sport=="NBA" else {},
            scores={k:scores(dev,hold,v) for k,v in arms.items()})
    return dict(sport=sport,period="full_game",distinctPlayers=len({r["id"] for r in rows}),teams=len({r["team"] for r in rows}),
                actualHistoricalOffers=False,verifiedRouteRows=0,verifiedQuoteRows=0,productionApproved=False,paidRequests=0,
                chartMatchedAppearances=sum(r["zone"] is not None for r in rows),explicitSourcePositions=dict(Counter(r["exact"] for r in rows if r["exact"])),
                exactLabelsFromTeamNotes=sum(r.get("exactLabelSource")=="nba_team_notes" for r in rows),markets=reports)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("sport",choices=("nba","nfl"))
    p.add_argument("--input-dir",type=Path)
    p.add_argument("--git-dir",type=Path,default=S.parent)
    p.add_argument("--git-ref",default="HEAD")
    p.add_argument("--players-file",type=Path)
    p.add_argument("--only-market")
    p.add_argument("--no-nba-team-notes",action="store_true")
    a=p.parse_args()
    known=int(datetime.now(timezone.utc).timestamp()*1000)
    rows=nba(a.input_dir,known,team_notes=not a.no_nba_team_notes) if a.sport=="nba" else nfl(a.git_dir,a.git_ref,a.input_dir,a.players_file,known)
    print(json.dumps(report(rows,a.sport.upper(),a.only_market),indent=2))

if __name__=="__main__":main()
