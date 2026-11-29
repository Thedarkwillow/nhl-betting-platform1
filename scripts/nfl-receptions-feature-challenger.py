#!/usr/bin/env python3
"""Chronological point-in-time research for exact-period NFL receptions."""
import argparse
import json
import math
import re
import runpy
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from statistics import mean, median

COMMON=runpy.run_path(str(Path(__file__).with_name("nba-points-feature-challenger.py")))
PERIODS=("Full game","1st half","2nd half","1st quarter","2nd quarter","3rd quarter","4th quarter")
ROLES={"QB","RB","FB","WR","TE"}
FORM=("hit3","hit5","hit10","gap","medianGap")
USAGE=("teamDropbacks","teamPassRate","targets","share","redZoneShare","catchRate","zoneCoverage","zoneCatchRate")
DEFENSE=("teamAllowance","roleAllowance","roleAvailable","h2hGap","h2hAvailable")
ARMS={"form":FORM,"form_usage":FORM+USAGE,"form_defense":FORM+DEFENSE,"form_usage_defense":FORM+USAGE+DEFENSE}

def clock(s):
    return int(datetime.fromisoformat(s.replace("Z","+00:00")).timestamp()*1000)

def unpack(doc,period):
    if (doc.get("kind")!="independent_nfl_receptions_detail_v1" or doc.get("season")!="2026" or
        not re.fullmatch(r"[a-f0-9]{64}",str(doc.get("sourceDigest"))) or period not in PERIODS):
        raise ValueError("unsupported NFL evidence")
    observed=clock(doc["observedAt"])
    seen=set(); teams=[]; ids=set()
    for event,team,opp,start,p,dp,run,targets,rz,players in doc["teamRows"]:
        if p!=period:continue
        t=clock(start)
        if (not re.fullmatch(r"2026_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}",event) or team==opp or t>=observed or
            (event,team) in seen or any(type(x) is not int or x<0 for x in (dp,run,targets,rz)) or rz>targets):
            raise ValueError("invalid game extent")
        seen.add((event,team))
        rows=[]
        for player,_,role,tar,rec,red,zones in players:
            if ((event,player) in ids or not re.fullmatch(r"\d{2}-\d{7}",player) or role is not None and role not in ROLES or
                any(type(x) is not int or x<0 for x in (tar,rec,red)) or max(rec,red)>tar or
                not isinstance(zones,dict) or any(type(x) is not int or x<0 for x in zones.values())):
                raise ValueError("invalid player extent")
            ids.add((event,player))
            rows.append(dict(id=player,game=event,team=team,opp=opp,start=t,week=int(event.split("_")[1]),period=p,
                             role=role,targets=tar,rec=rec,red=red,zones=zones,teamTargets=targets,teamRed=rz))
        teams.append(dict(game=event,team=team,opp=opp,start=t,week=int(event.split("_")[1]),period=p,
                          dp=dp,run=run,rows=rows))
    return observed,teams

def ratio(a,b):return a/b if b else None

def make_features(player,team,opp,line,own,team_hist,opp_hist):
    recent=[r for r in own if r["team"]==team][-10:]
    if len(recent)<5 or not math.isfinite(line) or line<0 or line%1!=.5:return None
    def hit(n):
        a=recent[-n:]
        return (1+sum(r["rec"]>line for r in a))/(2+len(a))
    roles=[r["role"] for r in recent if r["role"]]
    stable=roles[-1] if len(roles)>=3 and len(set(roles[-3:]))==1 else None
    opp_hist=opp_hist[-10:]; excluded=[[p for p in g["rows"] if p["id"]!=player] for g in opp_hist]
    classified=[g for g in excluded if all(p["role"] or not p["targets"] for p in g)]
    own_team=team_hist[-5:]
    dp=sum(g["dp"] for g in own_team);runs=sum(g["run"] for g in own_team)
    t=sum(r["targets"] for r in recent)
    zt=sum(v for r in recent for k,v in r["zones"].items() if k.endswith("t"))
    zr=sum(v for r in recent for k,v in r["zones"].items() if k.endswith("r"))
    h=[x["rec"] for x in own if x["opp"]==opp][-5:]
    return dict(hit3=hit(3),hit5=hit(5),hit10=hit(10),gap=mean(x["rec"] for x in recent)-line,
                medianGap=median(x["rec"] for x in recent)-line,teamDropbacks=dp/len(own_team) if own_team else None,
                teamPassRate=ratio(dp,dp+runs),targets=t/len(recent),share=ratio(t,sum(x["teamTargets"] for x in recent)),
                redZoneShare=ratio(sum(x["red"] for x in recent),sum(x["teamRed"] for x in recent)),catchRate=ratio(sum(x["rec"] for x in recent),t),
                zoneCoverage=ratio(zt,t),zoneCatchRate=ratio(zr,zt),
                teamAllowance=mean(sum(x["rec"] for x in g) for g in excluded) if len(excluded)>=5 else None,
                roleAllowance=mean(sum(x["rec"] for x in g if x["role"]==stable) for g in classified) if stable and len(classified)>=5 else None,
                roleAvailable=int(bool(stable and len(classified)>=5)),h2hGap=mean(h)-line if len(h)>=3 else None,h2hAvailable=int(len(h)>=3))

def pregame_features(packet,target,line,as_of):
    observed, teams=unpack(packet,target["period"])
    if type(as_of) is not int or not observed<as_of<target["start"]:return None
    past=sorted((t for t in teams if t["game"]!=target["game"] and t["start"]<as_of),key=lambda t:t["start"])
    own=[p for t in past for p in t["rows"] if p["id"]==target["id"]]
    return make_features(target["id"],target["team"],target["opp"],line,own,
                         [t for t in past if t["team"]==target["team"]],[t for t in past if t["opp"]==target["opp"]])

def replay(teams):
    weeks=defaultdict(list)
    for t in teams:weeks[t["week"]].append(t)
    hist=defaultdict(list); offense=defaultdict(list); defense=defaultdict(list)
    for w,games in sorted(weeks.items()):
        for t in games:
            for r in t["rows"]:
                past=[x["rec"] for x in hist[r["id"]] if x["team"]==t["team"]][-5:]
                if len(past)<5:continue
                line=math.floor(mean(past))+.5
                f=make_features(r["id"],t["team"],t["opp"],line,hist[r["id"]],offense[t["team"]],defense[t["opp"]])
                if f:yield (w,t["game"],f,int(r["rec"]>line),r["id"])
        for t in sorted(games,key=lambda t:t["start"]):
            offense[t["team"]].append(t);defense[t["opp"]].append(t)
            for r in t["rows"]:hist[r["id"]].append(r)

def evaluate(doc):
    scopes={}
    for period in PERIODS:
        _,teams=unpack(doc,period)
        sample=list(replay(teams))
        dev=[r[:4] for r in sample if r[0]<10];hold=[r for r in sample if r[0]>=10]
        if len(dev)<100 or len(hold)<100:continue
        models={"empirical_form":lambda f:.65*f["hit10"]+.35*f["hit5"],
                "always_higher":lambda _:1.0,"always_lower":lambda _:0.0,
                **{n:COMMON["fit"](dev,k) for n,k in ARMS.items()}}
        out={}
        for n,m in models.items():
            a=[(m(f),y) for _,_,f,y,_ in hold]
            out[n]=dict(n=len(a),brier=mean((p-y)**2 for p,y in a),
                        logLoss=mean(-math.log(max(1e-9,p if y else 1-p)) for p,y in a))
        scopes[period]=dict(development=len(dev),holdout=len(hold),players=len({x[4] for x in hold}),
                            sourcePlayers=len({r["id"] for t in teams for r in t["rows"]}),
                            games=len({x[1] for x in hold}),teams=len({t["team"] for t in teams}),
                            holdoutWithVerifiedRoleComparison=sum(x[2]["roleAvailable"] for x in hold),
                            score=out)
    return dict(kind="nfl_reception_feature_challenger_v1",season="2026",holdoutStartsWeek=10,
                actualHistoricalOffers=False,productionApproved=False,paidRequests=0,scopes=scopes)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("archive",type=Path)
    a=p.parse_args()
    result=evaluate(json.loads(a.archive.read_text()))
    if set(result["scopes"])!=set(PERIODS):raise ValueError("incomplete exact-period replay")
    print(json.dumps(result,indent=2))

if __name__=="__main__":main()
