#!/usr/bin/env python3
"""Export a restricted starter-only packet from the independent pinned NBA/ESPN boxes."""
import argparse
import json
import os
import runpy
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

ROLES = {"PG", "SG", "SF", "PF", "C"}
S = Path(__file__).resolve().parent

def packet(rows, source_digests, observed):
    start_year = observed.year - (observed.month < 8)
    prefix = "002" + str(start_year % 100).zfill(2)
    earliest = int(observed.timestamp()*1000) - 60*86400000
    sides = defaultdict(list)
    for r in rows:
        event = str(r["event"]).zfill(10)
        if not event.startswith(prefix) or r["start"] < earliest:
            continue
        if r.get("exact") not in ROLES or r.get("exactLabelSource") != "matched_box":
            continue
        points = r["values"].get("points")
        minutes = r.get("volume")
        if type(points) is not int or points < 0 or type(minutes) not in (int,float) or not 0 < minutes <= 75:
            continue
        if r["start"] >= observed.timestamp()*1000 or r.get("exactAfter",0) > observed.timestamp()*1000:
            continue
        fields=("points","rebounds","assists","threePointersMade","steals","blocks","turnovers")
        stats={m:r["values"][m] for m in fields if type(r["values"].get(m)) is int and r["values"][m]>=0}
        for name,parts in dict(pra=("points","rebounds","assists"),pr=("points","rebounds"),pa=("points","assists"),ra=("rebounds","assists")).items():
            if all(k in stats for k in parts):stats[name]=sum(stats[k] for k in parts)
        sides[(event, r["team"])].append(dict(eventId=event,playerId=str(r["id"]),team=r["team"],opponent=r["opp"],
          startAt=datetime.fromtimestamp(r["start"]/1000,timezone.utc).isoformat().replace("+00:00","Z"),
          position=r["exact"],stats=stats,minutes=minutes))
    qualified=[]
    for a in sides.values():
        if len(a)==5 and {r["position"] for r in a}==ROLES and len({r["playerId"] for r in a})==5 and len({(r["opponent"],r["startAt"]) for r in a})==1:
            qualified.extend(a)
    return dict(kind="independent_court_ice_position_packet_v2",sport="NBA",
        observedAt=observed.isoformat().replace("+00:00","Z"),sourceDigests=sorted(set(source_digests)),rows=qualified)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--input-dir",type=Path,required=True,help="Already-downloaded pinned public NBA/ESPN inputs")
    p.add_argument("--output",type=Path,required=True)
    a=p.parse_args()
    if a.output.resolve().is_relative_to(S.parent):p.error("keep evidence outside checkout")
    observed=datetime.now(timezone.utc)
    # Reuse the existing independent box/stat rechecks and explicit starter-role evidence.
    m=runpy.run_path(str(S/"nba-nfl-expanded-market-models.py"))
    rows=m["nba"](a.input_dir,int(observed.timestamp()*1000))
    archives=m["HOOPS"]["SOURCE"]["ARCHIVES"]
    stats=packet(rows,[x[3] for x in archives.values()],observed)
    if stats["rows"]:
        with os.fdopen(os.open(a.output,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),"w") as f:json.dump(stats,f)
    print(json.dumps(dict(status="nba_exact_starter_cohorts_ready" if stats["rows"] else "no_eligible_current_season_exact_position_cohorts",
        rows=len(stats["rows"]),games=len({r["eventId"] for r in stats["rows"]}),paidRequests=0,rawRowsPublished=0)))

if __name__=="__main__":main()
