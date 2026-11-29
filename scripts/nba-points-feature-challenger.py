#!/usr/bin/env python3
"""Source-backed NBA points feature ablation. Research only, no live writes."""
import argparse
import json
import math
import runpy
from collections import defaultdict, deque
from datetime import datetime, timezone
from pathlib import Path
from statistics import mean, median

DAY=86_400_000
HOLDOUT="2026-02-15"
SOURCE=runpy.run_path(str(Path(__file__).with_name("backfill-nba-opponent-history.py")))
FIELDS={"fouls":("fouls_personal","fouls"),"fgm":("field_goals_made","field_goals_made"),
        "fga":("field_goals_attempted","field_goals_attempted"),
        "tpm":("three_pointers_made","three_point_field_goals_made"),
        "tpa":("three_pointers_attempted","three_point_field_goals_attempted"),
        "ftm":("free_throws_made","free_throws_made"),"fta":("free_throws_attempted","free_throws_attempted")}
GROUPS={
 "form":("rate5","rate10","rate20","lineGap","medianGap"),
 "volume":("minutes","minuteTrend","fouls","fga","tpa","fta","fgPct","tpPct","ftPct"),
 "matchup":("opponentAllowed","roleDifference","roleAvailable","h2hGap","h2hAvailable"),
}
ARMS={"form":GROUPS["form"],"form_volume":GROUPS["form"]+GROUPS["volume"],
      "form_matchup":GROUPS["form"]+GROUPS["matchup"],
      "form_volume_matchup":sum(GROUPS.values(),())}

def supporting(n,e,points):
    out={}
    for key,(a,b) in FIELDS.items():
        if type(n.get(a)) is not int or n[a]<0 or type(e.get(b)) is not int or n[a]!=e[b]:return None
        out[key]=n[a]
    m,s=map(int,n["minutes"].split(":"))
    v=e.get("minutes")
    if type(v) not in (int,float) or not math.isfinite(v) or abs(v-(m+s/60))>=1.01:return None
    if (any(out[a]>out[b] for a,b in (("fgm","fga"),("tpm","tpa"),("ftm","fta"))) or
        out["tpa"]>out["fga"] or out["tpm"]>out["fgm"] or 2*out["fgm"]+out["tpm"]+out["ftm"]!=points):
        return None
    return {**out,"minutes":m+s/60}

def load_appearances(directory,known):
    assets={k:SOURCE["table"](k,directory) for k in SOURCE["ARCHIVES"]}
    rows=[]
    def append(event,ident,teams,start,known,role,vals,n,e,s):
        points=vals.get("points")
        if points is None:return
        vol=supporting(n,e,points)
        side=n["side"]
        other="away" if side=="home" else "home"
        rows.append(dict(game=event,id=ident,team=teams[0],opp=teams[1],start=start,known=known,role=role,
                         points=points,volume=vol,teamScore=s[f"{side}_pts"],opponentScore=s[f"{other}_pts"]))
    SOURCE["build"](assets,known,append,emit_market_rows=False)
    return rows

def smoothed(rows,line):
    return (1+sum(r["points"]>line for r in rows))/(2+len(rows))

def make_features(target,line,own,defense,league_role):
    recent=[r for r in own if r["team"]==target["team"]][-20:]
    if len(recent)<12 or not math.isfinite(line) or line<0 or line%1!=.5:return None
    pts=[r["points"] for r in recent[-10:]]
    valid=[r["volume"] for r in recent[-10:] if r["volume"]]
    success={k:mean([x[k] for x in valid]) if len(valid)>=5 else None
             for k in ("minutes","fouls","fga","tpa","fta")}
    minute_trend=mean([x["minutes"] for x in valid[-5:]])-success["minutes"] if success["minutes"] is not None else None
    def pct(n,d):
        denom=sum(x[d] for x in valid)
        return sum(x[n] for x in valid)/denom if len(valid)>=5 and denom else None
    prior_role=[r["role"] for r in recent[-10:] if r["role"]]
    role=prior_role[-1] if len(prior_role)>=3 and len(set(prior_role[-3:]))==1 else None
    compare=[r for r in league_role.get(role,[]) if r["id"]!=target["id"] and r["start"]>=target["start"]-60*DAY] if role else []
    opp=[r for r in compare if r["opp"]==target["opp"]]
    ref=[r for r in compare if r["opp"]!=target["opp"]]
    valid_role=len({r["game"] for r in opp})>=5 and len({r["game"] for r in ref})>=20
    h2h=[r for r in own if r["opp"]==target["opp"]][-8:]
    return {"rate5":smoothed(recent[-5:],line),"rate10":smoothed(recent[-10:],line),"rate20":smoothed(recent,line),
            "lineGap":mean(pts)-line,"medianGap":median(pts)-line,**success,"minuteTrend":minute_trend,
            "fgPct":pct("fgm","fga"),"tpPct":pct("tpm","tpa"),"ftPct":pct("ftm","fta"),
            "opponentAllowed":mean(defense[-10:]) if len(defense)>=5 else None,
            "roleDifference":mean(r["points"] for r in opp)-mean(r["points"] for r in ref) if valid_role else None,
            "roleAvailable":int(valid_role),"h2hGap":mean(r["points"] for r in h2h)-line if len(h2h)>=3 else None,
            "h2hAvailable":int(len(h2h)>=3)}

def pregame_features(target,line,archive,as_of):
    """Frozen consumers must supply the original cutoff and trusted archive clocks."""
    if type(as_of) is not int or not as_of<target["start"]:return None
    valid=sorted((r for r in archive if r["game"]!=target["game"] and r["start"]<r["known"]<as_of),key=lambda r:r["start"])
    own=[r for r in valid if r["id"]==target["id"]]
    roles=defaultdict(list)
    completions={}
    for r in valid:
        if r["role"]:roles[r["role"]].append(r)
        if r["opp"]==target["opp"]:completions[r["game"]]=r["teamScore"]
    return make_features(target,line,own,list(completions.values()),roles)

def replay(rows):
    # Ex-post seasons have one harvest clock. Walk forward by completed UTC day
    # for an ablation, never pass this reconstruction as a frozen live replay.
    days=defaultdict(list)
    for r in rows:days[r["start"]//DAY].append(r)
    own=defaultdict(lambda:deque(maxlen=85));defense=defaultdict(list);role=defaultdict(deque)
    for d,batch in sorted(days.items()):
        for q in role.values():
            while q and q[0]["start"]//DAY<d-60:q.popleft()
        day=datetime.fromtimestamp(d*DAY/1000,timezone.utc).date().isoformat()
        for r in batch:
            past=list(own[r["id"]])
            recent=[x["points"] for x in past if x["team"]==r["team"]][-10:]
            if len(recent)<10:continue
            line=math.floor(mean(recent))+.5
            f=make_features(r,line,past,defense[r["opp"]],role)
            if f is not None:
                yield day, r["game"], f, int(r["points"]>line)
        seen=set()
        for r in sorted(batch,key=lambda r:r["start"]):
            own[r["id"]].append(r)
            if r["role"]:role[r["role"]].append(r)
            k=r["game"],r["opp"]
            if k not in seen:
                seen.add(k);defense[r["opp"]].append(r["teamScore"])

def sigmoid(x):
    return 1/(1+math.exp(-max(-25,min(25,x))))

def fit(rows,keys):
    # Standardization and neutral missing values fit on development only.
    norm=[]
    for k in keys:
        a=[f[k] for _,_,f,_ in rows if f[k] is not None]
        mu=mean(a) if a else 0
        norm.append((mu,max(1e-4,math.sqrt(mean((x-mu)**2 for x in a))) if a else 1))
    def vec(f):
        return [1]+[0 if f[k] is None else max(-6,min(6,(f[k]-mu)/sd)) for k,(mu,sd) in zip(keys,norm)]
    samples=[(vec(f),y) for _,_,f,y in rows]; weights=[0.0]*(len(keys)+1)
    for _ in range(55):
        gradient=[0.0]*len(weights)
        for v,y in samples:
            err=sigmoid(sum(w*x for w,x in zip(weights,v)))-y
            for i,x in enumerate(v):gradient[i]+=err*x
        for i in range(len(weights)):
            weights[i]-=.25*(gradient[i]/len(samples)+(.025*weights[i] if i else 0))
    return lambda f:sigmoid(sum(w*x for w,x in zip(weights,vec(f))))

def evaluate(rows):
    dev=[];hold=[]
    for row in replay(rows):
        (dev if row[0]<HOLDOUT else hold).append(row)
    if len(dev)<100 or len(hold)<100:raise ValueError("insufficient historical split")
    models={"empirical_form":lambda f:.65*f["rate20"]+.35*f["rate10"],
            "always_higher":lambda _:1.0,"always_lower":lambda _:0.0,**{n:fit(dev,k) for n,k in ARMS.items()}}
    def score(model,sample):
        evaluated=[(model(f),y) for _,_,f,y in sample]
        b=[(p-y)**2 for p,y in evaluated]
        ll=[-math.log(max(1e-9,p if y else 1-p)) for p,y in evaluated]
        decided=[(p,y) for p,y in evaluated if p!=.5]
        return dict(n=len(b),brier=mean(b),logLoss=mean(ll),
                    directionalN=len(decided),accuracy=mean((p>.5)==y for p,y in decided) if decided else None)
    return dict(kind="nba_points_feature_challenger_v1",season="2025-26",market="points",holdoutStarts=HOLDOUT,
                mode="chronological reconstructed games and synthetic half-point lines",
                development=len(dev),holdout=len(hold),sourcePlayers=len({r["id"] for r in rows}),sourceTeams=len({r["team"] for r in rows}),matchedHoldoutGames=len({g for _,g,_,_ in hold}),
                matchedHoldoutDays=len({d for d,_,_,_ in hold}),
                holdoutWithVolume=sum(f["minutes"] is not None for _,_,f,_ in hold),
                holdoutWithVerifiedRoleComparison=sum(f["roleAvailable"] for _,_,f,_ in hold),
                scores={name:score(m,hold) for name,m in models.items()},
                actualHistoricalOffers=False,productionApproved=False,paidRequests=0)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--input-dir",type=Path)
    args=p.parse_args()
    rows=load_appearances(args.input_dir,int(datetime.now(timezone.utc).timestamp()*1000))
    result=evaluate(rows)
    print(json.dumps(result,indent=2))

if __name__=="__main__":main()
