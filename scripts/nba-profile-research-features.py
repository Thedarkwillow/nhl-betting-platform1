"""Historical profile features from reconciled NBA boxes and shot charts, not screenshots."""
from collections import defaultdict
from statistics import mean

DAY=86_400_000
BOX_MARKETS={"fieldGoalsMade":"fgm","fieldGoalsAttempted":"fga","threePointersAttempted":"tpa",
             "freeThrowsMade":"ftm","freeThrowsAttempted":"fta","personalFouls":"fouls"}
PROFILE_KEYS=("profileMinutesTrend","profileFouls","profileTwoAttempts","profileThreeAttempts",
    "profileTwoPct","profileThreePct","profileFreeThrowPct","profileLast15","profileSeasonGap",
    "profileVenueGap","profileDefenseSeasonGap","profileDefenseLast10Gap","profileDefenseLast5Gap",
    "profileInsideArcMakeShare","profileWeightedZoneDefense","profileRimMakeShare","profilePaintMakeShare")
BROAD_KEYS=("profileBroadDefenseSeasonGap","profileBroadDefenseLast10Gap","profileBroadDefenseLast5Gap")
def box_markets(support):
    if support is None:return {}
    two_made=support["fgm"]-support["tpm"]
    two_attempts=support["fga"]-support["tpa"]
    if not 0<=two_made<=two_attempts:return {}
    return {**{market:support[key] for market,key in BOX_MARKETS.items()},
            "twoPointersMade":two_made,"twoPointersAttempted":two_attempts}

def threshold_summary(values,line):
    result={"over":sum(v>line for v in values),"under":sum(v<line for v in values),
            "equal":sum(v==line for v in values),"games":len(values)}
    result["overRateAmongDecided"]=result["over"]/(result["over"]+result["under"]) if result["over"]+result["under"] else None
    return result

def exact_defense_windows(target,market,season,position,index,*,broad=False):
    # Compare the target team's game averages to other teams, using only
    # explicit, reconciled appearances. This is not a full-league ranking.
    if season is None or not position:return {}
    by=defaultdict(lambda:defaultdict(list))
    for r in index.get(("role" if broad else "exact",position),()):
        if (r["season"]==season and r["id"]!=target["id"] and r["start"]<target["start"] and
            (broad or r.get("exactAfter",0)<target.get("featureAt",target["start"])) and
            r["event"]!=target.get("event") and market in r["values"]):
            by[r["opp"]][(r["start"],r["event"])].append(r["values"][market])
    samples={team:[sum(game) for _,game in sorted(games.items())] for team,games in by.items()}
    own=samples.pop(target["opp"],[])
    out={}
    for label,n in (("Season",None),("Last10",10),("Last5",5)):
        a=own[-n:] if n else own
        if len(a)<(n or 8):continue
        other=[mean(rows[-n:] if n else rows) for rows in samples.values() if len(rows)>=(n or 8)]
        if len(other)>=5:out[("profileBroadDefense" if broad else "profileDefense")+label+"Gap"]=mean(a)-mean(other)
    return out

def profile_features(target,market,line,own,prior,positions,features,exact,zones,broad_role):
    support=[r["support"] for r in own[-10:] if r.get("support")]
    f={}
    if len(support)>=5:
        f["profileMinutesTrend"]=mean(q["minutes"] for q in support[-5:])-mean(q["minutes"] for q in support)
        f["profileFouls"]=mean(q["fouls"] for q in support)
        f["profileTwoAttempts"]=mean(q["fga"]-q["tpa"] for q in support)
        f["profileThreeAttempts"]=mean(q["tpa"] for q in support)
        total_makes=sum(q["fgm"] for q in support)
        if total_makes:f["profileInsideArcMakeShare"]=sum(q["fgm"]-q["tpm"] for q in support)/total_makes
        for label,made,attempts in (("Two",[q["fgm"]-q["tpm"] for q in support],[q["fga"]-q["tpa"] for q in support]),
          ("Three",[q["tpm"] for q in support],[q["tpa"] for q in support]),("FreeThrow",[q["ftm"] for q in support],[q["fta"] for q in support])):
            if sum(attempts)>=10:f["profile"+label+"Pct"]=sum(made)/sum(attempts)
    last=[r["values"][market] for r in own[-15:]]
    if len(last)==15:
        split=threshold_summary(last,line)
        f["profileLast15"]=(split["over"]+1)/(split["over"]+split["under"]+2)
    same=[r for r in prior if r["team"]==target["team"] and r.get("season")==target.get("season")]
    if target.get("season") is not None and len(same)>=8:f["profileSeasonGap"]=mean(r["values"][market] for r in same)-line
    if type(target.get("home")) is bool:
        venue=[r["values"][market] for r in same if r.get("home") is target["home"]]
        if len(venue)>=5:f["profileVenueGap"]=mean(venue)-line
    f.update(exact_defense_windows(target,market,target.get("season"),exact,positions))
    if not f.keys() & {"profileDefenseSeasonGap","profileDefenseLast10Gap","profileDefenseLast5Gap"}:
        f.update(exact_defense_windows(target,market,target.get("season"),broad_role,positions,broad=True))
    charts=[r["zone"] for r in own[-10:] if r.get("zone") is not None]
    if len(charts)>=5:
        made=sum(c.get(z+"Makes",0) for c in charts for z in zones)
        if made:
            for z in ("rim","paint"):f["profile"+z.title()+"MakeShare"]=sum(c.get(z+"Makes",0) for c in charts)/made
    weights=[(features.get("own_"+z),features.get("opposition_"+z)) for z in zones]
    valid=[(w,p) for w,p in weights if w is not None and p is not None]
    coverage=sum(w for w,_ in valid)
    if coverage>=.8:f["profileWeightedZoneDefense"]=sum(w*p for w,p in valid)/coverage
    return f
