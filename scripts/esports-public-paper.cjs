"use strict";
// Public code, restricted data. Never recreate a past forecast from results.
const fs=require("node:fs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const model=require("../src/esports-research-v1.cjs");
const {verifiedMap,identity}=require("./esports-prospective-archive.cjs");
const prefix="morning/esports-paper/v1",titles=Object.keys(model.TITLES),platforms=["PrizePicks","Underdog"];
const dt=Date.parse,now=()=>new Date().toISOString(),hash=x=>sha(Buffer.from(JSON.stringify(x))),bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const read=async(a,k)=>{const b=await a.read(k,{missingOk:true});return b?JSON.parse(b):null;};
const sourceKey=(kind,k)=>prefix+"/inputs/"+kind+"/"+k+".json";
async function inputs(a,kind,clock){
 const m=await read(a,prefix+"/inputs/"+kind+"/latest.json");
 if(!m)return {status:"missing_authorized_manifest",packets:[]};
 if(m.kind!=="restricted_esports_paper_input_index_v1"||m.type!==kind||!Array.isArray(m.sha256)||m.sha256.length>30||
    new Set(m.sha256).size!==m.sha256.length||!m.sha256.every(digest))throw Error("invalid_input_manifest");
 const packets=[];
 for(const k of m.sha256){
  const b=await a.read(sourceKey(kind,k));
  if(!Buffer.isBuffer(b)||b.length>8e6||sha(b)!==k)throw Error("invalid_input_digest");
  const doc=JSON.parse(b),key=prefix+"/input-receipts/"+kind+"/"+k+".json";
  let receipt=await read(a,key);
  if(!receipt){
   const observedAt=clock();
   await immutable(a,key,bytes({kind:"esports_paper_input_readback_v1",type:kind,digest:k,observedAt}));
   receipt=await read(a,key);
  }
  if(receipt?.kind!=="esports_paper_input_readback_v1"||receipt.type!==kind||receipt.digest!==k||
     !Number.isFinite(dt(receipt.observedAt))||dt(receipt.observedAt)>dt(clock()))throw Error("invalid_input_receipt");
  packets.push({doc,digest:k,knownAt:receipt.observedAt});
 }
 return {status:packets.length?"verified_packet_readback":"empty_authorized_manifest",packets};
}
function mapRows(packets){
 const out=new Map(),bad=new Set();
 for(const p of packets){
  const d=p.doc;
  if(d?.kind!=="authorized_esports_map_statistics_v1"||d.sourceAuthorized!==true||d.independentReviewVerified!==true||
     !digest(d.sourceDocumentSha256)||!Array.isArray(d.rows)||d.rows.length>50000)continue;
  for(const r of d.rows){
   if(!verifiedMap(r)||r.sourceDocumentSha256!==d.sourceDocumentSha256||!(dt(r.observedAt)<=dt(p.knownAt)))continue;
   const k=JSON.stringify([r.title,r.seriesId,r.mapIndex,r.playerId]),old=out.get(k);
   if(old&&hash(old.row)!==hash(r)){bad.add(k);continue;}
   if(!old||dt(p.knownAt)<dt(old.knownAt))out.set(k,{row:r,knownAt:p.knownAt,digest:p.digest});
  }
 }
 return [...out].filter(([k])=>!bad.has(k)).map(([,r])=>r);
}
const verifiedOriginal=o=>o.originalPlatformOfferVerified===true&&(o.authorizedExportVerified===true||(o.nativeOriginalVerified===true&&o.platform==="Underdog"&&digest(o.independentBindingDigest)&&Array.isArray(o.originalSideIds)&&o.originalSideIds.length===2&&new Set(o.originalSideIds).size===2));
function offerRows(packets){
 const out=[];
 for(const p of packets){
  const d=p.doc;
  const exported=d?.kind==="authorized_esports_original_offer_export_v1"&&d.authenticatedExportTransport===true&&d.isDemo===false;
  const native=d?.kind==="reviewed_native_esports_offer_packet_v1"&&d.platform==="Underdog"&&digest(d.archiveDigest);
  if((!exported&&!native)||
     !digest(d.sourceResponseSha256)||!Array.isArray(d.rows)||d.rows.length>5000)continue;
  for(const o of d.rows)if(model.validOffer(o)&&verifiedOriginal(o)&&(exported?o.authorizedExportVerified===true:o.nativeOriginalVerified===true)&&
   o.platform===d.platform&&dt(o.capturedAt)<=dt(d.capturedAt)&&dt(d.capturedAt)<=dt(d.receivedAt)&&
   dt(d.receivedAt)<=dt(p.knownAt)&&dt(p.knownAt)+900000<=dt(o.seriesStartAt))
   out.push({offer:o,digest:p.digest,knownAt:p.knownAt,sourceResponseSha256:d.sourceResponseSha256});
 }
 return out;
}
const scopeKey=(title,platform)=>title+"/"+platform;
function counts(){return Object.fromEntries(titles.flatMap(title=>platforms.map(platform=>[scopeKey(title,platform),
 {title,platform,eligibleOffers:0,frozen:0,staleOrLate:0,insufficientHistory:0,unsupportedTier:0,directionNotOffered:0,duplicates:0,frozenByTier:{}}])));}
const parityContext=require("../src/esports-parity-context.cjs");
function plan(offers,maps,previous,clock,revision){
 const scopes=counts(),rows=[],seen=new Set(previous.map(r=>r.key));
 for(const x of offers){
  const o=x.offer,s=scopes[scopeKey(o.title,o.platform)];
  s.eligibleOffers++;
  if(dt(x.knownAt)>dt(clock)||dt(o.capturedAt)>dt(clock)||dt(clock)-dt(o.capturedAt)>900000||
     dt(clock)+900000>dt(o.seriesStartAt)){s.staleOrLate++;continue;}
  // Every verified tier enters research (Standard, Goblin, Demon, Underdog alternates); the tier stays on the row so
  // grading never pools alternates with Standard. A frozen direction must be a side the original offer listed.
  if(o.tier==="Unknown"){s.unsupportedTier++;continue;}
  const key=identity(o);
  if(seen.has(key)){s.duplicates++;continue;}
  const prior=maps.filter(m=>dt(m.knownAt)<=dt(o.capturedAt));
  const p=model.predict(o,prior.map(m=>m.row));
  if(p.status!=="research_only"){s.insufficientHistory++;continue;}
  const direction=p.baseline.higher>p.baseline.lower?"Higher":p.baseline.lower>p.baseline.higher?"Lower":null;
  if(!direction){s.insufficientHistory++;continue;}
  if(!o.sides.includes(direction)){s.directionNotOffered++;continue;}
  seen.add(key);s.frozen++;s.frozenByTier[o.tier]=(s.frozenByTier[o.tier]??0)+1;
  const context=parityContext.candidate(o,p,x.sourceResponseSha256,x.digest);
  rows.push({key,offer:o,forecast:p,frozenDirection:direction,offerDigest:x.digest,offerKnownAt:x.knownAt,...(context?{parityContextShadow:context}:{}),
    mapDigests:[...new Set(prior.filter(m=>m.row.title===o.title&&m.row.playerId===o.playerId&&p.priorSeriesIds.includes(m.row.seriesId)).map(m=>m.digest))].sort()});
 }
 return {kind:"restricted_esports_paper_frame_v1",generatedAt:clock,revision,rows,scopes};
}
function validFrame(f,r,date,slot){
 const t=dt(r?.readbackAt);
 if(!Number.isFinite(t))return false;
 const actual=dayClock(t),minute=Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",minute:"2-digit"}).format(new Date(t)));
 if(actual.date!==date||actual.hour!==slot||minute<35||minute>49)return false;
 return f?.kind==="restricted_esports_paper_frame_v1"&&r?.kind==="esports_paper_freeze_receipt_v1"&&r.date===date&&r.slot===slot&&
  /^[a-f0-9]{40}$/.test(f.revision)&&Array.isArray(f.rows)&&f.rows.length===r.rows&&f.rows.length>0&&
  new Set(f.rows.map(x=>x.key)).size===f.rows.length&&dt(f.generatedAt)<=dt(r.readbackAt)&&
  f.rows.every(x=>model.validOffer(x.offer)&&verifiedOriginal(x.offer)&&
   x.key===identity(x.offer)&&digest(x.offerDigest)&&x.mapDigests?.length&&x.mapDigests.every(digest)&&
   dt(x.offerKnownAt)<=dt(f.generatedAt)&&dt(r.readbackAt)+900000<=dt(x.offer.seriesStartAt)&&
   x.forecast?.status==="research_only"&&x.forecast?.baseline&&["Higher","Lower"].includes(x.frozenDirection)&&
   x.frozenDirection===(x.forecast.baseline.higher>x.forecast.baseline.lower?"Higher":x.forecast.baseline.lower>x.forecast.baseline.higher?"Lower":null));
}
const frameBase=(date,slot)=>prefix+"/freeze/"+date+"/"+slot;
async function freeze(a,f,date,slot,clock){
 if(!f.rows.length)return "no_eligible_forecasts";
 const base=frameBase(date,slot),b=bytes(f),k=sha(b);
 await immutable(a,base+"/frames/"+k+".json",b);
 const receipt={kind:"esports_paper_freeze_receipt_v1",date,slot,digest:k,rows:f.rows.length,readbackAt:clock()};
 if(!validFrame(f,receipt,date,slot))return "pregame_readback_not_verified";
 await immutable(a,base+"/receipt.json",bytes(receipt));
 return "immutable_pregame_freeze_verified";
}
async function readFrame(a,date,slot){
 const base=frameBase(date,slot),r=await read(a,base+"/receipt.json");
 if(!r)return null;
 if(!digest(r.digest))throw Error("invalid_freeze_receipt");
 const b=await a.read(base+"/frames/"+r.digest+".json");
 if(!Buffer.isBuffer(b)||sha(b)!==r.digest)throw Error("invalid_freeze_digest");
 const f=JSON.parse(b);
 if(!validFrame(f,r,date,slot))throw Error("invalid_pregame_frame");
 return {frame:f,receipt:r};
}
function gradeFrame(f,receipt,maps,clock){
 return f.rows.map(r=>{
  const o=r.offer,eligible=maps.filter(x=>dt(x.knownAt)<=dt(clock)&&dt(x.row.observedAt)<=dt(clock)).map(x=>x.row);
  const actualStarts=eligible.filter(x=>x.title===o.title&&x.seriesId===o.seriesId&&o.maps.includes(x.mapIndex));
  if(actualStarts.some(x=>dt(x.startAt)<dt(receipt.readbackAt)+900000))return {key:r.key,title:o.title,platform:o.platform,outcome:"invalid_chronology"};
  const g=model.grade(o,eligible),outcome=g.status==="statistical_result_only"?
   (g.outcome==="Push"?"push":g.outcome===r.frozenDirection?"correct":"incorrect"):"pending";
  return {key:r.key,title:o.title,platform:o.platform,tier:o.tier,outcome};
 });
}
function summarize(rows){
 const scopes=Object.values(counts()).map(({title,platform})=>{
  const a=rows.filter(r=>r.title===title&&r.platform===platform),states={correct:0,incorrect:0,push:0,pending:0,invalid_chronology:0};
  for(const r of a)states[r.outcome]++;
  // Hit rate per tier; the scope-level rate is Standard only, so alternates are never pooled with Standard.
  const byTier={};for(const r of a){const t=byTier[r.tier??"Standard"]??={registered:0,correct:0,incorrect:0,push:0,pending:0,invalid_chronology:0};t.registered++;t[r.outcome]++;}
  for(const t of Object.values(byTier)){const d=t.correct+t.incorrect;t.hitRate=d?t.correct/d:null;}
  const std=byTier.Standard;
  return {title,platform,registered:a.length,...states,hitRate:std?.hitRate??null,byTier,
   status:a.length?"verified_freeze_rows":"no_verified_freeze_rows",platformSettlementVerified:false};
 });
 return scopes;
}
function priorDate(date,i){const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-i);return d.toISOString().slice(0,10);}
const slots=["06","09","12","16"];
async function run(a,{clock=now,env=process.env,mode="grade"}={}){
 const t=clock(),{date,hour}=dayClock(dt(t)),offers=await inputs(a,"offers",clock),history=await inputs(a,"maps",clock);
 const minuteNow=Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",minute:"2-digit"}).format(new Date(t)));
 const bridgeMode=mode==="freeze"&&slots.includes(hour)&&minuteNow>=35&&minuteNow<=49&&env.GITHUB_EVENT_NAME==="schedule"&&
   env.GITHUB_RUN_ATTEMPT==="1"&&env.GITHUB_REF==="refs/heads/main"?"freeze":"grade";
 const bridge=await require("./esports-paper-input-bridge.cjs").bridge(a,{clock,env,date,slot:hour,mode:bridgeMode});
 const maps=mapRows([...history.packets,...bridge.mapPackets]),originals=offerRows([...offers.packets,...bridge.packets]),frames=[],invalid=[],previous=[];
 for(let i=0;i<14;i++)for(const slot of slots){
  const d=priorDate(date,i);
  try{const f=await readFrame(a,d,slot);if(f){frames.push({date:d,slot,...f});previous.push(...f.frame.rows);}}
  catch{invalid.push({date:d,slot,status:"invalid_archive"});}
 }
 let capture={status:"grade_only"};
 if(mode==="freeze"){
  const slot=hour;
  // Preserve the traditional-sport capture windows: run only at :35-:49 PT.
  const minute=Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",minute:"2-digit"}).format(new Date(t)));
  if(!slots.includes(slot)||minute<35||minute>49||env.GITHUB_EVENT_NAME!=="schedule"||env.GITHUB_RUN_ATTEMPT!=="1"||
    env.GITHUB_REF!=="refs/heads/main")capture={status:"outside_authorized_esports_window"};
  else if(frames.some(x=>x.date===date&&x.slot===slot))capture={status:"immutable_freeze_already_exists"};
  else if(invalid.some(x=>x.date===date&&x.slot===slot))capture={status:"invalid_archive"};
  else {
   const f=plan(originals,maps,previous,clock(),env.GITHUB_SHA);
   capture={status:await freeze(a,f,date,slot,clock),scopes:Object.values(f.scopes)};
  }
 }
 const daily=[];
 for(const f of frames){
  const rows=gradeFrame(f.frame,f.receipt,maps,clock);
  const base=prefix+"/grades/"+f.date+"/"+f.slot;
  // Immutable first decided outcome per original key, retained independently.
  const stable=[];
  for(const r of rows){
   const k=base+"/"+r.key+".json";let old=await read(a,k);
   if(!old&&["correct","incorrect","push"].includes(r.outcome)){
    await immutable(a,k,bytes({kind:"esports_paper_first_grade_v1",...r,gradedAt:clock()}));old=await read(a,k);
   }
   if(old&&(old.kind!=="esports_paper_first_grade_v1"||old.key!==r.key||old.title!==r.title||old.platform!==r.platform||
     !["correct","incorrect","push"].includes(old.outcome)))throw Error("invalid_grade_receipt");
   stable.push(old??r);
  }
  daily.push({date:f.date,slot:f.slot,scopes:summarize(stable),parityContextShadow:parityContext.evaluate(f.frame,stable)});
 }
 return {kind:"public_esports_paper_receipt_v1",date,mode,offerInput:offers.status,mapInput:history.status,authorizedOffers:originals.length,
  verifiedMapRows:maps.length,inputBridge:bridge.report,capture,daily,invalidArchives:invalid,expectedTitles:titles,expectedPlatforms:platforms,
  slotCoverage:Array.from({length:14},(_,i)=>priorDate(date,i)).flatMap(d=>slots.map(slot=>({date:d,slot,
    status:invalid.some(x=>x.date===d&&x.slot===slot)?"invalid_archive":
     frames.some(x=>x.date===d&&x.slot===slot)?"verified_freeze_receipt":"no_verified_freeze_receipt"}))),
  noVerifiedFreezeScopesAreNotEmptyBoards:true,paidRequests:0,rawRowsPublished:0,platformSettlementVerified:false,modelPromoted:false};
}
if(require.main===module)run(archiveFrom(process.env),{mode:process.argv[2]}).then(x=>{
 fs.writeFileSync(process.argv[3],JSON.stringify(x)+"\n",{flag:"wx",mode:0o600});console.log(JSON.stringify(x));
}).catch(()=>{console.error("Esports paper archive stopped safely");process.exitCode=1;});
module.exports={inputs,mapRows,offerRows,plan,freeze,readFrame,gradeFrame,summarize,run};
