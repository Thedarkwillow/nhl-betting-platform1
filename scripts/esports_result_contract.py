"""Offline result-contract evaluation; no wagering, provider calls or publication.
Rules reference: https://help.underdogsports.com/en/articles/10905524-pick-em-scoring-esports
Only exact verified final statistics are evaluated. Platform settlement remains unknown.
"""
from datetime import datetime
from math import isfinite
from statistics import mean
RULES={
 "CS2": {"kills","deaths","assists","headshots"},
 "VALORANT":{"kills","deaths","assists","headshots"},
 "LOL":{"kills","deaths","assists","creep_score"},
 "DOTA2":{"kills","deaths","assists","last_hits"},
 "COD":{"kills","deaths"},
}
def result(offer,final):
    sport=offer.get("sport");stat=offer.get("stat");maps=offer.get("maps")
    def pending(reason):return {"status":"pending","reason":reason,"platformSettlementVerified":False}
    if sport not in RULES or stat not in RULES[sport] or not isinstance(maps,list) or not maps or any(type(i)is not int or i<1 for i in maps) or len(set(maps))!=len(maps):return pending("scope")
    if not all(offer.get(k) for k in ("matchEvidenceId","verifiedPlayerId")) or offer.get("identityVerified") is not True or offer.get("scoringVerified") is not True:return pending("identity_or_scoring")
    if final.get("matchEvidenceId")!=offer["matchEvidenceId"] or final.get("sport")!=sport or final.get("sourceAuthorized") is not True or final.get("officialFinalVerified") is not True or not final.get("sourceRef"):return pending("final_evidence")
    if final.get("chronobreakResolved") is not True or final.get("scheduleDispositionVerified") is not True:return pending("special_rules")
    line=offer.get("line")
    if type(line) not in (int,float) or not isfinite(line):return pending("line")
    records=final.get("maps",[])
    if any(sum(r.get("index")==i for r in records)!=1 for i in maps):return pending("missing_or_duplicate_map")
    selected=[next(r for r in records if r.get("index")==i) for i in maps]
    if any(r.get("forfeit") is True for r in selected):return {"status":"void_candidate","reason":"forfeit","platformSettlementVerified":False}
    total=played=rounds=0
    for r in selected:
        if r.get("completed") is not True or r.get("forfeit") is not False:return pending("map_not_verified_complete")
        p=[p for p in r.get("players",[]) if p.get("id")==offer["verifiedPlayerId"]]
        if len(p)!=1:return pending("participation")
        p=p[0]
        if p.get("participationVerified") is not True:return pending("participation")
        if sport in ("CS2","VALORANT"):
            a,b=p.get("roundsPlayed"),r.get("roundsPlayed")
            if type(a)is not int or type(b)is not int or not 0<a<=b or r.get("overtimeIncluded") is not True:return pending("rounds_or_overtime")
            played+=a;rounds+=b
        elif p.get("playedFullMap") is not True:return pending("participation")
        v=p.get(stat)
        if type(v)is not int or v<0:return pending("missing_stat")
        total+=v
    if rounds and played*2<=rounds:return pending("participation_threshold")
    return {"status":"statistical_result","actual":total,"direction":"Higher" if total>line else "Lower" if total<line else "Tie","platformSettlementVerified":False}
def _clock(value):
    try:
        t=datetime.fromisoformat(value.replace("Z","+00:00"))
        return t if t.utcoffset() is not None else None
    except (AttributeError, ValueError):
        return None

def _key(value):
    return isinstance(value,str) and bool(value.strip()) and value==value.strip()

def exact_result(offer,final):
    """Independently grade a specific original side's statistic, not an entry."""
    def pending(reason):return {"status":"pending","reason":reason,"platformSettlementVerified":False}
    binding=offer.get("exactResultBinding")
    if not isinstance(binding,dict) or binding.get("independentlyVerified") is not True or binding.get("originalOperatorOfferVerified") is not True or not _key(binding.get("evidenceRef")) or not _key(binding.get("originalOfferEvidenceRef")):
        return pending("missing_independent_scope_binding")
    if offer.get("operator") not in ("Underdog","PrizePicks") or offer.get("originalSide") not in ("Higher","Lower"):
        return pending("original_offer_or_side")
    for key in ("operator","originalOfferId","originalSideId","originalSide","line","verifiedPlayerId","stat","maps","matchEvidenceId"):
        if binding.get(key)!=offer.get(key) or (key not in ("line","maps") and not _key(offer.get(key))):
            return pending("original_offer_or_side")
    fields=("providerSeriesId","providerTeamId","providerOpponentId","tournamentId","edition")
    if not all(_key(binding.get(k)) for k in fields) or binding["providerTeamId"]==binding["providerOpponentId"]:
        return pending("event_identity")
    if any(binding[k]!=final.get(k) for k in ("providerSeriesId","tournamentId","edition")):
        return pending("event_identity")
    teams=final.get("providerTeamIds")
    if not isinstance(teams,list) or len(teams)!=2 or not all(_key(t) for t in teams) or set(teams)!={binding["providerTeamId"],binding["providerOpponentId"]}:
        return pending("event_teams")
    if type(binding.get("bestOf")) is not int or binding["bestOf"]<1 or binding["bestOf"]!=final.get("bestOf"):
        return pending("series_format")
    obs,start,actual,finished,reviewed=map(_clock,(offer.get("observedAt"),binding.get("scheduledStartAt"),
        final.get("startedAt"),final.get("finalizedAt"),binding.get("reviewedAt")))
    if not all((obs,start,actual,finished,reviewed)) or not (obs<min(start,actual)<=actual<finished<=reviewed) or _clock(offer.get("scheduledStartAt"))!=start or _clock(final.get("scheduledStartAt"))!=start:
        return pending("event_clocks")
    scopes,records,ordinals=binding.get("units"),final.get("maps"),offer.get("maps")
    if not isinstance(scopes,list) or not isinstance(records,list) or not isinstance(ordinals,list) or not ordinals or any(type(n) is not int or not 1<=n<=binding["bestOf"] for n in ordinals):
        return pending("map_scope")
    if not all(isinstance(x,dict) and _key(x.get("nativeMapId")) for x in scopes+records):
        return pending("native_map_ids")
    if len(scopes)!=len(ordinals) or any(len({x["nativeMapId"] for x in group})!=len(group) for group in (scopes,records)):
        return pending("missing_or_duplicate_native_map")
    modes=offer.get("originalModesByOrdinal")
    if offer.get("sport")=="COD" and not isinstance(modes,dict):
        return pending("original_mode_scope")
    for ordinal in ordinals:
        a=[x for x in scopes if type(x.get("index")) is int and x["index"]==ordinal]
        b=[x for x in records if type(x.get("index")) is int and x["index"]==ordinal]
        if len(a)!=1 or len(b)!=1 or a[0]["nativeMapId"]!=b[0]["nativeMapId"] or a[0].get("orderIndependentlyVerified") is not True:
            return pending("map_identity_or_order")
        if offer.get("sport")=="COD" and (not _key(modes.get(str(ordinal))) or modes[str(ordinal)]!=a[0].get("mode") or a[0]["mode"]!=b[0].get("mode") or offer.get("edition")!=binding["edition"]):
            return pending("mode_or_edition")
        players=b[0].get("players")
        if not isinstance(players,list) or not all(isinstance(p,dict) for p in players) or not any(p.get("id")==offer["verifiedPlayerId"] and p.get("providerTeamId")==binding["providerTeamId"] for p in players):
            return pending("player_team")
    grade=result(offer,final)
    if grade["status"]=="statistical_result":
        outcome="tie" if grade["direction"]=="Tie" else "hit" if grade["direction"]==offer["originalSide"] else "miss"
        return {**grade,"exactIndependentResultVerified":True,"statisticalOutcome":outcome}
    return grade

def threshold_replay(values,line):
    if len(values)<10 or any(type(v)is not int or v<0 for v in values) or type(line) not in (int,float) or not isfinite(line):return None
    sample=values[-20:]
    n=len(sample)
    return {"n":n,"mean":mean(sample),"historicalHigherCount":sum(v>line for v in sample),"historicalLowerCount":sum(v<line for v in sample),"historicalTieCount":sum(v==line for v in sample),"calibratedProbability":None,"prospectiveForecast":False}
