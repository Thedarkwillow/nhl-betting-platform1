#!/usr/bin/env python3
"""Bounded independent evidence probes. Output aggregate receipts only."""
import argparse, collections, hashlib, html, json, os, re, subprocess, urllib.request, urllib.parse
from datetime import datetime, timezone, timedelta
from pathlib import Path

HASH=re.compile(r"[a-f0-9]{64}")
SLUG=r"[a-z0-9]+(?:-[a-z0-9]+)*"
NFL="https://www.nfl.com"
ARCHIVE="research/pickfinder-public-identity-v1/dota-match-receipts"
def clock(x):
    try:
        t=datetime.fromisoformat(x.replace("Z","+00:00"))
        return t.astimezone(timezone.utc) if t.tzinfo else None
    except (AttributeError,ValueError):return None

def nfl_article(raw,url,observed_at):
    if not re.fullmatch(NFL+r"/news/week-\d{1,2}-"+SLUG+r"-inactives-"+SLUG,url):
        raise ValueError("unverified_article_origin")
    text=raw.decode("utf-8")
    schema=re.findall(r'<script type="application/ld\+json">([^<]+)</script>',text)
    docs=[json.loads(x) for x in schema]
    docs=[x for x in docs if isinstance(x,dict) and clock(x.get("datePublished")) and clock(x.get("dateModified"))]
    if len(docs)!=1:raise ValueError("ambiguous_article_clock")
    published,modified=(clock(docs[0][k]) for k in ("datePublished","dateModified"))
    if not published<=modified<=observed_at:raise ValueError("future_or_conflicting_article_clock")
    matches=set(re.findall(r'href="https://www\.nfl\.com/games/('+SLUG+r'-at-'+SLUG+r'-\d{4}-reg-\d{1,2})(?:[?"][^"]*)?"',text))
    groups=re.findall(r"<h3>\s*([A-Z ]+)\s*</h3>\s*<ul>(.*?)</ul>",text,re.S)
    if len(matches)!=1 or len(groups)!=2:raise ValueError("unverified_single_game_article_scope")
    game=next(iter(matches));away,home=re.fullmatch(r"("+SLUG+r")-at-("+SLUG+r")-\d{4}-reg-\d{1,2}",game).groups()
    if {t.strip().lower().replace(" ","-") for t,_ in groups}!={away,home}:raise ValueError("article_team_scope_mismatch")
    rows=[]
    for tag,block in groups:
        items=re.findall(r"<li>(.*?)</li>",block,re.S)
        if not 1<=len(items)<=15:raise ValueError("invalid_inactive_list")
        for item in items:
            ids=re.findall(r'href="/players/('+SLUG+r')/?"',item)
            if len(ids)!=1:raise ValueError("ambiguous_player_link")
            if re.search(r"emergency third",html.unescape(item),re.I):continue
            rows.append((tag.strip().lower().replace(" ","-"),ids[0]))
    if len(set(rows))!=len(rows) or not rows:raise ValueError("conflicting_inactives")
    return {"game":game,"rows":rows,"publishedAt":published,"modifiedAt":modified,"observedAt":observed_at,"digest":hashlib.sha256(raw).hexdigest()}

def nfl_status(receipt,*,game,team,player_slug,start,cutoff):
    # Player slug must come from a separately verified identity crosswalk.
    if not receipt or receipt["game"]!=game or not receipt["observedAt"]<cutoff<start:
        return "unknown"
    return "reported_inactive" if (team,player_slug) in receipt["rows"] else "unknown"

def exact_market(offer,moves,quotes,cutoff):
    fields=("platform","source","offerId","eventId","playerId","market","period","variant","side")
    canonical=("eventId","playerId","market","period","variant")
    if not all(isinstance(offer.get(k),str) and offer[k] for k in fields):return ([],None)
    start=clock(offer.get("startAt")); current=clock(offer.get("observedAt"))
    number=lambda v:type(v) in (int,float) and 0<=v<1e6
    if not(start and current and current<=cutoff<start and number(offer.get("line"))):return ([],None)
    history={}
    for m in [*moves,offer]:
        t=clock(m.get("observedAt"))
        if all(m.get(k)==offer[k] for k in fields) and m.get("startAt")==offer["startAt"] and t and t<=current and number(m.get("line")):
            if t in history and history[t]!=m["line"]:return ([],None)
            history[t]=m["line"]
    pairs=collections.defaultdict(dict);conflicts=set()
    for q in quotes:
        t=clock(q.get("quotedAt"));seen=clock(q.get("capturedAt"));a=q.get("americanOdds");side=q.get("side")
        if not (q.get("sourceTimed") is True and all(q.get(k)==offer[k] for k in canonical) and number(q.get("line")) and q.get("line")==offer["line"]
            and q.get("startAt")==offer["startAt"] and isinstance(q.get("book"),str) and q["book"] and isinstance(q.get("source"),str) and q["source"]
            and t and seen and t<=seen<=cutoff and abs(t-current)<=timedelta(minutes=5) and cutoff-t<=timedelta(minutes=15)
            and type(a) is int and 100<=abs(a)<=10000 and side in ("Higher","Lower")):continue
        key=(q["source"],q["book"],t)
        if side in pairs[key] and pairs[key][side]!=a:conflicts.add(key)
        pairs[key][side]=a
    complete=[(k,v) for k,v in pairs.items() if k not in conflicts and set(v)=={"Higher","Lower"}]
    selected=None
    if complete:
        recent=max(k[2] for k,_ in complete)
        finalists=[(k,v) for k,v in complete if k[2]==recent]
        if len(finalists)==1:selected=finalists[0]
    return (sorted(history.items()),selected)

def dota_series(docs):
    games={};bad=set()
    for d in docs:
        if d.get("kind")!="opendota_index_detail_reconciliation_v1" or not HASH.fullmatch(d.get("indexDigest","")):continue
        for item in d.get("finals",[]):
            g=item.get("game",{});a,b,t=map(clock,[g.get("startAt"),g.get("endAt"),item.get("observedAt")])
            ids=g.get("teamIds") or []; series=str(g.get("providerSeriesId",""));mid=str(g.get("providerGameId",""))
            if not (g.get("provider")=="opendota" and g.get("title")=="DOTA2" and series.isdigit() and int(series)>0 and mid.isdigit()
             and len(ids)==2 and len(set(ids))==2 and g.get("providerReportedFinal") is True and g.get("winnerTeamId") in ids
             and item.get("playerCount")==10 and HASH.fullmatch(item.get("sourceDigest","")) and a and b and t and a<b<=t
             and (b-a).total_seconds()==g.get("durationSeconds")):continue
            key=(series,str(g.get("leagueId")),tuple(sorted(ids))); value=(key,a,b,g.get("winnerTeamId"))
            if mid in games and games[mid]!=value:bad.add(mid)
            games[mid]=value
    group=collections.defaultdict(list)
    for mid,(k,a,b,_) in games.items():
        if mid not in bad:group[k].append((a,b))
    valid=[]
    scope_counts=collections.Counter(k[0] for k in group)
    for k,members in group.items():
        members.sort()
        if scope_counts[k[0]]==1 and len(members)>=2 and all(before[1]<=after[0] for before,after in zip(members,members[1:])):valid.append(len(members))
    return {"providerSeriesVerified":len(valid),"largestRetainedSeries":max(valid,default=0),"operatorMapOrderVerified":False,"rawRowsPublished":0}

def read_dota():
    paths=subprocess.check_output(["git","ls-tree","-r","--name-only","HEAD",ARCHIVE],text=True).splitlines()
    if not paths:raise ValueError("missing_opendota_archive")
    for p in paths:
        raw=subprocess.check_output(["git","show","HEAD:"+p])
        if hashlib.sha256(raw).hexdigest()!=Path(p).stem:raise ValueError("archive_digest_mismatch")
        yield json.loads(raw)

def cs2(client,now):
    from datasportsapi_esports_preflight import fixture_valid,game_valid,lineup_valid,stamp
    from datasportsapi_restricted_history import classify
    def get(p):return client.get(p).get("data")
    cs=[c for c in get("/v2/categories?sport=esports") if classify(c)=="CS2"]
    if len({c["id"] for c in cs})!=1:return {"status":"ambiguous_or_missing_cs2_category"}
    for day in (now.date(),now.date()-timedelta(days=1)):
        q=urllib.parse.urlencode({"date":day.isoformat(),"sport":"esports","category":cs[0]["id"]})
        fixtures=[r for r in get("/v2/fixtures?"+q) if fixture_valid(r) and r["status"].get("type")=="finished" and stamp(r["startTime"]).date()==day]
        if fixtures:break
    if not fixtures:return {"status":"no_completed_cs2_fixture_in_bounded_sample"}
    f=max(fixtures,key=lambda x:stamp(x["startTime"]));fid=f["id"]
    candidates=get(f"/v2/fixtures/{fid}/games")
    games=[g for g in candidates if game_valid(g,now) and isinstance(g.get("map"),str) and g["map"].strip()]
    if not games or len({g["id"] for g in games})!=len(games) or len({g["number"] for g in games})!=len(games):
        return {"status":"unverified_named_map"}
    g=min(games,key=lambda g:g["number"]);gid=g["id"]
    counts=lineup_valid(client.get(f"/v2/fixtures/{fid}/games/{gid}/lineups"),gid)
    if counts is None:return {"status":"player_lineup_not_verified"}
    return {"status":"provider_player_map_verified","maps":1,"playerRows":10,"headshotRows":counts["headshotKills"],"operatorOffersMatched":0}

def main():
    p=argparse.ArgumentParser();p.add_argument("lane",choices=["nfl","dota","cs2"]);args=p.parse_args()
    now=datetime.now(timezone.utc)
    if args.lane=="nfl":
        url=NFL+"/news/week-12-black-friday-inactives-denver-broncos-at-pittsburgh-steelers"
        with urllib.request.urlopen(url,timeout=20) as r:raw=r.read(3_000_001)
        if len(raw)>3_000_000:raise ValueError("oversized_article")
        d=nfl_article(raw,url,now)
        result={"status":"historical_official_list_parsed","listedInactivePlayers":len(d["rows"]),"game":d["game"],
                "sourcePublishedAt":d["publishedAt"].isoformat(),"capturedAt":now.isoformat(),"sourceDigest":d["digest"],
                "prospectiveInactivesVerified":0,"workloadConfirmed":False}
    elif args.lane=="dota":
        result=dota_series(read_dota())
    else:
        from datasportsapi_esports_preflight import Client
        key=os.environ.get("DATASPORTSAPI_API_KEY")
        if not key:result={"status":"secret_missing","calls":0}
        else:
            client=Client(key,max_calls=5)
            try:result=cs2(client,now)
            except (ValueError,TypeError,KeyError,OSError) as ex:
                label=str(ex);result={"status":label if re.fullmatch(r"http_\d{3}|request_cap",label) else "provider_contract_or_transport_unavailable"}
            result["calls"]=client.calls;result["quotaRemaining"]=client.quotaRemaining
    print(json.dumps({"lane":args.lane,**result,"paidEndpointsCalled":0,"rawRowsPublished":0,"modelPromoted":False}))
if __name__=="__main__":main()
