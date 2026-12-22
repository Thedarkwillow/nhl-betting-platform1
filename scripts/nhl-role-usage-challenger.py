#!/usr/bin/env python3
"""Full-game skater context from public NHL reports and committed official final event scopes."""
import argparse, json, math, os, re, runpy, subprocess
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from statistics import mean, median
from urllib.parse import urlencode

S=Path(__file__).resolve().parent
H=runpy.run_path(str(S/"backfill-independent-positions.py"))
FIT=runpy.run_path(str(S/"nba-nfl-expanded-market-models.py"))["scores"]
AUX=runpy.run_path(str(S/"verified-auxiliary-prop-features.py"))["odds_movement"]
REPORTS={"summary":"skater/summary","rt":"skater/realtime","ice":"skater/timeonice","pp":"skater/powerplay","team":"team/summary"}
MARKETS=("shotsOnGoal","goals","assists","points","powerPlayPoints","hits","blocks","shotAttempts","iceMinutes","powerPlayMinutes")
FORM=("last5","last10","lineMeanGap","lineMedianGap")
USAGE=("toi","toiMedian","ppToi","historyAttempts","attempts60","sogPerAttempt")
MATCH=("oppSog","oppAttempts","positionAllowed","h2hGap")

def retained(root,ref,limit):
    paths=subprocess.check_output(["git","ls-tree","-r","--name-only",ref,H["NHL_ARCHIVE"]],cwd=root,text=True).splitlines()
    grouped=defaultdict(list)
    for p in paths:
        digest=Path(p).stem
        doc=H["pinned"](root,p,ref,digest)
        if doc.get("kind")!="nhl_official_recent_final_stats_v1":continue
        for g in doc["games"]:
            e=g["event"];eid=e["eventId"]
            start=H["stamp"](e.get("startAt"));known=H["stamp"](g.get("observedAt"))
            if e.get("namespace")!="nhl:official" or e.get("status")!="post" or e.get("completed") is not True or not re.fullmatch(r"202602\d{4}",eid) or not start or not known or start>=known:continue
            clubs={t.get("homeAway"):t.get("abbr") for t in e["teams"]}
            if set(clubs)!={"home","away"} or len(set(clubs.values()))!=2 or not all(re.fullmatch("[A-Z]{2,3}",c or "") for c in clubs.values()):continue
            grouped[eid].append((g,digest))
    selected=H["balanced_nhl_ids"](grouped,limit)
    out={}
    for eid in selected:
        facts=grouped[eid]
        def scope(g):
            return (g["event"]["startAt"],tuple(sorted((t["homeAway"],t["abbr"]) for t in g["event"]["teams"])))
        if len({scope(g) for g,_ in facts})!=1:continue
        g,_=facts[0];start,clubs=scope(g)
        out[int(eid)]=dict(start=int(H["stamp"](start)*1000),clubs={"H":dict(clubs)["home"],"R":dict(clubs)["away"]},
                          retainedDigests=sorted({d for _,d in facts}),retainedMetrics=H["retained_nhl_metrics"](facts))
    return out

def read_reports(ids,fetch=H["get"]):
    packs={}; hashes={}
    for tag,endpoint in REPORTS.items():
        url="https://api.nhle.com/stats/rest/en/"+endpoint+"?"+urlencode(dict(isAggregate="false",isGame="true",limit=100,
            cayenneExp="gameId in ("+",".join(str(g) for g in ids)+")"))
        buf=fetch(url);doc=json.loads(buf);rows=doc.get("data")
        if not isinstance(rows,list) or len(rows)!=doc.get("total") or any(x.get("gameId") not in ids for x in rows):
            raise ValueError("incomplete or extraneous league report")
        packs[tag]=rows;hashes[tag]=H["digest"](buf)
    return packs,hashes

def validnum(x):
    return type(x) in (int,float) and math.isfinite(x) and x>=0

def as_count(x):
    return int(x) if validnum(x) and int(x)==x else None

def linked_skater(rows,club,opp):
    if any(r.get("teamAbbrev")!=club or r.get("opponentTeamAbbrev")!=opp or r.get("gamesPlayed")!=1 for r in rows):return None
    if len({(r.get("gameDate"),r.get("homeRoad"),r.get("positionCode")) for r in rows})!=1:return None
    summary,rt,ice,pp=rows;pos=summary.get("positionCode")
    if pos not in ("C","L","R","D"):return None
    toi=as_count(ice.get("timeOnIce"));pt=as_count(ice.get("ppTimeOnIce"))
    if (not toi or toi>4200 or pt is None or pt>toi or summary.get("timeOnIcePerGame")!=toi or
        rt.get("timeOnIcePerGame")!=toi or pp.get("ppTimeOnIce")!=pt):return None
    sog,g,a,ptot,ppp,hit,block,att,miss,own_block=map(as_count,(summary.get("shots"),summary.get("goals"),summary.get("assists"),summary.get("points"),
         summary.get("ppPoints"),rt.get("hits"),rt.get("blockedShots"),rt.get("totalShotAttempts"),rt.get("missedShots"),rt.get("shotAttemptsBlocked")))
    if None in (sog,g,a,ptot,ppp,hit,block,att,miss,own_block):return None
    if (g>sog or ptot!=g+a or ppp>ptot or pp.get("ppPoints")!=ppp or (not pt and ppp) or
        att!=sog+miss+own_block):return None
    return dict(role=pos,toi=toi,pp=pt,shotsOnGoal=sog,goals=g,assists=a,points=ptot,powerPlayPoints=ppp,
                hits=hit,blocks=block,shotAttempts=att,iceMinutes=toi/60,powerPlayMinutes=pt/60)

def reconciled_game(eid,scope,reports):
    clubs=scope["clubs"];sx={}
    for t in reports["team"]:
        if t["gameId"]!=eid:continue
        side=t.get("homeRoad")
        if side not in clubs or side in sx or t.get("opponentTeamAbbrev")!=clubs["R" if side=="H" else "H"] or t.get("gamesPlayed")!=1:return [],{}
        sx[side]=t
    if set(sx)!={"H","R"}:return [],{}
    if not sx["H"].get("gameDate") or sx["H"]["gameDate"]!=sx["R"].get("gameDate"):return [],{}
    t=H["stamp"](sx["H"]["gameDate"]+"T00:00:00Z")
    if not t or abs(t*1000-scope["start"])>36*3600000:return [],{}
    if any(as_count(sx[side].get("shotsForPerGame")) is None or
           sx[side].get("shotsForPerGame")!=sx[other].get("shotsAgainstPerGame") for side,other in (("H","R"),("R","H"))):return [],{}
    src={}
    for k in ("summary","rt","ice","pp"):
        a={}
        for s in reports[k]:
            if s["gameId"]!=eid:continue
            p=s.get("playerId")
            if type(p) is not int or p<=0 or p in a:return [],{}
            a[p]=s
        src[k]=a
    out=[]
    for p,s in src["summary"].items():
        side=s.get("homeRoad")
        if side not in clubs or s.get("gameDate")!=sx[side]["gameDate"]:continue
        rows=[src[k].get(p) for k in ("summary","rt","ice","pp")]
        club,opp=clubs[side],clubs["R" if side=="H" else "H"]
        proof=linked_skater(rows,club,opp) if all(rows) else None
        if proof:
            both=(("shotsOnGoal","sog"),("points","points"),("goals","goals"),("assists","assists"),("blocks","blockedShots"),("hits","hits"))
            known=scope.get("retainedMetrics",{})
            if any(known.get((str(p),club,n),set())-{proof[k]} for k,n in both):continue
            out.append(dict(game=eid,id=p,team=club,opp=opp,start=scope["start"],**proof))
    defense={}
    for side in ("H","R"):
        offense=clubs[side];other=clubs["R" if side=="H" else "H"]
        players=[p for p in out if p["team"]==offense]
        # All dressed skaters plus the independent team shots total.
        if len(players)==18 and sum(p["shotsOnGoal"] for p in players)==sx[side]["shotsForPerGame"]:
            defense[other]=dict(game=eid,start=scope["start"],defendingTeam=other,players=players,sog=int(sx[side]["shotsForPerGame"]),
                                attempts=sum(p["shotAttempts"] for p in players))
    return out,defense

def load(root,ref,limit,fetch=H["get"], *, evidence_digests=None):
    from concurrent.futures import as_completed
    scopes=retained(root,ref,limit)
    eids=list(scopes)
    pairs=[eids[i:i+2] for i in range(0,len(eids),2)]
    rows=[]; defense=[];errors=Counter();digests=set()
    def pull(ids):
        reports,hs=read_reports(ids,fetch)
        results=[reconciled_game(eid,scopes[eid],reports) for eid in ids]
        return results,hs
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures=[pool.submit(pull,ids) for ids in pairs]
        for f in as_completed(futures):
            try: games,hs=f.result()
            except Exception as e:
                errors[(type(e).__name__+":"+str(getattr(e,"code","")))]+=1;continue
            for p,d in games:
                rows.extend(p);defense.extend((opp,v) for opp,v in d.items())
            digests.update(hs.values())
    if evidence_digests is not None:evidence_digests.extend(sorted(digests))
    return rows,defense,dict(requestedGames=len(eids),completedGames=len({r["game"] for r in rows}),
                            reportDigests=len(digests),failedReportBatches=dict(errors),completeDefensiveTeamGames=len(defense))

def prior_features(target,market,line,own,opportunity):
    own=[r for r in own if r["team"]==target["team"]][-20:]
    if len(own)<5 or type(line) not in (float,int) or not math.isfinite(line) or line<0 or line%1!=.5:return None
    y=[x[market] for x in own];a=own[-10:]
    def rate(n):return (1+sum(v>line for v in y[-n:]))/(2+len(y[-n:]))
    h=[r[market] for r in own if r["opp"]==target["opp"]]
    pos=own[-1]["role"] if len({r["role"] for r in own[-3:]})==1 else None
    opp=opportunity[-10:]
    return dict(last5=rate(5),last10=rate(10),lineMeanGap=mean(y[-10:])-line,lineMedianGap=median(y[-10:])-line,
                toi=mean(o["toi"] for o in a)/60,toiMedian=median(o["toi"] for o in a)/60,
                ppToi=mean(o["pp"] for o in a)/60,historyAttempts=mean(o["shotAttempts"] for o in a),
                attempts60=3600*sum(o["shotAttempts"] for o in a)/sum(o["toi"] for o in a),
                sogPerAttempt=(sum(o["shotsOnGoal"] for o in a)/sum(o["shotAttempts"] for o in a)) if sum(o["shotAttempts"] for o in a)>0 else None,
                oppSog=mean(d["sog"] for d in opp) if len(opp)>=5 else None,
                oppAttempts=mean(d["attempts"] for d in opp) if len(opp)>=5 else None,
                positionAllowed=mean(sum(p[market] for p in d["players"] if p["role"]==pos and p["id"]!=target["id"]) for d in opp) if len(opp)>=5 and pos else None,
                h2hGap=mean(h)-line if len(h)>=3 else None)

def pregame_features(target,market,line,own,defense,aux,receipts,as_of):
    if type(as_of) is not int or target.get("period")!="full_game" or market not in MARKETS or target.get("sport")!="NHL" or as_of>target["start"]-900000:return None
    past=lambda rs: sorted((x for x in rs if x["game"]!=target["game"] and x["start"]<x["known"]<as_of),key=lambda x:x["start"])
    result=prior_features(target,market,line,[x for x in past(own) if x["id"]==target["id"]],[x for x in past(defense) if x.get("defendingTeam")==target["opp"]])
    return None if result is None else dict(statFeatures=result,quoteMovement=AUX(target,aux,as_of,receipts))

def evaluate(rows,defense):
    days=defaultdict(list); ds=defaultdict(list)
    for r in rows:days[r["start"]//86400000].append(r)
    for t,v in defense:ds[v["start"]//86400000].append((t,v))
    if len(days)<20:raise ValueError("insufficient league days")
    sorted_days=sorted(days);cut=sorted_days[int(.68*len(days))]
    own=defaultdict(list);matched=defaultdict(list);all_rows=defaultdict(list)
    for d,rs in sorted(days.items()):
        for r in rs:
            prior=own[r["id"]][-35:]
            if sum(x["team"]==r["team"] for x in prior)<5:continue
            for market in MARKETS:
                line=max(0,math.floor(mean([x[market] for x in prior if x["team"]==r["team"]][-5:])))+.5
                f=prior_features(r,market,line,prior,matched[r["opp"]])
                if f:all_rows[market].append((d>=cut,r,f,int(r[market]>line)))
        for r in sorted(rs,key=lambda r:r["start"]):own[r["id"]].append(r)
        for team,g in sorted(ds[d],key=lambda q:q[1]["start"]):matched[team].append(g)
    result={}
    for m,all_ in all_rows.items():
        train=[x for x in all_ if not x[0]];hold=[x for x in all_ if x[0]]
        if min(len(train),len(hold))<100:continue
        arms={"form":FORM,"formUsage":FORM+USAGE,"formMatchup":FORM+MATCH,"combined":FORM+USAGE+MATCH}
        result[m]=dict(development=len(train),holdout=len(hold),holdoutPlayers=len({x[1]["id"] for x in hold}),
                       holdoutWithCompleteDefense=sum(x[2]["oppSog"] is not None for x in hold),
                       holdoutWithPosition=sum(x[2]["positionAllowed"] is not None for x in hold),
                       scores={k:FIT(train,hold,v) for k,v in arms.items()})
    return dict(holdoutBegins=datetime.fromtimestamp(cut*86400,timezone.utc).date().isoformat(),qualifiedMarkets=list(result),markets=result)

def write_position_packet(target, defense, hashes, observed):
    rows=[]
    for _,side in sorted(defense,key=lambda a:(a[1]["start"],a[0],a[1]["game"])):
        for p in sorted(side["players"],key=lambda a:a["id"]):
            rows.append(dict(eventId=str(p["game"]),playerId=str(p["id"]),team=p["team"],opponent=p["opp"],
                             startAt=datetime.fromtimestamp(p["start"]/1000,timezone.utc).isoformat().replace("+00:00","Z"),
                             position={"L":"LW","R":"RW"}.get(p["role"],p["role"]),minutes=p["toi"]/60,stats={key:p[src] for key,src in (("sog","shotsOnGoal"),("goals","goals"),("assists","assists"),("points","points"),("blockedShots","blocks"),("hits","hits"))}))
    if not rows:raise ValueError("no complete NHL cohorts to retain")
    with os.fdopen(os.open(target,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600),"w") as f:
        json.dump(dict(kind="independent_court_ice_position_packet_v2",sport="NHL",observedAt=observed,sourceDigests=hashes,rows=rows),f)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--git-dir",type=Path,default=S.parent)
    p.add_argument("--ref",default="HEAD")
    p.add_argument("--limit",type=int,default=192,choices=range(1,193))
    p.add_argument("--position-packet",type=Path)
    # Scheduled packet refresh: the morning position shadow needs only the reconciled packet, not the
    # market evaluation (which needs 20+ league days in the retained window).
    p.add_argument("--packet-only",action="store_true")
    a=p.parse_args()
    if a.packet_only and not a.position_packet:p.error("--packet-only needs --position-packet")
    if a.position_packet and a.position_packet.resolve().is_relative_to(a.git_dir.resolve()):p.error("keep row evidence outside checkout")
    hashes=[]
    rows,defense,receipt=load(a.git_dir,a.ref,a.limit,evidence_digests=hashes)
    observed=datetime.now(timezone.utc).isoformat().replace("+00:00","Z")
    if a.packet_only:
        print(json.dumps(dict(kind="nhl_position_packet_build_v1",**receipt,appearances=len(rows),
               teams=len({r["team"] for r in rows}),byRole=dict(Counter(r["role"] for r in rows)),paidRequests=0,productionApproved=False),indent=2))
        if len({r["team"] for r in rows})!=32:raise ValueError("league coverage insufficient")
        write_position_packet(a.position_packet,defense,hashes,observed)
        return
    result=evaluate(rows,defense)
    print(json.dumps(dict(kind="nhl_role_usage_challenger_v1",**receipt,appearances=len(rows),
           players=len({r["id"] for r in rows}),teams=len({r["team"] for r in rows}),
           byRole=dict(Counter(r["role"] for r in rows)),**result,
           actualHistoricalOffers=False,paidRequests=0,verifiedQuotes=0,productionApproved=False),indent=2))
    if len({r["team"] for r in rows})!=32 or len(result["markets"])!=len(MARKETS):
        raise ValueError("league or evaluation coverage insufficient")
    if a.position_packet:write_position_packet(a.position_packet,defense,hashes,observed)

if __name__=="__main__":main()
