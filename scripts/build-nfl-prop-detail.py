#!/usr/bin/env python3
"""Derive public research data, with full-game receipt checks before splitting periods."""
import argparse
import hashlib
import json
import math
import re
import runpy
import subprocess
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

BASE=Path(__file__).resolve().parents[1]
HEALTH="data/pickfinder-public-nfl-history-health.json"
NATIVE_DIR="research/pickfinder-public-nfl-v1/season"
PERIODS={"Full game":(1,2,3,4,5),"1st half":(1,2),"2nd half":(3,4),
         "1st quarter":(1,),"2nd quarter":(2,),"3rd quarter":(3,),"4th quarter":(4,)}
ROLES={"WR","TE","RB","FB","QB"}
FIELDS="game_id play_id season_type week qtr posteam defteam play_type pass_attempt rush_attempt sack qb_scramble complete_pass receiver_player_id passer_player_id rusher_player_id air_yards pass_location yardline_100 game_date".split()
ALIASES={"LA":"LAR","JAC":"JAX","WSH":"WAS","AZ":"ARI"}
def club(x):return ALIASES.get(x,x)
def zone(depth,direction):
    if type(depth) not in (int,float) or not math.isfinite(depth) or direction not in ("left","middle","right"):return None
    tier="behind" if depth<0 else "short" if depth<10 else "intermediate" if depth<20 else "deep"
    return f"{tier}_{direction}"
def red(yardline):return type(yardline) in (int,float) and 0<yardline<=20
def compact(mapper,qs):return sum(mapper.get(q,0) for q in qs)

def read_current_native(root,ref,at,pinned):
    """Select a real immutable active-season receipt at the same resolved Git revision."""
    # Resolve once: a moving branch must not switch the health and archive reads.
    commit=subprocess.check_output(["git","rev-parse","--verify",ref+"^{commit}"],cwd=root,text=True).strip()
    health=json.loads(subprocess.check_output(["git","show",commit+":"+HEALTH],cwd=root))
    def clock(value):
        if not isinstance(value,str):raise ValueError("native_receipt_clock")
        d=datetime.fromisoformat(value.replace("Z","+00:00"))
        if d.tzinfo is None:raise ValueError("native_receipt_clock")
        return d
    now=clock(at)
    generated=clock(health.get("generatedAt"))
    h=health.get("seasons",{}).get("2026",{})
    dg=h.get("archiveDigest")
    if (health.get("kind")!="public_nfl_native_history_health_v1" or
        health.get("privateRepoUsed") is not False or health.get("modelApproved") is not False or
        h.get("status")!="observed" or not isinstance(dg,str) or not re.fullmatch(r"[0-9a-f]{64}",dg)):
        raise ValueError("native_health_unverified")
    native=pinned(root,f"{NATIVE_DIR}/{dg}.json",commit,dg)
    observed=clock(native.get("observedAt"))
    # Current publication cannot issue today's clock for a stale pinned receipt.
    if not 0<=(now-generated).total_seconds()<=48*3600 or not 0<=(now-observed).total_seconds()<=48*3600 or observed>generated:
        raise ValueError("native_receipt_stale_or_future")
    if (native.get("kind")!="nflverse_public_native_history_v1" or native.get("season")!=2026 or
        native.get("pregameRosterStatusVerified") is not False or native.get("originalPlatformSettlementVerified") is not False):
        raise ValueError("native_receipt_scope")
    games,players,rosters=(native.get(k) for k in ("games","playerRows","rosters"))
    if not all(isinstance(v,list) for v in (games,players,rosters)) or any(not isinstance(g,dict) for g in games):
        raise ValueError("native_receipt_schema")
    ids=[g.get("gameId") for g in games]
    if any(not isinstance(k,str) or not re.fullmatch(r"2026_\d{1,2}_[A-Z]{2,3}_[A-Z]{2,3}",k) for k in ids) or len(set(ids))!=len(ids):
        raise ValueError("native_game_identity")
    finals=[g for g in games if g.get("completedScoreObserved") is True]
    if any(type(g.get("completedScoreObserved")) is not bool or g.get("season")!=2026 for g in games) or any(clock(g.get("startAt"))>=observed for g in finals):
        raise ValueError("native_final_scope")
    for k,count in (("games",len(games)),("finalGames",len(finals)),("playerRows",len(players)),("rosterIds",len(rosters))):
        if type(h.get(k)) is not int or h[k]!=count or count<=0:raise ValueError("native_health_count_mismatch")
    if type(h.get("completeHistoricalSeason")) is not bool or native.get("completeHistoricalSeason") is not h.get("completeHistoricalSeason"):
        raise ValueError("native_health_season_mismatch")
    return native,dg,health["generatedAt"]

def build(native,plays,participation,observed):
    games={g["gameId"]:g for g in native["games"] if g["completedScoreObserved"]}
    weekly=defaultdict(dict)
    duplicate=set()
    for p in native["playerRows"]:
        g=games.get(p["gameId"]); t,o=club(p["team"]),club(p["opponent"])
        if not g or p["week"]!=g["week"] or p["gameStartAt"]!=g["startAt"] or t==o or {t,o}!={club(g["home"]),club(g["away"])}:continue
        k=(p["gameId"],t)
        if p["playerId"] in weekly[k]:duplicate.add(k)
        weekly[k][p["playerId"]]=p
    roles={(r["event"],r["team"],r["id"]):r["role"] for r in participation if r.get("offenseSnaps",0)>0 and r["role"] in ROLES}
    matched_snaps={(r["event"],r["team"],r["id"]):r["offenseSnaps"] for r in participation if r.get("offenseSnaps",0)>0 and r["role"] in ROLES}
    pass_plays=defaultdict(Counter);rush=defaultdict(Counter);totals=defaultdict(Counter);redzones=defaultdict(Counter)
    players=defaultdict(lambda:defaultdict(lambda:defaultdict(Counter)))
    segments=defaultdict(lambda:defaultdict(lambda:defaultdict(Counter)))
    qb=defaultdict(lambda:defaultdict(Counter));carries=defaultdict(lambda:defaultdict(Counter))
    quarters=defaultdict(set); seen=set(); quarantine=set()
    for p in plays:
        eid=p["game_id"];g=games.get(eid);q=p["qtr"]
        if not g or p["season_type"]!="REG" or p["week"]!=g["week"]:continue
        if p["play_id"] is None or (eid,p["play_id"]) in seen:quarantine.add(eid);continue
        seen.add((eid,p["play_id"]))
        if q not in (1,2,3,4,5):continue
        quarters[eid].add(q)
        t,o=club(p["posteam"]),club(p["defteam"])
        if t==o or {t,o}!={club(g["home"]),club(g["away"])} or p["play_type"]=="no_play":continue
        k=eid,t
        if p["pass_attempt"]==1 or p["sack"]==1 or p["qb_scramble"]==1:
            pass_plays[k][q]+=1
        elif p["rush_attempt"]==1:
            rush[k][q]+=1
        if p["rush_attempt"]==1 and p.get("rusher_player_id"):
            run=carries[k][p["rusher_player_id"]];run["n"]+=1;run["rz"]+=int(red(p["yardline_100"]))
        if p["pass_attempt"]!=1 or p["sack"]==1:continue
        if p.get("passer_player_id") and p["complete_pass"] in (0,1):
            a=qb[k][p["passer_player_id"]];a["n"]+=1;a["c"]+=int(p["complete_pass"])
            cell=zone(p["air_yards"],p["pass_location"])
            if cell:
                a[cell+"t"]+=1;a[cell+"r"]+=int(p["complete_pass"])
        pid=p["receiver_player_id"]
        if not isinstance(pid,str) or not re.fullmatch(r"\d{2}-\d{7}",pid):
            if p["complete_pass"]==1:quarantine.add(eid)
            continue
        if p["complete_pass"] not in (0,1):quarantine.add(eid);continue
        c=players[k][pid][q];c["t"]+=1;c["r"]+=int(p["complete_pass"])
        totals[k][q]+=1
        if red(p["yardline_100"]):c["rz"]+=1;redzones[k][q]+=1
        cell=zone(p["air_yards"],p["pass_location"])
        if cell:
            z=segments[k][pid][q]
            z[cell+"t"]+=1;z[cell+"r"]+=int(p["complete_pass"])
    side_rows=[]; log_rows=[]; defense=[]
    for k,pmap in weekly.items():
        eid,t=k;g=games[eid]
        if eid in quarantine or k in duplicate or not {1,2,3,4}<=quarters[eid]:continue
        observed_players=players[k]
        # Compare every weekly receiver and every PBP identity, including zero-catch targets.
        ids=set(pmap)|set(observed_players)
        exact=set()
        evidence_failed=False
        for pid in ids:
            pm=pmap.get(pid); observed_counts=observed_players.get(pid,{})
            t_count=sum(x["t"] for x in observed_counts.values()); r_count=sum(x["r"] for x in observed_counts.values())
            stats=pm["stats"] if pm else {}
            expected=(stats.get("targets"),stats.get("receptions"))
            if expected!=(t_count,r_count):
                if t_count or r_count or any(v not in (None,0) for v in expected):evidence_failed=True
                continue
            if expected==(0,0) and (eid,t,pid) not in roles:continue
            exact.add(pid)
        if evidence_failed or not exact or not sum(totals[k].values()):continue
        o=club(g["away"] if t==club(g["home"]) else g["home"])
        start=g["startAt"]
        def matched(source,fields,keys):
            for pid in set(pmap)|set(source):
                counts=source.get(pid,Counter())
                stats=pmap.get(pid,{}).get("stats",{})
                if any(stats.get(f,0)!=counts[k] for f,k in zip(fields,keys)):return None
            return [[pid,pmap[pid]["name"],dict(a)] for pid,a in sorted(source.items()) if pid in pmap and pmap[pid].get("name")]
        passers=matched(qb[k],("attempts","completions"),("n","c"))
        rushers=matched(carries[k],("carries",),("n",))
        for period,qs in PERIODS.items():
            role_tot=Counter({r:0 for r in sorted(ROLES)})
            rec=0;classified=True;teamzones=Counter();athletes=[]
            for pid in sorted(exact):
                role=roles.get((eid,t,pid)); pm=pmap[pid]; name=pm.get("name")
                data=Counter()
                for q in qs:data.update(observed_players.get(pid,{}).get(q,{}))
                z=Counter()
                for q in qs:z.update(segments[k].get(pid,{}).get(q,{}))
                teamzones.update(z);rec+=data["r"]
                if role:role_tot[role]+=data["r"]
                elif data["t"]:classified=False
                if not name or (not data["t"] and not role):continue
                row=dict(sport="NFL",market="Receptions",period=period,playerId=pid,player=name,
                         opponent=o,venue="home" if t==club(g["home"]) else "away",eventId=eid,eventAt=start,
                         season="2026",availableAt=observed,status="played",value=data["r"])
                log_rows.append(row)
                athletes.append([pid,name,role,data["t"],data["r"],data["rz"],dict(z)])
            defense.append([eid,o,period,rec,dict(role_tot) if classified else None,dict(teamzones)])
            side_rows.append([eid,t,o,start,period,compact(pass_plays[k],qs),compact(rush[k],qs),
                              compact(totals[k],qs),compact(redzones[k],qs),athletes,
                              {"passers":passers,"rushers":rushers} if period=="Full game" else None])
    return log_rows,side_rows,defense

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--git-dir",type=Path,default=BASE)
    p.add_argument("--ref",default="HEAD")
    p.add_argument("--pbp",type=Path,required=True)
    p.add_argument("--roster",type=Path,required=True)
    p.add_argument("--snaps",type=Path,required=True)
    p.add_argument("--players",type=Path,required=True)
    p.add_argument("--output",type=Path,required=True)
    a=p.parse_args()
    import pyarrow.parquet as pq
    helper=runpy.run_path(str(BASE/"scripts/backfill-independent-positions.py"))
    at=datetime.now(timezone.utc).isoformat().replace("+00:00","Z")
    native,native_digest,health_at=read_current_native(a.git_dir,a.ref,at,helper["pinned"])
    roles=a.roster.read_bytes();snaps=a.snaps.read_bytes();ids=a.players.read_bytes()
    participation,_=helper["nfl"](native,helper["nfl_roles"](roles,2026,native_digest),snaps,ids,
          native_digest=native_digest,role_digest=helper["digest"](roles),expanded=True)
    raw=a.pbp.read_bytes()
    rows,teams,defense=build(native,pq.read_table(a.pbp,columns=FIELDS).to_pylist(),participation,at)
    if not rows or len({v[1] for v in defense})!=32:raise ValueError("incomplete_league")
    packet=dict(kind="independent_nfl_receptions_detail_v1",source="nflverse 2026 PBP and weekly stats · PFR snapshots via nflverse",
                season="2026",observedAt=at,sourceDigest=hashlib.sha256(raw).hexdigest(),nativeDigest=native_digest,
                nativeObservedAt=native["observedAt"],nativeHealthGeneratedAt=health_at,
                roleDigest=hashlib.sha256(roles).hexdigest(),snapDigest=hashlib.sha256(snaps).hexdigest(),
                identityDigest=hashlib.sha256(ids).hexdigest(),teamRows=teams,defenseRows=defense,
                caveat="Counts are historical for confirmed game appearances or observed targets. A count of zero in a period does not establish a snap in that period.")
    with a.output.open("x") as fh:json.dump(packet,fh,separators=(",",":"))
    counts=Counter(x[4] for x in teams); strata=Counter(x[2] for x in defense if x[4] is not None)
    strange=[r["value"] for r in sorted(rows,key=lambda r:r["eventAt"],reverse=True)
             if r["period"]=="1st half" and r["player"]=="Brenton Strange"][:10]
    print(json.dumps(dict(games=len({r["eventId"] for r in rows}),playerPeriodRows=len(rows),defenses=32,
                    fullyClassifiedDefenseSamples=dict(strata),teamGamePeriods=dict(counts),
                    strangeHistorical1H=strange,paidRequests=0,liveOffersVerified=0)))

if __name__=="__main__":main()
