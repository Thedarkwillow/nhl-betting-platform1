#!/usr/bin/env python3
"""Exact scope features from a trusted adapter. Never infer a route or a quote."""
from collections import defaultdict
from datetime import datetime
import math, re

HASH=re.compile(r"^[a-f0-9]{64}$")

def timestamp(x):
    try:
        if not isinstance(x,str) or not x.endswith("Z"):return None
        return int(datetime.fromisoformat(x.replace("Z","+00:00")).timestamp()*1000)
    except (ValueError,OverflowError):return None

def evidence_scope(row,target,fields):
    return all(isinstance(target.get(k),str) and target[k] and row.get(k)==target[k] for k in fields)

def receipt(r,verified_receipts,as_of,margin=0):
    digest=r.get("receipt")
    if not isinstance(digest,str) or not HASH.fullmatch(digest) or digest not in verified_receipts:return False
    clocks=[timestamp(r.get(k)) for k in ("sourceAt","capturedAt","firstCommittedAt","eventAt")]
    if any(x is None for x in clocks) or type(as_of) is not int:return False
    source,capture,archive,event=clocks
    if archive!=verified_receipts[digest]:return False
    if margin:
        return source<=capture<=archive<as_of<=event-margin
    return event<source<=capture<=archive<as_of

def route_count(target,rows,as_of,verified_receipts):
    if target.get("sport")!="NFL" or not re.fullmatch(r"\d{2}-\d{7}",target.get("playerId","")):return None
    # This is a historical player-game-period join, not a projected route count.
    candidates=[]
    for r in rows:
        if not evidence_scope(r,target,("sport","playerId","eventId","team","opponent","period","eventAt")):continue
        if r.get("metric")!="observed_routes_run" or r.get("coverage")!="complete_exact_period" or not receipt(r,verified_receipts,as_of):continue
        routes,dropbacks=r.get("routes"),r.get("teamDropbacks")
        if type(routes) is int and type(dropbacks) is int and 0<=routes<=dropbacks:
            candidates.append((routes,dropbacks))
    if len(set(candidates))!=1:return None
    routes,dropbacks=candidates[0]
    return dict(routes=routes,teamDropbacks=dropbacks,rate=routes/dropbacks if dropbacks else None)

def odds_movement(target,rows,as_of,verified_receipts):
    if target.get("sport") not in ("NBA","NFL","NHL") or type(target.get("line")) not in (int,float) or not math.isfinite(target["line"]):return None
    fields=("sport","playerId","eventId","team","opponent","market","period","eventAt","source","book","variant")
    by=defaultdict(set);conflict=set()
    for r in rows:
        if not evidence_scope(r,target,fields) or r.get("twoSidedExactThreshold") is not True or not receipt(r,verified_receipts,as_of,900000):continue
        a,b,line=r.get("overOdds"),r.get("underOdds"),r.get("line")
        if any(type(x) is not int or not 100<=abs(x)<=100_000 for x in (a,b)) or type(line) not in (int,float) or not math.isfinite(line):continue
        k=timestamp(r["sourceAt"])
        by[k].add((line,a,b))
        if len(by[k])>1:conflict.add(k)
    if conflict:return None
    times=sorted(by)
    if len(times)<2 or as_of-times[-1]>1_800_000:return None
    source,initial=times[0],next(iter(by[times[0]]))
    latest=next(iter(by[times[-1]]))
    if latest[0]!=target["line"]:return None
    def implied(a):return 100/(100+a) if a>0 else -a/(100-a)
    def fair(t):return implied(t[1])/(implied(t[1])+implied(t[2]))
    # Price change compares like thresholds only. A shifted line is not a move
    # in the probability at the originally observed line.
    same=[t for t in times if next(iter(by[t]))[0]==latest[0]]
    return dict(observations=len(times),lineDelta=latest[0]-initial[0],minutesObserved=(times[-1]-source)/60000,
                sameLineNoVigHigherDelta=fair(latest)-fair(next(iter(by[same[0]]))) if len(same)>=2 and latest[0]%1==.5 else None,
                authenticatedOpen=False,authenticatedClose=False)
