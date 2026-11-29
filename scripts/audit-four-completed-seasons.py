#!/usr/bin/env python3
"""Read-only verification of four complete-season public statistical mirror files per league."""
import argparse,collections,concurrent.futures,datetime as dt,hashlib,importlib.util,io,json,pathlib,re,urllib.request

BASE="https://github.com/sportsdataverse/sportsdataverse-data/releases/download/"
END_YEARS=(2023,2024,2025,2026)
DATE_CUTOFF=dt.date(2026,11,29)
SOURCES={"NBA":("nba_stats_player_game_logs","player_game_logs"),"NHL":("nhl_player_boxscores","player_box")}
def nba_module():
    p=pathlib.Path(__file__).with_name("public-nba-alternate-history-audit.py")
    spec=importlib.util.spec_from_file_location("nba_mirror",p)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    return m
def download(sport,year,cache):
    tag,stem=SOURCES[sport]
    url=f"{BASE}{tag}/{stem}_{year}.parquet"
    p=cache/f"{sport.lower()}-{stem}-{year}.parquet" if cache else None
    if p is not None and p.exists():
        if p.stat().st_size>40_000_000:raise ValueError("size")
        b=p.read_bytes()
    else:
        with urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"public-sports-research-audit/1.0"}),timeout=30) as f:
            if not f.geturl().startswith("https://"):raise ValueError("non HTTPS redirect")
            b=f.read(40_000_001)
        if len(b)>40_000_000:raise ValueError("size")
        if p is not None:
            cache.mkdir(parents=True,exist_ok=True)
            with p.open("xb") as out:out.write(b)
    return b,url
def nhl(rows,yr):
    grouped=collections.defaultdict(list); bad=set(); stats=collections.Counter(); zero=0; invalid=0
    for a in rows:
        g,p=a.get("game_id"),a.get("player_id")
        # The league game type embedded in the native ID separates the regular season.
        if not re.fullmatch(f"{yr-1}02[0-9]{{4}}",str(g)):continue
        tm,side=a.get("team_abbrev"),a.get("home_away")
        try:
            day=dt.date.fromisoformat(str(a["game_date"])[:10])
            if not dt.date(yr-1,7,1)<=day<dt.date(yr,7,1):raise ValueError()
        except (KeyError,TypeError,ValueError):bad.add(g);invalid+=1;continue
        if a.get("season")!=int(f"{yr-1}{yr}") or type(p) is not int or p<=0 or (
            not isinstance(tm,str) or not re.fullmatch("[A-Z]{2,3}",tm) or side not in ("home","away")):
            bad.add(g);invalid+=1;continue
        m=re.fullmatch(r"(\d{1,3}):([0-5][0-9])",str(a.get("toi")))
        if not m:bad.add(g);invalid+=1;continue
        if int(m[1])*60+int(m[2])==0:zero+=1;continue  # a dressed backup is not an appearance
        grouped[g].append((p,day,tm,side,a))
    validated=[]
    for g,rr in grouped.items():
        teams={x[2] for x in rr}
        sides={(x[2],x[3]) for x in rr}
        if g in bad or len(teams)!=2 or len(sides)!=2 or {x[1] for x in sides}!={"home","away"} or (
            len({x[0] for x in rr})!=len(rr) or len({x[1] for x in rr})!=1 or
            any(sum(x[2]==t for x in rr)<6 for t in teams)):
            invalid+=len(rr);continue
        validated.extend((g,x[0],x[4]) for x in rr)
    for _,_,row in validated:
        stats["positive_toi"]+=1
        for f in ("goals","assists","points","shots_on_goal","blocked_shots","hits","plus_minus","saves","goals_against"):
            if type(row.get(f)) is int and (row[f]>=0 or f=="plus_minus"):stats[f]+=1
        if type(row.get("starter")) is bool:stats["explicit_goalie_starter_flag_in_appearance"]+=1
    return {"regularGames":len({g for g,_,_ in validated}),"playerAppearances":len(validated),
            "players":len({p for _,p,_ in validated}),"invalidOrConflictRows":invalid,"zeroToiNotAppearances":zero,
            "fieldsByAppearance":dict(stats)}
def audit(sport,year,cache):
    import pyarrow.parquet as pq
    b,url=download(sport,year,cache)
    tbl=pq.read_table(io.BytesIO(b))
    if not 0<tbl.num_rows<250000:raise ValueError("unexpected file size")
    rows=tbl.to_pylist()
    if sport=="NBA":
        valid,ex=nba_module().normalize(rows,year,DATE_CUTOFF)
        d={"regularGames":len({r["game"] for r in valid}),"playerAppearances":len(valid),
           "players":len({r["player"] for r in valid}),"invalidOrConflictRows":ex,
           "fieldsByAppearance":dict.fromkeys(("minutes","pts","reb","ast","fg3m","stl","blk","tov"),len(valid))}
    else:d=nhl(rows,year)
    if not d["regularGames"]:raise ValueError("no validated regular games")
    return {"status":"observed_mirror", "sourceUrl":url,"sha256":hashlib.sha256(b).hexdigest(),
            "sourceRows":tbl.num_rows,"reportedRegularSeasonGamesExpected":1230 if sport=="NBA" else 1312,**d}
def main():
    p=argparse.ArgumentParser();p.add_argument("--cache",type=pathlib.Path,help="Optional local, non-public cache directory")
    a=p.parse_args();r={}
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as e:
        tasks={(sport,yr):e.submit(audit,sport,yr,a.cache) for sport in SOURCES for yr in END_YEARS}
        for (sport,yr),job in tasks.items():
            try:d=job.result()
            except Exception as ex:d={"status":"unverified","reason":type(ex).__name__}
            r.setdefault(sport,{})[str(yr)]=d
    print(json.dumps({"kind":"four_completed_season_public_stat_mirrors_v1","yearsEnding":END_YEARS,
                      "sources":"SportsDataverse hoopR and fastRhockey mirrors of league statistics",
                      "sports":r,"rawRowsPublished":0,"paidRequests":0,
                      "originalPlayerPropLinesVerified":0,"modelPromoted":False},indent=2))
if __name__=="__main__":main()
