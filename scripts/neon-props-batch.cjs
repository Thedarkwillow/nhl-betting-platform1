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
async function settlements(a,dates){
 // stats: counts-only per settlement document (archive key basename -> rows / decided), never row data.
 const by=new Map(),stats={};let docs=0;
 for(const d of dates){const intraday=Array.from({length:48},(_,h)=>SETTLE+d+"-intraday-"+String(Math.floor(h/2)).padStart(2,"0")+(h%2?"30":"00")+".json");
  for(const key of [SETTLE+d+".json",SETTLE+d+"-recovery.json",...intraday]){const got=await readSettlement(a,key);if(!got)continue;
   const doc=got.doc;if(doc?.kind!=="restricted_morning_paper_settlement_v1"||!Array.isArray(doc.grades))throw Error("invalid_settlement_archive");
   docs++;const digest=got.digest,st=stats[key.split("/").pop()]={rows:doc.grades.length,decided:0};
   for(const r of doc.grades){
    if(DECIDED.has(r.outcome))st.decided++;
    const k=okKey(r),old=by.get(k),at=doc.generatedAt??r.officialFinalAt??null;
    if(!old||old.r.outcome==="pending"&&r.outcome!=="pending"){by.set(k,{r,key,digest,at});continue;}
    if(sameGrade(old.r,r)&&key!==old.key){
     const evidence=old.alternates??(old.alternates=[]);
     if(!evidence.some(e=>e.key===key&&e.digest===digest&&e.at===at))evidence.push({key,digest,at});
    }
   }
  }
 }
 return {by,docs,stats};
}
// Pure: archived snapshots + settlements + qualification report -> one insert unit per snapshot document (the inserter
// uses a transaction per unit). Rows the schema would refuse are rejected here and counted by reason; nothing is inferred.
const PLATFORMS=new Set(["PrizePicks","Underdog","PrizePicks · Odds API threshold (secondary)"]),REV=/^[0-9a-f]{16}$/,unit=v=>Number.isFinite(v)&&v>=0&&v<=1;
function buildBatch({snaps,settled,qualification,qualificationSha,generatedAt}){
 const skipped={},skip=k=>{skipped[k]=(skipped[k]??0)+1;},documents=[];
 // Counts-only: offers kept without a grade, by the settlement document their selected (undecided) row came from.
 const ungraded={},ungrade=k=>{ungraded[k]=(ungraded[k]??0)+1;};
 for(const s of snaps){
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
  documents.push({snapshot_document:doc,offers:[...offers.values()],predictions,grades:[...grades.values()]});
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
  counts:{snapshot_documents:documents.length,offers:sum("offers"),predictions:sum("predictions"),grades:sum("grades"),qualification_slices:qual?.slices.length??0,skipped,ungraded}};
}
async function run(a,{now=()=>Date.now(),root=path.join(__dirname,".."),since="2026-12-10",out}={}){
 const {readSnapshots}=require("./challenger-pregame-snapshot.cjs"),{dayClock}=require("./public-morning-readiness.cjs");
 const t=now(),dates=[];for(let i=0;i<=45;i++){const d=dayClock(t-i*86400000).date;if(d<since)break;dates.push(d);}
 const snaps=[];for(const d of dates)snaps.push(...await readSnapshots(a,d));
 const {by,docs,stats}=await settlements(a,[...dates,...[1,2,3].map(i=>dayClock(dt(dates[0]+"T12:00:00Z")+i*86400000).date)].filter((d,i,xs)=>xs.indexOf(d)===i));
 const qraw=fs.readFileSync(path.join(root,"data/model-qualification.json"));
 const batch=buildBatch({snaps,settled:by,qualification:JSON.parse(qraw),qualificationSha:sha(qraw),generatedAt:new Date(t).toISOString()});
 batch.counts.settlementDocuments=docs;
 // Recent settlement documents only (the last three snapshot dates and later), to keep the log line bounded.
 batch.counts.recentSettlements=Object.fromEntries(Object.entries(stats).filter(([k])=>k.slice(0,10)>=dates[Math.min(2,dates.length-1)]));
 if(out){if(!/^\/tmp\/|^\.\/?tmp\//.test(out))throw Error("batch_must_stay_outside_repo");fs.writeFileSync(out,JSON.stringify(batch));}
 return batch.counts;
}
if(require.main===module)run(require("./morning-board-identity-join.cjs").archiveFrom(process.env),{out:process.argv[2]}).then(c=>console.log(JSON.stringify({status:"props_batch_built",...c})))
 .catch(e=>{console.error(JSON.stringify({status:"props_batch_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={buildBatch,settlements,run};
