import collections,csv,datetime as dt,decimal,gzip,hashlib,json,pathlib,re,sys,unicodedata
teams=dict(zip("Cardinals Falcons Ravens Bills Panthers Bears Bengals Browns Cowboys Broncos Lions Packers Texans Colts Jaguars Chiefs Raiders Chargers Rams Dolphins Vikings Patriots Saints Giants Jets Eagles Steelers 49ers Seahawks Buccaneers Titans Commanders".split(),"ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LV LAC LAR MIA MIN NE NO NYG NYJ PHI PIT SF SEA TB TEN WAS".split()))
market={"player_reception_yds":"receiving_yards","player_rush_yds":"rushing_yards","player_receptions":"receptions","player_pass_yds":"passing_yards"}
def clock(s):
 try:
  d=dt.datetime.fromisoformat(s.replace("Z","+00:00"))
  return d.astimezone(dt.timezone.utc) if d.utcoffset() is not None else None
 except (ValueError,AttributeError):return None
def name(s):return re.sub("[^a-z0-9]+","",unicodedata.normalize("NFKD",str(s or "")).encode("ascii","ignore").decode().lower())
def v(s):
 try:
  n=decimal.Decimal(str(s));return n if n.is_finite() else None
 except decimal.InvalidOperation:return None
path=pathlib.Path(sys.argv[2]); b=path.read_bytes(); f=json.loads(b)
assert hashlib.sha256(b).hexdigest()==path.stem and f["kind"]=="nflverse_public_native_history_v1" and f["season"]==2026
games=collections.defaultdict(list)
people=collections.defaultdict(list)
for g in f["games"]:
 if g["completedScoreObserved"]:games[clock(g["startAt"]),g["home"],g["away"]].append(g)
for p in f["playerRows"]:people[p["gameId"],name(p["name"])].append(p)
out={k:collections.Counter() for k in ("prizepicks","underdog")}
uniq=collections.defaultdict(set); matched=collections.defaultdict(set); dates=set()
with gzip.open(sys.argv[1],"rt",encoding="utf-8-sig") as h:
 for r in csv.DictReader(h):
  b=r["bookmaker"]
  if b not in out or r["sport_key"]!="football_nfl":continue
  n=out[b]; n["sampleRows"]+=1
  start=clock(r["commence_time"])
  if start:dates.add(start.date().isoformat())
  gg=games[start,teams.get(r["home_team"].split()[-1]),teams.get(r["away_team"].split()[-1])]
  if len(gg)!=1:continue
  g=gg[0]["gameId"]; n["gameMatchRows"]+=1; matched[b].add(g)
  ps=people[g,name(r["player_name"])]; k=market.get(r["market"])
  if len(ps)!=1 or k not in ps[0]["stats"]:continue
  if v(r["actual_value"])!=ps[0]["stats"][k]:
   n["reportedStatMissing" if v(r["actual_value"]) is None else "statDisagreementRows"]+=1;continue
  n["exactStatMatches"]+=1
  side=r["outcome_name"].lower()
  if side not in ("over","under"):continue
  for prefix in ("opening","closing"):
   time,point=clock(r[prefix+"_at"]),v(r[prefix+"_point"])
   if time and time<start and point is not None:
    uniq[b,prefix].add((g,ps[0]["playerId"],k,side,r["dfs_odds_type"],time,point))
for b,n in out.items():
 n.update({"matchedGames":len(matched[b]),"distinctVendorOpeningObservations":len(uniq[b,"opening"]),"distinctVendorClosingObservations":len(uniq[b,"closing"])})
print(json.dumps({"sampleDateRangeUTC":[min(dates),max(dates)],"byBook":out,"nativeIdsVerified":0,"trueMarketOpenCloseVerified":False,"rawRowsPublished":0,
 "sampleSHA256":hashlib.sha256(pathlib.Path(sys.argv[1]).read_bytes()).hexdigest(),"independentFactsSHA256":path.stem},indent=2))
