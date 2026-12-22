"use strict";
// Archive-only capture and bounded discovery of new genuine same-score
// packets. Never create a historical receipt from an old packet or a log
// timestamp. Invoke from the existing fresh-context path after its current
// board recheck, not from a new schedule.
const {createHash}=require("node:crypto"),F=require("../src/full-context-consensus-fit.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex"),hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const Q=15*60000,AGE=30*60000,dt=Date.parse,iso=t=>new Date(t).toISOString();
const sports=["NBA","NHL","NFL"],source="partner-api.prizepicks.com";
const enc=x=>Buffer.from(JSON.stringify(x)+"\n");
const fmt=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
const day=x=>fmt.format(new Date(x));
const prefix=(slot,sport)=>"morning/same-score-consensus-fit-v1/pregame/"+slot+"/"+sport+"/";
const pointer=(slot,sport)=>prefix(slot,sport)+"receipt-index.json";
const packetPath=(r,d)=>"morning/multisport-board-model-v1/"+day(dt(r.observedAt))+"/"+r.platform+"/"+r.sport+"/"+d+".json";
async function write(a,k,b){
 await a.putIfAbsent(k,b);const got=await a.read(k,{missingOk:true});
 if(!Buffer.isBuffer(got)||!b.equals(got))throw Error("consensus_fit_immutable_readback");
}
function parseIndex(raw,slot,sport){
 if(!Buffer.isBuffer(raw)||raw.length>2048)throw Error("consensus_fit_index");
 const r=JSON.parse(raw);
 if(r.kind!=="restricted_same_score_pregame_index_v1"||r.slot!==slot||r.sport!==sport||!hash(r.digest))throw Error("consensus_fit_index");
 return r;
}
async function readSlot(a,slot,sport){
 if(!Number.isSafeInteger(slot)||slot<=0||!sports.includes(sport))throw Error("consensus_fit_slot");
 const p=prefix(slot,sport),idx=await a.read(pointer(slot,sport),{missingOk:true});
 if(!idx)return null;
 const {digest}=parseIndex(idx,slot,sport),receiptBytes=await a.read(p+digest+".json",{missingOk:true});
 if(!Buffer.isBuffer(receiptBytes)||sha(receiptBytes)!==digest)throw Error("consensus_fit_receipt");
 const r=JSON.parse(receiptBytes);
 if(r.platform!=="PrizePicks"||r.sport!==sport||r.slot!==slot||!hash(r.packetDigest)||!hash(r.manifestDigest)||!Number.isFinite(dt(r.observedAt))||
  dt(r.observedAt)<slot*Q||dt(r.observedAt)>=(slot+2)*Q||dt(r.sourceReadbackAt)>=(slot+2)*Q)throw Error("consensus_fit_bound_receipt");
 const packet=await a.read(packetPath(r,r.packetDigest),{missingOk:true});
 return F.observations(packet,receiptBytes,digest);
}
async function retain(a,fresh,{load,clock=Date.now,protectedWindow=()=>true,scoreRevision}={}){
 const out={verified:0,existing:0,rows:0,rejected:0,bySport:{},rowRejected:{},receiptRejected:{}};
 const bump=(m,k,n=1)=>m[k]=(m[k]??0)+n;
 if(fresh?.status!=="fresh_evaluated"||!hash(fresh.manifestDigest)||!hash(scoreRevision)||
  typeof load!=="function"||protectedWindow(clock())||fresh.report?.kind!=="public_multisport_board_model_research_v1"||
  fresh.report?.modelApproved!==false||fresh.report?.calibrated!==false)return {...out,status:"not_current_or_unverified"};
 const current=await load(a,iso(clock()));
 if(current.status!=="manifest_verified"||current.manifestDigest!==fresh.manifestDigest)return {...out,status:"superseded"};
 for(const x of current.inputs){
  if(protectedWindow(clock())||x.platform!=="PrizePicks"||!sports.includes(x.sport)||x.d?.source!==source||
    x.d?.originalAppVerified!==false||x.d?.scope!=="pregame_single_player_subset"||x.d?.kind!=="restricted_early_line_pregame_partner_board_v1"||
    !hash(x.r?.sha256)||!Number.isSafeInteger(x.r.count)||x.r.count<1)continue;
  const slot=Number(x.base?.split("/").at(-1)),r=x.r;
  if(!Number.isSafeInteger(slot)||slot<=0||dt(r.observedAt)<slot*Q||dt(r.readbackAt)>=(slot+2)*Q||
    !(dt(r.observedAt)<=dt(r.readbackAt)&&dt(r.readbackAt)<=clock()&&clock()-dt(r.observedAt)<AGE))continue;
  const rs=fresh.report.results.filter(v=>v.platform===x.platform&&v.sport===x.sport&&v.source===source&&
    v.status==="evaluated"&&v.sourceDigest===r.sha256&&v.observedAt===r.observedAt&&hash(v.packetDigest));
  if(rs.length!==1)continue;
  const result=rs[0],p=prefix(slot,x.sport),index=pointer(slot,x.sport);
  try{
   const old=await readSlot(a,slot,x.sport);
   if(old){out.existing++;continue;}
   const raw=await a.read(packetPath(result,result.packetDigest),{missingOk:true});
   if(!Buffer.isBuffer(raw)||sha(raw)!==result.packetDigest||raw.length>64*1024*1024)throw Error("consensus_fit_packet_readback");
   const doc=JSON.parse(raw),at=clock();
   // The actual byte readback occurred now; a later retrospective attempt
   // can never substitute the old evaluatedAt for the present clock.
   if(protectedWindow(at)||at-dt(r.observedAt)>=AGE||doc.revision!==fresh.report.revision)throw Error("consensus_fit_late");
   const receipt={kind:"restricted_same_score_pregame_receipt_v1",source,sourceRights:"internal_modeling_verified",
    exactOriginalSourceVerified:true,slot,platform:x.platform,sport:x.sport,sourceDigest:r.sha256,packetDigest:result.packetDigest,
    manifestDigest:fresh.manifestDigest,observedAt:r.observedAt,sourceReadbackAt:r.readbackAt,evaluatedAt:doc.evaluatedAt,
    readbackAt:iso(at),modelRevision:doc.revision,scoreRevision};
   const rb=enc(receipt),d=sha(rb),v=F.observations(raw,rb,d);
   const counts=out.bySport[x.sport]??={rows:0,rowRejected:{}};
   for(const [reason,n] of Object.entries(v.rejected)){bump(out.rowRejected,reason,n);bump(counts.rowRejected,reason,n);}
   if(!v.rows.length){out.rejected++;bump(out.receiptRejected,"no_eligible_same_score_rows");continue;}
   // Check the live current manifest again, before publishing the pointer.
   const latest=await load(a,iso(clock()));
   if(latest.status!=="manifest_verified"||latest.manifestDigest!==fresh.manifestDigest||protectedWindow(clock())||
      clock()-dt(r.observedAt)>=AGE||!v.rows.some(q=>clock()<dt(q.startAt)-15*60000))throw Error("consensus_fit_superseded");
   await write(a,p+d+".json",rb);
   await write(a,index,enc({kind:"restricted_same_score_pregame_index_v1",slot,sport:x.sport,digest:d}));
   const got=await readSlot(a,slot,x.sport);
   if(!got||got.rows.length!==v.rows.length)throw Error("consensus_fit_index_readback");
   out.verified++;out.rows+=got.rows.length;counts.rows+=got.rows.length;
  }catch(err){out.rejected++;const reason=String(err?.message??"");bump(out.receiptRejected,["consensus_fit_packet_readback","consensus_fit_late","consensus_fit_superseded","consensus_fit_index_readback","consensus_fit_immutable_readback","consensus_fit_receipt","consensus_fit_bound_receipt","consensus_fit_index","consensus_fit_digest","consensus_fit_packet_contract"].includes(reason)?reason:"archive_or_receipt_unverified");}
 }
 return {...out,status:"archive_only_research_receipts",paidRequests:0,rawRowsPublished:0};
}
// Discover only a bounded explicit slot range. No list API or arbitrary
// historical recapture. A missing receipt stays missing, not an empty offer.
async function discover(a,slots){
 if(!Array.isArray(slots)||slots.length>96||new Set(slots).size!==slots.length||slots.some(x=>!Number.isSafeInteger(x)||x<=0))throw Error("consensus_fit_discovery_scope");
 const out={rows:[],missing:0,verified:0,rejected:0};
 for(const slot of [...slots].sort((a,b)=>a-b))for(const sport of sports){
  try{const r=await readSlot(a,slot,sport);if(!r)out.missing++;else{out.verified++;out.rows.push(...r.rows);}}catch{out.rejected++;}
 }
 return out;
}
// Separate restricted fit artifact. No approved model or probability is
// created. Consumers must match the exact score-code revision and offered
// side, and may use a fit only after actual immutable readback before the
// original forecast observation clock.
const fitBase=d=>"morning/same-score-consensus-fit-v1/fits/"+d+"/",MAX_REVISIONS=48;
const fitIndex=(date,n)=>fitBase(date)+"index/"+n+".json";
const fitGroup=(x,y)=>["scoreRevision","platform","sport","market","tier","side"].every(k=>x[k]===y[k]);
async function fitState(a,date){
 const out=[];
 for(let n=0;n<MAX_REVISIONS;n++){
  const b=await a.read(fitIndex(date,n),{missingOk:true});if(!b)return out;
  if(!Buffer.isBuffer(b)||b.length>2048)throw Error("consensus_fit_result_index");
  const q=JSON.parse(b);
  if(q.kind!=="restricted_same_score_fit_index_v1"||q.date!==date||q.n!==n||!hash(q.digest)||day(dt(q.readbackAt))!==date||
    (out.length&&dt(q.readbackAt)<dt(out.at(-1).readbackAt)))throw Error("consensus_fit_result_index");
  const raw=await a.read(fitBase(date)+q.digest+".json",{missingOk:true});
  if(!Buffer.isBuffer(raw)||sha(raw)!==q.digest||raw.length>8*1024*1024)throw Error("consensus_fit_result_digest");
  const p=JSON.parse(raw);
  if(p.kind!=="restricted_same_score_consensus_fit_v1"||p.researchOnly!==true||p.approved!==false||p.calibrated!==false||
    !Array.isArray(p.slices)||p.slices.length>100000||!(dt(p.fitAt)<=dt(q.readbackAt)))throw Error("consensus_fit_result_contract");
  out.push({...q,doc:p});
 }
 throw Error("consensus_fit_result_index_full");
}
async function publishFit(a,paired,{clock=Date.now,protectedWindow=()=>true}={}){
 if(protectedWindow(clock())||!F.verifiedPairSet(paired))return {status:"protected_or_unverified",slices:0,positive:0};
 const fitAt=iso(clock()),date=day(dt(fitAt)),slices=F.fit(paired,fitAt);
 const p={kind:"restricted_same_score_consensus_fit_v1",fitAt,researchOnly:true,approved:false,calibrated:false,paidRequests:0,
  rawRowsPublished:0,slices};
 const b=enc(p),d=sha(b);
 if(b.length>8*1024*1024||protectedWindow(clock())||day(clock())!==date)throw Error("consensus_fit_result_protected");
 const old=await fitState(a,date);
 // No unchanged repeat: exclude the actual execution clock when comparing
 // evidence. A newly observed grade or changed zero/positive status must
 // still append a new immutable revision.
 const comparable=xs=>JSON.stringify(xs.map(({fitAt,...x})=>x));
 if(old.length&&comparable(old.at(-1).doc.slices)===comparable(slices))return {status:"unchanged_fit",slices:slices.length,positive:slices.filter(x=>x.weight>0).length};
 if(old.length>=MAX_REVISIONS-1||protectedWindow(clock()))throw Error("consensus_fit_result_index_full");
 await write(a,fitBase(date)+d+".json",b);
 const readbackAt=iso(clock());
 if(day(dt(readbackAt))!==date||protectedWindow(clock()))throw Error("consensus_fit_result_protected");
 const q={kind:"restricted_same_score_fit_index_v1",date,n:old.length,digest:d,readbackAt};
 await write(a,fitIndex(date,q.n),enc(q));
 const verified=await fitState(a,date);
 if(verified.at(-1)?.digest!==d)throw Error("consensus_fit_result_readback");
 return {status:"same_score_fit_readback_verified",slices:slices.length,positive:slices.filter(x=>x.weight>0).length,readbackAt,paidRequests:0,rawRowsPublished:0};
}
// Read the latest actually available fit document exactly once per observation
// clock. No older fallback through a newer absent, conflicting or abstaining slice.
// This keeps archive IO bounded independently of the number of offers.
async function fitLookup(a,scoreRevision,at){
 const none=status=>Object.assign(()=>null,{status});
 if(!hash(scoreRevision)||!Number.isFinite(dt(at)))return none("invalid_fit_scope_or_clock");
 const t=dt(at);
 try{for(let i=0;i<7;i++){
  const date=new Date(dt(day(t)+"T12:00:00Z")-i*86400000).toISOString().slice(0,10),states=(await fitState(a,date)).filter(x=>dt(x.readbackAt)<=t);
  if(!states.length)continue;
  const newest=states.at(-1),byKey=new Map();
  const key=x=>JSON.stringify(["scoreRevision","platform","sport","market","tier","side"].map(k=>x[k]));
  for(const x of newest.doc.slices){
   if(x.scoreRevision!==scoreRevision)continue;
   const k=key(x);byKey.set(k,byKey.has(k)?null:x);
  }
  return Object.assign(row=>{
   const x=byKey.get(key({...row,scoreRevision}));if(!x)return null;
   const s=x.validation,tr=x.training,h=x.heldout;
   if(!fitGroup(x,{...row,scoreRevision})||x.researchOnly!==true||x.approved!==false||x.calibrated!==false||x.status!=="positive_heldout_research_fit"||
    x.fitAt!==newest.doc.fitAt||!hash(x.inputDigest)||!(x.weight>0&&x.weight<1)||
    ![s,tr].every(v=>v?.decisions>=300&&v.distinctGames>=30&&v.slates>=10)||
    x.rows!==s.decisions||x.distinctGames!==s.distinctGames||!(h?.candidate?.brier<h?.incumbent?.brier&&h?.candidate?.logLoss<h?.incumbent?.logLoss&&h?.gameClusterCI95?.[1]<0)||
    !(dt(x.lastFinalAt)<=dt(x.lastGradeReadbackAt)&&dt(x.lastGradeReadbackAt)<=dt(x.fitAt)&&dt(x.fitAt)<=dt(newest.readbackAt)&&dt(newest.readbackAt)<=t&&dt(x.lastFinalAt)<t))return null;
   return {...x,digest:newest.digest,fitReadbackAt:newest.readbackAt};
  },{status:"prior_fit_document_verified"});
 }}catch{return none("fit_archive_unverified");}
 return none("no_prior_fit_document");
}
async function fittedFor(a,row,scoreRevision,at){return (await fitLookup(a,scoreRevision,at))(row);}
module.exports={retain,readSlot,discover,publishFit,fittedFor,fitLookup};
