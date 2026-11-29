#!/usr/bin/env python3
"""Publish aggregate sample coverage, never player rows or live conclusions."""
import argparse
import hashlib
import json
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
import re

ROLE_SCOPES = {
    "NBA": {"nba:official"},
    "NHL": {"nhl:official"},
    "NFL": {"nfl:gsis"},
    "CS2": set(), "VALORANT": set(), "DOTA2": set(), "LOL": set(), "COD": set(),
}
REQUIRED_GAMES = (5, 20)

def digest_ok(value):
    return isinstance(value, str) and bool(re.fullmatch(r"[0-9a-f]{64}", value))

def fields_ok(r, *fields):
    return all(isinstance(r.get(k),str) and r[k] and r[k]==r[k].strip() for k in fields)

def summarize(rows, as_of):
    unique, conflicts = {}, set()
    for r in rows:
        sport=r.get("sport")
        if (sport not in ROLE_SCOPES or
            not fields_ok(r,"event","id","team","opponent","metric","period","identityNamespace") or
            r["team"]==r["opponent"] or not digest_ok(r.get("archiveDigest")) or r.get("appeared") is not True or
            type(r.get("value")) is not int or r["value"]<0 or
            type(r.get("start")) is not int or type(r.get("knownAt")) is not int or
            not 0<r["start"]<r["knownAt"]<as_of):
            continue
        esports=sport in {"CS2","VALORANT","DOTA2","LOL","COD"}
        if esports and (not fields_ok(r,"segment") or (sport=="COD" and not fields_ok(r,"mode"))):continue
        if not esports and r["period"]!="full_game":continue
        key=(sport,r["identityNamespace"],r["metric"],r["period"],r.get("segment"),r.get("mode"),r["event"],r["id"])
        role_ok=bool(fields_ok(r,"role","roleNamespace") and r.get("roleVerified") is True and digest_ok(r.get("roleDigest")) and
                 type(r.get("roleKnownAt")) is int and r["roleKnownAt"]<as_of and (esports or r["identityNamespace"] in ROLE_SCOPES[sport]))
        signature=(r["team"],r["opponent"],r["start"],r["value"],r.get("role"),r.get("roleNamespace"),role_ok)
        if key in unique and unique[key][0]!=signature:conflicts.add(key)
        elif key not in unique:unique[key]=(signature,r)
    h2h=defaultdict(set)
    scope_groups=defaultdict(lambda:defaultdict(lambda:defaultdict(set)))
    positive=defaultdict(lambda:defaultdict(set))
    for key,(sig,r) in unique.items():
        if key in conflicts:continue
        scope=key[:6]
        h2h[scope+(r["id"],r["opponent"])].add(r["event"])
        if not sig[-1]:continue
        group=scope+(r["roleNamespace"],r["role"])
        scope_groups[group][r["opponent"]][r["event"]].add(r["id"])
        if r["value"]>0:positive[group][r["opponent"]].add(r["id"])
    output=defaultdict(lambda:{"h2hScopes":0,"h2hScopesAtLeastThree":0,"defenseScopes":0,"defenseScopesQualifiedForAnySinglePlayerExclusion":0,
                               "defense":{},"eligibleOpponents":set()})
    for k,games in h2h.items():
        output[k[0]]["h2hScopes"]+=1
        output[k[0]]["h2hScopesAtLeastThree"]+=len(games)>=3
    def floor(games):
        singletons=Counter(next(iter(players)) for players in games.values() if len(players)==1)
        return len(games)-max(singletons.values(),default=0)
    all_opps=defaultdict(set)
    for _,(sig,r) in unique.items():
        all_opps[r["sport"]].add(r["opponent"])
    for g, opponents in sorted(scope_groups.items(),key=lambda pair:repr(pair[0])):
        sport,ident,metric,period,segment,mode,role_namespace,role=g
        report=output[sport]
        for opponent, games in sorted(opponents.items()):
            other=defaultdict(set)
            for opp, matches in opponents.items():
                if opp!=opponent:
                    for event, ids in matches.items():other[event].update(ids)
            positives=set().union(*(p for opp,p in positive[g].items() if opp!=opponent))
            left,right=floor(games),floor(other)
            ready=left>=REQUIRED_GAMES[0] and right>=REQUIRED_GAMES[1] and len(positives)>1
            label="|".join(v or "" for v in (ident,metric,period,segment,mode,role_namespace,role))
            report["defense"].setdefault(opponent,{})[label]={
                "opponentGames":len(games),"otherOpponentGames":len(other),
                "minOpponentGamesAfterOnePlayerExclusion":left,"minOtherGamesAfterOnePlayerExclusion":right,
                "passesForAnySinglePlayerExclusion":ready}
            report["defenseScopes"]+=1
            report["defenseScopesQualifiedForAnySinglePlayerExclusion"]+=ready
            if ready:report["eligibleOpponents"].add(opponent)
    for sport, report in output.items():
        report["observedOpponents"]=len(all_opps[sport])
        report["eligibleOpponents"]=sorted(report["eligibleOpponents"])
    return {"kind":"independent_compatible_opponent_coverage_v1","asOfMs":as_of,
            "historicalOnly":True,"modelApproved":False,"conflictingScopesExcluded":len(conflicts),"sports":dict(output)}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("input",type=Path,nargs="+")
    p.add_argument("--output",type=Path)
    a=p.parse_args()
    raw=[f.read_bytes() for f in a.input]
    docs=[json.loads(f) for f in raw]
    if any(d.get("kind")!="independent_backfilled_role_rows_v1" for d in docs):p.error("unsupported evidence bundle")
    as_of=int(datetime.now().timestamp()*1000)
    report=summarize([r for d in docs for r in d["rows"]],as_of)
    report["inputDigests"]=[hashlib.sha256(b).hexdigest() for b in raw]
    if a.output:
        with a.output.open("x") as f:json.dump(report,f,sort_keys=True,indent=2)
    print(json.dumps({**report,"sports":{s:{k:v for k,v in x.items() if k!="defense"} for s,x in report["sports"].items()}},sort_keys=True))

if __name__=="__main__":main()
