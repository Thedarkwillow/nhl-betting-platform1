"use strict";
// Independent, append-only recovery from exact verified
// original frames and already archived official finals. Does not change grader.
const {createHash}=require("node:crypto"),{isDeepStrictEqual}=require("node:util");
const {grade,isSport}=require("./morning-paper-calibration.cjs");
const Q=require("./model-qualification.cjs");
const dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const proposals=new WeakMap(),signature=p=>sha(Buffer.from(JSON.stringify(p)));
const PREFIX="morning/paper-cal-v1",LANES=["scheduled","deployment","underdog-scheduled","alltier-scheduled","alltier-deployment","alltier-underdog-scheduled"];
const day=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const key=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]),stat=r=>JSON.stringify([r.sport,r.market,r.eventId,r.playerId]);
const validId=x=>typeof x==="string"&&x.length>0;
const fp=r=>{const {outcome,officialFinalAt,actual,...original}=r;return original;};
const overdue=r=>Number.isFinite(dt(r.startAt))&&Number.isFinite(dt(r.asOf))&&dt(r.asOf)<dt(r.startAt);
const priorSame=(a,b)=>isDeepStrictEqual(fp(a),fp(b));
async function prepare(a,{rows,conflictedRows=[],finals,now,verifyRead,maxTargets=12000}){
 if(!Array.isArray(rows)||!Array.isArray(finals)||!Number.isFinite(dt(now))||typeof verifyRead!=="function")throw Error("invalid_exact_recovery_input");
 const t=dt(now),count={},bump=k=>count[k]=(count[k]??0)+1,targets=new Map(),groups=new Map(),selected=[],proofs=new Map();
 // A compact qualification key collision must never be silently resolved.
 const blocked=new Set(),index=new Map(),previousDay=day(dt(day(t)+"T12:00:00Z")-86400000);
 for(const r of rows){
  if(r.outcome!=="pending"||!overdue(r)||dt(r.startAt)>=t-6*3600000)continue;
  // The existing loader has exhaustively probed every named intraday key
  // only for today/yesterday. Older events could have a terminal intraday
  // result absent from the daily archive: do not create a competing grade.
  // Hold those until complete older-date discovery is independently proved.
  if(day(dt(r.startAt))<previousDay){bump("older_intraday_discovery_required");continue;}
  if(!isSport(r.sport,r.market)||!["NBA","NHL","NFL"].includes(r.sport)||!["06","09"].includes(r.slot)||!["PrizePicks","Underdog"].includes(r.platform)||
     ![r.offerId,r.eventId,r.playerId,r.tier,r.period].every(validId)||!Number.isFinite(r.line)||!Array.isArray(r.sides)||!r.sides.length){bump("invalid_pending_identity");continue;}
  let k=key(r);if(targets.has(k)){if(!priorSame(targets.get(k),r))blocked.add(Q.gradeJoinKey(r));continue;}
  targets.set(k,r);
 }
 if(targets.size>maxTargets)throw Error("exact_recovery_target_limit");
 const wantedJoin=new Set([...targets.values()].map(Q.gradeJoinKey));
 for(const r of conflictedRows)if(wantedJoin.has(Q.gradeJoinKey(r)))blocked.add(Q.gradeJoinKey(r));
 for(const r of rows){
  const k=Q.gradeJoinKey(r);if(!wantedJoin.has(k))continue;
  const u=index.get(k);
  if(u&&(Q.conflictingGrades(u,r)||u.slot!==r.slot||!priorSame(u,r)))blocked.add(k);
  if(Q.terminal(r)||r.outcome==="conflict")blocked.add(k);
  if(!u)index.set(k,r);
 }
 for(const [k,r] of targets){
  if(blocked.has(Q.gradeJoinKey(r))){bump("existing_conflict_or_terminal");continue;}
  const scope=JSON.stringify([day(dt(r.asOf)),r.slot,r.sport,r.platform]);(groups.get(scope)??groups.set(scope,new Map()).get(scope)).set(k,r);
 }
 const wanted=new Set([...targets.values()].map(stat)),exactFinals=finals.filter(v=>wanted.has(stat(v)));
 // Same unchanged grader does exact official-value/clock/conflict checks.
 // Resolve terminals only after re-reading original immutable freeze and exact digest.
 for(const [scope,need] of groups){
  const [date,slot,sport,platform]=JSON.parse(scope),found=new Map();let invalid=false;
  for(const lane of LANES.filter(l=>l.endsWith("underdog-scheduled")===(platform==="Underdog"))){
   const base=[PREFIX,date,slot,sport,lane].join("/");
   try{
    const rb=await a.read(base+"/receipt.json",{missingOk:true});if(!rb)continue;
    const r=JSON.parse(rb.toString());if(!/^[a-f0-9]{64}$/.test(r.digest??""))throw Error("invalid");
    const fb=await a.read(base+"/frames/"+r.digest+".json",{missingOk:true});
    if(!Buffer.isBuffer(fb)||sha(fb)!==r.digest)throw Error("invalid");
    const f=JSON.parse(fb.toString());
    if(f.date!==date||f.slot!==slot||!Array.isArray(f.rows)||f.rows.some(x=>x.sport!==sport||x.platform!==platform)||!verifyRead(f,r))throw Error("invalid");
    for(const x of f.rows){
     const k=key(x);if(!need.has(k))continue;
     const prev=found.get(k);
     if(prev&&!isDeepStrictEqual(prev.row,x)){found.set(k,{conflict:true});continue;}
     if(!prev)found.set(k,{row:x,digest:r.digest,receiptDigest:sha(rb),base});
    }
   }catch{invalid=true;}
  }
  for(const [k,r] of need){
   const f=found.get(k);
   if(invalid){bump("invalid_original_scope");continue;}
   if(!f){bump("original_freeze_missing");continue;}
   if(f.conflict||!priorSame(f.row,r)||Q.gradeIdentityReason(r,f.row)){bump("original_freeze_conflict");continue;}
   selected.push(f.row);proofs.set(k,{digest:f.digest,receiptDigest:f.receiptDigest,base:f.base});
  }
 }
 const graded=grade({rows:selected},exactFinals,now),recovered=[];
 for(const r of graded){
  if(!Q.terminal(r)||!Number.isFinite(dt(r.officialFinalAt))||dt(r.officialFinalAt)>t){bump("official_final_pending");continue;}
  if(![null,"push","void"].includes(Q.gradeOutcomeReason(r,r))){bump("invalid_terminal");continue;}
  recovered.push(r);bump("ready_"+r.outcome);
 }
 const result={recovered,count,proofs:[...new Map(recovered.map(r=>{const p=proofs.get(key(r));return [p.base+"|"+p.digest,p]})).values()],bindings:recovered.map(r=>{const p=proofs.get(key(r));return {gradeDigest:signature(r),frameDigest:p.digest,receiptDigest:p.receiptDigest};})};proposals.set(result,signature(result));return result;
}
const {settlementBytes,immutableSettlement,readSettlement}=require("./settlement-archive.cjs");
const chain=date=>PREFIX+"/assessments/exact-overdue/"+date+"/";
const CAP=32,hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
function validateIndex(i,date,n){
 if(i?.kind!=="restricted_exact_overdue_grade_index_v1"||i.date!==date||i.index!==n||!hex(i.digest)||i.key!==chain(date)+"data/"+i.digest+".json"||
  !Number.isSafeInteger(i.rows)||i.rows<1||!(Number.isFinite(dt(i.gradedAt))&&dt(i.gradedAt)<=dt(i.readbackAt)&&Number.isFinite(dt(i.readbackAt))&&day(dt(i.readbackAt))===date))throw Error("exact_overdue_index_invalid");
}
async function readExactRecoveries(a,date,asOf=Date.now()){
 const result=[];
 for(let n=0;n<CAP;n++){
  const b=await a.read(chain(date)+n+".json",{missingOk:true});if(!b)return result;
  const i=JSON.parse(b.toString());validateIndex(i,date,n);
  if(dt(i.readbackAt)>asOf)return result; // do not consume evidence committed after reader cutoff
  const d=await readSettlement(a,i.key);
  if(!d||d.digest!==i.digest||d.doc.grades.length!==i.rows||d.doc.report?.date!==date||d.doc.report?.gradedAt!==i.gradedAt||
    d.doc.report.status!=="exact_overdue_grade_recovery"||!d.doc.report.originalFrames?.length||
    d.doc.report.originalFrames.some(p=>!hex(p.digest)||!hex(p.receiptDigest))||!Array.isArray(d.doc.report.bindings)||d.doc.report.bindings.length!==i.rows||
    d.doc.grades.some(r=>!Q.terminal(r)||Q.gradeIdentityReason(r,r)||![null,"push","void"].includes(Q.gradeOutcomeReason(r,r))||!(dt(r.asOf)<dt(r.startAt)&&dt(r.startAt)<dt(r.officialFinalAt)&&dt(r.officialFinalAt)<=dt(i.gradedAt))))throw Error("exact_overdue_recovery_readback");
  const sources=new Set(d.doc.report.originalFrames.map(p=>p.digest+"|"+p.receiptDigest));
  if(d.doc.report.bindings.some((p,i)=>p.gradeDigest!==signature(d.doc.grades[i])||!sources.has(p.frameDigest+"|"+p.receiptDigest)))throw Error("exact_overdue_recovery_binding_invalid");
  result.push(d);
 }
 return result;
}
// Nothing writes unless an explicit out-of-window, non-overlapping runner
// admits it. Re-read existing chain before appending and never overwrite.
async function append(a,proposal,{now,clock=()=>Date.now(),allowed=async()=>false}){
 if(proposals.get(proposal)!==signature(proposal))throw Error("exact_overdue_proposal_unverified");
 const date=day(dt(now));if(!proposal.recovered.length)return {status:"no_exact_overdue_recovery",rows:0};
 if(!await allowed()||clock()<dt(now)||day(clock())!==date)return {status:"recovery_protected_or_overlap",rows:0};
 const old=await readExactRecoveries(a,date,clock());if(old.length>=CAP)return {status:"recovery_chain_full",rows:0};
 const seen=new Map();for(const d of old)for(const r of d.doc.grades){
  const k=key(r);if(seen.has(k)&&Q.conflictingGrades(seen.get(k),r))throw Error("exact_overdue_existing_conflict");seen.set(k,r);
 }
 const novel=proposal.recovered.filter(r=>{
  const v=seen.get(key(r));if(v&&Q.conflictingGrades(v,r))throw Error("exact_overdue_existing_conflict");return !v;
 });
 if(!novel.length)return {status:"unchanged_exact_overdue_recovery",rows:0};
 const bind=new Map(proposal.bindings.map(p=>[p.gradeDigest,p]));
 const report={status:"exact_overdue_grade_recovery",date,gradedAt:now,originalFrames:proposal.proofs,bindings:novel.map(r=>bind.get(signature(r))),counts:proposal.count,approved:false};
 const bytes=settlementBytes({kind:"restricted_morning_paper_settlement_v1",grades:novel,report}),digest=sha(bytes);
 const dataKey=chain(date)+"data/"+digest+".json";
 if(!await allowed()||clock()<dt(now)||day(clock())!==date)return {status:"recovery_protected_or_overlap",rows:0};
 await immutableSettlement(a,dataKey,bytes);
 if(!await allowed()||clock()<dt(now)||day(clock())!==date)return {status:"recovery_protected_or_overlap",rows:0};
 const index={kind:"restricted_exact_overdue_grade_index_v1",date,index:old.length,key:dataKey,digest,rows:novel.length,gradedAt:now,readbackAt:new Date(clock()).toISOString()};
 const idxBytes=Buffer.from(JSON.stringify(index)+"\n"),idxKey=chain(date)+old.length+".json";
 await a.putIfAbsent(idxKey,idxBytes);
 const got=await a.read(idxKey,{missingOk:true});if(!Buffer.isBuffer(got)||!got.equals(idxBytes))throw Error("exact_overdue_index_readback");
 return {status:"exact_overdue_grade_recovery_readback_verified",rows:novel.length,readbackAt:index.readbackAt,recovered:novel};
}
function protectedWindow(t){
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(t)).map(p=>[p.type,p.value]));
 const m=Number(parts.hour)*60+Number(parts.minute);
 return m>=350&&m<=460||m>=530&&m<=640;
}
// The existing serialized paper-grade report may recover only if no morning
// capture/grader is active or queued. No new job or provider request.
function recoveryGuard({env=process.env,client=fetch,clock=Date.now}={}){
 return async()=>{
  if(protectedWindow(clock())||env.GITHUB_REPOSITORY!=="Thedarkwillow/nhl-betting-platform1"||env.GITHUB_REF!=="refs/heads/main"||!env.GITHUB_TOKEN||
    !["schedule","workflow_run","workflow_dispatch"].includes(env.GITHUB_EVENT_NAME))return false;
  try{
   for(const status of ["in_progress","queued","pending","waiting","requested"]){
    const url="https://api.github.com/repos/"+env.GITHUB_REPOSITORY+"/actions/runs?branch=main&per_page=100&status="+status;
    const response=await client(url,{headers:{Authorization:"Bearer "+env.GITHUB_TOKEN,Accept:"application/vnd.github+json","User-Agent":"exact-overdue-grade-recovery/1"},signal:AbortSignal.timeout(10000)});
    if(!response.ok)return false;
    const j=await response.json(),runs=j.workflow_runs;
    if(!Number.isSafeInteger(j.total_count)||!Array.isArray(runs)||j.total_count!==runs.length||runs.length>=100)return false;
    if(runs.some(r=>r.path?.split("@")[0]===".github/workflows/morning-paper-calibration.yml"||r.workflow_id===434818902))return false;
   }
   return !protectedWindow(clock());
  }catch{return false;}
 };
}
module.exports={prepare,append,readExactRecoveries,recoveryGuard,protectedWindow};
