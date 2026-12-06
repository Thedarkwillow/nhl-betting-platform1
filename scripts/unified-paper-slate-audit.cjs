"use strict";
// Count-only game-slate reconciliation from ORIGINAL immutable paper frames.
// Reads only the approved restricted bucket and the existing official final archives.
// It cannot recover a forecast never frozen, and never changes a first grade.
const fs=require("node:fs");
const {archiveFrom,sha,rosterJoin}=require("./morning-board-identity-join.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {verifyRead,history,directionalDiagnostics,exactOffers}=require("./morning-paper-research.cjs");
const {grade,evaluate}=require("../src/morning-paper-calibration.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const esports=require("./esports-public-paper.cjs");
const bridge=require("./esports-paper-input-bridge.cjs");
const {nativeScheduled}=require("./multisport-board-model-intake.cjs");
const {offers}=require("./morning-underdog-paper-input.cjs");
const {archive:officialArchive}=require("./report-native-workload-matchup.cjs");
const {values:marketValues}=require("../src/morning-prop-market-history.cjs");
const {asOfIdentity}=require("./current-independent-identity.cjs");
const now=()=>new Date().toISOString(),dt=Date.parse;
const sports=["NBA","NHL","NFL"],titles=["CS2","VALORANT","DOTA2","LOL","COD"];
const lanes=["scheduled","deployment","underdog-scheduled","alltier-scheduled","alltier-deployment","alltier-underdog-scheduled"],slots=["06","09"],eslots=["06","09","12","16"];
const platforms=["PrizePicks","Underdog"],root="morning/paper-cal-v1",eroot="morning/esports-paper/v1";
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const read=async(a,k)=>{const b=await a.read(k,{missingOk:true});return b?JSON.parse(b):null;};
function priorDate(date,n){const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()-n);return d.toISOString().slice(0,10);}
function validDay(d){return /^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(dt(d+"T12:00:00Z"))&&priorDate(d,0)===d;}
function slate(t){return dayClock(dt(t)).date;}
const dateMatches=(r,d)=>Number.isFinite(dt(r.startAt))&&slate(r.startAt)===d;
function key(r){return JSON.stringify([r.platform,r.sport,r.eventId,r.playerId,r.market,r.period,r.tier,r.line,r.model]);}
function firstRows(rows,keyOf=key,clockOf=r=>r.asOf,proofOf=r=>JSON.stringify([r.probability,r.sides,r.startAt])){
 const seen=new Map(),bad=new Set();
 for(const r of [...rows].sort((a,b)=>dt(clockOf(a))-dt(clockOf(b)))){
  const k=keyOf(r),old=seen.get(k);
  if(!old){seen.set(k,r);continue;}
  if(dt(clockOf(r))===dt(clockOf(old))&&proofOf(r)!==proofOf(old))bad.add(k);
 }
 return {rows:[...seen].filter(([k])=>!bad.has(k)).map(([,r])=>r),conflictingKeys:bad.size,duplicateRows:rows.length-seen.size};
}
async function readTraditional(a,date,slot,sport,lane){
 const b=[root,date,slot,sport,lane].join("/"),r=await read(a,b+"/receipt.json");
 if(!r)return null;
 if(!digest(r.digest))throw Error("receipt");
 const raw=await a.read(b+"/frames/"+r.digest+".json");
 if(!Buffer.isBuffer(raw)||sha(raw)!==r.digest)throw Error("digest");
 const f=JSON.parse(raw),platform=lane.endsWith("underdog-scheduled")?"Underdog":"PrizePicks";
 if(!verifyRead(f,r)||f.date!==date||f.slot!==slot||f.rows.some(x=>x.sport!==sport||x.platform!==platform||(lane.startsWith("alltier-")?!["goblin","demon","native_variant"].includes(x.tier):x.tier!=="standard")))throw Error("scope");
 return f;
}
async function frames(a,date,lookback,readTrad=readTraditional,readEsports=esports.readFrame){
 const traditional=[],es=[],coverage={traditional:{verified:0,missing:0,invalid:0},esports:{verified:0,missing:0,invalid:0}},targetDay={traditional:{verified:0,missing:0,invalid:0},esports:{verified:0,missing:0,invalid:0}};
 for(let i=0;i<lookback;i++){
  const d=priorDate(date,i);
  const scopes=[...slots.flatMap(slot=>sports.flatMap(sport=>lanes.map(lane=>({kind:"traditional",slot,sport,lane})))),...eslots.map(slot=>({kind:"esports",slot}))];
  const data=await Promise.all(scopes.map(async x=>{
   try{return {...x,value:x.kind==="traditional"?await readTrad(a,d,x.slot,x.sport,x.lane):await readEsports(a,d,x.slot),status:null};}
   catch{return {...x,value:null,status:"invalid"};}
  }));
  for(const x of data){
   const status=x.status??(x.value?"verified":"missing");
   coverage[x.kind][status]++;if(i===0)targetDay[x.kind][status]++;
   if(x.value){if(x.kind==="traditional")traditional.push(x.value);else es.push({date:d,slot:x.slot,...x.value});}
  }
 }
 return {traditional,es,coverage,targetDay};
}
function traditionalSummary(rows,date,finals,at){
 const same=rows.filter(r=>date===null?Number.isFinite(dt(r.startAt))&&slate(r.startAt)<slate(at):dateMatches(r,date)),first=firstRows(same);
 const graded=grade({rows:first.rows},finals,at),scopes=[];
 for(const sport of sports)for(const platform of platforms){
  const g=graded.filter(x=>x.sport===sport&&x.platform===platform);
  const outcomes=Object.fromEntries(["higher","lower","tie","void","pending"].map(k=>[k,g.filter(r=>r.outcome===k).length]));
  scopes.push({sport,platform,registered:g.length||null,distinctGames:g.length?new Set(g.map(r=>r.eventId)).size:null,
   outcomes:g.length?outcomes:null,byTier:g.length?directionalDiagnostics(g):null,status:g.length?"original_frame_stat_recheck":"no_verified_frame_rows"});
 }
 const cohorts=new Map();
 for(const r of graded){const k=JSON.stringify([r.sport,r.platform,r.market,r.period,r.tier,r.model]);const a=cohorts.get(k)??[];a.push(r);cohorts.set(k,a);}
 const matchup=[...cohorts].map(([k,g])=>{const x=evaluate(g,null);return {cohort:JSON.parse(k),rows:g.length,
  position:x.positionShadow,shotZone:x.shotZoneShadow,teamMatchup:x.teamMatchupShadow,weather:x.weatherShadow,
  rushEfficiency:x.rushEfficiencyShadow,components:x.componentComparisons,approved:false};});
 return {scopes,matchup,duplicateRows:first.duplicateRows,conflictingKeys:first.conflictingKeys,registered:graded.length,
  firstFramePolicy:"earliest exact threshold and model; conflicting equal-clock records quarantined; no original directional ledger claim"};
}
async function esportsSummary(a,frames,date,at){
 let maps=[],mapStatus="missing_authorized_manifest";
 try{
  // Existing packet receipts only; this audit is not allowed to manufacture a readback.
  const readonly={read:(...args)=>a.read(...args),putIfAbsent:async()=>{throw Error("audit_read_only");}};
  const x=await esports.inputs(readonly,"maps",()=>at);
  maps=esports.mapRows(x.packets);mapStatus=x.status;
 }catch{mapStatus="unverified_or_unreceipted_map_input";}
 const all=[];
 for(const f of frames){
  const subset=f.frame.rows.filter(r=>Number.isFinite(dt(r.offer.seriesStartAt))&&slate(r.offer.seriesStartAt)===date);
  const rows=esports.gradeFrame({...f.frame,rows:subset},f.receipt,maps,at);
  for(let i=0;i<rows.length;i++)all.push({...rows[i],tier:subset[i].offer.tier,asOf:f.frame.generatedAt});
 }
 const first=firstRows(all,r=>r.key,r=>r.asOf,r=>JSON.stringify([r.outcome,r.title,r.platform,r.tier]));
 return {mapStatus,verifiedMapRows:maps.length,registered:first.rows.length,duplicateRows:first.duplicateRows,conflictingKeys:first.conflictingKeys,
  scopes:esports.summarize(first.rows).map(x=>({...x,status:x.registered?x.status:"no_verified_frame_rows",registered:x.registered||null,
   ...(!x.registered?{correct:null,incorrect:null,push:null,pending:null,invalid_chronology:null}:{} )}))};
}
// Postgame identity and statistical outcome audit only. The official final
// cannot repair the pregame evidence clock or establish platform settlement.
const exactName=x=>typeof x==="string"?x.normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,""):"";
const nbaTeam=x=>({NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",UTAH:"UTA",BRK:"BKN"}[x]??x);
function nbaFinalAudit(source,docs,date,at){
 const facts=new Map();
 for(const d of docs){
  if(d.kind!=="nba_official_web_final_history_v1"||d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true||
   !digest(d.sourceResponseSha256)||!String(d.sourceUrl).startsWith("https://www.nba.com/")||
   !String(d.gameId).padStart(10,"0").startsWith("002")||!dateMatches(d,date)||
   !(dt(d.startAt)<dt(d.capturedAt)&&dt(d.capturedAt)<=dt(at)))continue;
  for(const p of d.rows??[]){
   if(p.gameId!==d.gameId||p.appeared!==true||p.identityVerified!==true||p.officialGameFinalVerified!==true||
    !Number.isSafeInteger(p.playerId)||!exactName(p.player)||!p.team||!p.opponent||p.team===p.opponent)continue;
   const k=JSON.stringify([dt(d.startAt),nbaTeam(p.team),nbaTeam(p.opponent),exactName(p.player)]),a=facts.get(k)??[];
   a.push({eventId:String(d.gameId),playerId:String(p.playerId),stats:marketValues("NBA",p),capturedAt:d.capturedAt});
   facts.set(k,a);
  }
 }
 const counts={sourceRows:source.length,offSlate:0,matched:0,unmatched:0,ambiguous:0,statUnresolved:0,higher:0,lower:0,tie:0};
 for(const o of source){
  const e=o.identity;
  if(!e||!dateMatches(e,date)){counts.offSlate++;continue;}
  const k=JSON.stringify([dt(e.startAt),nbaTeam(e.team),nbaTeam(e.opponent),exactName(e.player)]);
  const a=(facts.get(k)??[]).filter(x=>dt(e.observedAt)<dt(e.startAt)&&dt(e.startAt)<dt(x.capturedAt));
  if(!a.length){counts.unmatched++;continue;}
  if(new Set(a.map(x=>JSON.stringify([x.eventId,x.playerId]))).size!==1){counts.ambiguous++;continue;}
  const values=new Set(a.map(x=>Number.isSafeInteger(x.stats[o.market])?x.stats[o.market]:null).filter(x=>x!==null));
  if(values.size>1){counts.ambiguous++;continue;}
  counts.matched++;
  if(!values.size||!Number.isFinite(o.line)){counts.statUnresolved++;continue;}
  const value=[...values][0];counts[value>o.line?"higher":value<o.line?"lower":"tie"]++;
 }
 return {...counts,officialStatResolved:counts.higher+counts.lower+counts.tie,postgameIdentityOnly:true,prospectiveFreeze:false,platformSettlementVerified:false};
}
async function identityAudit(a,date,at,{readNative=nativeScheduled,identities=asOfIdentity,bindings=bridge.reviewedBindings,bind=bridge.bindNative,loadNbaFinals=()=>officialArchive(ROOT,"NBA")}={}){
 const out=[];let finalDocs;
 for(const slot of slots)for(const sport of ["NBA",...titles]){
  try{
   const x=await readNative(a,date,slot,sport,at);
   if(!x){out.push({slot,sport,status:"no_verified_native_receipt"});continue;}
   const obs=x.r.observedAt;
   if(sport==="NBA"){
    const ctx=await identities(a,obs),source=offers(x.d,obs,sport,{allTiers:true});
    const eligible=source.filter(z=>z.identity);
    const joined=exactOffers(eligible,sport,ctx.events,obs,"Underdog");
    out.push({slot,sport,status:"verified_source_identity_audit",originalRows:x.r.count,eligibleRows:eligible.length,
     exactMatches:joined.length,unmatchedEligible:eligible.length-joined.length,identityReasons:rosterJoin(sport,eligible,ctx.events,obs).counts,
     retrospectiveFinalIdentity:(()=>{try{finalDocs??=loadNbaFinals();return nbaFinalAudit(eligible,finalDocs,date,at);}catch{return {status:"official_final_archive_unavailable",prospectiveFreeze:false};}})()});
   }else{
    const b=await bindings(a,()=>obs),v=bind(x.d,x.r.sha256,b.rows,obs);
    out.push({slot,sport,status:"verified_source_binding_audit",originalRows:x.r.count,matched:v.rows.length,bindingStatus:b.status,excluded:v.excluded});
   }
  }catch{out.push({slot,sport,status:"source_or_identity_evidence_unverified"});}
 }
 return out;
}
async function run(a,{at=now(),date=priorDate(slate(at),1),lookback=14,loadHistory=history,loadFrames=frames,loadEsports=esportsSummary,loadIdentity=identityAudit}={}){
 if(!validDay(date)||date>=slate(at)||!Number.isSafeInteger(lookback)||lookback<1||lookback>14)throw Error("closed_slate_required");
 const found=await loadFrames(a,date,lookback),finals=loadHistory(ROOT,at);
 const originalRows=found.traditional.flatMap(f=>f.rows);
 const traditional=traditionalSummary(originalRows,date,finals,at);
 const priorClosedFrames=traditionalSummary(originalRows,null,finals,at);
 const es=await loadEsports(a,found.es,date,at),identity=await loadIdentity(a,date,at);
 return {kind:"public_unified_paper_slate_audit_v1",date,generatedAt:at,lookbackCaptureDays:lookback,
  coverage:found.coverage,targetCaptureDayCoverage:found.targetDay,traditional,
  priorClosedFrames:{...priorClosedFrames,dateBasis:"closed game dates represented within scanned capture window; not an exhaustive historical ledger"},esports:es,identity,
  limitations:["restricted paper-frame lanes only; legacy private original directional ledger not accessed",
   "current official-stat recheck, not a replacement for immutable first-grade records",
   "NBA Odds API secondary thresholds are not native original offers",
   "missing receipts are unknown, not losses or certified empty boards"],
  status:"paper_slate_readback_evaluated",providerRequests:0,paidRequests:0,rawRowsPublished:0,modelPromoted:false,platformSettlementVerified:false};
}
if(require.main===module)(async()=>{
 const a=archiveFrom(process.env),target=process.argv[2],date=process.argv[3]||undefined;
 const report=await run(a,{date});
 fs.writeFileSync(target,JSON.stringify(report)+"\n",{flag:"wx",mode:0o600});
 console.log(JSON.stringify(report));
})().catch(()=>{console.error("Unified slate audit stopped safely");process.exitCode=1;});
module.exports={priorDate,validDay,firstRows,readTraditional,frames,traditionalSummary,esportsSummary,identityAudit,nbaFinalAudit,run};
