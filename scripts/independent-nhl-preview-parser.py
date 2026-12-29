#!/usr/bin/env python3
"""Parse league-published line projections, never a confirmed lineup."""
import datetime as D, json, re, runpy, sys
M=runpy.run_path("scripts/collect-nhl-official-preview-status.py")
def parse(x):
    g=x["game"]; now=M["stamp"](x["at"]); roster=x["roster"]
    flags,unknown=M["parse_report"](x["html"],g,roster,now)
    parser=M["Preview"]();parser.feed(x["html"])
    teams=[M["canonical"](g[k]) for k in ("away","home")]
    dates=[v for v in map(M["stamp"],parser.times+re.findall(r'"date(?:Published|Modified)"\s*:\s*"([^"]+)"',x["html"])) if v]
    modified=max(dates).isoformat()
    ids={}
    for p in roster:
        if isinstance(p.get("playerId"),int):
            ids.setdefault((M["canonical"](p["team"]),M["fold"](p["name"])),[]).append(p)
    roles=[]; blocked={(v["team"],v["playerId"]) for v in flags}; current=None; parts={}; repeated=set()
    for tag,txt in parser.blocks:
        heading=[t for t in teams if M["fold"](txt) in (M["fold"](M["NICK"][t]+" projected lineup"),M["fold"](M["NAMES"][t]+" projected lineup"))]
        if len(heading)==1:
            current=heading[0]
            if current in parts:repeated.add(current)
            parts[current]=[];continue
        if not current:continue
        if re.match(r"^(Injured|Scratched|Suspended|Status report)\b",txt,re.I):
            current=None;continue
        if txt:parts[current].append(txt)
    # Accept only the two exact 18-skater, two-goalie layouts. In an explicit
    # 11F/7D section the seventh defender has no named pairing: verify the
    # identity and position as part of the complete section but emit no role.
    shapes={
        (3,3,3,3,2,2,2,1,1): ("F1","F2","F3","F4","D1","D2","D3","G1","G2"),
        (3,3,3,2,2,2,2,1,1,1): ("F1","F2","F3","F4","D1","D2","D3",None,"G1","G2"),
    }
    for team,lines in parts.items():
        if team in repeated:continue
        groups=[re.split(r"\s+(?:--|—|–|-)\s+",line.strip()) for line in lines]
        shape=tuple(len(group) for group in groups); layout=shapes.get(shape)
        if layout is None:continue
        local=[]; seen=set(); valid=True
        for group,role in zip(groups,layout):
            want=role[0] if role else "D"
            for name in group:
                matches=ids.get((team,M["fold"](name)),[])
                if len(matches)!=1:valid=False;break
                p=matches[0];pos=str(p.get("position","")).upper();pid=p["playerId"]
                if (want=="G" and pos!="G") or (want=="D" and pos!="D") or (want=="F" and pos not in ("F","C","L","R","LW","RW")) or (team,pid) in blocked or pid in seen:
                    valid=False;break
                seen.add(pid)
                if role is not None:
                    local.append(dict(team=team,playerId=pid,gameId=g["id"],eventStartsAt=g["startTimeUTC"],reportedAt=modified,role=role))
            if not valid:break
        if valid and len(seen)==20:roles.extend(local)
    return dict(rows=flags,projectedRoles=roles,unmatchedNames=unknown,reportedAt=modified)
if __name__=="__main__":
    print(json.dumps(parse(json.load(sys.stdin))))
