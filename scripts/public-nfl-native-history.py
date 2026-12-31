#!/usr/bin/env python3
"""Public NFL source-native historical facts and ESPN-to-GSIS ID reconciliation.
nflverse player stats, schedules and weekly rosters; exclude FTN/participation.
Historical facts only; no reconstructed posted lines, active status, or app settlement."""
import hashlib,json,math,re,sys
from collections import Counter,defaultdict
from datetime import datetime,timezone
from pathlib import Path
from zoneinfo import ZoneInfo
ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/"research/pickfinder-public-nfl-v1"
SEASONS=(2022,2023,2024,2025,2026)
CANCELLED_REGULAR_GAMES={2022:{"2022_17_BUF_CIN"}}
METRICS=("completions","attempts","passing_yards","passing_tds","passing_interceptions","carries","rushing_yards","rushing_tds","receptions","targets","receiving_yards","receiving_tds","fg_made","fg_att","pat_made","pat_att","kicking_points")
ATTRIBUTION={"source":"nflverse contributors, nflverse-data via nflreadpy","url":"https://github.com/nflverse/nflverse-data","license":"CC BY 4.0 (nflverse general license; excludes separately licensed datasets)","licenseUrl":"https://creativecommons.org/licenses/by/4.0/","changes":"Selected regular-season schedule, weekly GSIS/ESPN roster IDs, and player-game statistics; validated and normalized."}
def now():return datetime.now(timezone.utc).isoformat().replace("+00:00","Z")
def iso(s):return datetime.fromisoformat(s.replace("Z","+00:00"))
def nfl_season(at):
    local=iso(at).astimezone(ZoneInfo("America/Los_Angeles"))
    return local.year-(local.month<8)
def team(x):return {"JAC":"JAX","WSH":"WAS","LA":"LAR","STL":"LAR","SD":"LAC","OAK":"LV","AZ":"ARI"}.get(str(x or "").upper(),str(x or "").upper())
def gsis(x):return isinstance(x,str) and re.fullmatch(r"\d{2}-\d{7}",x) is not None
def espn(x):return str(x) if re.fullmatch(r"\d+",str(x or "")) else None
def num(x):return type(x) in (int,float) and math.isfinite(x)
def kickoff(date,clock):
    try:
        d=datetime.strptime(str(date)+" "+str(clock),"%Y-%m-%d %H:%M").replace(tzinfo=ZoneInfo("America/New_York"))
        if d.utcoffset()!=d.replace(fold=1).utcoffset():return None
        return d.astimezone(timezone.utc).isoformat().replace("+00:00","Z")
    except (ValueError,TypeError):return None
def schedule(rows,season):
    out={}
    for r in rows:
        if r.get("season")!=season or r.get("game_type")!="REG":continue
        g=r.get("game_id");a,b=team(r.get("away_team")),team(r.get("home_team"));start=kickoff(r.get("gameday"),r.get("gametime"))
        if not isinstance(g,str) or not re.fullmatch(str(season)+r"_\d{1,2}_[A-Z]{2,3}_[A-Z]{2,3}",g) or not start or a==b or not re.fullmatch("[A-Z]{2,3}",a) or not re.fullmatch("[A-Z]{2,3}",b) or type(r.get("week")) is not int:continue
        if g in out:raise ValueError("duplicate game")
        out[g]={"gameId":g,"season":season,"week":r["week"],"away":a,"home":b,"startAt":start,"espnEventId":espn(r.get("espn")),"completedScoreObserved":num(r.get("away_score")) and num(r.get("home_score"))}
    if not out:raise ValueError("no native games")
    return out
def roster(rows,season):
    by=defaultdict(set)
    for r in rows:
        if r.get("season")!=season or not gsis(r.get("gsis_id")) or not espn(r.get("espn_id")) or not isinstance(r.get("full_name"),str) or type(r.get("week")) is not int or not re.fullmatch("[A-Z]{2,3}",team(r.get("team"))):continue
        by[(r["week"],r["gsis_id"])].add((espn(r["espn_id"]),team(r["team"]),r["full_name"]))
    out=[]
    for (w,g),matches in by.items():
        if len(matches)!=1:continue
        e,t,n=next(iter(matches));out.append({"season":season,"week":w,"gsisId":g,"espnId":e,"team":t,"name":n})
    return out
def history(rows,games,season,at):
    lookup=defaultdict(list)
    for g in games.values():
        if not g["completedScoreObserved"] or iso(g["startAt"])>=iso(at):continue
        lookup[(g["week"],g["home"],g["away"])].append(g);lookup[(g["week"],g["away"],g["home"])].append(g)
    out={};bad=set()
    for r in rows:
        if r.get("season")!=season or r.get("season_type")!="REG" or not gsis(r.get("player_id")):continue
        t,o=team(r.get("team") or r.get("recent_team")),team(r.get("opponent_team"));g=lookup.get((r.get("week"),t,o),[])
        if len(g)!=1 or r.get("game_id") not in (None,"",g[0]["gameId"]):continue
        g=g[0];k=(g["gameId"],r["player_id"])
        if k in out:bad.add(k);continue
        stats={m:r[m] for m in METRICS if num(r.get(m)) and int(r[m])==r[m]}
        if not stats:continue
        out[k]={"gameId":g["gameId"],"playerId":r["player_id"],"name":r.get("player_display_name"),"team":t,"opponent":o,"week":g["week"],"gameStartAt":g["startAt"],"stats":stats}
    return [x for k,x in out.items() if k not in bad]
def active_readiness(games,weekly,accepted,season,at):
    """Separate close-of-game source lag from a missing player-stat feed.

    Counts only, using the same exact week/team/opponent/game join as history;
    a due kickoff is not proof that the game ended or that a player played.
    """
    lookup=defaultdict(list)
    for g in games.values():
        lookup[(g['week'],g['home'],g['away'])].append(g)
        lookup[(g['week'],g['away'],g['home'])].append(g)
    matched=set()
    for r in weekly:
        if r.get('season')!=season or r.get('season_type')!='REG' or not gsis(r.get('player_id')):continue
        t,o=team(r.get('team') or r.get('recent_team')),team(r.get('opponent_team'))
        candidates=lookup.get((r.get('week'),t,o),[])
        if len(candidates)==1 and r.get('game_id') in (None,'',candidates[0]['gameId']) and any(num(r.get(k)) and int(r[k])==r[k] for k in METRICS):
            matched.add(candidates[0]['gameId'])
    accepted_ids={r['gameId'] for r in accepted}
    fields=('dueGames','missingScheduleScore','missingScheduleScoreWithExactWeeklyRows','scoreObservedNoAcceptedPlayerRows','scoreObservedNoAcceptedButExactWeeklyRows','scoreObservedWithAcceptedPlayerRows')
    counts=Counter(dict.fromkeys(fields,0));by_date={}
    for g in games.values():
        start=iso(g['startAt']);id=g['gameId']
        if (iso(at)-start).total_seconds()<6*3600:continue
        day=start.astimezone(timezone.utc).date().isoformat()
        c=by_date.setdefault(day,Counter(dict.fromkeys(fields,0)))
        keys=['dueGames']
        if not g['completedScoreObserved']:
            keys.append('missingScheduleScore')
            if id in matched:keys.append('missingScheduleScoreWithExactWeeklyRows')
        elif id not in accepted_ids:
            keys.append('scoreObservedNoAcceptedPlayerRows')
            if id in matched:keys.append('scoreObservedNoAcceptedButExactWeeklyRows')
        else:keys.append('scoreObservedWithAcceptedPlayerRows')
        counts.update(keys);c.update(keys)
    return {**counts,'asOf':at,'byUtcStartDate':{k:dict(v) for k,v in sorted(by_date.items())},'rule':'Kickoff at least six hours earlier; schedule score and source-native player rows, not independent final or settlement proof.'}
def prior_regression(old,games,rows,*,weekly=None,removals=None):
    """An active refresh may add facts or corrected values, but must not hide
    earlier accepted final identities, player-game rows or observed markets.
    Preserve the earlier immutable archive on a partial/conflicting response.
    """
    if not old:return {}
    counts=Counter();by={(r['gameId'],r['playerId']):r for r in rows}
    teams_by_game=defaultdict(set)
    for r in rows:teams_by_game[r['gameId']].add(r['team'])
    prior_games={g['gameId']:g for g in old['games']}
    # A source row still present but rejected by history (duplicate, identity,
    # clock or schema) is NOT a confirmed removal. Index original weekly
    # source observations, not just accepted rows.
    weekly_by_player=defaultdict(list)
    if weekly is not None:
        for r in weekly:
            if r.get('player_id'):
                weekly_by_player[r['player_id']].append(r)
    def removed_zero_only(r):
        if weekly is None or removals is None:return False
        stats=r.get('stats')
        if not isinstance(stats,dict) or not stats or not all(num(v) and v==0 for v in stats.values()):return False
        g=prior_games.get(r['gameId']);found=games.get(r['gameId'])
        if not g or not found or g.get('completedScoreObserved') is not True or found.get('completedScoreObserved') is not True:return False
        if (found['home'],found['away'],iso(found['startAt']),found['week'])!=(g['home'],g['away'],iso(g['startAt']),g['week']):return False
        if {r['team'],r['opponent']}!={g['home'],g['away']} or iso(r['gameStartAt'])!=iso(g['startAt']):return False
        if teams_by_game[r['gameId']]!={g['home'],g['away']}:return False
        # Same player/week or game even if some other fields are wrong;
        # unscoped records also prevent treating the row as absent.
        for w in weekly_by_player.get(r['playerId'],[]):
            if w.get('season') not in (None,old.get('season')):continue
            if w.get('game_id')==r['gameId'] or w.get('week')==g['week'] or type(w.get('week')) is not int:return False
        return True
    for g in old['games']:
        if g.get('completedScoreObserved') is not True:continue
        found=games.get(g['gameId'])
        if not found or found.get('completedScoreObserved') is not True:counts['priorFinalMissingOrUnverified']+=1
        elif (found['home'],found['away'],iso(found['startAt']),found['week'])!=(g['home'],g['away'],iso(g['startAt']),g['week']):counts['priorFinalIdentityConflict']+=1
    for r in old['playerRows']:
        found=by.get((r['gameId'],r['playerId']))
        if found is None:
            if removed_zero_only(r):
                # The old immutable document stays intact; a missing player
                # is not translated into zeros, participation or a void.
                removals['priorZeroOnlyPlayerGameAbsent']=removals.get('priorZeroOnlyPlayerGameAbsent',0)+1
            else:counts['priorPlayerGameMissing']+=1
        elif (found['team'],found['opponent'],iso(found['gameStartAt']))!=(r['team'],r['opponent'],iso(r['gameStartAt'])):counts['priorPlayerIdentityConflict']+=1
        else:counts['priorPlayerMarketMissing']+=len(set(r['stats'])-set(found['stats']))
    return {k:v for k,v in counts.items() if v}
def complete_regular_history(games,rows,season,as_of_year):
    if season>=as_of_year:return False
    cancelled=CANCELLED_REGULAR_GAMES.get(season,set())
    actual={k for k,v in games.items() if v["completedScoreObserved"]}
    # A known cancellation may be listed without scores or omitted. No other absence is accepted.
    return len(actual)==272-len(cancelled) and not (actual&cancelled) and (
        set(games)-actual)<=cancelled and {r["gameId"] for r in rows}==actual
def schedule_quote_availability(raw,games,season):
    rows={r.get("game_id"):r for r in raw if r.get("season")==season and r.get("game_type")=="REG"}
    finals={k for k,g in games.items() if g["completedScoreObserved"]}
    def present(*keys):
        return sum(all(num(rows[k].get(x)) for x in keys) for k in finals if k in rows)
    return {"finalGames":len(finals),"twoSidedMoneyline":present("home_moneyline","away_moneyline"),
        "spreadLineWithBothPrices":present("spread_line","home_spread_odds","away_spread_odds"),
        "totalLineWithBothPrices":present("total_line","over_odds","under_odds"),
        "namedBookAndQuoteTimeVerified":0,"originalPlayerProps":0}
def save(kind,doc):
    raw=(json.dumps(doc,ensure_ascii=False,sort_keys=True,separators=(",",":"),allow_nan=False)+"\n").encode()
    d=hashlib.sha256(raw).hexdigest();p=OUT/kind/(d+".json");p.parent.mkdir(parents=True,exist_ok=True)
    if not p.exists():
        with p.open("xb") as f:f.write(raw)
    return d
def prior(season,with_digest=False):
    d=OUT/"season";out=[]
    for p in d.glob("*.json"):
        try:
            raw=p.read_bytes()
            if hashlib.sha256(raw).hexdigest()!=p.stem:continue
            x=json.loads(raw)
            if x.get("season")==season and x.get("kind")=="nflverse_public_native_history_v1":out.append((x,p.stem))
        except (ValueError,OSError):continue
    latest=max(out,key=lambda x:x[0]["observedAt"]) if out else (None,None)
    return latest if with_digest else latest[0]
def main():
    import nflreadpy as nfl
    import importlib.metadata
    report={}
    quote_counts={}
    # One schedule load serves the four completed years and the separate active year.
    all_schedule=nfl.load_schedules(seasons=list(SEASONS)).to_dicts()
    as_of_year=nfl_season(now())
    for season in SEASONS:
        old,old_digest=prior(season,with_digest=True)
        if old and season<as_of_year and old.get("completeHistoricalSeason") is True:
            report[str(season)]={"status":"cached","games":len(old["games"]),"playerRows":len(old["playerRows"]),"rosterIds":len(old["rosters"]),
                "finalGames":sum(g["completedScoreObserved"] for g in old["games"]),"completeHistoricalSeason":True}
            quote_counts[str(season)]=schedule_quote_availability(all_schedule,{g["gameId"]:g for g in old["games"]},season)
            continue
        try:
            at=now();g=schedule(all_schedule,season)
            quote_counts[str(season)]=schedule_quote_availability(all_schedule,g,season)
            r=roster(nfl.load_rosters_weekly(seasons=season).to_dicts(),season)
            weekly=nfl.load_player_stats(seasons=season,summary_level="week").to_dicts()
            s=history(weekly,g,season,at)
            readiness=active_readiness(g,weekly,s,season,at) if season>=as_of_year else None
            # A newer partial feed must not become the latest accepted native
            # archive. Report the actual attempt; keep the prior digest intact.
            removals={}
            regression=prior_regression(old,g,s,weekly=weekly,removals=removals) if season>=as_of_year else {}
            if regression:
                report[str(season)]={"status":"retained_prior_source_regression","games":len(old['games']),"finalGames":sum(x['completedScoreObserved'] for x in old['games']),"playerRows":len(old['playerRows']),"rosterIds":len(old['rosters']),"completeHistoricalSeason":old.get('completeHistoricalSeason',False),"archiveDigest":old_digest,"attemptedReadiness":readiness,"regression":regression,"sourceRemovals":removals}
                continue
            if not s or not r:raise ValueError("missing native evidence")
            complete=complete_regular_history(g,s,season,as_of_year)
            doc={"kind":"nflverse_public_native_history_v1","season":season,"observedAt":now(),"attribution":ATTRIBUTION,"loaderVersion":importlib.metadata.version("nflreadpy"),"games":list(g.values()),"rosters":r,"playerRows":s,"completeHistoricalSeason":complete,"pregameRosterStatusVerified":False,"originalPlatformSettlementVerified":False}
            digest=save("season",doc);report[str(season)]={"status":"observed","games":len(g),"finalGames":sum(v["completedScoreObserved"] for v in g.values()),"playerRows":len(s),"rosterIds":len(r),"completeHistoricalSeason":complete,"archiveDigest":digest}
            if readiness is not None:report[str(season)]['attemptedReadiness']=readiness
            if removals:report[str(season)]['sourceRemovals']=removals
        except Exception as e:report[str(season)]={"status":"pending","reason":type(e).__name__}
    # Same explicit provider ESPN ID from two sources, same team, same upcoming kickoff; never use names as IDs.
    matches=[]
    d=ROOT/"research/pickfinder-public-identity-v1/native-facts"
    nfl=prior(2026)
    if nfl:
        for p in sorted(d.glob("*.json")):
            try:
                raw=p.read_bytes()
                if hashlib.sha256(raw).hexdigest()!=p.stem:continue
                a=json.loads(raw)
                if a.get("sport")!="nfl" or a.get("source")!="espn:nfl":continue
                for g in a["events"]:
                    if g.get("status")!="pre" or iso(g["startAt"])<=iso(now()):continue
                    pair={team(t["abbr"]) for t in g["teams"]}
                    native=[x for x in nfl["games"] if x["espnEventId"]==g["eventId"] and {x["home"],x["away"]}==pair and abs((iso(x["startAt"])-iso(g["startAt"])).total_seconds())<=300]
                    if len(native)!=1:continue
                    n=native[0]
                    for e in a["roster"]:
                        cand=[x for x in nfl["rosters"] if x["week"]==n["week"] and x["espnId"]==e["playerId"] and x["team"]==team(e["team"]) and x["team"] in pair]
                        if len(cand)==1:matches.append({"espnEventId":g["eventId"],"gsisGameId":n["gameId"],"startAt":n["startAt"],"espnPlayerId":e["playerId"],"gsisPlayerId":cand[0]["gsisId"],"team":cand[0]["team"],"espnEvidenceDigest":p.stem,"pickfinderIdentityVerified":False})
            except (ValueError,KeyError,OSError,TypeError):continue
    matches=list({json.dumps(x,sort_keys=True):x for x in matches}.values())
    if matches:save("native-crosswalks",{"kind":"nfl_espn_gsis_crosswalk_v1","observedAt":now(),"rows":matches,"attribution":ATTRIBUTION,"pickfinderIdentityVerified":False})
    out={"kind":"public_nfl_native_history_health_v1","generatedAt":now(),"seasons":report,"gameOddsFieldCoverage":quote_counts,"espnGsisCandidateRows":len(matches),"paidRequests":0,"privateRepoUsed":False,"modelApproved":False}
    p=ROOT/"data/pickfinder-public-nfl-history-health.json";p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(out,indent=2)+"\n");print(json.dumps(out))
if __name__=="__main__":main()

