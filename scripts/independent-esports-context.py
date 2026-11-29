"""Replay source-native public snapshots. Emit counts and historical model scores only."""
import hashlib
import json
import re
import subprocess
from datetime import datetime
from pathlib import Path
from urllib.parse import urlsplit
from esports_context_models import evaluate

ROOT = Path(__file__).resolve().parents[1]
BASE = "research/pickfinder-public-identity-v1/"
HASH = re.compile(r"[0-9a-f]{64}")


def receipts(name):
    paths = subprocess.check_output(["git","ls-tree","-r","--name-only","HEAD",BASE+name],cwd=ROOT,text=True)
    for path in paths.splitlines():
        raw = subprocess.check_output(["git","show","HEAD:"+path],cwd=ROOT)
        if hashlib.sha256(raw).hexdigest() != Path(path).stem:
            raise ValueError("Archive digest mismatch")
        yield json.loads(raw)


def number(x):
    return type(x) is int and x >= 0


def clock(s):
    d = datetime.fromisoformat(s.replace("Z","+00:00"))
    if d.tzinfo is None:
        raise ValueError("Missing timezone")
    return d


def record(index, conflicts, key, batch):
    if key in index and index[key] != batch:
        conflicts.add(key)
    index[key] = batch


def valorant(docs):
    maps, conflicts = {}, set()
    for d in docs:
        if d.get("kind") != "pickfinder_independent_valorant_finals_v1":
            continue
        for s in d["series"]:
            url = urlsplit(s["resultUrl"])
            if url.scheme != "https" or url.hostname != "www.vlr.gg" or not re.match(r"^/\d+/",url.path) or not HASH.fullmatch(s["responseSha256"]):
                continue
            start = clock(s["listedStartAt"])
            if clock(d["observedAt"]) <= start:
                continue
            for m in s["maps"]:
                players, mid = m["players"], str(m["mapId"])
                if not mid.isdigit() or not m["name"] or len(players)!=10 or not all(str(k).isdigit() for k in players):
                    continue
                if not all(all(number(stats.get(k)) for k in ("kills","deaths","assists")) for stats in players.values()):
                    continue
                batch = [dict(event=mid,player=k,date=start.date().isoformat(),series=url.path.split("/")[1],map=m["name"],
                              **{f:stats[f] for f in ("kills","deaths","assists")}) for k,stats in sorted(players.items())]
                record(maps,conflicts,mid,batch)
    rows = [p for mid,b in maps.items() if mid not in conflicts for p in b]
    return {"scope":"named-map player KDA", "maps":len(maps)-len(conflicts),"conflicts":len(conflicts),
            "historical":evaluate(rows,("kills","deaths","assists"),["map"])}


def dota(docs):
    games, conflicts = {}, set()
    for d in docs:
        if d.get("kind") != "opendota_index_detail_reconciliation_v1" or not HASH.fullmatch(d["indexDigest"]):
            continue
        for entry in d["finals"]:
            g = entry["game"]
            if g["provider"]!="opendota" or g["title"]!="DOTA2" or g["providerReportedFinal"] is not True or entry["playerCount"]!=10 or not HASH.fullmatch(entry["sourceDigest"]):
                continue
            start,end=clock(g["startAt"]),clock(g["endAt"])
            if not start<end<=clock(entry["observedAt"]) or (end-start).total_seconds()!=g["durationSeconds"]:
                continue
            teams,scores,mid = g["teamIds"],g["teamScores"],str(g["providerGameId"])
            if not mid.isdigit() or len(teams)!=2 or len(set(teams))!=2 or len(scores)!=2 or not all(number(x) for x in scores):
                continue
            batch = sorted([dict(event=mid,player=t,date=start.date().isoformat(),opponent=teams[1-i],kills=scores[i],allowed=scores[1-i])
                            for i,t in enumerate(teams)],key=lambda x:x["player"])
            record(games,conflicts,mid,batch)
    rows = [p for mid,b in games.items() if mid not in conflicts for p in b]
    return {"scope":"one OpenDota game, team attack and opponent kills; player and ordinal joins unavailable",
            "games":len(games)-len(conflicts),"conflicts":len(conflicts),"historical":evaluate(rows,("kills","allowed"),["opponent"])}


if __name__=="__main__":
    import runpy
    replay=runpy.run_path(str(ROOT/"scripts/esports-native-cache-replay.py"))["run"]
    result={t:replay(ROOT,t) for t in ("CS2","LOL","COD")}
    prior=json.loads((ROOT/"research/independent-native/esports-hosted-replays.json").read_text())
    for receipt in prior:
        result[receipt["title"]]["hostedHistoricalEvaluation"]=receipt
    result["VALORANT"]=valorant(receipts("valorant-map-finals"))
    result["DOTA2"]=dota(receipts("dota-match-receipts"))
    print(json.dumps({"source":"public archives only","titles":result,"originalOffersVerified":0,"modelApproved":False},allow_nan=False))
