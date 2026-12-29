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
async function retain(a,fresh,{load,clock=Date.now,protectedWindow=()=>true,scoreRevision,scoreModelRevision=F.KEY}={}){
 const out={verified:0,existing:0,rows:0,rejected:0,bySport:{},rowRejected:{},receiptRejected:{}};
 const bump=(m,k,n=1)=>m[k]=(m[k]??0)+n;
 if(fresh?.status!=="fresh_evaluated"||!hash(fresh.manifestDigest)||!hash(scoreRevision)||scoreModelRevision!==F.KEY||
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
    readbackAt:iso(at),modelRevision:doc.revision,scoreRevision,scoreModelRevision};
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
 const out={rows:[],missing:0,verified:0,rejected:0,sources:[]};
 const keys=[...slots].sort((a,b)=>a-b).flatMap(slot=>sports.map(sport=>({slot,sport})));
 // A fixed number of archive reads in flight. Preserve deterministic ordering
 // and refuse an incomplete day as evidence for a new grade revision.
 for(let i=0;i<keys.length;i+=6){
  const results=await Promise.all(keys.slice(i,i+6).map(async scope=>{
   try{return {...scope,result:await readSlot(a,scope.slot,scope.sport)};}catch{return {...scope,error:true};}
  }));
  for(const v of results){
   if(v.error)out.rejected++;
   else if(!v.result)out.missing++;
   else{out.verified++;out.rows.push(...v.result.rows);out.sources.push({slot:v.slot,sport:v.sport});}
  }
 }
 return out;
}
// Separate restricted fit artifact. No approved model or probability is
// created. Consumers must match the exact score-code revision and offered
// side, and may use a fit only after actual immutable readback before the
// original forecast observation clock.
const fitBase=d=>"morning/same-score-consensus-fit-v1/fits/"+d+"/",MAX_REVISIONS=48;
const fitIndex=(date,n)=>fitBase(date)+"index/"+n+".json";
const fitGroup=(x,y)=>["scoreRevision","scoreModelRevision","platform","sport","market","tier","side"].every(k=>x[k]===y[k]);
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
   if(x.scoreRevision!==scoreRevision||x.scoreModelRevision!==F.KEY)continue;
   const k=key(x);byKey.set(k,byKey.has(k)?null:x);
  }
  // A verified newest document can still have no slices for this exact
  // checkout/model revision. Keep that different from an observed but
  // insufficient or non-positive fit, with no older-document fallback.
  if(!byKey.size)return none("fit_exact_score_revision_absent");
  return Object.assign(row=>{
   const x=byKey.get(key({...row,scoreRevision,scoreModelRevision:F.KEY}));if(!x)return null;
   const s=x.validation,tr=x.training,h=x.heldout;
   if(!fitGroup(x,{...row,scoreRevision,scoreModelRevision:F.KEY})||x.researchOnly!==true||x.approved!==false||x.calibrated!==false||x.status!=="positive_heldout_research_fit"||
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

// Each UTC observation day is a bounded 96-slot partition, not a game
// slate. The actual Pacific slate remains determined by the game's start.
// Appends an immutable complete *current* grade view; never mark missing
// observations or finals as zero. Older revisions are retained for clocks.
const gradeBase=date=>"morning/same-score-consensus-fit-v1/grades/"+date+"/";
const UTC_DAY=86400000,GRADE_CAP=48;
// The final slot may finish and retain its fresh receipt up to AGE after
// UTC midnight. Keep the selector and immutable grade admission in sync.
function gradeDayClosed(date,at){
 if(typeof date!=="string"||!/^\d{4}-\d\d-\d\d$/.test(date))return false;
 const start=dt(date+"T00:00:00Z");
 return Number.isFinite(start)&&Number.isFinite(at)&&iso(start).slice(0,10)===date&&start+UTC_DAY+AGE<=at;
}
// Each ordinary execution still selects a single closed UTC observation
// partition. Reserve four nominal hours for late finals in older offers;
// every six nominal hours still includes ages 1, 2 and 3. The older hours
// are outside Pacific protected windows in PST and PDT. Actual missed or
// delayed runs do not prove coverage. This is selection only, not a grade
// key, reader, observation, admission, or source request change.
function gradeTargetDate(t){
 const hour=new Date(t).getUTCHours(),older={4:4,10:7,20:14,22:28};
 const age=older[hour]??(1+hour%3),partition=d=>iso(t-d*UTC_DAY).slice(0,10);
 const date=partition(age);
 // The last observation slot requires its existing midnight receipt grace.
 return gradeDayClosed(date,t)?date:partition(age+3);
}
function daySlots(date){
 if(typeof date!=="string"||!/^\d{4}-\d\d-\d\d$/.test(date)||!Number.isFinite(dt(date+"T00:00:00Z"))||iso(dt(date+"T00:00:00Z")).slice(0,10)!==date)throw Error("consensus_fit_grade_day");
 return Array.from({length:96},(_,i)=>dt(date+"T00:00:00Z")/Q+i);
}
function gradeScope(date,sources){
 const slots=new Set(daySlots(date));
 return Array.isArray(sources)&&sources.length<=288&&new Set(sources.map(x=>JSON.stringify([x.slot,x.sport]))).size===sources.length&&sources.every(x=>slots.has(x.slot)&&sports.includes(x.sport));
}
const gradeKey=(date,n)=>gradeBase(date)+"index/"+n+".json";
const gradeSignature=x=>JSON.stringify(x);
async function gradeState(a,date,at){
 daySlots(date);
 const out=[];let totalBytes=0;
 for(let n=0;n<GRADE_CAP;n++){
  const b=await a.read(gradeKey(date,n),{missingOk:true});if(!b)return out;
  if(!Buffer.isBuffer(b)||b.length>2048)throw Error("consensus_fit_grade_index");
  const q=JSON.parse(b);
  if(q.kind!=="restricted_same_score_grade_index_v1"||q.date!==date||q.n!==n||!hash(q.digest)||!Number.isFinite(dt(q.readbackAt))||
    out.length&&dt(q.readbackAt)<dt(out.at(-1).readbackAt))throw Error("consensus_fit_grade_index");
  if(dt(q.readbackAt)>dt(at))return out;
  const rb=await a.read(gradeBase(date)+"receipts/"+q.digest+".json",{missingOk:true});
  if(!Buffer.isBuffer(rb)||sha(rb)!==q.digest||rb.length>16384)throw Error("consensus_fit_grade_receipt");
  const r=JSON.parse(rb);
  if(r.date!==date||!(dt(r.readbackAt)<=dt(q.readbackAt))||!hash(r.gradeDigest))throw Error("consensus_fit_grade_receipt");
  const gb=await a.read(gradeBase(date)+"data/"+r.gradeDigest+".json",{missingOk:true});
  if(!Buffer.isBuffer(gb)||(totalBytes+=gb.length)>256*1024*1024)throw Error("consensus_fit_grade_byte_budget");
  const rows=F.finalRows(gb,rb,q.digest,at,{availableAt:q.readbackAt}),doc=JSON.parse(gb);
  if(doc.date!==date||!gradeScope(date,doc.sources)||!Array.isArray(doc.rows)||rows.length!==doc.rows.length||
    new Set(doc.rows.map(x=>JSON.stringify([x.packetDigest,x.receiptDigest,x.offerId,x.side]))).size!==rows.length)throw Error("consensus_fit_grade_scope");
  out.push({...q,doc,rows});
 }
 throw Error("consensus_fit_grade_index_full");
}
// Re-read all immutable revisions, use only members of the newest current
// verified view, preserve the earliest exact grade receipt for an unchanged
// member. A newly detected conflict/withdrawn member cannot fall back.
async function readGradeDay(a,date,at){
 const states=await gradeState(a,date,at);
 if(!states.length)return null;
 const newest=states.at(-1),earliest=new Map();
 for(const d of states){
  const current=new Set(d.doc.rows.map(gradeSignature));
  for(const k of earliest.keys())if(!current.has(k))earliest.delete(k);
  for(let i=0;i<d.rows.length;i++){
   const k=gradeSignature(d.doc.rows[i]);if(!earliest.has(k))earliest.set(k,d.rows[i]);
  }
 }
 return {sources:newest.doc.sources,rows:newest.doc.rows.map(x=>earliest.get(gradeSignature(x))),readbackAt:newest.readbackAt,receiptDigest:newest.digest};
}
// Separate missing final evidence from upcoming/recent game clocks. The
// grade partition is the UTC observation day, not the game date; old
// observations can still point at future starts. No grade inference, raw
// offer/player/event identifiers, or arbitrary market labels in output.
function gradeCoverage(observations,g,at){
 const categories=require("../src/morning-prop-market-history.cjs").categories;
 const binding=x=>JSON.stringify([x.packetDigest,x.receiptDigest,x.offerId,x.side]);
 const graded=new Set(g.rows.map(binding)),quarantined=g.quarantinedBindings;
 const counts=()=>({observations:0,graded:0,quarantined:0,missingFutureStart:0,missingRecentStart:0,missingOlderStart:0,missingClockUnverified:0});
 const totals=counts(),byGroup={};let unclassifiedObservations=0;
 const now=dt(at);
 for(const x of observations){
  const start=dt(x.startAt),k=binding(x);
  const reason=graded.has(k)?"graded":quarantined.has(k)?"quarantined":
   !Number.isFinite(start)||!Number.isFinite(now)?"missingClockUnverified":start>now?"missingFutureStart":
   now-start<6*3600000?"missingRecentStart":"missingOlderStart";
  totals.observations++;totals[reason]++;
  if(!sports.includes(x.sport)||!["PrizePicks","Underdog"].includes(x.platform)||!["standard","goblin"].includes(x.tier)||!["Higher","Lower"].includes(x.side)||
     !(categories[x.sport]?.has(x.market)||x.sport==="NHL"&&x.market==="powerPlayAssists")){unclassifiedObservations++;continue;}
  const group=JSON.stringify([x.platform,x.sport,x.tier,x.market,x.side]);
  const c=byGroup[group]??=counts();c.observations++;c[reason]++;
 }
 return {totals,byGroup,unclassifiedObservations};
}
// Diagnose missing older grades from the already hashed compact base-final
// projection. These are candidate-presence counts, not verified participation,
// source acceptance, absence/DNP or a settlement. Supplemental PP receipts
// are deliberately excluded from this base-only diagnostic.
function olderFinalCandidates(observations,g,at,entries){
 const categories=require("../src/morning-prop-market-history.cjs").categories;
 const binding=x=>JSON.stringify([x.packetDigest,x.receiptDigest,x.offerId,x.side]),graded=new Set(g.rows.map(binding)),now=dt(at);
 const older=observations.filter(x=>!graded.has(binding(x))&&!g.quarantinedBindings.has(binding(x))&&Number.isFinite(now)&&Number.isFinite(dt(x.startAt))&&now-dt(x.startAt)>=6*3600000);
 const id=(s,e)=>JSON.stringify([s,String(e)]),wanted=new Map();
 for(const x of older){const k=id(x.sport,x.eventId);if(!wanted.has(k))wanted.set(k,new Map());}
 function add(s,e,start,players){
  const clocks=wanted.get(id(s,e)),time=dt(start);if(!clocks||!Number.isFinite(time))return;
  if(!clocks.has(time))clocks.set(time,new Set());
  const ids=clocks.get(time);
  for(const p of players)if(p?.playerId!=null)ids.add(String(p.playerId));
 }
 // Record event presence even for missing/invalid publication clocks.
 const eventSeen=new Set();
 const seen=(s,e)=>{const k=id(s,e);if(wanted.has(k))eventSeen.add(k);};
 // Count the strongest verified prerequisite reached by each missing NFL
 // observation. A candidate row is not proof of participation or a zero.
 // This diagnostic only consumes the already read projected source entries;
 // the exact final projection reader and admission contract are unchanged.
 const nflReasons=["sourceContractUnverified","finalClockUnverified","teamUnverified","sourceBindingRepresentationMismatch","positiveOpportunityMissing","marketValueUnverified","sourceFactEligibleButMissing"];
 const nflProofCounts=()=>({observations:0,...Object.fromEntries(nflReasons.map(k=>[k,0]))});
 const nflProof={totals:nflProofCounts(),byGroup:{}},nflWanted=new Map(),nflProgress=new Map();
 const nkey=(e,t,p)=>JSON.stringify([String(e),t,String(p)]);
 for(const x of older)if(x.sport==="NFL"&&categories.NFL.has(x.market)){
  const k=nkey(x.eventId,dt(x.startAt),x.playerId);if(!nflWanted.has(k))nflWanted.set(k,[]);nflWanted.get(k).push(x);
 }
 const values=require("../src/morning-prop-market-history.cjs").values;
 function nflStage(entry,d,game,p,x){
  if(d?.kind!=="nflverse_public_native_history_v1"||d.attribution?.url!=="https://github.com/nflverse/nflverse-data"||d.attribution?.licenseUrl!=="https://creativecommons.org/licenses/by/4.0/"||!hash(entry.digest)||!/^[a-f0-9]{40}$/.test(entry.commit??"")||game.completedScoreObserved!==true)return 0;
  if(!(dt(game.startAt)<dt(d.observedAt)&&dt(d.observedAt)<=dt(entry.committedAt)&&dt(entry.committedAt)<=now))return 1;
  if(p.team===p.opponent||typeof p.team!=="string"||typeof p.opponent!=="string"||!p.team||!p.opponent||![[game.home,game.away],[game.away,game.home]].some(([a,b])=>a===p.team&&b===p.opponent))return 2;
  if(p.gameStartAt!==game.startAt||p.gameId!==game.gameId)return 3;
  const kick=x.market.startsWith("fg_")||x.market.startsWith("pat_")||x.market==="kicking_points",stats=p.stats??{};
  if(!(kick?["fg_att","pat_att"]:["attempts","carries","targets","receptions"]).some(k=>Number.isSafeInteger(stats[k])&&stats[k]>0))return 4;
  if(!Number.isSafeInteger(values("NFL",p)[x.market]))return 5;
  return 6;
 }
 for(const entry of entries){const {sport:s,doc:d}=entry;
  if(s==="NBA"){seen(s,d?.gameId);add(s,d?.gameId,d?.startAt,d?.rows??[]);}
  else if(s==="NHL"){for(const game of d?.games??[]){const e=game.event;seen(s,e?.eventId);add(s,e?.eventId,e?.startAt,game.rows??[]);}}
  else if(s==="NFL"){
   const players=new Map();
   for(const p of d?.playerRows??[]){const k=JSON.stringify([String(p.gameId),dt(p.gameStartAt)]);if(!players.has(k))players.set(k,[]);players.get(k).push(p);}
   for(const game of d?.games??[]){
    seen(s,game.gameId);const ps=players.get(JSON.stringify([String(game.gameId),dt(game.startAt)]))??[];add(s,game.gameId,game.startAt,ps);
    for(const p of ps)for(const x of nflWanted.get(nkey(game.gameId,dt(game.startAt),p.playerId))??[]){
     const k=binding(x),stage=nflStage(entry,d,game,p,x);nflProgress.set(k,Math.max(stage,nflProgress.get(k)??0));
    }
   }
  }
 }
 const counts=()=>({missingOlderStart:0,noBaseEventCandidate:0,noExactBaseClockCandidate:0,noExactBasePlayerCandidate:0,basePlayerCandidateWithoutGrade:0});
 const totals=counts(),byGroup={};let unclassifiedObservations=0;
 for(const x of older){
  const k=id(x.sport,x.eventId),players=wanted.get(k)?.get(dt(x.startAt));
  const reason=!eventSeen.has(k)?"noBaseEventCandidate":!players?"noExactBaseClockCandidate":!players.has(String(x.playerId))?"noExactBasePlayerCandidate":"basePlayerCandidateWithoutGrade";
  totals.missingOlderStart++;totals[reason]++;
  if(!sports.includes(x.sport)||!["PrizePicks","Underdog"].includes(x.platform)||!["standard","goblin"].includes(x.tier)||!["Higher","Lower"].includes(x.side)||
     !(categories[x.sport]?.has(x.market)||x.sport==="NHL"&&x.market==="powerPlayAssists")){unclassifiedObservations++;continue;}
  const group=JSON.stringify([x.platform,x.sport,x.tier,x.market,x.side]),c=byGroup[group]??=counts();c.missingOlderStart++;c[reason]++;
  if(x.sport==="NFL"&&reason==="basePlayerCandidateWithoutGrade"&&nflProgress.has(binding(x))){
   const k=nflReasons[nflProgress.get(binding(x))],q=nflProof.byGroup[group]??=nflProofCounts();for(const r of [nflProof.totals,q]){r.observations++;r[k]++;}
  }
 }
 return {totals,byGroup,unclassifiedObservations,nflMarketProof:nflProof};
}
async function gradeDay(a,date,{root,graderRevision,clock=Date.now,protectedWindow=()=>true,
 readCommitted=null,onPhase=()=>{}}={}){
 const started=clock(),out={status:"grade_not_attempted",date,verified:0,missing:0,rejected:0,observationRows:0,gradedRows:0,paidRequests:0,rawRowsPublished:0};
 if(protectedWindow(started)||typeof root!=="string"||! /^[a-f0-9]{40}$/.test(graderRevision??"")||
   !gradeDayClosed(date,started))return {...out,status:"protected_or_invalid_grade_scope"};
 onPhase("grade_discover");
 const slots=daySlots(date),d=await discover(a,slots);
 Object.assign(out,{verified:d.verified,missing:d.missing,rejected:d.rejected,observationRows:d.rows.length});
 if(d.rejected||d.verified+d.missing!==288||protectedWindow(clock()))return {...out,status:"grade_discovery_incomplete"};
 if(d.rows.length>50000)return {...out,status:"grade_observation_budget"};
 const gradedAt=iso(clock());
 onPhase("grade_prior_readback");
 const old=await gradeState(a,date,gradedAt);
 if(!d.rows.length)return {...out,status:old.length?"grade_observations_missing_after_receipt":"no_verified_pregame_receipts"};
 const finals=require("./full-context-consensus-fit-finals.cjs");
 onPhase("grade_official_final_read");
 const f=await (readCommitted?readCommitted(root,d.rows,gradedAt,{clock,deadlineMs:90000,maxBytes:1500000000}):
  finals.readCommittedResumable(a,root,d.rows,gradedAt,{clock,deadlineMs:90000,maxBytes:1500000000,protectedWindow}));
 if(f.complete===false)return {...out,status:"grade_final_projection_pending",finalFiles:f.counts.files,finalBytes:f.counts.bytes,completedChunks:f.completedChunks,reusedChunks:f.reusedChunks,checkpointBytes:f.checkpointBytes};
 if(f.complete===true)Object.assign(out,{completedChunks:f.completedChunks,reusedChunks:f.reusedChunks,checkpointBytes:f.checkpointBytes});
 onPhase("grade_final_reconcile");
 const independent=finals.facts(f.entries,d.rows,gradedAt);
 const g=finals.gradeExact(d.rows,independent,gradedAt);
 Object.assign(out,{gradedRows:g.rows.length,finalFacts:independent.length,finalFiles:f.counts.files,finalBytes:f.counts.bytes,diagnostics:g.diagnostics,gradeCoverage:gradeCoverage(d.rows,g,gradedAt),olderFinalCandidates:olderFinalCandidates(d.rows,g,gradedAt,f.entries)});
 // No conflicting/invalid grade can survive in the newest complete view;
 // no initial empty artifact is needed. If a prior grade is now missing
 // for reasons other than a conflict or invalid binding, hold the attempt.
 if(!g.rows.length&&!old.length)return {...out,status:"no_independent_exact_grades"};
 const doc={kind:"restricted_same_score_independent_grades_v1",date,graderRevision,gradedAt,sources:d.sources,rows:g.rows};
 const identity=x=>JSON.stringify([x.packetDigest,x.receiptDigest,x.offerId,x.side]);
 if(new Set(g.rows.map(identity)).size!==g.rows.length)return {...out,status:"grade_duplicate_binding"};
 const prev=old.at(-1)?.doc;
 const oldKeys=new Set(prev?.rows.map(identity)??[]);
 const newKeys=new Set(doc.rows.map(identity));
 const removed=[...oldKeys].filter(k=>!newKeys.has(k));
 out.priorGradeQuarantined=removed.filter(k=>g.quarantinedBindings.has(k)).length;
 out.priorGradeMissing=removed.length-out.priorGradeQuarantined;
 // A conflict on one exact offer must never authorize deleting a different
 // prior grade whose official evidence was simply absent from this read.
 if(out.priorGradeMissing)return {...out,status:"prior_grade_not_reverified"};
 if(prev&&JSON.stringify([prev.sources,prev.rows])===JSON.stringify([doc.sources,doc.rows]))return {...out,status:"unchanged_independent_grade_readback"};
 if(old.length>=GRADE_CAP-1||protectedWindow(clock()))return {...out,status:"grade_index_budget_or_protected"};
 const gb=enc(doc),gd=sha(gb);
 if(gb.length>64*1024*1024)return {...out,status:"grade_byte_budget"};
 onPhase("grade_write_data");
 await write(a,gradeBase(date)+"data/"+gd+".json",gb);
 const readbackAt=iso(clock()),r={kind:"restricted_same_score_independent_grade_receipt_v1",date,source:"independent_official_final_archive",gradeDigest:gd,graderRevision,gradedAt,readbackAt};
 const rb=enc(r),digest=sha(rb);
 const verified=F.finalRows(gb,rb,digest,readbackAt);
 if(verified.length!==doc.rows.length||protectedWindow(clock()))throw Error("consensus_fit_grade_validation");
 onPhase("grade_write_receipt");
 await write(a,gradeBase(date)+"receipts/"+digest+".json",rb);
 if(protectedWindow(clock()))return {...out,status:"grade_index_protected"};
 const indexedAt=iso(clock());
 onPhase("grade_write_index");
 await write(a,gradeKey(date,old.length),enc({kind:"restricted_same_score_grade_index_v1",date,n:old.length,digest,readbackAt:indexedAt}));
 onPhase("grade_verify");
 const got=await readGradeDay(a,date,iso(clock()));
 if(!got||got.receiptDigest!==digest||got.rows.length!==g.rows.length)throw Error("consensus_fit_grade_readback");
 return {...out,status:"independent_same_score_grade_readback_verified",readbackAt:indexedAt};
}

// Read back the newest complete grade membership for each bounded historical
// UTC partition. Re-open the original packet receipts, pairing only admitted
// objects. No fitting from a partial read or when the runtime/row budget is
// exceeded. This initial bounded reducer is conservative for large archives.
async function fitArchivedDays(a,{clock=Date.now,protectedWindow=()=>true,lookbackDays=45,deadlineMs=90000,maxSources=900,maxRows=100000,onPhase=()=>{}}={}){
 const start=clock(),deadline=start+deadlineMs,at=iso(start);
 const out={status:"fit_not_attempted",verifiedGradeDays:0,missingGradeDays:0,gradeRows:0,pregameRows:0,pairedRows:0,slices:0,positive:0,paidRequests:0,rawRowsPublished:0};
 if(protectedWindow(start)||!Number.isInteger(lookbackDays)||lookbackDays<1||lookbackDays>60||deadlineMs<=0||deadlineMs>120000)return {...out,status:"fit_protected_or_scope"};
 onPhase("fit_grade_readback");
 const grades=[],sources=new Map();
 const dates=Array.from({length:lookbackDays},(_,i)=>iso(start-(i+1)*UTC_DAY).slice(0,10));
 for(let i=0;i<dates.length;i+=6){
  if(clock()>=deadline||protectedWindow(clock()))return {...out,status:"fit_discovery_budget"};
  const states=await Promise.all(dates.slice(i,i+6).map(date=>readGradeDay(a,date,at)));
  for(const d of states){
   if(!d){out.missingGradeDays++;continue;}
   out.verifiedGradeDays++;grades.push(...d.rows);
   for(const x of d.sources)sources.set(JSON.stringify([x.slot,x.sport]),x);
   if(grades.length>maxRows||sources.size>maxSources)return {...out,status:"fit_archive_scope_budget"};
  }
 }
 out.gradeRows=grades.length;
 if(!grades.length)return {...out,status:"no_verified_independent_grade_rows"};
 onPhase("fit_original_readback");
 const sourceList=[...sources.values()],rows=[];
 for(let i=0;i<sourceList.length;i+=6){
  if(clock()>=deadline||protectedWindow(clock()))return {...out,status:"fit_discovery_budget"};
  const got=await Promise.all(sourceList.slice(i,i+6).map(x=>readSlot(a,x.slot,x.sport)));
  if(got.some(x=>!x))return {...out,status:"fit_original_receipt_missing"};
  for(const x of got)rows.push(...x.rows);
  if(rows.length>maxRows)return {...out,status:"fit_archive_scope_budget"};
 }
 out.pregameRows=rows.length;
 if(clock()>=deadline||protectedWindow(clock()))return {...out,status:"fit_discovery_budget"};
 onPhase("fit_pair");
 const p=F.pair(rows,grades,at);
 out.pairedRows=p.pairs.length;out.pairRejected=p.rejected;
 if(!p.pairs.length)return {...out,status:"no_verified_exact_pairs"};
 if(clock()>=deadline||protectedWindow(clock()))return {...out,status:"fit_discovery_budget"};
 onPhase("fit_publish");
 return {...out,...await publishFit(a,p.pairs,{clock,protectedWindow})};
}
module.exports={retain,readSlot,discover,publishFit,fittedFor,fitLookup,gradeDay,readGradeDay,daySlots,fitArchivedDays,gradeDayClosed,gradeTargetDate,gradeCoverage,olderFinalCandidates};
