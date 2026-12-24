"use strict";
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {dayClock,actualMorningTrigger,externalRequested,externalMorningTrigger}=require("./public-morning-readiness.cjs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {LEAGUES,fetchLeague}=require("./collect-live-partner-nhl-nfl.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const encode=x=>Buffer.from(JSON.stringify(x)+"\n");
// NBA stays primary on the Odds API workflow. Owner decision 2026-12-13 (Goblin watchlist): also retain one free
// partner NBA pull per 6/9 AM slot so native PrizePicks offer IDs and Goblin tiers can be verified. NBA is optional:
// an empty or failed NBA scope never changes NHL/NFL acceptance.
const NBA={sport:"NBA",leagueId:7,minimumRows:1,optional:true};
const leagues=[...LEAGUES,NBA];
// A day with no NHL games (holiday or All-Star break) has no NHL board to capture. When the partner answers with too few
// NHL rows, the official league schedule decides: only a well-formed week that lists the slot's date with zero games
// makes NHL not required for that slot. Anything else, including an unreachable schedule, stays a failed capture.
const NO_GAMES="no_official_games_today";
const noGamesKey=(date,slot)=>["morning",date,slot,"partner-prizepicks","NHL-no-games.json"].join("/");
async function nhlWeek(date,client=fetch){
 const r=await client("https://api-web.nhle.com/v1/schedule/"+date,{signal:AbortSignal.timeout(15000)});
 if(!r?.ok)throw Error("nhl_schedule_unavailable");
 return r.json();
}
function noNhlGames(doc,date){
 const week=doc?.gameWeek;if(!Array.isArray(week)||week.length!==7||!week.every(d=>Array.isArray(d?.games)))return false;
 const days=week.filter(d=>d.date===date);
 return days.length===1&&days[0].games.length===0&&days[0].numberOfGames===0;
}
async function latePartnerProof(a,date,slot,at){
 const {readScheduled}=require("./independent-nhl-ranking-intake.cjs");
 const scopes=[];
 for(const l of leagues){
  const x=await readScheduled(a,date,slot,at,l.sport);if(!x){
   if(l.optional)continue;
   const none=l.sport==="NHL"?JSON.parse(await a.read(noGamesKey(date,slot),{missingOk:true})??"null"):null;
   if(none?.kind!=="partner_no_official_games_v1"||none.date!==date||none.slot!==slot)return null;
   scopes.push({sport:l.sport,status:NO_GAMES,scheduledCaptureVerified:false});continue;
  }
  scopes.push({sport:l.sport,priorRunId:x.sourceRun,priorDigest:x.r.sha256,priorRows:x.r.count,scheduledCaptureVerified:false});
 }
 return scopes;
}
async function run(env,{clock=()=>new Date().toISOString(),make=archiveFrom,pull=fetchLeague,schedule=nhlWeek}={}){
 const at=clock(),{date}=dayClock(Date.parse(at)),external=externalRequested(env),
  timing=external?externalMorningTrigger(env,Date.parse(at),[3,13,33]):actualMorningTrigger(env.GITHUB_EVENT_SCHEDULE,Date.parse(at),[3,13,33],{recover:env.ACTUAL_HOUR_RECOVERY==="true"}),slot=timing.slot,cron=timing.cron,attempt=external?timing.attempt:cron?.split(" ")[0];
 const within=()=>sameSlot(clock(),date,slot);
 const summary={kind:"scheduled_direct_prizepicks_partner_morning_v1",date,slot:slot??null,cron:timing.cron,triggerIdentification:timing.mode,
  startedAt:at,trigger:env.GITHUB_EVENT_NAME,paidRequests:0,rawRowsPublished:0,completeAppBoardVerified:false,scopes:[]};
 if((env.GITHUB_EVENT_NAME!=="schedule"&&!external)||env.GITHUB_RUN_ATTEMPT!=="1"||env.GITHUB_REF!=="refs/heads/main"||
  !sameSlot(at,date,slot)){
  const m=/^(3|13|33) (6|9) \* \* \*$/.exec(env.GITHUB_EVENT_SCHEDULE??""),planned=m?.[2].padStart(2,"0"),hour=dayClock(Date.parse(at)).hour;
  if(env.GITHUB_EVENT_NAME==="schedule"&&!external&&env.GITHUB_RUN_ATTEMPT==="1"&&env.GITHUB_REF==="refs/heads/main"&&/^\d+$/.test(env.GITHUB_RUN_ID??"")&&planned&&Number(hour)>Number(planned)&&!["06","09"].includes(hour)){
   try{const scopes=await latePartnerProof(make(env),date,planned,at);if(scopes)return {...summary,priorSlot:planned,scopes,status:"late_schedule_existing_verified_capture",scheduledCaptureVerified:false};}catch{}
  }
  return {...summary,status:"outside_original_scheduled_window"};
 }
 const a=make(env);
 const scope=async l=>{
  const prefix=["morning",date,slot].join("/"),sport=l.sport, key=prefix+"/partner-prizepicks/"+sport+".json";
  const fail=status=>({sport,status,scheduledCaptureVerified:false});
  try{
   const receiptKey=prefix+"/partner-prizepicks/"+sport+"-scheduled-receipt.json";
   const prior=await a.read(receiptKey,{missingOk:true});
   if(prior){
    const proof=JSON.parse(prior),raw=await a.read(key,{missingOk:true}),doc=raw?JSON.parse(raw):null;
    if(proof.kind==="scheduled_direct_partner_scope_receipt_v1"&&proof.date===date&&proof.slot===slot&&proof.sport===sport&&
      raw&&proof.sha256===sha(raw)&&Array.isArray(doc?.rows)&&doc.rows.length===proof.count&&proof.count>=l.minimumRows&&
      doc.kind==="original_partner_projection_snapshot_v1"&&doc.source==="partner-api.prizepicks.com"&&doc.sport===sport&&
      doc.schedule?.runId===proof.runId&&sameSlot(doc.observedAt,date,slot)&&sameSlot(proof.readbackAt,date,slot))
     return {...proof,status:"existing_scheduled_receipt_verified",scheduledCaptureVerified:true};
    return fail("existing_receipt_unverified");
   }
   if(await a.read(key,{missingOk:true}))return fail("existing_board_without_scheduled_receipt");
   if(!within()||!/^\d+$/.test(env.GITHUB_RUN_ID??""))return fail("outside_slot_or_missing_run_identity");
   const lock=prefix+"/partner-prizepicks/"+sport+"-"+attempt+"-claim.json";
   if(!await a.putIfAbsent(lock,encode({at,runId:env.GITHUB_RUN_ID,trigger:env.GITHUB_EVENT_NAME,triggerIdentification:timing.mode,attempt})))return fail("scheduled_attempt_already_claimed");
   if(!within())return fail("outside_slot");
   const x=await pull(l,{maxAttempts:1});
   if(!Array.isArray(x.rows)||x.rows.length<l.minimumRows||!sameSlot(x.receivedAt,date,slot)||!within())
    return fail("source_not_verified_in_slot");
   const raw=encode({kind:"original_partner_projection_snapshot_v1",sport,observedAt:x.receivedAt,
    source:"partner-api.prizepicks.com",columns:COLUMNS,rows:x.rows,
    nativeAppEntitlementVerified:false,schedule:{cron,runId:env.GITHUB_RUN_ID,trigger:env.GITHUB_EVENT_NAME,attempt,triggerIdentification:timing.mode}});
   const sha256=await immutable(a,key,raw),readbackAt=clock();
   if(!sameSlot(readbackAt,date,slot))return fail("board_readback_outside_slot");
   const r={kind:"scheduled_direct_partner_scope_receipt_v1",date,slot,sport,cron,runId:env.GITHUB_RUN_ID,
    observedAt:x.receivedAt,readbackAt,count:x.rows.length,sha256,trigger:env.GITHUB_EVENT_NAME,attempt,triggerIdentification:timing.mode};
   await immutable(a,receiptKey,encode(r));
   return {...r,status:"verified_scheduled_partner_readback",scheduledCaptureVerified:true};
  }catch(e){
   if(sport==="NHL"&&/^Incomplete NHL partner response/.test(e?.message??""))try{
    if(noNhlGames(await schedule(date),date)){
     await a.putIfAbsent(noGamesKey(date,slot),encode({kind:"partner_no_official_games_v1",date,slot,sport,at:clock(),runId:env.GITHUB_RUN_ID,source:"api-web.nhle.com"}));
     return fail(NO_GAMES);
    }
   }catch{}
   return fail(/partner endpoint HTTP 429/.test(e?.message??"")?"direct_partner_rate_limited":"source_or_archive_unverified");
  }
 };
 const scopes=[];for(const l of leagues)scopes.push(await scope(l));
 const required=scopes.filter((x,i)=>!leagues[i].optional);
 return {...summary,scopes,status:required.every(x=>x.scheduledCaptureVerified||x.status===NO_GAMES)?"scheduled_partner_scopes_verified":"scheduled_partner_scopes_incomplete"};
}
if(require.main===module)run(process.env).then(x=>{
 console.log(JSON.stringify(x));
 if(!["scheduled_partner_scopes_verified","late_schedule_existing_verified_capture"].includes(x.status))process.exitCode=1;
}).catch(()=>{console.error(JSON.stringify({status:"archive_unavailable",paidRequests:0,rawRowsPublished:0}));process.exitCode=1;});
module.exports={run,nhlWeek,noNhlGames};
