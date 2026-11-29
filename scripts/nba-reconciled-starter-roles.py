"""Historical team-note roles. Never certify reserves, switches or live roles."""
import hashlib,json,re
from datetime import datetime
from pathlib import Path

POSITIONS={"PG":"G","SG":"G","SF":"F","PF":"F","C":"C"}
SOURCES=(
    ("nba-mil-official-starter-roles-2026.json","e29ab8fd769a43f26dcf59e248db58418a349d640fda8128f34c815a610951eb",
     "https://www.nba.com/gamenotes/bucks.pdf?id=1045814","2026-02-06"),)
ROOT=Path(__file__).resolve().parents[1]/"research"/"independent-native"

def roles(root=ROOT):
    out={}
    for name,sha,url,published in SOURCES:
        raw=(root/name).read_bytes()
        if hashlib.sha256(raw).hexdigest()!=sha:raise ValueError("historical role archive hash mismatch")
        d=json.loads(raw)
        if ((d.get("kind"),d.get("source"),d.get("sourceDocumentDate"),d.get("historicalOnly"))
            != ("nba_official_reported_starters_v1",url,published,True)):
            raise ValueError("unrecognized historical role archive")
        t=datetime.fromisoformat(d["rolesUsableAfter"].replace("Z","+00:00"))
        if t.date().isoformat()<=published:raise ValueError("historical role bound before publication")
        for game in d["games"]:
            key=game["event"],game["team"]
            ids=game["positions"]
            if (key in out or set(ids)!=set(POSITIONS) or len(set(ids.values()))!=5 or
                not all(re.fullmatch(r"[0-9]+",x) for x in [key[0],*ids.values()]) or
                not all(re.fullmatch(r"[A-Z]{3}",x) for x in [key[1],game["opponent"]]) or key[1]==game["opponent"] or
                not ("2025-10-01"<=game["date"]<=published) or type(game["home"]) is not bool or
                any(type(game[k]) is not int for k in ("score","opponentScore"))):
                raise ValueError("invalid historical role row")
            out[key]={**game,"after":int(t.timestamp()*1000)}
    return out

def match(game,player,sides,native,espn,schedule,prior_exact):
    if (not game or espn.get("starter") is not True or native.get("side") not in ("home","away") or
        (game["team"],game["opponent"])!=sides):
        return None
    side=native["side"];other="away" if side=="home" else "home"
    if ((game["date"],game["home"],game["score"],game["opponentScore"])!=
        (str(schedule.get("game_date"))[:10],side=="home",schedule.get(side+"_pts"),schedule.get(other+"_pts"))):
        return None
    label=next((k for k,v in game["positions"].items() if v==player),None)
    if not label or native.get("position")!=POSITIONS[label] or prior_exact not in (None,label):
        return None
    return label,game["after"]
