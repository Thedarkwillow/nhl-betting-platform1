"use strict";
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {LEAGUES,fetchLeague}=require("./collect-live-partner-nhl-nfl.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const encode=x=>Buffer.from(JSON.stringify(x)+"\n");
const leagues=[...LEAGUES,{sport:"NBA",leagueId:7,minimumRows:1}];
async function run(env,{clock=()=>new Date().toISOString(),make=archiveFrom,pull=fetchLeague}={}){
 const at=clock(),{date,hour}=dayClock(Date.parse(at)),slot=Number(hour)<9?"06":"09";
 const summary={kind:"manual_free_partner_recovery_v1",date,targetSlot:slot,startedAt:at,trigger:env.GITHUB_EVENT_NAME,scheduledCaptureVerified:false,completeAppBoardVerified:false,paidRequests:0,rawRowsPublished:0,sourceRequests:0,scopes:[]};
 const dated=env.GITHUB_EVENT_NAME==="push"&&date==="2026-12-01";
 if(!(dated||env.GITHUB_EVENT_NAME==="workflow_dispatch")||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_RUN_ATTEMPT!=="1"||!/^\d+$/.test(env.GITHUB_RUN_ID??"")||Number(hour)<6)
  return {...summary,status:"outside_authorized_recovery"};
 const a=make(env),prefix=["morning",date,slot,"partner-prizepicks"].join("/"),manual=prefix+"/manual-recovery";
 const sameDay=()=>dayClock(Date.parse(clock())).date===date&&(Number(dayClock(Date.parse(clock())).hour)<9?"06":"09")===slot;
 for(const l of leagues){
  const sport=l.sport,base={sport},key=prefix+"/"+sport+".json",receiptKey=prefix+"/"+sport+"-scheduled-receipt.json",mkey=manual+"/"+sport+".json",mrkey=manual+"/"+sport+"-receipt.json";
  const out=(status,extra={})=>summary.scopes.push({...base,status,...extra});
  try{
   const prior=await a.read(receiptKey,{missingOk:true}),raw=await a.read(key,{missingOk:true});
   if(prior){
    const p=JSON.parse(prior),d=raw?JSON.parse(raw):null;
    if(p.kind==="scheduled_direct_partner_scope_receipt_v1"&&p.date===date&&p.slot===slot&&p.sport===sport&&raw&&p.sha256===sha(raw)&&d?.kind==="original_partner_projection_snapshot_v1"&&d.source==="partner-api.prizepicks.com"&&d.sport===sport&&Array.isArray(d.rows)&&d.rows.length===p.count&&p.count>=l.minimumRows&&d.schedule?.runId===p.runId&&sameSlot(d.observedAt,date,slot)&&sameSlot(p.readbackAt,date,slot)){
     out("reused_verified_scheduled_scope",{count:p.count,sha256:p.sha256,observedAt:d.observedAt,archiveReadbackVerified:true});continue;
    }
    out("existing_scheduled_receipt_unverified");continue;
   }
   if(raw){out("existing_scheduled_board_without_receipt");continue;}
   const old=await a.read(mrkey,{missingOk:true}),oldRaw=await a.read(mkey,{missingOk:true});
   if(old){
    const p=JSON.parse(old),d=oldRaw?JSON.parse(oldRaw):null;
    if(p.kind==="manual_free_partner_scope_receipt_v1"&&p.date===date&&p.targetSlot===slot&&p.sport===sport&&oldRaw&&sha(oldRaw)===p.sha256&&d?.kind==="manual_free_partner_snapshot_v1"&&d.source==="partner-api.prizepicks.com"&&d.sport===sport&&Array.isArray(d.rows)&&d.rows.length===p.count&&p.count>=l.minimumRows&&d.observedAt===p.observedAt&&d.runId===p.runId){
     out("reused_verified_manual_scope",{count:p.count,sha256:p.sha256,observedAt:p.observedAt,archiveReadbackVerified:true});continue;
    }
    out("existing_manual_receipt_unverified");continue;
   }
   if(oldRaw){out("existing_manual_board_without_receipt");continue;}
   if(!sameDay()){out("recovery_window_changed");continue;}
   const claim=manual+"/"+sport+"-claim-"+env.GITHUB_RUN_ID+".json";
   const proof=encode({kind:"manual_recovery_claim_v1",at,runId:env.GITHUB_RUN_ID});
   if(!await a.putIfAbsent(claim,proof)||!(await a.read(claim)).equals(proof)){out("recovery_claim_unverified");continue;}
   summary.sourceRequests++;
   const x=await pull(l,{maxAttempts:1});
   if(!Array.isArray(x.rows)||x.rows.length<l.minimumRows||!sameDay()||!Number.isFinite(Date.parse(x.receivedAt))||Date.parse(x.receivedAt)<Date.parse(at)||Date.parse(x.receivedAt)>Date.parse(clock())){out("source_scope_unverified");continue;}
   const doc=encode({kind:"manual_free_partner_snapshot_v1",date,targetSlot:slot,sport,source:"partner-api.prizepicks.com",observedAt:x.receivedAt,runId:env.GITHUB_RUN_ID,columns:COLUMNS,rows:x.rows,scheduledCaptureVerified:false,nativeAppEntitlementVerified:false});
   const digest=await immutable(a,mkey,doc),readbackAt=clock();
   const p={kind:"manual_free_partner_scope_receipt_v1",date,targetSlot:slot,sport,count:x.rows.length,sha256:digest,observedAt:x.receivedAt,readbackAt,runId:env.GITHUB_RUN_ID,scheduledCaptureVerified:false};
   await immutable(a,mrkey,encode(p));
   out("verified_manual_scope",{count:p.count,sha256:digest,observedAt:p.observedAt,readbackAt,archiveReadbackVerified:true});
  }catch(e){out(/HTTP 429/.test(e?.message??"")?"direct_partner_rate_limited":"source_or_archive_unverified");}
 }
 return {...summary,status:summary.scopes.every(x=>x.archiveReadbackVerified)?"all_partner_scopes_verified":"partner_scopes_incomplete"};
}
if(require.main===module)run(process.env).then(x=>{console.log(JSON.stringify(x));if(x.status!=="all_partner_scopes_verified")process.exitCode=1;}).catch(()=>{console.error(JSON.stringify({status:"archive_unavailable",paidRequests:0,rawRowsPublished:0}));process.exitCode=1;});
module.exports={run};
