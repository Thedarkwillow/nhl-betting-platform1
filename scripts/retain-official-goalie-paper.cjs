"use strict";
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const review=Object.freeze({eventId:2026020429,startAt:"2026-11-29T22:00:00Z",team:"BOS",opponent:"VAN",
 goalieId:8480022,goalieFirst:"Michael",goalieLast:"DiPietro",opponentTeamId:23,season:20262027,
// Reviewed first-party club report; a projected lineup is not a confirmation.
 article:"https://www.nhl.com/bruins/news/practice-report-injury-lineup-updates-ahead-of-meeting-with-canucks",
 phrase:"Michael DiPietro will start in net for Boston against Vancouver"});
const index=(a,f)=>{const m=new Map();for(const x of a){const k=f(x);m.set(k,m.has(k)?null:x);}return m;};
const bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const dt=Date.parse, isCount=x=>Number.isSafeInteger(x)&&x>=0&&x<=125;
const iso=t=>new Date(dt(t)).toISOString();
function matchedFinal(x,club,g){
 if(!g||g.id!==x.gameId||g.gameType!==2||g.gameDate!==x.gameDate||!["OFF","FINAL"].includes(g.gameState))return null;
 const h=g.homeTeam?.abbrev,a=g.awayTeam?.abbrev,other=x.homeRoad==="H"&&h===club?a:x.homeRoad==="R"&&a===club?h:null;
 return other&&other===x.opponentTeamAbbrev?other:null;
}
function reconcile(v,at,m=review){
 const parse=k=>JSON.parse(v[k]);
 const home=index(parse("home").games,g=>g.id),away=index(parse("away").games,g=>g.id);
 const g=home.get(m.eventId),g2=away.get(m.eventId);
 const ok=g=>g?.gameType===2&&g.homeTeam?.abbrev===m.team&&g.awayTeam?.abbrev===m.opponent&&
  g.awayTeam.id===m.opponentTeamId&&dt(g.startTimeUTC)===dt(m.startAt)&&["FUT","PRE"].includes(g.gameState);
 if(!ok(g)||!ok(g2)||!(dt(at)<dt(m.startAt))||!v.club.toString("utf8").includes(m.phrase))
  throw Error("no_verified_official_pregame_starter");
 const roster=parse("roster").goalies.filter(x=>x.id===m.goalieId&&x.firstName?.default===m.goalieFirst&&x.lastName?.default===m.goalieLast);
 if(roster.length!==1)throw Error("confirmed_goalie_roster_mismatch");
 const src=Object.fromEntries(Object.entries(v).map(([k,b])=>[k,sha(b)]));
 const finals=[],teamShots=[];
 const rows=k=>{const x=parse(k);if(!Array.isArray(x.data)||x.total!==x.data.length||x.total>100)throw Error("source_truncated");return x.data;};
 for(const x of index(rows("goalies"),x=>x.gameId).values()){
  if(!x||x.playerId!==m.goalieId||x.teamAbbrev!==m.team||x.gamesStarted!==1||x.gamesPlayed!==1||
    !isCount(x.saves)||!isCount(x.shotsAgainst)||x.saves>x.shotsAgainst||x.shotsAgainst<1)continue;
  const game=home.get(x.gameId),opp=matchedFinal(x,m.team,game);
  if(!opp||!(dt(game.startTimeUTC)<dt(at)))continue;
  finals.push({official:true,sourceSha256:src.goalies,startAt:iso(game.startTimeUTC),availableAt:at,eventId:String(x.gameId),
   playerId:String(m.goalieId),team:m.team,opponent:opp,started:true,saves:x.saves,shotsAgainst:x.shotsAgainst});
 }
 for(const x of index(rows("shots"),x=>x.gameId).values()){
  if(!x||x.teamId!==m.opponentTeamId||x.gamesPlayed!==1||!isCount(x.shotsForPerGame)||x.shotsForPerGame<1)continue;
  const game=away.get(x.gameId),opp=matchedFinal(x,m.opponent,game);
  if(!opp||!(dt(game.startTimeUTC)<dt(at)))continue;
  teamShots.push({official:true,sourceSha256:src.shots,startAt:iso(game.startTimeUTC),availableAt:at,eventId:String(x.gameId),
   team:m.opponent,opponent:opp,shotsOnGoal:x.shotsForPerGame});
 }
 if(!finals.length||!teamShots.length)throw Error("missing_verified_goalie_history");
 const starts=[{official:true,sourceSha256:src.club,sourceUrl:m.article,eventId:String(m.eventId),startAt:iso(m.startAt),observedAt:at,
  team:m.team,opponent:m.opponent,playerId:String(m.goalieId),status:"confirmed"}];
 return {kind:"restricted_nhl_goalie_paper_evidence_v1",observedAt:at,starts,finals,teamShots,sourceDigests:src};
}
function urls(m=review){
 const web="https://api-web.nhle.com/v1/",rest="https://api.nhle.com/stats/rest/en/";
 const query=(kind,which)=>rest+kind+"/summary?"+new URLSearchParams({isAggregate:"false",isGame:"true",limit:"100",
  cayenneExp:"seasonId="+m.season+" and gameTypeId=2 and "+which});
 return {home:web+"club-schedule-season/"+m.team+"/"+m.season,away:web+"club-schedule-season/"+m.opponent+"/"+m.season,
  roster:web+"roster/"+m.team+"/"+m.season,club:m.article,goalies:query("goalie","playerId="+m.goalieId),
  shots:query("team","teamId="+m.opponentTeamId)};
}
async function source(url,kind){
 const u=new URL(url);
 if(u.protocol!=="https:"||!["api-web.nhle.com","api.nhle.com","www.nhl.com"].includes(u.hostname))throw Error("official_host_not_allowed");
 let raw;
 try{
  ({stdout:raw}=await promisify(execFile)("curl",["--fail","--silent","--show-error","--max-time","20","--max-filesize","4000000",url],
   {encoding:"buffer",maxBuffer:4100000,timeout:21000}));
 }catch(e){throw Error("official_source_"+kind+"_curl_"+(Number.isSafeInteger(e.code)?e.code:"unavailable"));}
 if(!raw.length||raw.length>4000000)throw Error("invalid_official_source_"+kind);
 return raw;
}
async function retain(archive,{clock=()=>new Date().toISOString(),get=source,m=review}={}){
 if(!(dt(clock())<dt(m.startAt)))return {status:"reviewed_fixture_already_started",sourceRequests:0};
 const base="morning/goalie-saves-paper-v1/"+m.startAt.slice(0,10),rkey=base+"/receipt.json";
 if(await archive.read(rkey,{missingOk:true}))return {status:"existing_goalie_packet_no_refetch",sourceRequests:0};
 const product=await Promise.all(Object.entries(urls(m)).map(async ([k,url])=>[k,await get(url,k)]));
 const a=clock(),d=reconcile(Object.fromEntries(product),a,m),b=bytes(d),digest=sha(b);
 if(a.slice(0,10)!==m.startAt.slice(0,10))throw Error("source_capture_day_disagrees");
 await immutable(archive,base+"/"+digest+".json",b);
 const readbackAt=clock();
 if(!(dt(a)<=dt(readbackAt)&&dt(readbackAt)<dt(m.startAt)))throw Error("archive_was_not_read_before_start");
 await immutable(archive,rkey,bytes({kind:"restricted_nhl_goalie_paper_receipt_v1",readbackAt,sha256:digest}));
 return {status:"restricted_goalie_evidence_readback_verified",readbackAt,sourceRequests:product.length,sha256:digest,
  confirmedStarters:d.starts.length,officialPriorStarts:d.finals.length,opponentShotGames:d.teamShots.length,
  minimumPriorStarts:8,qualifiedHistory:d.finals.length>=8&&d.teamShots.length>=5,scheduledForecastVerified:false,
  paidRequests:0,rawRowsPublished:0};
}
if(require.main===module)(async()=>console.log(JSON.stringify(await retain(archiveFrom(process.env)))))().catch(e=>{
 const status=/^(official_source_[a-z]+_curl_(?:[0-9]+|unavailable)|official_host_not_allowed|invalid_official_source_[a-z]+|r2_[a-z_]+|immutable_readback_mismatch|no_verified_official_pregame_starter|confirmed_goalie_roster_mismatch|source_truncated|missing_verified_goalie_history|archive_was_not_read_before_start|source_capture_day_disagrees)$/.test(e.message)?e.message:"invalid_source_packet";
 console.error(JSON.stringify({status,rawRowsPublished:0,paidRequests:0}));process.exitCode=1;
});
module.exports={review,reconcile,retain};
