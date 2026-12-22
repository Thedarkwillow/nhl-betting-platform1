#!/usr/bin/env python3
"""Research-only source coverage, no probabilities, records, or commercial redistribution.
Charting by FTN Data (CC BY-SA 4.0); nflverse PBP (CC BY 4.0).
Exact source IDs only. Schedule/final verification and V5 feature evaluation are separate.
"""
import csv,gzip,hashlib,io,json,urllib.request,sys
from collections import Counter
from datetime import datetime,timezone
BASE="https://github.com/nflverse/nflverse-data/releases/download/"
CONTROL_LINEAGE="nflverse_player_team_stats_same_pbp_workflow"
def download(path,cap):
    url=BASE+path
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Prop-Nexus-source-coverage-research/1.0"}),timeout=60) as r:
        if r.status!=200: raise ValueError("source_http")
        b=r.read(cap+1)
    if not b or len(b)>cap: raise ValueError("source_size")
    return b
def integer(s):
    try:
        n=float(s)
        return int(n) if n.is_integer() else None
    except (TypeError,ValueError,OverflowError): return None
def rows(data,required):
    r=csv.DictReader(io.TextIOWrapper(io.BytesIO(data),encoding="utf-8-sig",newline=""))
    if not required.issubset(r.fieldnames or []): raise ValueError("required_columns_missing")
    return r
def audit(pbp,ftn,controls=None,pbp_digest=None):
    expected=set();bad=set();chart={};dupes=set();counts=Counter();official=set()
    # A matching digest establishes consistency with the exact archived PBP source.
    # The archived player/team controls come from the same nflverse PBP workflow;
    # neither a separately published official final nor FTN tag truth is established.
    aliases={};pairs={}
    if controls is not None:
        if controls.get("kind")!="restricted_ftn_official_final_controls_v1" or controls.get("researchOnly") is not True or controls.get("modelApproved") is not False or controls.get("controlLineage")!=CONTROL_LINEAGE or controls.get("independentOfficialFinalVerified") is not False: raise ValueError("control_contract")
        aliases=controls["aliases"]
        for packet in controls["packets"]:
            if packet["sourceDigest"]!=pbp_digest:continue
            for pair in packet["pairs"]:
                a,b=pair["teams"]
                if a["team"]==b["team"] or a["opponent"]!=b["team"] or b["opponent"]!=a["team"] or a["startAt"]!=b["startAt"]:raise ValueError("control_pair")
                k=pair["game"];v=sorted([(a["team"],a["opponent"],a["startAt"],a["attempts"],a["carries"]),(b["team"],b["opponent"],b["startAt"],b["attempts"],b["carries"])])
                if k in pairs and pairs[k]!=v:raise ValueError("conflicting_control")
                pairs[k]=v
    fields={"game_id","play_id","season_type","qb_dropback","play_type","two_point_attempt","defteam","posteam"}
    for p in rows(pbp,fields):
        if p["season_type"]!="REG" or integer(p["qb_dropback"])!=1 or p["play_type"] not in ("pass","run") or integer(p.get("no_play")) not in (None,0) or integer(p["two_point_attempt"])!=0:continue
        if not p["defteam"] or not p["posteam"] or p["defteam"]==p["posteam"]:continue
        play=integer(p["play_id"])
        if play is None or not p["game_id"]:continue
        k=p["game_id"],play
        if k in expected:bad.add(k)
        expected.add(k)
        if p["game_id"] in pairs:
            offense=aliases.get(p["posteam"].strip().upper());defense=aliases.get(p["defteam"].strip().upper())
            if any(t[0]==offense and t[1]==defense for t in pairs[p["game_id"]]):official.add(k)
    cfields={"nflverse_game_id","nflverse_play_id","n_blitzers","n_pass_rushers"}
    for c in rows(ftn,cfields):
        counts["chartRows"]+=1
        play=integer(c["nflverse_play_id"]);k=c["nflverse_game_id"],play
        if k not in expected:continue
        if k in chart:dupes.add(k)
        chart[k]=(integer(c["n_blitzers"]),integer(c["n_pass_rushers"]))
    for k in expected:
        if k in bad or k in dupes:counts["duplicateOrConflict"]+=1;continue
        if k not in chart:counts["missingChart"]+=1;continue
        bl,ru=chart[k]
        if bl is None or ru is None:counts["missingField"]+=1;continue
        if not 0<=bl<=ru<=11:counts["impossibleField"]+=1;continue
        counts["validJoinedFields"]+=1
        if k in official:counts["officialSubsetValidJoinedFields"]+=1
    return {"officialFinalGameTeamReconciliation":{"status":"matching_source_digest_same_publisher_game_team_subset" if official else ("no_matching_verified_subset" if controls is not None else "not_requested"),"controlLineage":CONTROL_LINEAGE if controls is not None else None,"independentOfficialFinalVerified":False,"games":len({k[0] for k in official}),"expectedDropbacks":len(official),"validJoinedFields":counts["officialSubsetValidJoinedFields"],"coverageFraction":counts["officialSubsetValidJoinedFields"]/len(official) if official else None,"chartTagsIndependentlyVerified":False},"expectedPbpDropbacks":len(expected),**{k:counts[k] for k in ["chartRows","duplicateOrConflict","missingChart","missingField","impossibleField","validJoinedFields"]},"coverageFraction":counts["validJoinedFields"]/len(expected) if expected else None}
def main():
    ftn=download("ftn_charting/ftn_charting_2026.csv",20_000_000)
    pbp=download("pbp/play_by_play_2026.csv.gz",30_000_000)
    with gzip.GzipFile(fileobj=io.BytesIO(pbp)) as z: plain=z.read(200_000_001)
    if len(plain)>200_000_000:raise ValueError("decompressed_size")
    controls=None
    if len(sys.argv)>2:raise ValueError("control_argument")
    if len(sys.argv)==2:
        with open(sys.argv[1],encoding="utf-8") as f:controls=json.load(f)
    results=audit(plain,ftn,controls,hashlib.sha256(pbp).hexdigest())
    if not results["expectedPbpDropbacks"] or not results["chartRows"]:raise ValueError("empty_source")
    print(json.dumps({"kind":"nfl_ftn_source_coverage_research_v1","observedAt":datetime.now(timezone.utc).isoformat(),"source":"FTN Data / nflverse","chartLicense":"CC BY-SA 4.0","pbpLicense":"CC BY 4.0","chartSha256":hashlib.sha256(ftn).hexdigest(),"pbpGzipSha256":hashlib.sha256(pbp).hexdigest(),"researchOnly":True,"independentOfficialFinalVerified":False,"modelApproved":False,"paidRequests":0,**results},sort_keys=True))
if __name__=="__main__":
    try:main()
    except Exception as e:
        print(json.dumps({"status":"source_audit_failed","reason":type(e).__name__,"paidRequests":0}));sys.exit(1)
