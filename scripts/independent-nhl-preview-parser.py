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
    roles=[]; blocked={(v["team"],v["playerId"]) for v in flags}; current=None; parts={}
    for tag,txt in parser.blocks:
        heading=[t for t in teams if M["fold"](txt) in (M["fold"](M["NICK"][t]+" projected lineup"),M["fold"](M["NAMES"][t]+" projected lineup"))]
        if len(heading)==1:
            current=heading[0];parts[current]=[];continue
        if not current:continue
        if re.match(r"^(Injured|Scratched|Suspended|Status report)\b",txt,re.I):
            current=None;continue
        if txt:parts[current].append(txt)
    # Require the complete usual 12 forwards, six defensemen and two goalies.
    for team,lines in parts.items():
        if len(lines)!=9:continue
        local=[]; valid=True
        for i,line in enumerate(lines):
            names=re.split(r"\s+(?:--|—|–|-)\s+",line.strip())
            want=3 if i<4 else 2 if i<7 else 1
            if len(names)!=want:valid=False;break
            for name in names:
                matches=ids.get((team,M["fold"](name)),[])
                if len(matches)!=1:valid=False;break
                p=matches[0];pos=str(p.get("position","")).upper()
                if (i>=7 and pos!="G") or (i<7 and pos=="G") or (team,p["playerId"]) in blocked:
                    valid=False;break
                if i>=4 and i<7 and pos!="D":valid=False;break
                if i<4 and pos not in ("F","C","L","R","LW","RW"):valid=False;break
                role="F"+str(i+1) if i<4 else "D"+str(i-3) if i<7 else "G"+str(i-6)
                local.append(dict(team=team,playerId=p["playerId"],gameId=g["id"],eventStartsAt=g["startTimeUTC"],reportedAt=modified,role=role))
            if not valid:break
        if valid and len(local)==20 and len({p["playerId"] for p in local})==20:roles.extend(local)
    return dict(rows=flags,projectedRoles=roles,unmatchedNames=unknown,reportedAt=modified)
if __name__=="__main__":
    print(json.dumps(parse(json.load(sys.stdin))))
