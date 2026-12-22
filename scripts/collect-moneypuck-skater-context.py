#!/usr/bin/env python3
"""Bounded MoneyPuck published season player-game file intake; temporary restricted data only."""
import argparse,csv,hashlib,io,json,math,os,re,runpy,zipfile
from datetime import datetime,timezone,date
from pathlib import Path

ROOT=Path(__file__).resolve().parent
LEGACY=runpy.run_path(str(ROOT/"stage-moneypuck-game-archive.py"))
SOURCES={**LEGACY["SOURCES"],2026:"https://peter-tanner.com/moneypuck/downloads/seasonPlayersSummary/skaters/2026.zip"}
REQUIRED={"playerId","gameId","gameDate","playerTeam","opposingTeam","situation","icetime","I_F_xOnGoal","I_F_xGoals","I_F_shotsOnGoal","I_F_goals","I_F_highDangerShots"}
OPTIONAL={"onIceAgainstXg":"OnIce_A_xGoals","onIceAgainstHighDanger":"OnIce_A_highDangerShots"}
def numeric(row,key,integer=False):
    try:
        x=float(row.get(key,""))
        return int(x) if integer and math.isfinite(x) and x>=0 and x.is_integer() else (x if not integer and math.isfinite(x) and x>=0 else None)
    except (ValueError,TypeError,OverflowError): return None
def parse(data,season):
    rows=[];seen=set();counts={"nonRegular":0,"nonAll":0,"invalidRows":0,"schemaSkippedMembers":0,"duplicateKeys":0}
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        members=[m for m in z.infolist() if not m.is_dir() and m.filename.lower().endswith(".csv")]
        if not members or len(members)>2000 or sum(m.file_size for m in members)>450_000_000:raise ValueError("unsafe_zip")
        for member in members:
            with z.open(member) as f:
                reader=csv.DictReader(io.TextIOWrapper(f,encoding="utf-8-sig",newline=""))
                if not REQUIRED.issubset(reader.fieldnames or []):counts["schemaSkippedMembers"]+=1;continue
                for q in reader:
                    if q["situation"]!="all":counts["nonAll"]+=1;continue
                    game=q["gameId"].strip();player=q["playerId"].strip()
                    if not re.fullmatch(str(season)+r"02\d{4}",game):counts["nonRegular"]+=1;continue
                    try:
                        d=q["gameDate"].strip();day=datetime.strptime(d,"%Y%m%d" if re.fullmatch(r"\d{8}",d) else "%Y-%m-%d").date().isoformat()
                    except (TypeError,ValueError):counts["invalidRows"]+=1;continue
                    if not re.fullmatch(r"\d{7}",player) or int(day[:4]) not in (season,season+1):counts["invalidRows"]+=1;continue
                    team=q["playerTeam"].strip();opponent=q["opposingTeam"].strip()
                    if not re.fullmatch(r"[A-Z]{2,3}",team) or not re.fullmatch(r"[A-Z]{2,3}",opponent) or team==opponent:counts["invalidRows"]+=1;continue
                    vals={k:numeric(q,h,is_int) for k,h,is_int in [("toi","icetime",True),("sog","I_F_shotsOnGoal",True),("goals","I_F_goals",True),("xg","I_F_xGoals",False),("xOnGoal","I_F_xOnGoal",False),("highDanger","I_F_highDangerShots",True)]}
                    if any(v is None for v in vals.values()) or not 0<vals["toi"]<=3900 or vals["goals"]>vals["sog"]:counts["invalidRows"]+=1;continue
                    key=(game,player)
                    if key in seen:counts["duplicateKeys"]+=1;continue
                    seen.add(key);rows.append({"gameId":game,"playerId":player,"gameDate":day,"team":team,"opponent":opponent,**vals,**{k:numeric(q,h) for k,h in OPTIONAL.items()}})
    if counts["duplicateKeys"] or len(rows)<100:raise ValueError("duplicate_or_empty_valid_season")
    return rows,counts
def main():
    p=argparse.ArgumentParser();p.add_argument("--season",type=int,choices=sorted(SOURCES),required=True);p.add_argument("--output",required=True);a=p.parse_args()
    data=LEGACY["download"](SOURCES[a.season]);observed=datetime.now(timezone.utc).isoformat()
    rows,counts=parse(data,a.season)
    doc={"kind":"restricted_moneypuck_source_candidate_v1","season":a.season,"source":SOURCES[a.season],"attribution":"MoneyPuck.com","sourceSha256":hashlib.sha256(data).hexdigest(),"sourceBytes":len(data),"observedAt":observed,"historicalSourcePublicationClockVerified":False,"counts":counts,"rows":rows}
    with open(a.output,"x",encoding="utf-8") as out:json.dump(doc,out,separators=(",",":"),allow_nan=False)
    print(json.dumps({"status":"source_read","season":a.season,"validPlayerGames":len(rows),"games":len({r["gameId"] for r in rows}),"sourceBytes":len(data),"sourceSha256":doc["sourceSha256"],"counts":counts,"paidRequests":0}),flush=True)
if __name__=="__main__":
    try:main()
    except Exception as exc:
        print(json.dumps({"status":"moneypuck_source_held","reason":type(exc).__name__,"paidRequests":0}));raise SystemExit(1)
