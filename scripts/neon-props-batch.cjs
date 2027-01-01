"use strict";
const {readSettlement}=require("../src/settlement-archive.cjs");
// Restricted batch for the Neon props schema (apps/esports-neon/sql/002_player_props.sql), written by claude-models.
// Reads only archived, digest-verified documents (pregame snapshots, paper settlements, the published qualification
// report); never recomputes or reconstructs a prediction. Output is a local restricted file for the pinned inserter
// (apps/esports-neon/ingest_props_batch.py); the log carries counts only. No provider requests.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const SETTLE="morning/paper-cal-v1/assessments/",MODELS=["v1","v2","v3","v4","v5"],SPORTS=new Set(["NBA","NHL","NFL"]);
const okKey=(r)=>JSON.stringify([r.platform,String(r.offerId),r.asOf]);
const prob=v=>Number.isFinite(v)&&v>0&&v<1;
// Preserve the selected settlement and independently read alternative receipts for exactly the same grade.
// A daily or recovery document may appear after an intraday receipt was already inserted into Neon.
// Only identical scope, identity, outcome and actual can supply alternative receipt metadata.
const DECIDED=new Set(["higher","lower","push","void"]);
const sameGrade=(a,b)=>DECIDED.has(a.outcome)&&a.outcome===b.outcome&&
 a.eventId!=null&&a.playerId!=null&&b.eventId!=null&&b.playerId!=null&&
 JSON.stringify([okKey(a),a.sport??null,a.market,a.line,String(a.eventId),String(a.playerId),a.startAt??null,a.actual??null])===
 JSON.stringify([okKey(b),b.sport??null,b.market,b.line,String(b.eventId),String(b.playerId),b.startAt??null,b.actual??null]);
async function settlements(a,dates,{onProgress=()=>{}}={}){
 // stats: counts-only per settlement document (archive key basename -> rows / decided), never row data.
 const by=new Map(),stats={};let docs=0,started=Date.now();
 for(const d of dates){const intraday=Array.from({length:48},(_,h)=>SETTLE+d+"-intraday-"+String(Math.floor(h/2)).padStart(2,"0")+(h%2?"30":"00")+".json");
  for(const key of [SETTLE+d+".json",SETTLE+d+"-recovery.json",...intraday]){const got=await readSettlement(a,key);if(!got)continue;
   const doc=got.doc;if(doc?.kind!=="restricted_morning_paper_settlement_v1"||!Array.isArray(doc.grades))throw Error("invalid_settlement_archive");
   docs++;const digest=got.digest,st=stats[key.split("/").pop()]={rows:doc.grades.length,decided:0};
   // Daily documents repeat every earlier grade, so one alternate receipt per grade per later document adds up to
   // grades x documents entries. Every row of this document shares one frozen receipt per clock (same key, digest, at)
   // instead of allocating its own copy; the emitted evidence is unchanged.
   const receipts=new Map(),receipt=at=>{let e=receipts.get(at);if(!e)receipts.set(at,e=Object.freeze({key,digest,at}));return e;};
   for(const r of doc.grades){
    if(DECIDED.has(r.outcome))st.decided++;
    const k=okKey(r),old=by.get(k),at=doc.generatedAt??r.officialFinalAt??null;
    if(!old||old.r.outcome==="pending"&&r.outcome!=="pending"){by.set(k,{r,key,digest,at});continue;}
    if(sameGrade(old.r,r)&&key!==old.key){
     // Documents are read one after another, so this document's receipts sit at the end of the list.
     const e=receipt(at),evidence=old.alternates??(old.alternates=[]);let dup=false;
     for(let i=evidence.length-1;i>=0&&evidence[i].key===key;i--)if(evidence[i]===e){dup=true;break;}
     if(!dup)evidence.push(e);
    }
   }
  }
  // Counts-only progress after each date, so a slow or memory-bound read shows where it stands.
  onProgress({stage:"read_settlements_progress",date:d,settlementDocuments:docs,settlementKeys:by.size,seconds:Math.round((Date.now()-started)/1000),heapUsedMB:Math.round(process.memoryUsage().heapUsed/1e6)});
 }
 return {by,docs,stats};
}
// Pure: archived snapshots + settlements + qualification report -> one insert unit per snapshot document (the inserter
// uses a transaction per unit). Rows the schema would refuse are rejected here and counted by reason; nothing is inferred.
const PLATFORMS=new Set(["PrizePicks","Underdog","PrizePicks · Odds API threshold (secondary)"]),REV=/^[0-9a-f]{16}$/,unit=v=>Number.isFinite(v)&&v>=0&&v<=1;
function buildBatch({snaps,settled,qualification,qualificationSha,generatedAt}){
 const skipped={},skip=k=>{skipped[k]=(skipped[k]??0)+1;},documents=[];
 // Derived staging cache only: retain every original immutable snapshot, offer
 // and grade. Store prediction change points in actual chronological order.
 // Tied snapshot clocks or duplicate prediction keys are not authoritative
 // predecessors; retain them for the existing writer's validation.
 const previous=new Map(),clockCounts=new Map();let omitted=0;
 for(const s of snaps){const t=dt(s.startedAt);if(Number.isFinite(t))clockCounts.set(t,(clockCounts.get(t)??0)+1);}
 const order=[...snaps].sort((a,b)=>{
  const x=dt(a.startedAt),y=dt(b.startedAt);
  return (Number.isFinite(x)?x:Infinity)-(Number.isFinite(y)?y:Infinity)||String(a.indexKey??"").localeCompare(String(b.indexKey??""));
 });
 // Counts-only: offers kept without a grade, by the settlement document their selected (undecided) row came from.
 const ungraded={},ungrade=k=>{ungraded[k]=(ungraded[k]??0)+1;};
 for(const s of order){
  const date=String(s.indexKey??"").split("/")[2];
  if(!/^morning\/challenger-pregame-v1\/\d{4}-\d{2}-\d{2}\/index\/\d+\.json$/.test(s.indexKey??"")||!/^[0-9a-f]{64}$/.test(s.indexDigest??"")||!/^[0-9a-f]{64}$/.test(s.digest??"")||
   s.key!=="morning/challenger-pregame-v1/"+date+"/"+String(s.key??"").split("/").pop()||!/^[A-Za-z0-9_-]+-[0-9a-f]{16}\.json$/.test(String(s.key??"").split("/").pop())||!String(s.key).endsWith(s.digest.slice(0,16)+".json")||
   s.kind!=="restricted_challenger_pregame_v1"){skip("snapshot_evidence_invalid");continue;}
  if(!(dt(s.startedAt)<=dt(s.completedAt)&&dt(s.completedAt)<=dt(s.readbackAt))){skip("snapshot_clock_invalid");continue;}
  const revs={...(s.revisions??{}),...(s.v5?.revision?{v5:s.v5.revision}:{})};
  const doc={r2_key:s.indexKey,index_sha256:s.indexDigest,document_key:s.key,sha256:s.digest,snapshot_at:s.startedAt,completed_at:s.completedAt,readback_at:s.readbackAt,model_revisions:revs};
  const offers=new Map(),predictions=[],grades=new Map();
  for(const x of s.rows??[]){
   if(x.secondarySource){skip("secondary_odds_api_row");continue;}
   if(!SPORTS.has(x.sport)||!PLATFORMS.has(x.platform)){skip("scope_outside_schema");continue;}
   const k=okKey(x),g=settled.get(k);if(!g){skip("no_settlement_row_for_identity");continue;}
   const r=g.r;if(r.eventId==null||r.playerId==null||String(r.market)!==String(x.market)||Number(r.line)!==Number(x.line)||dt(r.startAt??x.startAt)!==dt(x.startAt)){skip("identity_mismatch");continue;}
   if(dt(x.asOf)>dt(s.startedAt)){skip("offer_observed_after_snapshot");continue;}
   if(!(dt(s.readbackAt)<dt(x.startAt)-15*60000)){skip("readback_within_15_min_of_start");continue;}
   const ps=[];
   for(const m of MODELS){const p=x.pHigher?.[m];if(p==null)continue;const rev=revs[m];
    if(!REV.test(rev??"")){skip("model_revision_missing");continue;}if(!prob(p)){skip("probability_out_of_range");continue;}
    ps.push({offer:JSON.parse(k),model:m,model_revision:rev,frozen:m!=="v5",predicted_at:s.startedAt,p_higher:p,historical_higher:unit(x.historicalHigher)?x.historicalHigher:null});}
   if(!ps.length)continue;predictions.push(...ps);
   offers.set(k,{platform:x.platform,sport:x.sport,tier:x.tier??"standard",market:x.market,offer_id:String(x.offerId),as_of:x.asOf,line:x.line,start_at:x.startAt,
    event_id:String(r.eventId),player_id:String(r.playerId),secondary_source:false,native_offer_verified:true});
   if(!DECIDED.has(r.outcome))ungrade(String(g.key).split("/").pop()+":"+String(r.outcome));
   if(["higher","lower","push","void"].includes(r.outcome)){
    const exp=r.actual>x.line?"higher":r.actual<x.line?"lower":"push";
    if(r.outcome!=="void"&&(!Number.isFinite(r.actual)||exp!==r.outcome)){skip("grade_inconsistent_with_line");continue;}
    if(!(dt(g.at)>=dt(x.startAt))||!/^morning\/paper-cal-v1\/assessments\/[A-Za-z0-9_-]+\.json$/.test(g.key)){skip("grade_evidence_invalid");continue;}
    const alternate_evidence=(g.alternates??[]).filter(e=>dt(e.at)>=dt(x.startAt)&&/^[0-9a-f]{64}$/.test(e.digest??"")&&/^morning\/paper-cal-v1\/assessments\/[A-Za-z0-9_-]+\.json$/.test(e.key??""))
     .map(e=>({settlement_r2_key:e.key,settlement_sha256:e.digest,graded_at:e.at}));
    grades.set(k,{offer:JSON.parse(k),outcome:r.outcome,actual:r.outcome==="void"?null:r.actual,final_source:"official_finals_"+x.sport.toLowerCase(),
     settlement_rule:"official final value vs line (equal is push); verified void",settlement_r2_key:g.key,settlement_sha256:g.digest,graded_at:g.at,
     ...(alternate_evidence.length?{alternate_evidence}:{})});}
  }
  const clock=dt(s.startedAt),keys=new Map(),identities=new Map([...offers].map(([k,o])=>[k,JSON.stringify(o)])),predKey=p=>JSON.stringify([p.offer,p.model]);
  for(const p of predictions){const key=predKey(p);keys.set(key,(keys.get(key)??0)+1);}
  const emitted=[];
  for(const p of predictions){
   const key=predKey(p);
   // Full canonical offer metadata must agree as well as the schema key:
   // an identity or tier/line conflict is still surfaced by the inserter.
   const identity=identities.get(JSON.stringify(p.offer));
   if(keys.get(key)!==1||clockCounts.get(clock)!==1){previous.delete(key);emitted.push(p);continue;}
   const old=previous.get(key);
   if(old&&old.clock<clock&&old.identity===identity&&old.rev===p.model_revision&&old.p===p.p_higher&&old.h===p.historical_higher){omitted++;continue;}
   previous.set(key,{clock,identity,rev:p.model_revision,p:p.p_higher,h:p.historical_higher});emitted.push(p);
  }
  documents.push({snapshot_document:doc,offers:[...offers.values()],predictions:emitted,grades:[...grades.values()]});
 }
 let qual=null;
 if(qualification?.kind==="public_model_qualification_v1"&&/^[0-9a-f]{64}$/.test(qualificationSha??"")){
  const slices=[];
  for(const s of qualification.slices??[]){
   if(!SPORTS.has(s.sport)||!PLATFORMS.has(s.platform)||!MODELS.includes(s.model)){skip("slice_outside_schema");continue;}
   if(!REV.test(s.modelRevision??"")||![s.brier,s.historicalBrier,s.calibrationError].every(v=>v==null||unit(v))){skip("slice_invalid");continue;}
   slices.push({model:s.model,model_revision:s.modelRevision,frozen:s.model!=="v5",platform:s.platform,sport:s.sport,tier:s.tier,market:s.market,slates:s.slates,graded_rows:s.rows,
    brier:s.brier??null,historical_brier:s.historicalBrier??null,calibration_error:s.calibrationError??null,brier_diff_ci_high:s.brierDiffVsHistorical?.ci95?.[1]??null,qualified:s.qualified===true});}
  qual={generated_at:qualification.generatedAt,report_sha256:qualificationSha,rule:String(qualification.rule??""),slices};}
 else skip("qualification_report_unverified");
 const sum=f=>documents.reduce((t,d)=>t+d[f].length,0);
 return {kind:"restricted_neon_props_batch_v2",generatedAt,paidRequests:0,documents,qualification:qual,
  counts:{snapshot_documents:documents.length,offers:sum("offers"),predictions:sum("predictions"),unchanged_predictions_omitted:omitted,grades:sum("grades"),qualification_slices:qual?.slices.length??0,skipped,ungraded}};
}
// Serialize one snapshot document at a time: JSON.stringify of the entire growing batch can
// exceed V8's maximum string length. Keep the v2 file contract and publish only a complete
// file. No restricted row or arbitrary exception message is printed.
function writeBatch(out,batch,{encode=JSON.stringify}={}){
 if(!/^\/tmp\/|^\.\/?tmp\//.test(out))throw Error("batch_must_stay_outside_repo");
 const dir=path.dirname(path.resolve(out)),tempDir=fs.mkdtempSync(path.join(dir,".neon-props-"));
 const file=path.join(tempDir,"batch.json");let fd;
 try{
  fd=fs.openSync(file,"wx",0o600);
  const put=s=>fs.writeFileSync(fd,s);
  put("{");let first=true;
  for(const k of Object.keys(batch)){
   const value=batch[k];
   if(value===undefined)continue;
   if(!first)put(",");first=false;
   put(JSON.stringify(k)+":");
   if(k!=="documents"){put(encode(value));continue;}
   if(!Array.isArray(value))throw Error("invalid_batch_documents");
   put("[");
   for(let i=0;i<value.length;i++){
    if(i)put(",");
    put(encode(value[i])??"null");
   }
   put("]");
  }
  put("}");fs.closeSync(fd);fd=undefined;
  fs.renameSync(file,out);
 }finally{
  if(fd!==undefined)fs.closeSync(fd);
  fs.rmSync(tempDir,{recursive:true,force:true});
 }
}
const SAFE_ERRORS=new Set(["invalid_settlement_archive","r2_object_too_large","settlement_archive_too_large","r2_range_mismatch","immutable_readback_mismatch","batch_must_stay_outside_repo","invalid_batch_documents"]);
const SAFE_CODES=new Set(["ENOMEM","ENOSPC","EACCES","ENOENT","EIO","EMFILE","ETIMEDOUT","ECONNRESET","EPIPE","ERR_BUFFER_TOO_LARGE","ERR_STRING_TOO_LONG"]);
const STAGES=new Set(["read_snapshots","read_settlements","read_qualification","build_batch","write_batch"]);
function batchFailure(e,phase){
 const reason=e?.message==="Invalid string length"?"invalid_string_length":SAFE_ERRORS.has(e?.message)?e.message:SAFE_CODES.has(e?.code)?e.code:"unclassified";
 const errorClass=["Error","RangeError","TypeError","SyntaxError","AbortError"].includes(e?.name)?e.name:"unknown";
 return {status:"props_batch_failed",reason,errorClass,stage:STAGES.has(phase)?phase:"setup"};
}
async function run(a,{now=()=>Date.now(),root=path.join(__dirname,".."),since="2026-12-10",out,onStage=()=>{},onFailure=()=>{}}={}){
 const {readSnapshots}=require("./challenger-pregame-snapshot.cjs"),{dayClock}=require("./public-morning-readiness.cjs");
 const t=now(),dates=[];for(let i=0;i<=45;i++){const d=dayClock(t-i*86400000).date;if(d<since)break;dates.push(d);}
 let phase="read_snapshots",started=Date.now();const done=counts=>{onStage({stage:phase,seconds:Math.round((Date.now()-started)/1000),...counts});started=Date.now();};
 try{
 const snaps=[];for(const d of dates)snaps.push(...await readSnapshots(a,d));
 done({snapshotDocuments:snaps.length});phase="read_settlements";
 const {by,docs,stats}=await settlements(a,[...dates,...[1,2,3].map(i=>dayClock(dt(dates[0]+"T12:00:00Z")+i*86400000).date)].filter((d,i,xs)=>xs.indexOf(d)===i),{onProgress:onStage});
 done({settlementDocuments:docs,settlementKeys:by.size});phase="read_qualification";
 const qraw=fs.readFileSync(path.join(root,"data/model-qualification.json"));
 done({qualificationBytes:qraw.length});phase="build_batch";
 const batch=buildBatch({snaps,settled:by,qualification:JSON.parse(qraw),qualificationSha:sha(qraw),generatedAt:new Date(t).toISOString()});
 batch.counts.settlementDocuments=docs;
 // Recent settlement documents only (the last three snapshot dates and later), to keep the log line bounded.
 batch.counts.recentSettlements=Object.fromEntries(Object.entries(stats).filter(([k])=>k.slice(0,10)>=dates[Math.min(2,dates.length-1)]));
 done({snapshotDocuments:batch.counts.snapshot_documents,offers:batch.counts.offers,predictions:batch.counts.predictions,unchangedPredictionsOmitted:batch.counts.unchanged_predictions_omitted,grades:batch.counts.grades});phase="write_batch";
 if(out)writeBatch(out,batch);
 done({outputWritten:!!out});
 return batch.counts;
 }catch(e){onFailure(batchFailure(e,phase));throw e;}
}
if(require.main===module){
 let logged=false;
 Promise.resolve().then(()=>run(require("./morning-board-identity-join.cjs").archiveFrom(process.env),{out:process.argv[2],
 onStage:x=>console.error(JSON.stringify(x)),onFailure:x=>{logged=true;console.error(JSON.stringify(x));}}))
 .then(c=>console.log(JSON.stringify({status:"props_batch_built",...c})))
 .catch(e=>{if(!logged)console.error(JSON.stringify(batchFailure(e,"setup")));process.exitCode=1;});
}
module.exports={buildBatch,settlements,run,writeBatch,batchFailure};

