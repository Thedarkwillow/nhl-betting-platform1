"use strict";
// Bounded read-only adapter over the existing restricted NBA official box-score archive
// (morning/nba-official-boxscore/v1/<gameId>.json, written by collect-nba-official-boxscores.cjs). No provider calls.
// Game IDs are deterministic (002 + season yy + 5-digit number), so a batch is a contiguous game-number range.
const {createHash}=require("node:crypto");
const {writeFileSync}=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {gameId,key}=require("./collect-nba-official-boxscores.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
const SOURCE="cdn.nba.com liveData boxscore";
const STATS=["fga","fgm","fta","ftm","tpa","tov","pts","reb","ast"];
const positive=x=>Number.isSafeInteger(x)&&x>0;
const count=x=>x===null||(Number.isSafeInteger(x)&&x>=0&&x<=32767);
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const clock=x=>typeof x==="string"&&/Z$/.test(x)&&Number.isFinite(Date.parse(x));
function requireThat(ok,code){if(!ok)throw Error(code);}
function validate(id,bytes,now=Date.now()){
 requireThat(Buffer.isBuffer(bytes),"archive_missing");
 requireThat(/^002\d{7}$/.test(id),"game_scope");
 const d=JSON.parse(bytes.toString("utf8"));
 requireThat(d.kind==="nba_official_boxscore_v1"&&d.gameId===id&&d.source===SOURCE&&hex(d.sourceDigest),"source_identity");
 requireThat(clock(d.observedAt)&&Date.parse(d.observedAt)<=now,"source_clock");
 requireThat(d.gameDateUTC===null||(clock(d.gameDateUTC)&&Date.parse(d.gameDateUTC)<Date.parse(d.observedAt)),"game_clock");
 requireThat(Array.isArray(d.teams)&&d.teams.length===2,"team_count");
 const [away,home]=d.teams,people=new Set(),teams=[],players=[];
 requireThat(positive(away?.teamId)&&positive(home?.teamId)&&away.teamId!==home.teamId,"invalid_teams");
 for(const [i,t] of d.teams.entries()){
  const T=t.team??{},R=t.reconciliation??{};
  requireThat(Array.isArray(t.players)&&t.players.length>0&&["fga","fta","tov","pts"].every(k=>count(T[k]??null)),"invalid_team");
  requireThat(["fga","fta","pts"].every(k=>typeof R[k]==="boolean")&&(R.tov===null||typeof R.tov==="boolean"),"invalid_reconciliation");
  teams.push({teamId:t.teamId,isHome:i===1,fga:T.fga??null,fta:T.fta??null,tov:T.tov??null,pts:T.pts??null,
   reconciledFga:R.fga,reconciledFta:R.fta,reconciledPts:R.pts,reconciledTov:R.tov});
  for(const p of t.players){
   requireThat(positive(p.personId)&&!people.has(p.personId),"invalid_player");
   requireThat(typeof p.played==="boolean"&&typeof p.starter==="boolean","invalid_player");
   requireThat(p.position===null||(typeof p.position==="string"&&/^[A-Z-]{1,8}$/.test(p.position)),"invalid_position");
   requireThat(p.minutes===null||(Number.isFinite(p.minutes)&&p.minutes>=0&&p.minutes<=4800),"invalid_minutes");
   requireThat(STATS.every(k=>count(p[k]??null)),"invalid_stat");
   requireThat((p.fgm==null||p.fga==null||p.fgm<=p.fga)&&(p.ftm==null||p.fta==null||p.ftm<=p.fta)&&(p.tpa==null||p.fga==null||p.tpa<=p.fga),"invalid_stat");
   people.add(p.personId);
   const row={personId:p.personId,teamId:t.teamId,played:p.played,starter:p.starter,position:p.position,secondsPlayed:p.minutes};
   for(const k of STATS)row[k]=p[k]??null;
   players.push(row);
  }
 }
 return {game_id:id,archive_key:key(id),archive_sha256:sha(bytes),source:SOURCE,source_digest:d.sourceDigest,observed_at:d.observedAt,
  game_time_utc:d.gameDateUTC,away_team_id:away.teamId,home_team_id:home.teamId,player_rows:players.length,teams,players};
}
async function readBatch(a,{season=2026,start=1,limit=100,now=Date.now()}={}){
 requireThat(Number.isSafeInteger(season)&&season>=2020&&season<=2040&&positive(start)&&start<=1230&&positive(limit)&&limit<=100,"invalid_batch");
 const result={kind:"restricted_neon_nba_boxscore_batch_v1",season,start,nextNumber:start,scanned:0,missing:0,eligible:0,teamRows:0,playerRows:0,rejected:{},paidRequests:0,records:[]};
 for(let n=start;n<start+limit&&n<=1230;n++){
  const id=gameId(season,n),bytes=await a.read(key(id),{missingOk:true});
  result.scanned++;result.nextNumber=n+1;
  if(!bytes){result.missing++;continue;}
  try{result.records.push(validate(id,bytes,now));}
  catch(e){const code=/^[a-z_]+$/.test(e.message)?e.message:"invalid_archive";result.rejected[code]=(result.rejected[code]??0)+1;}
 }
 result.eligible=result.records.length;result.teamRows=result.records.length*2;result.playerRows=result.records.reduce((n,x)=>n+x.player_rows,0);
 return result;
}
if(require.main===module)(async()=>{
 const args=process.argv.slice(2),season=Number(args[0]||2026),start=Number(args[1]||1),limit=Number(args[2]||100),output=args[3];
 const t=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(x=>[x.type,x.value])),minute=+t.hour*60+ +t.minute;
 if(minute>=350&&minute<=460||minute>=530&&minute<=640)throw Error("protected_window");
 const r=await readBatch(archiveFrom(process.env),{season,start,limit});
 const {records,...summary}=r;
 if(output)writeFileSync(output,JSON.stringify(r),{mode:0o600,flag:"wx"});
 console.log(JSON.stringify(summary));
 if(Object.keys(r.rejected).length)process.exitCode=1;
})().catch(()=>{console.error('{"status":"archive_intake_failed","paidRequests":0}');process.exitCode=1;});
module.exports={validate,readBatch};
