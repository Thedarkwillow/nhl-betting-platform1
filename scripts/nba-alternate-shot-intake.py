"""Authorized archive adapter: ESPN coordinates, independently reconciled NBA box totals.
No direct NBA/ESPN requests; no raw data printed or published.
"""
import collections,datetime as dt,hashlib,io,json,math,os,pathlib,re,sys,urllib.request
ROOT=pathlib.Path(__file__).resolve().parents[1]
RELEASE="https://github.com/sportsdataverse/sportsdataverse-data/releases/download/"
ASSETS={
 "shots":("espn_nba_shots/shots_2027.parquet","3695f56c20a23f7d6bcacdc1d5dd7ec291d5ff22da9bd17b5b84ee3c461994f2"),
 "players":("nba_crosswalk/nba_player_crosswalk_2027.parquet","5fa85095d63b113b10741e1c1fedcc32c2224afc6dbd651220620625daad830e"),
 "games":("nba_crosswalk/nba_schedule_crosswalk_2027.parquet","ec70ba49e3a5426f44bc274ab4a12f4b01ab25ed41470b5456d3a48148014eff"),
 "boxes":("nba_stats_player_game_logs/player_game_logs_2027.parquet","d3b4a6ce1fa809b28dbba6471e7832aa9fc5529f00b58c983d05664886659ff4")}
def sha(b):return hashlib.sha256(b).hexdigest()
def stamp(x):return dt.datetime.fromisoformat(x.replace("Z","+00:00"))
def clock():return dt.datetime.now(dt.timezone.utc).isoformat()
def name(x):
 import unicodedata
 return re.sub(r"[^a-z0-9]","",unicodedata.normalize("NFKD",str(x or "")).encode("ascii","ignore").decode().lower())
def team(x):return {"WSH":"WAS","GS":"GSW","NY":"NYK","NO":"NOP","SA":"SAS","PHO":"PHX","UTAH":"UTA","BRK":"BKN"}.get(str(x),str(x))
def count(x):return type(x) in (int,float) and math.isfinite(x) and x>=0 and x==int(x)
def refresh_assets():
 # Release URLs are mutable: verify the issuer's current digest before each fetch.
 tags={}
 for k,(suffix,_) in ASSETS.items():
  tag,filename=suffix.split("/")
  if tag not in tags:
   req=urllib.request.Request("https://api.github.com/repos/sportsdataverse/sportsdataverse-data/releases/tags/"+tag,headers={"Accept":"application/vnd.github+json","User-Agent":"independent-shot-research"})
   with urllib.request.urlopen(req,timeout=20) as res:raw=res.read(4_000_001)
   if len(raw)>4_000_000:raise ValueError("release_metadata_bound")
   tags[tag]=json.loads(raw)
  a=[x for x in tags[tag]["assets"] if x.get("name")==filename and x.get("browser_download_url")==RELEASE+suffix]
  if len(a)!=1 or not re.fullmatch("sha256:[a-f0-9]{64}",a[0].get("digest") or "") or not 0<a[0]["size"]<=12_000_000:raise ValueError("release_asset_contract")
  ASSETS[k]=(suffix,a[0]["digest"][7:])
 return len(tags)
def load(asset):
 import pyarrow.parquet as pq
 suffix,want=ASSETS[asset]
 with urllib.request.urlopen(RELEASE+suffix,timeout=35) as res:
  if not res.geturl().startswith("https://"):raise ValueError("redirect")
  raw=res.read(12_000_001)
 if len(raw)>12_000_000 or sha(raw)!=want:raise ValueError("asset_digest_changed")
 table=pq.read_table(io.BytesIO(raw))
 if table.num_rows>500000:raise ValueError("asset_row_bound")
 return table.to_pylist()
def zone(x,y,v):
 # Published hoopR coordinate frame: feet from center, hoops at +/-41.75.
 if not all(type(z) in (int,float) and math.isfinite(z) for z in (x,y)) or abs(x)>47 or abs(y)>25 or v not in (2,3):raise ValueError("coordinate")
 # Midcourt heaves lack an independently established attacking basket.
 if abs(x)<1:raise ValueError("ambiguous_half")
 longitudinal=41.75-abs(x); lateral=abs(y)
 if v==3:return 3 if lateral>=21 and longitudinal<=14 else 4
 return 0 if math.hypot(longitudinal,lateral)<=4 else 1 if lateral<=8.5 and longitudinal<=14.5 else 2
def index(rows,key):
 out={}
 for row in rows:
  k=key(row)
  if k in out:out[k]=None
  else:out[k]=row
 return out
def final_docs(root,at):
 for f in (root/"research/pickfinder-public-validation-v1/nba-final-history").glob("*.json"):
  try:
   raw=f.read_bytes();d=json.loads(raw)
   if sha(raw)!=f.stem or d.get("kind")!="nba_official_web_final_history_v1" or d.get("source")!="nba.com official game box score" or d.get("officialFinalClockVerified") is not True or not re.fullmatch("[a-f0-9]{64}",d.get("sourceResponseSha256","")):continue
   if not stamp(d["startAt"])<stamp(d["capturedAt"])<=stamp(at):continue
   yield d,sha(raw)
  except (OSError,ValueError,KeyError,TypeError):continue
def reconcile(shots,players,games,boxes,docs,at):
 shots_by=collections.defaultdict(list);box_by=collections.defaultdict(list)
 for r in shots:
  if r.get("season")==2027:shots_by[str(r.get("game_id"))].append(r)
 for r in boxes:
  if r.get("season")==2027 and r.get("season_type")=="regular-season":box_by[str(r.get("game_id"))].append(r)
 game=index((r for r in games if r.get("season")==2027 and r.get("match_confidence")==1 and r.get("match_method")=="both"),lambda r:str(r.get("nba_game_id")))
 player=index((r for r in players if r.get("season")==2027 and r.get("match_confidence")==1 and name(r.get("espn_full_name")) and name(r.get("espn_full_name"))==name(r.get("nba_player_name"))),lambda r:(str(r.get("espn_athlete_id")),str(r.get("espn_team_id"))))
 accepted=[];excluded=collections.Counter()
 for d,official in docs:
  try:
   gid=str(d["gameId"]).zfill(10);g=game.get(gid)
   if not g or not re.fullmatch("00226[0-9]{5}",gid):raise ValueError("event_crosswalk")
   eid=str(g["espn_game_id"]);rs=shots_by[eid]
   if not rs:raise ValueError("no_shots")
   if not d["rows"] or str(g["game_date"])[:10]!=d["rows"][0]["gameDate"]:raise ValueError("event_date")
   official_players=index(d["rows"],lambda r:str(r["playerId"]))
   if any(not r or r.get("officialGameFinalVerified") is not True or r.get("identityVerified") is not True or r.get("appeared") is not True for r in official_players.values()):raise ValueError("official_roster")
   expected=index(box_by[gid],lambda r:str(r["player_id"]))
   if any(not r for r in expected.values()) or set(expected)!=set(official_players):raise ValueError("box_roster")
   result={};totals={}
   for pid,b in expected.items():
    p=official_players[pid];t=team(b["team_abbreviation"])
    if t!=p["team"] or name(b["player_name"])!=name(p["player"]) or b["pts"]!=p["points"] or b["fg3m"]!=p["threePointersMade"] or str(b["game_date"])[:10]!=p["gameDate"]:raise ValueError("independent_box")
    vals=[b[k] for k in ("fga","fgm","fg3a","fg3m","ftm","pts")]
    if not all(count(v) for v in vals):raise ValueError("box_count")
    result[pid]={"playerId":pid,"team":t,"opponent":p["opponent"],"zones":[[0,0] for _ in range(5)],"ft":int(b["ftm"]),"points":int(b["pts"]),"threes":int(b["fg3m"])}
    totals[pid]=vals
   seen=set()
   for r in rs:
    text=str(r.get("type_text") or "")
    if "free throw" in text.lower():continue
    v=r.get("score_value")
    if v not in (2,3) or type(r.get("scoring_play")) is not bool:raise ValueError("shot_value")
    identity=(r.get("period_number"),r.get("clock_display_value"),r.get("team_id"),r.get("athlete_id_1"),r.get("coordinate_x"),r.get("coordinate_y"),r.get("type_id"),r["scoring_play"])
    if identity in seen:raise ValueError("ambiguous_duplicate_shot")
    seen.add(identity)
    link=player.get((str(r.get("athlete_id_1")),str(r.get("team_id"))))
    if not link:raise ValueError("player_crosswalk")
    pid=str(link["nba_player_id"]);p=result.get(pid);t=team(r.get("team_abbrev"))
    if not p or p["team"]!=t or name(r.get("athlete_name_1"))!=name(link["espn_full_name"]) or name(link["nba_player_name"])!=name(official_players[pid]["player"]):raise ValueError("player_identity")
    side="home" if official_players[pid]["home"] else "away"
    if str(r["team_id"])!=str(g[side+"_espn_team_id"]) or str(expected[pid]["team_id"])!=str(g["nba_"+side+"_team_id"]):raise ValueError("team_identity")
    z=zone(r["coordinate_x"],r["coordinate_y"],v);p["zones"][z][0]+=1;p["zones"][z][1]+=int(r["scoring_play"])
   for pid,p in result.items():
    z=p["zones"];fga,fgm,tpa,tpm,ft,pts=totals[pid]
    if [sum(x[0] for x in z),sum(x[1] for x in z),sum(x[0] for x in z[3:]),sum(x[1] for x in z[3:]),ft+sum(x[1]*(2 if i<3 else 3) for i,x in enumerate(z))]!=[fga,fgm,tpa,tpm,pts]:raise ValueError("shot_box_totals")
   home={r["team"] for r in d["rows"] if r["home"]};away={r["team"] for r in d["rows"] if not r["home"]}
   if len(home)!=1 or len(away)!=1 or home==away:raise ValueError("team_pair")
   accepted.append({"eventId":gid,"startAt":stamp(d["startAt"]).isoformat(),"home":next(iter(home)),"away":next(iter(away)),"officialDigest":ASSETS["shots"][1],"independentDigest":official,"rows":list(result.values()),"source":"SportsDataverse ESPN shots","sourceDigests":{k:v[1] for k,v in ASSETS.items()}})
  except (KeyError,TypeError,ValueError,OverflowError) as e:excluded[str(e) if isinstance(e,ValueError) and re.fullmatch("[a-z_]+",str(e)) else "schema_or_identity"]+=1
 return accepted,dict(excluded)
def main():
 if os.getenv("SDV_ESPN_SHOT_RESEARCH_AUTHORIZED")!="1":
  print(json.dumps({"status":"shot_source_permission_not_confirmed","requests":0,"rawRowsPublished":0,"paidRequests":0}));return
 metadata_requests=refresh_assets();data={k:load(k) for k in ASSETS};at=clock()
 rows,excluded=reconcile(data["shots"],data["players"],data["games"],data["boxes"],final_docs(ROOT,at),at)
 # Existing model expects exact unique game packets, recent samples only.
 rows=sorted(rows,key=lambda x:x["startAt"],reverse=True)[:200]
 if rows:
  dest=pathlib.Path(sys.argv[1]).resolve()
  if dest.parent!=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve():raise ValueError("restricted_output")
  with os.fdopen(os.open(dest,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600),"w") as f:
   json.dump({"kind":"nba_box_reconciled_shot_zone_packet_v1","observedAt":at,"games":rows,"source":"SportsDataverse ESPN shots + NBA box logs","sourceDigests":{k:v[1] for k,v in ASSETS.items()}},f,allow_nan=False)
 print(json.dumps({"status":"reconciled_alternate_shots" if rows else "no_independently_reconciled_shots","games":len(rows),"playerCharts":sum(len(r["rows"]) for r in rows),"excluded":excluded,"requests":metadata_requests+4,"rawRowsPublished":0,"paidRequests":0}))
if __name__=="__main__":main()
