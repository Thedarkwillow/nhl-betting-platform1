"use strict";
// Independent, append-only recovery from exact verified
// original frames and already archived official finals. Does not change grader.
const {createHash}=require("node:crypto"),{isDeepStrictEqual}=require("node:util");
const {grade,isSport}=require("./morning-paper-calibration.cjs");
const Q=require("./model-qualification.cjs");
const dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const proposals=new WeakMap(),signature=p=>sha(Buffer.from(JSON.stringify(p)));
const seal=p=>{proposals.set(p,signature(p));return p;};
const archiveAccessHold=reason=>["r2_read_denied","r2_write_denied","r2_transport_failed","old_discovery_admission_held"].includes(reason);
const PREFIX="morning/paper-cal-v1",LANES=["scheduled","deployment","underdog-scheduled","alltier-scheduled","alltier-deployment","alltier-underdog-scheduled"];
const day=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const key=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]),stat=r=>JSON.stringify([r.sport,r.market,r.eventId,r.playerId]);
const validId=x=>typeof x==="string"&&x.length>0;
const fp=r=>{const {outcome,officialFinalAt,actual,...original}=r;return original;};
const overdue=r=>Number.isFinite(dt(r.startAt))&&Number.isFinite(dt(r.asOf))&&dt(r.asOf)<dt(r.startAt);
const priorSame=(a,b)=>isDeepStrictEqual(fp(a),fp(b));

const nextDay=d=>new Date(dt(d+"T12:00:00Z")+86400000).toISOString().slice(0,10);
const intradaySource=(d,n)=>PREFIX+"/assessments/"+d+"-intraday-"+String(Math.floor(n/2)).padStart(2,"0")+(n%2?"30":"00")+".json";
const oldProbeBase=(d,digest,n)=>PREFIX+"/assessments/exact-overdue-discovery-v1/"+d+"/"+digest+"/"+n+"/";
const encode=x=>Buffer.from(JSON.stringify(x)+"\n");
const historicalProofs=new WeakMap();
// The existing grader reads only two freeze dates for each intraday assessment.
// Scan both actual freeze and event dates and their following day, rather than
// assuming game date is the freeze date. The normal loader already exhaustively
// probes today and yesterday and reads the 21-day primary/recovery history.
// All other relevant closed days need 48 successful probes before admission.
// Cache only real immutable source receipts, not missing-key assumptions.
async function discoverOlder(a,targets,{now,clock=Date.now,allowed=async()=>false,
 deadlineMs=180000,maxNewDocuments=6,read=(a,k)=>require("./settlement-archive.cjs").readSettlement(a,k,{maxBytes:256000000})}={}){
 const t=dt(now),before=day(dt(day(t)+"T12:00:00Z")-86400000),floor=day(dt(day(t)+"T12:00:00Z")-21*86400000);
 const result={rows:[],complete:new Set(),counts:{targetDates:0,completeDates:0,keysProbed:0,missing:0,sourceReads:0,cached:0,projectionRows:0,rejected:0,budgetLimited:0,resourceLimited:0,afterCapMissing:0,afterMemoryGuardMissing:0,presenceProbes:0,resourceReasons:{},rejectionReasons:{}}};
 const c=result.counts;
 if(!Number.isFinite(t)||!Number.isInteger(maxNewDocuments)||maxNewDocuments<1||maxNewDocuments>48||!(deadlineMs>0&&deadlineMs<=300000))return result;
 if(!await allowed()){
  result.globalHold="old_discovery_admission_held";c.rejected++;c.rejectionReasons.old_discovery_admission_held=1;
  historicalProofs.set(result,t);return result;
 }
 const deadline=clock()+deadlineMs,needed=new Map(),byDate=new Map(),passed=new Set();
 for(const r of targets){
  const frozen=day(dt(r.asOf)),game=day(dt(r.startAt));
  if(frozen<floor||game<floor)continue;
  const ds=[...new Set([frozen,nextDay(frozen),game,nextDay(game)])].filter(d=>d<before);
  if(!ds.length)continue;
  const k=Q.gradeJoinKey(r);needed.set(k,ds);
  for(const d of ds)(byDate.get(d)??byDate.set(d,new Set()).get(d)).add(k);
 }
 c.targetDates=byDate.size;
 const safe=()=>clock()<deadline&&!protectedWindow(clock());
 const reject=reason=>{c.rejected++;c.rejectionReasons[reason]=(c.rejectionReasons[reason]??0)+1;};
 const resource=reason=>{c.resourceLimited++;c.resourceReasons[reason]=(c.resourceReasons[reason]??0)+1;};
 dates: for(const [date,wanted] of [...byDate].sort(([a],[b])=>a.localeCompare(b))){
  const scopeDigest=sha(encode([...wanted].sort()));let complete=true,projected=[];
  for(let n=0;n<48;n++){
   if(!safe()){c.budgetLimited++;complete=false;break;}
   const source=intradaySource(date,n),base=oldProbeBase(date,scopeDigest,n);
   try{
    const ib=await a.read(base+"receipt.json",{missingOk:true});let x;
    if(ib){
     if(!Buffer.isBuffer(ib)||ib.length>4096)throw Error("old_discovery_receipt");
     const i=JSON.parse(ib);
     if(i.kind!=="restricted_exact_overdue_discovery_index_v1"||i.date!==date||i.source!==source||i.scopeDigest!==scopeDigest||
       !hex(i.digest)||!(dt(i.readbackAt)<=t)||day(dt(i.readbackAt))<=date)throw Error("old_discovery_receipt");
     const b=await a.read(base+i.digest+".json",{missingOk:true});
     if(!Buffer.isBuffer(b)||b.length>16*1024*1024||sha(b)!==i.digest)throw Error("old_discovery_digest");
     x=JSON.parse(b);
     if(x.kind!=="restricted_exact_overdue_discovery_v1"||x.date!==date||x.source!==source||x.scopeDigest!==scopeDigest||
       !hex(x.sourceDigest)||!Number.isSafeInteger(x.sourceBytes)||x.sourceBytes<1||!Number.isSafeInteger(x.sourceRows)||x.sourceRows<0||
       !Array.isArray(x.rows)||x.rows.length>x.sourceRows||x.rows.some(r=>!wanted.has(Q.gradeJoinKey(r))))throw Error("old_discovery_projection");
     c.cached++;
    }else{
     // The existing 4 GiB resident-memory guard and document cap still
     // forbid full reads. Under either hold, a bounded one-byte range can
     // distinguish an authoritative 404 from an existing unprobed object.
     // Missing keys are never persisted; existing data still holds the date.
     const atCap=c.sourceReads>=maxNewDocuments;
     const memoryHeld=!atCap&&process.memoryUsage().rss>4*1024**3;
     if(atCap||memoryHeld){
      if(typeof a.readRange==="function"){
       const presence=await a.readRange(source,0,0);c.presenceProbes++;
       if(!safe()){c.budgetLimited++;complete=false;break;}
       if(presence===null){
        c.keysProbed++;c.missing++;
        if(atCap)c.afterCapMissing++;else c.afterMemoryGuardMissing++;
        continue;
       }
       if(!presence||!Number.isSafeInteger(presence.total)||presence.total<1||
         !Buffer.isBuffer(presence.bytes)||presence.bytes.length!==1)throw Error("old_discovery_presence_contract");
      }
      if(atCap)c.budgetLimited++;else resource("resident_memory_guard");
      complete=false;break;
     }
     const got=await read(a,source);
     if(!got){c.keysProbed++;c.missing++;continue;}
     c.sourceReads++;
     if(!hex(got.digest)||!Number.isSafeInteger(got.bytes)||got.bytes<1||!Array.isArray(got.doc?.grades))throw Error("old_discovery_source");
     x={kind:"restricted_exact_overdue_discovery_v1",date,source,scopeDigest,sourceDigest:got.digest,sourceBytes:got.bytes,
       sourceRows:got.doc.grades.length,rows:got.doc.grades.filter(r=>wanted.has(Q.gradeJoinKey(r)))};
     const b=encode(x),d=sha(b);
     if(b.length>16*1024*1024)throw Error("old_discovery_projection_too_large");
     if(!safe())throw Error("old_discovery_deadline_or_protection");
     if(!await allowed())throw Error("old_discovery_admission_held");
     await a.putIfAbsent(base+d+".json",b);
     const rb=await a.read(base+d+".json",{missingOk:true});
     if(!Buffer.isBuffer(rb)||!b.equals(rb))throw Error("old_discovery_readback");
     if(!safe())throw Error("old_discovery_deadline_or_protection");
     if(!await allowed())throw Error("old_discovery_admission_held");
     const i=encode({kind:"restricted_exact_overdue_discovery_index_v1",date,source,scopeDigest,digest:d,readbackAt:new Date(clock()).toISOString()});
     await a.putIfAbsent(base+"receipt.json",i);
     const ir=await a.read(base+"receipt.json",{missingOk:true});
     if(!Buffer.isBuffer(ir)||!ir.equals(i))throw Error("old_discovery_index_readback");
    }
    c.keysProbed++;projected.push(...x.rows);
    if(projected.length+result.rows.length>100000){complete=false;resource("projection_row_cap");break;}
   }catch(e){
    const reason=e?.message;
    if(["settlement_archive_too_large","old_discovery_projection_too_large","r2_object_too_large"].includes(reason))resource(reason);
    else if(reason==="old_discovery_deadline_or_protection")c.budgetLimited++;
    else reject(["old_discovery_receipt","old_discovery_digest","old_discovery_projection","old_discovery_source",
      "old_discovery_readback","old_discovery_index_readback","old_discovery_admission_held","old_discovery_presence_contract",
      "invalid_settlement_archive","r2_range_mismatch","r2_read_denied","r2_write_denied","r2_transport_failed"].includes(reason)?reason:"source_or_archive_read_failed");
    complete=false;
    // A failed admission check or explicit archive access failure is global.
    // Never replay it against a different date, range or original freeze.
    if(archiveAccessHold(reason)){result.globalHold=reason;break dates;}
    break;
   }
  }
  if(complete){passed.add(date);c.completeDates++;result.rows.push(...projected);c.projectionRows+=projected.length;}
  if(!safe())break;
 }
 for(const [k,ds] of needed)if(ds.every(d=>passed.has(d)))result.complete.add(k);
 // In-process provenance: no caller-provided boolean can waive older discovery.
 historicalProofs.set(result,t);
 return result;
}

async function prepare(a,{rows,conflictedRows=[],finals,now,verifyRead,maxTargets=12000,historical=null}){
 if(!Array.isArray(rows)||!Array.isArray(finals)||!Number.isFinite(dt(now))||typeof verifyRead!=="function")throw Error("invalid_exact_recovery_input");
 const t=dt(now),count={},bump=k=>count[k]=(count[k]??0)+1,targets=new Map(),groups=new Map(),selected=[],proofs=new Map();
 // A compact qualification key collision must never be silently resolved.
 const blocked=new Set(),index=new Map(),older=[],previousDay=day(dt(day(t)+"T12:00:00Z")-86400000);
 // Before expensive historical/freeze discovery, leave keys without any
 // timely official final pending. Bound this set by overdue rows, not the
 // full final archive. Presence alone is never proof of a valid settlement:
 // the unchanged grader still checks value, clock, conflicts and disposition.
 const missingFinalKeys=new Set();
 for(const r of rows)if(r.outcome==="pending"&&overdue(r)&&dt(r.startAt)<t-6*3600000)missingFinalKeys.add(stat(r));
 for(const v of finals)if(v.officialFinal===true&&dt(v.availableAt)<=t)missingFinalKeys.delete(stat(v));
 const addTarget=r=>{const k=key(r);if(targets.has(k)){if(!priorSame(targets.get(k),r))blocked.add(Q.gradeJoinKey(r));return;}targets.set(k,r);};
 for(const r of rows){
  if(r.outcome!=="pending"||!overdue(r)||dt(r.startAt)>=t-6*3600000)continue;
  if(!isSport(r.sport,r.market)||!["NBA","NHL","NFL"].includes(r.sport)||!["06","09"].includes(r.slot)||!["PrizePicks","Underdog"].includes(r.platform)||
     ![r.offerId,r.eventId,r.playerId,r.tier,r.period].every(validId)||!Number.isFinite(r.line)||!Array.isArray(r.sides)||!r.sides.length){bump("invalid_pending_identity");continue;}
  if(missingFinalKeys.has(stat(r))){bump("preflight_missing_exact_official_final");continue;}
  if(day(dt(r.startAt))<previousDay||day(dt(r.asOf))<previousDay){older.push(r);continue;}
  addTarget(r);
 }
 let historicalRows=[];
 if(older.length&&targets.size<maxTargets){
  // A backlog larger than the per-run target bound must not block every
  // older candidate. Retain the same ceiling, deterministic original-clock
  // ordering, and rotate bounded slices by actual UTC hour. Repeated reports
  // in the same hour reuse the same projection scope while the cohort is
  // unchanged. Deferred rows remain pending; no incomplete date is admitted.
  const capacity=maxTargets-targets.size;
  let batch=older;
  if(older.length>capacity){
   const ordered=[...older].sort((a,b)=>dt(a.asOf)-dt(b.asOf)||(key(a)<key(b)?-1:key(a)>key(b)?1:0));
   const batches=Math.ceil(ordered.length/capacity),part=Math.floor(t/3600000)%batches;
   batch=ordered.slice(part*capacity,(part+1)*capacity);
   count.older_discovery_target_budget_deferred=older.length-batch.length;
   count.older_intraday_discovery_required=older.length-batch.length;
  }
  // The only production caller is the existing 21-day report with its
  // guarded exact-recovery mode. Unit tests and non-main consumers do not
  // acquire archive write authority implicitly.
  const opts=historical??(process.env.GITHUB_REPOSITORY==="Thedarkwillow/nhl-betting-platform1"?{allowed:recoveryGuard()}:null);
  const discovery=opts?await discoverOlder(a,batch,{...opts,now}):null;
  if(discovery&&historicalProofs.get(discovery)===t){
   historicalRows=discovery.rows;count.olderDiscovery=discovery.counts;
   if(discovery.globalHold){
    count.archiveAccessHold=discovery.globalHold;
    // Preserve the original count of held older rows even when the
    // global access hold prevents any grade preparation in this attempt.
    count.older_intraday_discovery_required=older.length;
    return seal({recovered:[],count,proofs:[],bindings:[]});
   }
  }
  for(const r of batch){if(discovery&&historicalProofs.get(discovery)===t&&discovery.complete.has(Q.gradeJoinKey(r)))addTarget(r);else bump("older_intraday_discovery_required");}
 }else if(older.length){
  count.older_discovery_target_budget_deferred=older.length;
  count.older_intraday_discovery_required=older.length;
 }
 if(targets.size>maxTargets)throw Error("exact_recovery_target_limit");
 const wantedJoin=new Set([...targets.values()].map(Q.gradeJoinKey));
 for(const r of conflictedRows)if(wantedJoin.has(Q.gradeJoinKey(r)))blocked.add(Q.gradeJoinKey(r));
 for(const r of [...rows,...historicalRows]){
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
   }catch(e){
    if(archiveAccessHold(e?.message)){count.archiveAccessHold=e.message;return seal({recovered:[],count,proofs:[],bindings:[]});}
    invalid=true;
   }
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
 const result={recovered,count,proofs:[...new Map(recovered.map(r=>{const p=proofs.get(key(r));return [p.base+"|"+p.digest,p]})).values()],bindings:recovered.map(r=>{const p=proofs.get(key(r));return {gradeDigest:signature(r),frameDigest:p.digest,receiptDigest:p.receiptDigest};})};return seal(result);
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
function recoveryGuard({env=process.env,client=fetch,clock=Date.now,onHold=info=>console.log(JSON.stringify(info))}={}){
 // Only fixed reason/status labels and aggregate HTTP metadata. Never emit
 // request headers, response bodies, workflow IDs, credentials or raw rows.
 const hold=(reason,extra={})=>{
  try{onHold({status:"exact_overdue_recovery_guard_held",reason,...extra});}catch{}
  return false;
 };
 return async()=>{
  if(protectedWindow(clock()))return hold("protected_capture_window");
  if(env.GITHUB_REPOSITORY!=="Thedarkwillow/nhl-betting-platform1"||env.GITHUB_REF!=="refs/heads/main")return hold("repository_or_branch_unverified");
  if(!env.GITHUB_TOKEN)return hold("actions_read_token_unavailable");
  if(!["schedule","workflow_run","workflow_dispatch"].includes(env.GITHUB_EVENT_NAME))return hold("event_not_admitted");
  for(const status of ["in_progress","queued","pending","waiting","requested"]){
   // The same five nonterminal statuses, but request only the protected
   // workflow. Repository-wide status listings race unrelated job transitions
   // (observed count/array disagreement). A failed or incomplete scoped
   // listing still holds, and every nonempty result must be the exact workflow.
   const url="https://api.github.com/repos/"+env.GITHUB_REPOSITORY+"/actions/workflows/morning-paper-calibration.yml/runs?branch=main&per_page=100&status="+status;
   let response,j;
   try{
    response=await client(url,{headers:{Authorization:"Bearer "+env.GITHUB_TOKEN,Accept:"application/vnd.github+json","User-Agent":"exact-overdue-grade-recovery/1"},signal:AbortSignal.timeout(10000)});
    if(!response.ok)return hold("actions_listing_http_error",{runStatus:status,...(Number.isInteger(response.status)&&response.status>=100&&response.status<=599?{httpStatus:response.status}:{})});
    j=await response.json();
   }catch{return hold("actions_listing_unavailable",{runStatus:status});}
   const runs=j?.workflow_runs;
   if(!Number.isSafeInteger(j?.total_count)||!Array.isArray(runs))return hold("actions_listing_invalid",{runStatus:status});
   if(j.total_count!==runs.length||runs.length>=100)return hold("actions_listing_incomplete",{runStatus:status,totalCount:j.total_count,returnedCount:runs.length});
   if(runs.some(r=>!r||typeof r!=="object"||typeof r.path!=="string"&&!Number.isSafeInteger(r.workflow_id)))return hold("actions_listing_identity_unverified",{runStatus:status});
   if(runs.some(r=>(typeof r.path==="string"&&r.path.split("@")[0]===".github/workflows/morning-paper-calibration.yml")||r.workflow_id===434818902))return hold("morning_calibration_overlap",{runStatus:status});
   if(runs.length)return hold("actions_listing_identity_unverified",{runStatus:status});
  }
  if(protectedWindow(clock()))return hold("protected_capture_window_after_listing");
  return true;
 };
}
module.exports={prepare,append,readExactRecoveries,recoveryGuard,protectedWindow,discoverOlder};
