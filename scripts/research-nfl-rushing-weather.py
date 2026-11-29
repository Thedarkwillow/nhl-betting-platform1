#!/usr/bin/env python3
"""Historical outdoor research. Observed weather and closing spreads are not morning forecasts."""
import argparse, hashlib, json, math, re, statistics as st
from collections import Counter, defaultdict
from pathlib import Path

YEARS = (2022, 2023, 2024, 2025)
PIN = dict(zip(YEARS, (
    "4c5cb1a1659ee858fcef2fbe33f5cbf5de6c9a3e4d2cd9ed89209092ff0b4d63",
    "110cff7521eb00d6c93b9b9fce34676687158b069e917b93943518fd8b0db053",
    "01c6467c21672ef192dcd1cff42604be378dcda4fa7476f3d0f7c0e509775a3f",
    "4137176d4fd558c95a9d857509452ac22c1b3d043a963471aff5fb66c666c7ce")))
COLS = """game_id play_id season season_type week home_team away_team posteam defteam qtr
 play_type qb_kneel qb_spike qb_scramble score_differential rush_attempt pass_attempt sack
 two_point_attempt rusher_player_id passer_player_id rushing_yards weather roof temp wind spread_line total_line""".split()
N = lambda x: type(x) in (int, float) and math.isfinite(x)
def clamp(v, lo, hi): return min(hi, max(lo, v))
def avg(a): return st.mean(a)
def imp(a):
    """Get explicit precipitation type, never convert blank condition text to dry."""
    if not isinstance(a, str): return "unknown"
    text = re.split(r"\btemp\s*:", a.lower(), maxsplit=1)[0]
    if re.search(r"\b(?:snow|sleet|flurries|freezing|wintry)\b", text): return "wintry"
    if re.search(r"\b(?:rain|showers?|drizzle|thunderstorms?)\b", text): return "rain"
    if re.search(r"\b(?:sunny|clear|cloudy|overcast|fair)\b", text): return "dry"
    return "unknown"

def summarize(rows, year):
    by_game, bad, plays = {}, set(), set()
    for p in rows:
        g = p["game_id"]
        if p["season"] != year or p["season_type"] != "REG" or not isinstance(g, str) or not 1 <= (p["week"] or 0) <= 18: continue
        home, away = p["home_team"], p["away_team"]
        meta = (p["week"], home, away, p["roof"], p["temp"], p["wind"], p["weather"], p["spread_line"], p["total_line"])
        if g not in by_game: by_game[g] = [meta, {t: {"plays":0,"runs":0,"yards":0,"neutral":0,"neutral_runs":0,"players":defaultdict(lambda:[0,0]),"passers":set()} for t in (home,away)}]
        m,sides = by_game[g]
        if m != meta or (g,p["play_id"]) in plays: bad.add(g); continue
        plays.add((g,p["play_id"]))
        if p["play_type"] == "no_play" or any(p[k] == 1 for k in ("qb_kneel","qb_spike","two_point_attempt")):continue
        t,u = p["posteam"],p["defteam"]
        if not t or t == u or set((t,u)) != set(sides):continue
        drop = p["qb_scramble"] == 1 or p["sack"] == 1 or p["pass_attempt"] == 1
        run = not drop and p["play_type"] == "run" and p["rush_attempt"] == 1
        if not run and not drop: continue
        h=sides[t];h["plays"]+=1
        d=p["score_differential"]; neutral=p["qtr"] in (1,2,3) and N(d) and abs(d)<=7
        if neutral:h["neutral"]+=1
        if drop and isinstance(p["passer_player_id"],str):h["passers"].add(p["passer_player_id"])
        if run:
            pid,y=p["rusher_player_id"],p["rushing_yards"]
            if not isinstance(pid,str) or not N(y):bad.add(g);continue
            h["runs"]+=1;h["yards"]+=y;h["neutral_runs"]+=int(neutral)
            h["players"][pid][0]+=1;h["players"][pid][1]+=y
    games={g:x for g,x in by_game.items() if g not in bad and len(x[1])==2 and all(h["plays"]>=35 and h["runs"]>0 for h in x[1].values())}
    return games,{"regularGameIds":len(by_game),"acceptedGames":len(games),"excludedIncompleteOrConflicting":len(by_game)-len(games)}

def tendency(a,k,d): return (sum(x[k] for x in a)+d[0])/(sum(x[d[2]] for x in a)+d[1])
def signal(meta):
    _,_,_,roof,temp,wind,weather,spread,total=meta
    if roof != "outdoors" or not (N(temp) and -25<=temp<=110 and N(wind) and 0<=wind<=75 and N(spread) and N(total)):return None
    wet=imp(weather)
    return ([clamp((wind-10)/10,0,3),clamp((42-temp)/20,0,3),float(wet in ("rain","wintry")),float(wet=="unknown")],
            {"wind":wind,"temp":temp,"precipitation":wet})

def features(games, year):
    own, allowed = defaultdict(list),defaultdict(list)
    records=[]; by_week=defaultdict(list)
    for gid,(meta,sides) in games.items():by_week[meta[0]].append((gid,meta,sides))
    for week,slate in sorted(by_week.items()):
        for gid,meta,sides in slate:
            _,home,away,*_=meta
            wx=signal(meta)
            if wx is None:continue
            for t,u in ((home,away),(away,home)):
                a,b=own[t][-8:],allowed[u][-8:]
                if min(len(a),len(b))<4:continue
                # Use only earlier weeks within each season. Prior neutral script comes from those plays.
                own_rate=tendency(a,"runs",(20,45,"plays"))
                def_rate=tendency(b,"runs",(20,45,"plays"))
                neutral=tendency(a,"neutral_runs",(20,45,"neutral"))
                script=meta[-2]*(1 if t==home else -1)
                def_ypc=tendency(b,"yards",(4.3*45,45,"runs"))
                pace=.55*avg([x["plays"] for x in a])+.45*avg([x["plays"] for x in b])
                x=[(own_rate-.44)*10,(def_rate-.44)*10,(neutral-.44)*10,script/7,(meta[-1]-44)/7,float(t==home)]
                y=sides[t];roster=[]
                for pid in a[-1]["players"]:
                    past=[z["players"].get(pid,(0,0)) for z in a]
                    carries=sum(z[0] for z in past);yards=sum(z[1] for z in past)
                    ownership=carries/sum(z["runs"] for z in a)
                    if ownership<.12 or carries<18 or sum(z[0]>0 for z in past)<3:continue
                    actual=y["players"].get(pid,(0,0))
                    ypc=(yards+35*4.3)/(carries+35)
                    roster.append({"id":pid,"share":ownership,"ypc":ypc,"yx":[ypc-4.3,def_ypc-4.3,script/7],"attempts":actual[0],"yards":actual[1]})
                records.append({"year":year,"game":gid,"week":week,"offense":t,"x":x,"wx":wx[0],"condition":wx[1],
                                "rate":y["runs"]/y["plays"],"runs":y["runs"],"pace":pace,"roster":roster})
        # Same-week games never contribute a historical input.
        for _,meta,sides in slate:
            h,v=meta[1:3]
            for t,u in ((h,v),(v,h)):
                own[t].append(sides[t]);allowed[u].append(sides[t])
    return records

def fit(data, penalty=12.0):
    width=len(data[0][0])+1
    mat=[[0.0]*(width+1) for _ in range(width)]
    for x,y,w in data:
        z=[1.0,*x]
        for i,zi in enumerate(z):
            for j,zj in enumerate(z):mat[i][j]+=zi*zj*w
            mat[i][-1]+=zi*y*w
    for j in range(1,width):mat[j][j]+=penalty
    for i in range(width):
        j=max(range(i,width),key=lambda k:abs(mat[k][i]));mat[i],mat[j]=mat[j],mat[i]
        v=mat[i][i]
        if abs(v)<1e-9:raise ValueError("singular training design")
        mat[i]=[x/v for x in mat[i]]
        for j in range(width):
            if i==j:continue
            v=mat[j][i];mat[j]=[x-v*y for x,y in zip(mat[j],mat[i])]
    return [r[-1] for r in mat]

def predict(co,x): return sum(v*w for v,w in zip(co,[1,*x]))
def score(rows):
    if not rows:return None
    grp=defaultdict(list)
    for g,v,base,wx in rows:grp[g].append(abs(v-wx)-abs(v-base))
    dif=[avg(x) for x in grp.values()]
    md=avg(dif); ci=1.96*st.stdev(dif)/math.sqrt(len(dif)) if len(dif)>1 else None
    return {"rows":len(rows),"games":len(grp),"noWeatherMAE":avg([abs(v-a) for _,v,a,_ in rows]),"weatherMAE":avg([abs(v-b) for _,v,_,b in rows]),
            "noWeatherRMSE":math.sqrt(avg([(v-a)**2 for _,v,a,_ in rows])),"weatherRMSE":math.sqrt(avg([(v-b)**2 for _,v,_,b in rows])),
            "gameWeightedMAEDelta":md,"approx95GameClusterInterval":None if ci is None else [md-ci,md+ci]}

def evaluate(records):
    train=[x for x in records if x["year"]<2025];hold=[x for x in records if x["year"]==2025]
    if len(train)<400 or len(hold)<150:raise ValueError("insufficient chronological sample")
    base=fit([(r["x"],r["rate"],1) for r in train])
    weather=fit([(r["x"]+r["wx"],r["rate"],1) for r in train])
    yt=[(p["yx"],p["yards"]/p["attempts"],min(15,p["attempts"])/10)
        for r in train for p in r["roster"] if p["attempts"]>=4]
    y0=fit([(x[:1],y,w) for x,y,w in yt]);yp=fit(yt)
    results=defaultdict(list);cuts=defaultdict(list);eff=defaultdict(list)
    for r in hold:
        g=r["game"]
        p=clamp(predict(base,r["x"]),.24,.70);q=clamp(predict(weather,r["x"]+r["wx"]),.24,.70)
        observed=r["rate"];results["teamRunRatePercentagePoints"].append((g,100*observed,100*p,100*q))
        for name,ok in [("wind15Plus",r["condition"]["wind"]>=15),("wind20Plus",r["condition"]["wind"]>=20),
                         ("reportedRainOrWintry",r["condition"]["precipitation"] in ("rain","wintry"))]:
            if ok:cuts[name].append((g,100*observed,100*p,100*q))
        a,b=r["pace"]*p,r["pace"]*q
        results["teamDesignedCarries"].append((g,r["runs"],a,b))
        for x in r["roster"]:
            n0,n1=a*x["share"],b*x["share"]
            static=clamp(predict(y0,x["yx"][:1]),1.5,7.0)
            ctx=clamp(predict(yp,x["yx"]),1.5,7.0)
            results["playerDesignedCarries"].append((g,x["attempts"],n0,n1))
            results["playerDesignedRushYards"].append((g,x["yards"],n0*ctx,n1*ctx))
            eff["yardsWithVersusWithoutDefenseAndScript"].append((g,x["yards"],n0*static,n0*ctx))
            if x["attempts"]>=4:eff["yardsPerCarryOnFourPlusActualAttempts"].append((g,x["yards"]/x["attempts"],static,ctx))
    efficiency={}
    for k,v in eff.items():
        a=score(v)
        efficiency[k]={("historyOnly"+k1[len("noWeather"):] if k1.startswith("noWeather") else "defenseScript"+k1[len("weather"):] if k1.startswith("weather") else k1):n for k1,n in a.items()}
    return {"trainingTeamGames":len(train),"holdoutTeamGames":len(hold),"wetHoldoutCoverage":dict(Counter(r["condition"]["precipitation"] for r in hold)),
            "trainOnlyWeatherCoefficients":[round(x,6) for x in weather[-4:]],"weatherContribution":{k:score(v) for k,v in results.items()},
            "prespecifiedWeatherSubgroups":{k:score(v) for k,v in cuts.items()},"efficiencyContextNotWeather":efficiency}

def run(paths):
    import pyarrow.parquet as pq
    all_records=[];source={}
    for y,path in zip(YEARS,paths):
        with path.open("rb") as f: sha=hashlib.file_digest(f,"sha256").hexdigest()
        if sha != PIN[y]:raise ValueError(f"source digest changed for {y}")
        p=pq.read_table(path,columns=COLS)
        games,coverage=summarize(p.to_pylist(),y);data=features(games,y);all_records.extend(data)
        source[y]={"sha256":sha,**coverage,"outdoorEligibleTeamGames":len(data)}
    return {"kind":"nfl_rushing_weather_chronological_replay_v1","source":"nflverse play-by-play including opening-weather observations and recorded closing spreads",
            "data":source,"trained":[2022,2023,2024],"heldOut":2025,"retrospective":True,"productionPromoted":False,"paidRequests":0,
            "limitations":["Actual kickoff weather is not a pregame forecast. The historical closing spread is a game-script proxy, not a timestamped morning quote.",
                           "Designed rushes exclude quarterback scrambles, kneels and spikes. Prior-usage cohort includes scheduled players with no carries in a test game; zero carries is not prop settlement or proof of availability.",
                           "For efficiency metrics the paired delta compares a fitted prior-YPC-only baseline against the fitted prior YPC plus opponent rushing allowance and spread; neither efficiency arm sees weather.",
                           "No original prop lines, odds, or live forecast promotion."],**evaluate(all_records)}

if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("files",nargs=4,type=Path);p.add_argument("out",type=Path);a=p.parse_args()
    out=run(a.files)
    with a.out.open("x") as f:json.dump(out,f,indent=2);f.write("\n")
    print(json.dumps({k:out[k] for k in ("trainingTeamGames","holdoutTeamGames","weatherContribution","efficiencyContextNotWeather")}))
