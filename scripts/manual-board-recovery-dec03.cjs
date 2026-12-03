"use strict";
const {dayClock}=require("./public-morning-readiness.cjs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {LEAGUES,fetchLeague}=require("./collect-live-partner-nhl-nfl.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {readSource}=require("./underdog-native-morning.cjs");
const encode=x=>Buffer.from(JSON.stringify(x)+"\n");
const safeError=e=>/^(r2_[a-z_]+|immutable_readback_mismatch|claim_readback|observation_clock|readback_clock|native_[a-z_]+|empty_scope)$/.test(e?.message??"")?e.message:"source_or_archive_unverified";
const authorized=at=>{const p=dayClock(Date.parse(at));return p.date==="2026-12-03"&&Number(p.hour)>=9&&Number(p.hour)<12;};
async function run(env,{clock=()=>new Date().toISOString(),make=archiveFrom,pull=fetchLeague,under=readSource}={}){
 const at=clock(),r={kind:"manual_board_recovery_receipt_v1",trigger:env.GITHUB_EVENT_NAME,startedAt:at,scheduledCaptureVerified:false,originalSlot:null,paidRequests:0,rawRowsPublished:0,scopes:[]};
 if(env.GITHUB_EVENT_NAME!=="push"||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_RUN_ATTEMPT!=="1"||!/^\d+$/.test(env.GITHUB_RUN_ID??"")||!authorized(at))return {...r,status:"outside_owner_approved_recovery"};
 const a=make(env),prefix="morning/manual-recovery/2026-12-03/v1",claim=encode({at,runId:env.GITHUB_RUN_ID});
 if(!await a.putIfAbsent(prefix+"/claim.json",claim))return {...r,status:"recovery_already_claimed"};
 if(!(await a.read(prefix+"/claim.json")).equals(claim))throw Error("claim_readback");
 const save=async(platform,sport,observedAt,doc,count)=>{
  if(!authorized(observedAt)||Date.parse(observedAt)<Date.parse(at)||Date.parse(observedAt)>Date.parse(clock()))throw Error("observation_clock");
  const raw=encode(doc),digest=sha(raw),key=prefix+"/"+platform+"/"+sport+"-"+digest+".json";
  await immutable(a,key,raw);const readbackAt=clock();
  if(!authorized(readbackAt)||Date.parse(readbackAt)<Date.parse(observedAt))throw Error("readback_clock");
  const x={platform,sport,count,observedAt,readbackAt,sha256:digest,status:"manual_archive_readback_verified"};
  await immutable(a,prefix+"/"+platform+"/"+sport+"-receipt.json",encode(x));r.scopes.push(x);
 };
 for(const l of [...LEAGUES,{sport:"NBA",leagueId:7,minimumRows:1}]){
  if(!authorized(clock()))break;
  try{const x=await pull({...l,minimumRows:1},{maxAttempts:1});if(!Array.isArray(x.rows)||!x.rows.length)throw Error("empty_scope");await save("PrizePicks",l.sport,x.receivedAt,{kind:"manual_direct_partner_observation_v1",source:"partner-api.prizepicks.com",sport:l.sport,observedAt:x.receivedAt,columns:COLUMNS,rows:x.rows,belowMorningMinimum:x.rows.length<l.minimumRows,originalAppVerified:false},x.rows.length);}
  catch(e){r.scopes.push({platform:"PrizePicks",sport:l.sport,status:/HTTP (401|403|429)/.test(e.message)?"provider_refused_"+e.message.match(/HTTP (401|403|429)/)[1]:safeError(e)});if(/HTTP (401|403|429)/.test(e.message))break;}
 }
 if(authorized(clock()))try{const x=await under(undefined,clock);for(const [sport,rows] of Object.entries(x.decoded.groups)){if(!rows.length)continue;await save("Underdog",sport,x.at,{kind:"manual_native_underdog_observation_v1",source:"https://api.underdogfantasy.com/v1/over_under_lines",sport,observedAt:x.at,httpDate:x.httpDate,sourceDigest:x.sourceDigest,rows,originalAppVerified:false},rows.length);}}catch(e){r.scopes.push({platform:"Underdog",status:safeError(e)});}
 r.status=r.scopes.some(x=>x.status==="manual_archive_readback_verified")?"manual_recovery_evaluated":"manual_recovery_no_verified_scopes";
 await immutable(a,prefix+"/summary.json",encode(r));return r;
}
if(require.main===module)run(process.env).then(r=>{console.log(JSON.stringify(r));if(!["manual_recovery_evaluated","recovery_already_claimed"].includes(r.status))process.exitCode=1;}).catch(e=>{console.error(JSON.stringify({status:"manual_recovery_failed",reason:safeError(e),paidRequests:0,rawRowsPublished:0}));process.exitCode=1;});
module.exports={run};
