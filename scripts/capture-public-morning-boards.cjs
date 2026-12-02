"use strict";
const {makeArchive}=require("../src/morning-r2-archive.cjs");
const {check,persist,sameSlot}=require("../src/public-morning-board-proof.cjs");
const {quota}=require("./esports-zero-credit-coverage.cjs");
const {slotCount}=require("./independent-morning-quota-plan.cjs");
const {assertPrizePicksApiAllowed}=require("../src/prizepicksapi-november-quota-lock.cjs");
const {randomUUID}=require("node:crypto");
const sports=["NHL","NBA","NFL"], PAGE=1000;
const RESET=Date.parse("2026-12-01T00:00:00Z");
const date=v=>Date.parse(v);
const costHeader=h=>{
 const cs=["x-credits-charged","x-credits-cost"].map(n=>h.get(n)).filter(v=>v!==null);
 return cs.length&&cs.every(x=>x===cs[0]&&/^\d{1,10}$/.test(x))?Number(cs[0]):null;
};
function allocate(input,at){
 const pp=input.platform==="PrizePicks", key=pp?"remainingRequests":"remainingCredits";
 const balance=input.quota?.[key], reset=date(input.quota?.resetAt), reserve=pp?100:30;
 const units=pp?["request","requests"]:["credit","credits"];
 const now=date(at);
 if(now<RESET)return {status:"awaiting_approved_post_reset_usage"};
 if(pp&&["credit","credits"].includes(input.quota?.usageUnit))return {status:"credit_mode_automatic_capture_not_authorized"};
 if(input.status!=="authenticated_independent_metadata"||![0,null].includes(input.chargedCredits)||
    !units.includes(input.quota?.usageUnit)||!Number.isSafeInteger(balance)||!(reset>now))return {status:"unverified_fresh_quota"};
 if(balance<=reserve)return {status:"protected_reserve"};
 const slots=slotCount(now,reset);
 if(slots===null)return {status:"unsupported_reset_horizon"};
 // Count the running slot as well as the future ones before this reset.
 let available=Math.floor((balance-reserve)/(1+slots));
 const cap=available;
 const priorities=[];
 for(const league of sports){
  const m=input.traditionalSportRows?.filter(x=>x.code===league)??[];
  const row=m.length===1?m[0]:null;
  const seen=date(row?.observedAt);
  if(!row||!row.freshnessVerified||!Number.isInteger(row.offers)||row.offers<0||
     !(seen<=now&&now-seen<=15*60000)||![null,"fresh","live","recent"].includes(row.sourceStatus)){
   priorities.push({league,status:"unverified_coverage"});continue;
  }
  const estimated=pp?Math.max(1,Math.ceil(row.offers/PAGE)):Math.max(1,Math.ceil(row.offers/100));
  if(estimated>available){priorities.push({league,status:"complete_board_exceeds_slot_allowance",estimated});continue;}
  available-=estimated;
  priorities.push({league,status:"planned",estimated,count:row.offers,observedAt:row.observedAt});
 }
 return {status:"plan_ready",cap,reserve,balance,priorities,resetAt:input.quota.resetAt};
}
async function parsed(response){
 const reader=response.body?.getReader(), parts=[];
 if(!reader)throw Error("board_body_missing");
 let bytes=0;
 try{for(;;){const p=await reader.read();if(p.done)break;bytes+=p.value.length;
  if(bytes>8_000_000){await reader.cancel();throw Error("board_page_too_large");}parts.push(Buffer.from(p.value));}}
 finally{reader.releaseLock();}
 try{return JSON.parse(Buffer.concat(parts).toString("utf8"));}catch{throw Error("board_response_invalid");}
}
async function platformCapture(input,{key,archive,timing,client=fetch,clock=()=>new Date().toISOString(),pause=(ms)=>new Promise(r=>setTimeout(r,ms))}){
 const platform=input.platform, pp=platform==="PrizePicks";
 const at=clock(), plan=allocate(input,at);
 const out={platform,status:plan.status,requests:0,quotaUsed:0,archiveReceipts:[],scopeCoverage:[],reservedRemaining:plan.reserve??null,scopes:[]};
 if(plan.status!=="plan_ready")return out;
 out.slotAllowance=plan.cap;
 if(!key)return {...out,status:"missing_provider_key"};
 out.scopes=plan.priorities.map(p=>({league:p.league,status:p.status,estimated:p.estimated??null}));
 if(!plan.priorities.some(p=>p.status==="planned"))return {...out,status:"no_full_league_fits_slot_quota"};
 if(!sameSlot(at,timing.date,timing.slot))return {...out,status:"outside_original_slot"};
 if(pp)assertPrizePicksApiAllowed(at);
 const claim="morning-claims/"+timing.date+"/"+timing.slot+"/"+platform.toLowerCase()+".json";
 try{
  const payload=Buffer.from(JSON.stringify({kind:"board_slot_claim_v1",at,platform}));
  if(!(await archive.putIfAbsent(claim,payload)))return {...out,status:"slot_already_claimed"};
  const saved=await archive.read(claim);
  if(!Buffer.isBuffer(saved)||!saved.equals(payload))return {...out,status:"slot_claim_readback_failed"};
 }catch{return {...out,status:"archive_claim_unavailable"};}
 let balance=plan.balance, unsafe=false;
 for(const p of plan.priorities){
  if(p.status!=="planned"||unsafe)continue;
  const report=out.scopes.find(s=>s.league===p.league), pages=[];
  let cursor=null, count=0, scopedRemaining=p.estimated;
  try{
   while(true){
    if(out.requests)await pause(pp?1100:1000);
    const time=clock(), remain=Math.max(0,p.count-count), limit=Math.max(1,Math.min(PAGE,remain));
    const bound=pp?1:Math.max(1,Math.ceil(limit/100));
    if(!sameSlot(time,timing.date,timing.slot)||date(time)>=date(plan.resetAt)){report.status="slot_closed";unsafe=true;break;}
    if(bound>scopedRemaining||out.quotaUsed+bound>plan.cap||balance-bound<plan.reserve){report.status="quota_bound";break;}
    const u=new URL(pp?"https://prizepicksapi.com/api/v1/projections":"https://underdogapi.com/api/v1/projections");
    u.searchParams.set(pp?"league":"sport",p.league);
    u.searchParams.set("status","active");u.searchParams.set("view","compact");u.searchParams.set("limit",String(limit));
    if(cursor!==null)u.searchParams.set("cursor",cursor);
    out.requests++;
    let response;
    try{response=await client(u,{headers:{authorization:"Bearer "+key,accept:"application/json","x-user-request":"Public morning board capture to restricted archive"},redirect:"error",signal:AbortSignal.timeout(22000)});}
    catch{report.status="provider_transport_charge_unknown";unsafe=true;break;}
    const q=quota(response.headers), n=pp?q.remainingRequests:q.remainingCredits;
    const used=Number.isInteger(n)?balance-n:null, charge=costHeader(response.headers);
    const units=pp?["request","requests"]:["credit","credits"];
    if(!units.includes(q.usageUnit)||!Number.isInteger(used)||used<0||used>bound||n<plan.reserve||
       (pp?charge!==null&&charge!==0:charge!==used)){report.status="quota_unverified_after_request";unsafe=true;break;}
    balance=n;scopedRemaining-=bound;out.quotaUsed+=used;
    if(!response.ok){report.status="provider_refused";unsafe=true;break;}
    const doc=await parsed(response), received=clock(), meta=doc.meta;
    if(!sameSlot(received,timing.date,timing.slot)||!Array.isArray(doc.data)||doc.data.length>limit||meta?.count!==doc.data.length||
       meta.mode!=="live"||meta.plan_limit!=null||meta.is_demo===true||!["fresh","live","recent"].includes(meta.source_status)||
       date(meta.observed_at)!==date(p.observedAt)||!doc.data.every(r=>r?.source_projection_id&&Array.isArray(r.selections))){
     report.status="response_does_not_match_verified_scope";break;
    }
    if(meta.next_cursor!==null&&(typeof meta.next_cursor!=="string"||!meta.next_cursor||
       pages.some(x=>x.requestCursor===meta.next_cursor)||cursor===meta.next_cursor||!doc.data.length)){
     report.status="invalid_cursor";break;
    }
    pages.push({readAt:received,requestCursor:cursor,response:doc});count+=doc.data.length;
    if(meta.next_cursor!==null&&count<p.count){cursor=meta.next_cursor;continue;}
    const scope={...timing,platform,league:p.league,pages,coverage:{count:p.count,observedAt:p.observedAt}};
    try{
     const board=check(scope);
     const receipt=await persist(scope,archive,{clock});
     out.archiveReceipts.push(receipt);
     // Counts only, derived after the restricted archive passes byte-for-byte readback.
     try {
      const markets=require("../src/current-prop-morning-coverage.cjs").summarize(board);
      out.scopeCoverage.push({league:p.league,sha256:receipt.sha256,markets});
     }catch{} // A category parser failure does not invalidate a genuine archive receipt.
     report.status=count?"archived_complete_provider_league":"archived_verified_empty_provider_league";
    }catch(e){report.status=/^archive_/.test(e.message)?"archive_not_verified":"exact_board_not_verified";}
    break;
   }
  }catch{report.status="provider_response_could_not_be_verified";unsafe=true;}
 }
 for(const report of out.scopes)if(report.status==="planned")report.status="not_attempted_after_stop";
 out.status=out.archiveReceipts.length===sports.length?"all_three_leagues_archived":out.archiveReceipts.length?"partial_league_coverage":"no_original_offers_archived";
 return out;
}
async function runCapture(results,timing,env,{make=makeArchive}={}){
 const config={account:env.MORNING_R2_ACCOUNT_ID,bucket:env.MORNING_R2_BUCKET,
  access:env.MORNING_R2_ACCESS_KEY_ID,secret:env.MORNING_R2_SECRET_ACCESS_KEY};
 let archive;
 try{archive=make(config);}catch{return {status:"r2_configuration_missing",projectionRequests:0};}
 let archiveReady=false;
 try{
  // A slot claim also serves as this slot's permission check. On push use only synthetic data.
  const key="morning-probes/"+randomUUID()+".json", bytes=Buffer.from('{"kind":"synthetic_archive_check"}\n');
  archiveReady=await archive.putIfAbsent(key,bytes)&&(await archive.read(key)).equals(bytes);
 }catch{}
 if(!archiveReady)return {status:"r2_read_write_unverified",projectionRequests:0};
 if(env.GITHUB_EVENT_NAME!=="schedule"||env.GITHUB_RUN_ATTEMPT!=="1"||!timing.sameWindow)
  return {status:"r2_verified_no_scheduled_capture",projectionRequests:0,r2Readback:true};
 const platforms=await Promise.all(results.map(r=>platformCapture(r,{key:r.platform==="PrizePicks"?env.PRIZEPICKSAPI_KEY:env.UNDERDOG_API_KEY,
  archive,timing})));
 return {status:"scheduled_board_capture_evaluated",projectionRequests:platforms.reduce((n,x)=>n+x.requests,0),r2Readback:true,platforms};
}
module.exports={allocate,platformCapture,runCapture};
