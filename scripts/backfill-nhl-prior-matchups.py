import argparse, json, os, re, runpy
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
f=runpy.run_path(str(Path(__file__).with_name("backfill-independent-positions.py")))
get=f["get"]
def team(t, season, pairs):
    raw=get(f"https://api-web.nhle.com/v1/club-schedule-season/{t}/{season}")
    prefix=str(season)[:4]+"02"
    results={}
    for g in json.loads(raw)["games"]:
        clubs=(g["homeTeam"]["abbrev"],g["awayTeam"]["abbrev"])
        eid=str(g["id"])
        if (g.get("season")!=season or g.get("gameType")!=2 or g.get("gameState") not in ("OFF","FINAL") or not re.fullmatch(prefix+r"\d{4}",eid)
                or not any(t in pair and set(pair)==set(clubs) for pair in pairs)):
            continue
        if eid in results:raise ValueError("duplicate")
        results[eid]=(clubs,g["startTimeUTC"],f["digest"](raw))
    return t,results

def verify(item):
    eid,clubs,start,sources=item
    box=get(f"https://api-web.nhle.com/v1/gamecenter/{eid}/boxscore")
    proofs={}
    data={}
    for key,metrics in (("summary",{"sog":"shots","goals":"goals","points":"points","assists":"assists"}),
                        ("realtime",{"hits":"hits","blockedShots":"blockedShots"})):
        raw=get(f"https://api.nhle.com/stats/rest/en/skater/{key}?isAggregate=false&isGame=true&limit=50&cayenneExp=gameId%3D{eid}")
        proofs[key]=f["digest"](raw)
        data[key]=f["nhl_stat_report"](json.loads(raw),eid,metrics)
    entry=dict(event=dict(eventId=eid,startAt=start,completed=True,namespace="nhl:official",teams=[{"abbr":c} for c in clubs]),rows=[])
    found=f["nhl_extended"](entry,json.loads(box),data["summary"],data["realtime"])
    return [{**{k:v for k,v in row.items() if k!="values"},"metric":m,"value":v,"period":"full_game","appeared":True,
             "roleVerified":True,"roleDigest":f["digest"](box),"archiveDigest":f["digest"](box),"sourceScheduleDigests":sources,
             "corroborationDigest":proofs["realtime" if m in ("hits","blockedShots") else "summary"]}
            for row in found for m,v in row["values"].items()]
def prior_games(schedules, pairs):
    work=[]
    used=set()
    for a,b in pairs:
        for eid,(clubs,start,src) in schedules[a].items():
            if set(clubs)!={a,b}:continue
            agreement=schedules[b].get(eid)
            if not agreement or agreement[:2]!=(clubs,start):continue
            if eid in used:raise ValueError("duplicate_game_scope")
            used.add(eid)
            work.append((eid,clubs,start,[src,agreement[2]]))
    return work

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--pair",action="append",required=True,help="exact official TEAM:OPP abbreviations")
    p.add_argument("--season",type=int,choices=[20242025,20252026],default=20252026)
    p.add_argument("--output",type=Path)
    a=p.parse_args()
    if len(a.pair)>4 or any(not re.fullmatch(r"[A-Z]{2,3}:[A-Z]{2,3}",v) for v in a.pair):
        p.error("use one to four exact team pairs")
    root=Path(__file__).resolve().parents[1]
    if a.output and a.output.resolve().is_relative_to(root):p.error("keep player rows outside checkout")
    pairs=[tuple(sorted(x.split(":"))) for x in a.pair]
    if len(set(pairs))!=len(pairs) or any(t==opp for t,opp in pairs):p.error("duplicate or self matchup")
    queries={t for pair in pairs for t in pair}
    with ThreadPoolExecutor(max_workers=4) as pool:
        schedules=dict(pool.map(lambda t:team(t,a.season,pairs),sorted(queries)))
        work=prior_games(schedules,pairs)
        if not work:raise ValueError("no mutually verified prior games")
        rows=[r for rr in pool.map(verify,work) for r in rr]
    stamp=datetime.now(timezone.utc)
    for r in rows:r["knownAt"]=r["roleKnownAt"]=int(stamp.timestamp()*1000)
    if not rows:raise ValueError("no verified prior skaters")
    if a.output:
        with os.fdopen(os.open(a.output,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w") as w:
            json.dump(dict(kind="independent_backfilled_role_rows_v1",observedAt=stamp.isoformat(),rows=rows),w)
    print(json.dumps(dict(matchedGames=len({r["event"] for r in rows}),matchups=pairs,
                          appearances=len({(r["event"],r["id"]) for r in rows}),rows=len(rows),
                          paidRequests=0,modelApproved=False)))

if __name__=="__main__":main()
