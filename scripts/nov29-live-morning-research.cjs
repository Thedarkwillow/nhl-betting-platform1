"use strict";
const {createHash}=require("node:crypto");
const {makeArchive}=require("../src/morning-r2-archive.cjs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {LEAGUES,fetchLeague}=require("./collect-live-partner-nhl-nfl.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {run}=require("./probe-dfs-backup-fields.cjs");
const DAY="2026-11-29";
const CRON_SLOTS=new Map([
 ["3 14 29 11 *","06"],["17 14 29 11 *","06"],
 ["3 17 29 11 *","09"],["17 17 29 11 *","09"],["37 17 29 11 *","09"],
 // Preserve the intended hour if a trigger from the previous workflow revision arrives late.
 ["3,17 14 29 11 *","06"],["3,17 17 29 11 *","09"],
]);
function eligible(env,at){
 const slot=env.GITHUB_EVENT_NAME==="schedule"?
  CRON_SLOTS.get(env.GITHUB_EVENT_SCHEDULE):
  env.GITHUB_EVENT_NAME==="workflow_dispatch"?env.MORNING_RESEARCH_SLOT:null;
 return env.GITHUB_REF==="refs/heads/main"&&env.GITHUB_RUN_ATTEMPT==="1"&&sameSlot(at,DAY,slot)?slot:null;
}
async function execute(env,{clock=()=>new Date().toISOString(),make=makeArchive,partner=fetchLeague,odds=run}={}){
 const startedAt=clock(),slot=eligible(env,startedAt);
 const out={kind:"nov29_live_morning_research_v1",requestedDate:DAY,slot,startedAt,rawRowsPublished:0,
  trigger:env.GITHUB_EVENT_NAME==="schedule"?"schedule":env.GITHUB_EVENT_NAME==="workflow_dispatch"?"workflow_dispatch":null,
  scheduledCron:CRON_SLOTS.has(env.GITHUB_EVENT_SCHEDULE)?env.GITHUB_EVENT_SCHEDULE:null,
  partner:[],oddsBackup:null,completePlatformsVerified:false,exactAppPayoutsVerified:false};
 if(!slot)return {...out,status:"not_first_attempt_in_original_pacific_window"};
 const within=()=>sameSlot(clock(),DAY,slot);
 let a;
 try{
  a=make({account:env.MORNING_R2_ACCOUNT_ID,bucket:env.MORNING_R2_BUCKET,access:env.MORNING_R2_ACCESS_KEY_ID,secret:env.MORNING_R2_SECRET_ACCESS_KEY});
  const lock="morning-claims/"+DAY+"/"+slot+"/nov29-live-research.json";
  const bytes=Buffer.from(JSON.stringify({startedAt,slot}));
  if(!await a.putIfAbsent(lock,bytes))return {...out,status:"slot_already_claimed"};
  if(!(await a.read(lock)).equals(bytes))return {...out,status:"claim_readback_failed"};
 }catch{return {...out,status:"restricted_archive_unavailable"};}
 async function save(kind,sport,doc){
  if(!within())throw Error("outside_slot");
  const key=["morning",DAY,slot,kind,sport+".json"].join("/");
  const bytes=Buffer.from(JSON.stringify(doc)+"\n"), sha256=createHash("sha256").update(bytes).digest("hex");
  if(!await a.putIfAbsent(key,bytes)||!(await a.read(key)).equals(bytes)||!within())throw Error("unverified");
  return {status:"verified_r2_readback",sha256};
 }
 const workPartner=async l=>{
  try{
   if(!within())return {sport:l.sport,status:"outside_slot"};
   const v=await partner(l,{maxAttempts:1});
   if(!sameSlot(v.receivedAt,DAY,slot)||!within())return {sport:l.sport,status:"outside_slot"};
   const archive=await save("partner-prizepicks",l.sport,{kind:"original_partner_projection_snapshot_v1",
    sport:l.sport,observedAt:v.receivedAt,source:"partner-api.prizepicks.com",columns:COLUMNS,rows:v.rows,
    nativeAppEntitlementVerified:false});
   return {sport:l.sport,count:v.rows.length,observedAt:v.receivedAt,...archive};
  }catch{return {sport:l.sport,status:"partner_source_or_archive_unverified"};}
 };
 const workOdds=async()=>odds(env.ODDS_API_KEY,{canRequest:within,archiveSample:async({sport,scope,response})=>{
  if(!scope.books?.some(b=>b.freshTimestampRows>0&&b.exactLineRows>0))return {status:"no_fresh_lines"};
  return save("odds-api-research",sport,{kind:"third_party_research_sample_v1",sport,scope,response,
    completeBoardVerified:false,originalPlatformVerification:false});
 }});
 const [partnerResults,oddsResult]=await Promise.all([Promise.all(LEAGUES.map(workPartner)),workOdds()]);
 return {...out,status:"live_sources_evaluated",partner:partnerResults,oddsBackup:oddsResult,finishedAt:clock()};
}
if(require.main===module)execute(process.env).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error("Live morning research stopped safely");process.exitCode=1;});
module.exports={execute,eligible};
