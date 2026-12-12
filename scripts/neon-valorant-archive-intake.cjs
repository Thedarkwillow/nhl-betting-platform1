"use strict";
// Bounded read-only adapter over the existing VLR restricted index. No provider calls.
const {createHash}=require("node:crypto");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {normalizeClock,BASE}=require("./collect-vlr-valorant.cjs");
const {writeFileSync}=require("node:fs");
const sha=b=>createHash("sha256").update(b).digest("hex");
const positive=x=>Number.isSafeInteger(x)&&x>0;
const nonnegative=x=>Number.isSafeInteger(x)&&x>=0;
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const clock=x=>typeof x==="string"&&/Z$/.test(x)&&Number.isFinite(Date.parse(x));
const safeLabel=x=>typeof x==="string"&&x.trim().length>0&&x.length<=160&&!/[\x00-\x1f]/.test(x);
function requireThat(ok,code){if(!ok)throw Error(code);}
function validate(indexKey,ix,bytes,now=Date.now()){
 requireThat(Buffer.isBuffer(ix)&&Buffer.isBuffer(bytes),"archive_missing");
 const entry=JSON.parse(ix.toString("utf8")),key=entry.key,digest=sha(bytes);
 requireThat(positive(entry.matchId)&&typeof key==="string"&&key===BASE+"/matches/"+key.split("/")[3]+"/"+entry.matchId+"-"+digest.slice(0,16)+".json"&&/^\d{4}-\d{2}-\d{2}$/.test(key.split("/")[3]),"archive_digest_or_scope");
 const raw=JSON.parse(bytes.toString("utf8"));
 requireThat(raw.matchClock===undefined||raw.matchClock==="utc_from_eastern","source_clock");
 const d=normalizeClock(raw),m=d.match;
 requireThat(d.kind==="vlr_valorant_match_games_v1"&&d.source==="https://www.vlr.gg"&&d.sourceUrl==="https://www.vlr.gg/"+entry.matchId+"/"&&hex(d.responseSha256)&&m?.matchId===entry.matchId,"source_identity");
 requireThat(["utc_from_eastern","utc_from_eastern_normalized"].includes(d.matchClock)&&clock(m.datetime)&&clock(d.observedAt)&&Date.parse(m.datetime)<Date.parse(d.observedAt)&&Date.parse(d.observedAt)<=now&&d.observedAt.slice(0,10)===key.split("/")[3],"source_clock");
 requireThat(positive(m.team1Id)&&positive(m.team2Id)&&m.team1Id!==m.team2Id,"invalid_teams");
 requireThat(m.final===true&&m.completed===true,"not_final");
 requireThat(Array.isArray(d.games)&&d.games.length>0&&Array.isArray(d.players)&&d.players.length===10*d.games.length,"map_player_count");
 const seenMaps=new Set(),seenMapIds=new Set(),seenPlayers=new Set(),games=[],players=[];
 for(const g of d.games){
  requireThat(g.matchId===m.matchId&&positive(g.gameNum)&&!seenMaps.has(g.gameNum)&&positive(g.vlrGameId)&&!seenMapIds.has(g.vlrGameId)&&safeLabel(g.map)&&g.team1Id===m.team1Id&&g.team2Id===m.team2Id&&nonnegative(g.team1Score)&&nonnegative(g.team2Score)&&g.team1Score!==g.team2Score&&g.playerStatsStatus==="populated","invalid_map");
  seenMaps.add(g.gameNum);seenMapIds.add(g.vlrGameId);
  const rows=d.players.filter(p=>p.gameNum===g.gameNum);
  requireThat(rows.length===10&&[m.team1Id,m.team2Id].every(t=>rows.filter(p=>p.teamId===t).length===5),"invalid_team_counts");
  requireThat(rows.some(p=>p.kills>0||p.deaths>0),"placeholder_map");
  for(const p of rows){
   const k=g.gameNum+"|"+p.playerId;
   requireThat(p.matchId===m.matchId&&positive(p.playerId)&&!seenPlayers.has(k)&&p.identity==="provider_player_id"&&safeLabel(p.playerTag)&&[p.kills,p.deaths,p.assists].every(nonnegative)&&(p.acs==null||nonnegative(p.acs))&&(p.agent==null||safeLabel(p.agent)),"invalid_player");
   seenPlayers.add(k);
   players.push({archiveGameNum:g.gameNum,sourcePlayerId:p.playerId,sourceTeamId:p.teamId,playerTag:p.playerTag,agent:p.agent??null,kills:p.kills,deaths:p.deaths,assists:p.assists,acs:p.acs??null});
  }
  games.push({archiveGameNum:g.gameNum,sourceMapId:g.vlrGameId,map:g.map,team1Id:g.team1Id,team2Id:g.team2Id,team1Score:g.team1Score,team2Score:g.team2Score});
 }
 return {source_match_id:m.matchId,archive_key:key,archive_sha256:digest,index_key:indexKey,index_sha256:sha(ix),response_sha256:d.responseSha256,scheduled_at:m.datetime,observed_at:d.observedAt,match_clock:d.matchClock,map_count:games.length,player_map_count:players.length,document:{kind:"restricted_normalized_vlr_match_v1",sourceMatchId:m.matchId,sourceEventId:positive(m.eventId)?m.eventId:null,team1Id:m.team1Id,team2Id:m.team2Id,finalObserved:true,maps:games,players}};
}
async function readBatch(a,{start=1,limit=100,now=Date.now()}={}){
 requireThat(positive(start)&&positive(limit)&&limit<=100,"invalid_batch");
 const result={kind:"restricted_neon_valorant_batch_v1",start,nextIndex:start,indexed:0,eligible:0,maps:0,playerMaps:0,rejected:{},skipped:{},duplicates:0,paidRequests:0,records:[]};
 const seen=new Map(),conflicts=new Set();
 for(let i=start;i<start+limit;i++){
  const ik=BASE+"/index/"+i+".json",ix=await a.read(ik,{missingOk:true});
  if(!ix)break;
  result.indexed++;result.nextIndex=i+1;
  try{
   const e=JSON.parse(ix.toString("utf8"));
   requireThat(positive(e.matchId)&&typeof e.key==="string"&&new RegExp("^"+BASE+"/matches/\\d{4}-\\d{2}-\\d{2}/"+e.matchId+"-[a-f0-9]{16}\\.json$").test(e.key),"index_scope");
   const bytes=await a.read(e.key,{missingOk:true}),row=validate(ik,ix,bytes,now),old=seen.get(row.source_match_id);
   if(old){
    if(old.archive_sha256!==row.archive_sha256){conflicts.add(row.source_match_id);throw Error("conflicting_match_archive");}
    result.duplicates++;continue;
   }
   seen.set(row.source_match_id,row);
  }catch(e){const code=/^[a-z_]+$/.test(e.message)?e.message:"invalid_archive";const counts=code==="not_final"?result.skipped:result.rejected;counts[code]=(counts[code]??0)+1;}
 }
 result.records=[...seen.values()].filter(x=>!conflicts.has(x.source_match_id));
 result.eligible=result.records.length;result.maps=result.records.reduce((n,x)=>n+x.map_count,0);result.playerMaps=result.records.reduce((n,x)=>n+x.player_map_count,0);
 return result;
}
if(require.main===module)(async()=>{
 const args=process.argv.slice(2),start=Number(args[0]||1),limit=Number(args[1]||100),output=args[2];
 const t=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(x=>[x.type,x.value])),minute=+t.hour*60+ +t.minute;
 if(minute>=350&&minute<=460||minute>=530&&minute<=640)throw Error("protected_window");
 const r=await readBatch(archiveFrom(process.env),{start,limit});
 const {records,...summary}=r;
 if(output)writeFileSync(output,JSON.stringify(r),{mode:0o600,flag:"wx"});
 console.log(JSON.stringify(summary));
 if(Object.keys(r.rejected).length||!r.eligible)process.exitCode=1;
})().catch(()=>{console.error('{"status":"archive_intake_failed","paidRequests":0}');process.exitCode=1;});
module.exports={validate,readBatch};
