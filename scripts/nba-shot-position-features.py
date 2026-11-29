#!/usr/bin/env python3
"""Pinned chart coordinates and explicit positions, joined to verified boxes."""
import hashlib, io, math, runpy, urllib.request
from collections import Counter, defaultdict
from pathlib import Path

BASE=runpy.run_path(str(Path(__file__).with_name("backfill-nba-opponent-history.py")))
DIGEST="a3bd6328f99b0e23137e223895e3b3088f8e1f871d49c754e86868893a2bcf9d"
URL="https://raw.githubusercontent.com/sportsdataverse/hoopR-nba-data/4c8fafcc8154fd2fc8ac5e2bda8ea198933fe9b2/nba/shots/parquet/shots_2026.parquet"
ZONES=("rim","paint","midrange","corner_long","other_long")
EXACT={"PG":"G","SG":"G","SF":"F","PF":"F","C":"C"}

def explicit_position(native,espn):
    label=espn.get("athlete_position_abbreviation")
    if (label in EXACT and espn.get("starter") is True and
        native.get("position") in (EXACT[label],label)):
        return label
    return None

def zone(x,y):
    if any(type(v) not in (int,float) or not math.isfinite(v) for v in (x,y)) or abs(x)>47 or abs(y)>25:return None
    baseline=47-abs(x)
    distance=math.hypot(abs(x)-41.75,y)
    if distance<=4:return "rim"
    if baseline<=19 and abs(y)<=8:return "paint"
    if baseline<=14 and abs(y)>=21.5:return "corner_long"
    if distance<22:return "midrange"
    return "other_long"

def chart(raw):
    index=defaultdict(list)
    for s in raw:
        if "Free Throw" in s["type_text"]:continue
        identity=(s["game_id"],s["athlete_id_1"],s["team_id"])
        index[tuple(map(str,identity))].append(s)
    return index

def reconciled_chart(events, stats):
    if not events or type(stats.get("field_goals_attempted")) is not int:return None
    counts=Counter(); seen=set();located=0;made=0;pts=0;threes=0
    for r in events:
        key=tuple(r[k] for k in ("period_number","clock_display_value","type_id","coordinate_x","coordinate_y","score_value"))
        if key in seen:return None
        seen.add(key)
        score=r["score_value"]
        if not ((r["scoring_play"] is False and score==0) or (r["scoring_play"] is True and score in (2,3))):return None
        made+=bool(score);pts+=score;threes+=score==3
        z=zone(r["coordinate_x"],r["coordinate_y"])
        if z:located+=1;counts[z+"Attempts"]+=1;counts[z+"Makes"]+=bool(score)
    if (len(events)!=stats["field_goals_attempted"] or made!=stats.get("field_goals_made") or
        threes!=stats.get("three_pointers_made") or pts!=stats.get("points",0)-stats.get("free_throws_made",0) or located!=len(events)):return None
    return dict(counts)

def shots(input_dir):
    import pyarrow.parquet as pq
    if input_dir:
        raw=(input_dir/"nba-shots-espn.parquet").read_bytes()
    else:
        with urllib.request.urlopen(URL,timeout=45) as r:raw=r.read(24_000_001)
    if len(raw)>24_000_000 or hashlib.sha256(raw).hexdigest()!=DIGEST:raise ValueError("shot archive digest mismatch")
    fields="game_id athlete_id_1 team_id type_text type_id period_number clock_display_value score_value scoring_play coordinate_x coordinate_y".split()
    return chart(pq.read_table(io.BytesIO(raw),columns=fields).to_pylist())
