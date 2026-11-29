#!/usr/bin/env python3
"""Reconcile NBA and ESPN historical boxes. Report aggregate research coverage only."""
import argparse, hashlib, io, json, os, re, urllib.request
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

ARCHIVES={
 "player-cross":("hoopR-nba-data","4c8fafcc8154fd2fc8ac5e2bda8ea198933fe9b2","nba/crosswalk/parquet/nba_player_crosswalk_2026.parquet","f8cd2afd9a08a367b7d2d9e4ef012654a952162f9255f37f0a57c20aa1dc5136"),
 "schedule-cross":("hoopR-nba-data","4c8fafcc8154fd2fc8ac5e2bda8ea198933fe9b2","nba/crosswalk/parquet/nba_schedule_crosswalk_2026.parquet","6169d3b2acdbe92a3ea84af82d999f6481ff723441236d4d8e193509436991d1"),
 "player-box-espn":("hoopR-nba-data","4c8fafcc8154fd2fc8ac5e2bda8ea198933fe9b2","nba/player_box/parquet/player_box_2026.parquet","29a29dc9efd055a93e069a0382ac830d98a13274bee655beba69d95cff099713"),
 "native-player_boxscores":("hoopR-nba-stats-data","d03b90a4cc0565542bf222047cbdd2b4347bccf4","nba_stats/player_boxscores/parquet/player_boxscores_2026.parquet","a0b280ebb0c955e501c0e6feab3f6d726bd9f1b7c2d13f5b5c0746049459132e"),
 "native-schedules":("hoopR-nba-stats-data","d03b90a4cc0565542bf222047cbdd2b4347bccf4","nba_stats/schedules/parquet/nba_schedule_2026.parquet","a2bde9086d80d57bd00eef166264963f231a321ad381814d831833741828e3c3"),
}
FIELDS={"points":("points","points"),"rebounds":("rebounds_total","rebounds"),"assists":("assists","assists"),
        "steals":("steals","steals"),"blocks":("blocks","blocks"),"turnovers":("turnovers","turnovers"),
        "threePointersMade":("three_pointers_made","three_point_field_goals_made")}

def table(key, input_dir):
    import pyarrow.parquet as pq
    repo,commit,path,h=ARCHIVES[key]
    if input_dir:
        raw=(input_dir/f"nba-{key}.parquet").read_bytes()
    else:
        url=f"https://raw.githubusercontent.com/sportsdataverse/{repo}/{commit}/{path}"
        with urllib.request.urlopen(url, timeout=30) as response:
            raw=response.read(5_000_001)
    if len(raw)>5_000_000 or hashlib.sha256(raw).hexdigest()!=h:
        raise ValueError(f"bad archive digest: {key}")
    return pq.read_table(io.BytesIO(raw)).to_pylist()

def index(rows, *fields):
    out=defaultdict(list)
    for r in rows:out[tuple(str(r.get(k)) for k in fields)].append(r)
    return {k:rs[0] for k,rs in out.items() if len(rs)==1}

def cross_index(cross, left, right):
    candidates=defaultdict(set)
    reverse=defaultdict(set)
    for r in cross:
        a,b=r.get(left),r.get(right)
        if r.get("season")==2026 and r.get("match_confidence")==1 and str(a).isdigit() and str(b).isdigit():
            candidates[str(a)].add(str(b));reverse[str(b)].add(str(a))
    return {a:next(iter(bs)) for a,bs in candidates.items() if len(bs)==1 and len(reverse[next(iter(bs))])==1}

def joined_metrics(native, other):
    values={k:native[a] for k,(a,b) in FIELDS.items()
            if type(native.get(a)) is int and native[a]>=0 and type(other.get(b)) is int and other[b]==native[a]}
    for name, parts in (("pra",("points","rebounds","assists")),("pr",("points","rebounds")),
                        ("pa",("points","assists")),("ra",("rebounds","assists"))):
        if all(k in values for k in parts):values[name]=sum(values[k] for k in parts)
    return values

def verified_side(native, other, schedule, cross):
    side=native.get("side")
    if side not in ("home","away") or other.get("home_away")!=side:return None
    rev="away" if side=="home" else "home"
    if any(schedule.get(f"{x}_wl") not in ("W","L") or type(schedule.get(f"{x}_pts")) is not int for x in (side,rev)):
        return None
    if schedule[f"{side}_wl"]==schedule[f"{rev}_wl"]:return None
    if str(schedule[f"{side}_team_id"])!=str(native.get("team_id")) or str(schedule[f"{side}_team_id"])!=str(cross.get(f"nba_{side}_team_id")):
        return None
    if str(schedule[f"{rev}_team_id"])!=str(cross.get(f"nba_{rev}_team_id")):return None
    if (str(other.get("team_id"))!=str(cross.get(f"{side}_espn_team_id")) or
        str(other.get("opponent_team_id"))!=str(cross.get(f"{rev}_espn_team_id")) or
        (other.get("team_score"),other.get("opponent_team_score"))!=(schedule[f"{side}_pts"],schedule[f"{rev}_pts"])):
        return None
    if str(other.get("game_date"))!=str(cross.get("game_date")) or str(schedule.get("game_date"))!=str(cross.get("game_date")):
        return None
    return (schedule[f"{side}_team_abbreviation"],schedule[f"{rev}_team_abbreviation"])

def build(assets, known, on_appearance=None, *, emit_market_rows=True):
    sched=index(assets["native-schedules"],"game_id")
    games=[r for r in assets["schedule-cross"] if r.get("match_method")=="both" and r.get("season_type")=="Regular Season"]
    game_ids=cross_index(games,"nba_game_id","espn_game_id")
    cross=index(games,"nba_game_id")
    players=cross_index(assets["player-cross"],"nba_player_id","espn_athlete_id")
    espn=index(assets["player-box-espn"],"game_id","athlete_id")
    native=index(assets["native-player_boxscores"],"game_id","person_id")
    box_digest=ARCHIVES["native-player_boxscores"][3];role_digest=ARCHIVES["player-box-espn"][3]
    out=[]; appearances=Counter()
    for (event,ident),n in native.items():
        c=cross.get((event,));s=sched.get((event,));e=espn.get((game_ids.get(event),players.get(ident)))
        if not all((c,s,e)) or n.get("season")!=2026 or s.get("season")!=2026 or e.get("season")!=2026:continue
        if (n.get("season_type_id")!="2" or s.get("season_type")!="regular-season" or e.get("season_type")!=2 or
            e.get("did_not_play") is not False or n.get("comment") or not re.fullmatch(r"\d{1,2}:[0-5]\d",str(n.get("minutes")))):
            continue
        mins,secs=map(int,n["minutes"].split(":"))
        if not 0<60*mins+secs<=4200:continue
        sides=verified_side(n,e,s,c); start=e.get("game_date_time")
        if not sides or not isinstance(start,datetime) or start.tzinfo is None:continue
        if not all(re.fullmatch(r"[A-Z]{3}",str(x)) for x in sides) or sides[0]==sides[1]:continue
        start=int(start.timestamp()*1000)
        if start>=known:continue
        vals=joined_metrics(n,e)
        if not vals:continue
        # Official boxes assign position only to starters. No bench-role inference,
        # no generic roster position substitution, no promotion to current role.
        pos=n.get("position")
        role=(pos if pos in ("G","F","C") and e.get("starter") is True and
              e.get("athlete_position_abbreviation")==pos else None)
        appearances[role or "unverified_position"]+=1
        if on_appearance:
            on_appearance(event, ident, sides, start, known, role, vals, n, e, s)
        if not emit_market_rows:continue
        for metric,value in vals.items():
            out.append(dict(sport="NBA",event=event,id=ident,team=sides[0],opponent=sides[1],metric=metric,value=value,period="full_game",
                identityNamespace="nba:official",start=start,knownAt=known,archiveDigest=box_digest,corroborationDigest=role_digest,appeared=True,
                **(dict(role=role,roleVerified=True,roleKnownAt=known,roleNamespace="nba:matched-starter-position",roleDigest=role_digest) if role else {})))
    return out,dict(appearances)

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--input-dir",type=Path)
    p.add_argument("--output",type=Path)
    a=p.parse_args()
    root=Path(__file__).resolve().parents[1]
    if a.output and a.output.resolve().is_relative_to(root):p.error("keep player rows outside checkout")
    assets={k:table(k,a.input_dir) for k in ARCHIVES}
    at=datetime.now(timezone.utc)
    rows,by_role=build(assets,int(at.timestamp()*1000))
    if not rows:raise ValueError("NBA cross-check produced no rows")
    if a.output:
        with os.fdopen(os.open(a.output,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w") as f:
            json.dump(dict(kind="independent_backfilled_role_rows_v1",observedAt=at.isoformat(),rows=rows),f)
    print(json.dumps(dict(kind="nba_compatible_history_receipt_v1",games=len({r["event"] for r in rows}),byRole=by_role,
                          rows=len(rows),sourceDigests={k:v[3] for k,v in ARCHIVES.items()},paidRequests=0,modelApproved=False)))

if __name__=="__main__":main()
