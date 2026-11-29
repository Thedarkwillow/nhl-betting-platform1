#!/usr/bin/env python3
"""Recover separately labeled neutral NBA games from the four-season evidence."""
import argparse,collections,concurrent.futures,datetime as dt,hashlib,importlib.util,io,json,pathlib,re,urllib.request
def load(path):
    spec=importlib.util.spec_from_file_location("mirror",path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
stat=load(pathlib.Path(__file__).with_name("audit-four-completed-seasons.py"))
nba=stat.nba_module()
def pair_rows(rows):
    by=collections.defaultdict(list)
    for r in rows:
        if r.get("season_type")=="regular-season":by[r["game_id"]].append(r)
    return by
def neutral_candidate(rs):
    if not rs or any(not re.fullmatch(r"[A-Z]{2,3} @ [A-Z]{2,3}",r.get("matchup") or "") for r in rs):return None
    t={nba.team(r.get("team_abbreviation")) for r in rs};d={str(r["game_date"])[:10] for r in rs}
    if len(t)!=2 or len(d)!=1:return None
    return t,next(iter(d))
def eligible_final(doc,teams,day):
    found=[]
    for event in doc.get("events",[]):
        for c in event.get("competitions",[]):
            if c.get("neutralSite") is not True or c.get("status",{}).get("type",{}).get("completed") is not True:continue
            if not isinstance(c.get("date"),str) or c["date"][:10] not in (day,(dt.date.fromisoformat(day)+dt.timedelta(days=1)).isoformat()):continue
            competitors=c.get("competitors",[])
            if len(competitors)!=2 or {a.get("homeAway") for a in competitors}!={"home","away"}:continue
            scores={nba.team(a.get("team",{}).get("abbreviation")):a.get("score") for a in competitors}
            if set(scores)!=teams or not all(str(s).isdigit() for s in scores.values()) or len(set(scores.values()))!=2:continue
            found.append((scores,str(event["id"])))
    return found[0] if len(found)==1 else None
def validate(rs,yr,scoreboard):
    possible=neutral_candidate(rs)
    if not possible:return []
    teams,day=possible;f=eligible_final(scoreboard,teams,day)
    if not f:return []
    scores,_=f; expected={t:int(s) for t,s in scores.items()}
    # The old validator requires an orientation for structural checking. Neutral
    # venue is preserved in all returned rows and never enters a home split.
    marker=min(teams)
    adapted=[{**r,"matchup":r["matchup"].replace(" @ "," vs. ",1)} if nba.team(r["team_abbreviation"])==marker else r for r in rs]
    try:rows,_=nba.normalize(adapted,yr,stat.DATE_CUTOFF)
    except ValueError:return []
    if any(r["wl"]!=("W" if expected[r["team"]]>expected[r["opponent"]] else "L") for r in rows):return []
    totals={t:sum(r["pts"] for r in rows if r["team"]==t) for t in teams}
    if totals!=expected:return []
    return [{**r,"home":None,"venue":"neutral"} for r in rows]
def get_day(day):
    url="https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates="+day.replace("-","")
    with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"public-sports-research-audit/1.0"}),timeout=12) as r:
        raw=r.read(10_000_001)
    if len(raw)>10_000_000:raise ValueError("scoreboard too large")
    return json.loads(raw),hashlib.sha256(raw).hexdigest()
def main():
    import pyarrow.parquet as pq
    p=argparse.ArgumentParser();p.add_argument("--cache",type=pathlib.Path);a=p.parse_args()
    evidence=json.loads((pathlib.Path(__file__).resolve().parents[1]/"data/four-completed-season-stat-mirrors.json").read_text())
    years={}; candidates=[]; sources={}
    for yr in stat.END_YEARS:
        expected=evidence["sports"]["NBA"][str(yr)]
        b,_=stat.download("NBA",yr,a.cache)
        if hashlib.sha256(b).hexdigest()!=expected["sha256"]:raise ValueError("pin changed")
        raw=pq.read_table(io.BytesIO(b)).to_pylist()
        base,_=nba.normalize(raw,yr,stat.DATE_CUTOFF)
        valid_ids={r["game"] for r in base};years[yr]={"baseGames":len(valid_ids),"basePlayerAppearances":len(base),"verifiedNeutralGames":0,"verifiedNeutralPlayerAppearances":0}
        for k,rs in pair_rows(raw).items():
            if k not in valid_ids and neutral_candidate(rs):candidates.append((yr,rs,neutral_candidate(rs)[1]))
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as e:
        lookups={day:e.submit(get_day,day) for day in sorted({c[2] for c in candidates})}
        for yr,rs,day in candidates:
            try: doc,digest=lookups[day].result()
            except Exception:sources[day]={"status":"unavailable"};continue
            sources[day]={"status":"read","sha256":digest}
            valid=validate(rs,yr,doc)
            if valid:
                years[yr]["verifiedNeutralGames"]+=1;years[yr]["verifiedNeutralPlayerAppearances"]+=len(valid)
    print(json.dumps({"kind":"four_season_nba_neutral_game_supplement_v1","years":years,"scoreboards":sources,
     "candidateGames":len(candidates),"rawRowsPublished":0,"paidRequests":0,"nativeOffersVerified":0},indent=2))
if __name__=="__main__":main()
