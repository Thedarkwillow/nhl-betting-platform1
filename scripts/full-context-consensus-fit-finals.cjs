"use strict";
// Independent archived facts only; separate research grading of the exact
// new same-score observation. No source requests or existing grade mutation.
// Existing public history directories are legacy-named; the checks below
// verify the actual independent publisher, kind, content digest and clocks.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const sha=b=>createHash("sha256").update(b).digest("hex"),hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const dt=Date.parse,key=x=>JSON.stringify(x),ident=x=>typeof x==="string"&&x.length>0;
const DIR={NBA:"research/pickfinder-public-validation-v1/nba-final-history",NHL:"research/pickfinder-public-identity-v1/nhl-final-stat-facts",
 NFL:"research/pickfinder-public-nfl-v1/season",PPP:"research/independent-traditional-history/day-receipts/nhl-power-play"};
const stat=x=>key([x.sport,x.market,x.playerId,x.eventId]);
// Preserve only fields actually consumed by facts; raw bytes are fully hashed first.
const fields=(obj,names)=>Object.fromEntries(names.filter(k=>Object.hasOwn(obj??{},k)).map(k=>[k,obj[k]]));
const team=(s,t)=>s==="NFL"?({JAC:"JAX",LA:"LAR",WSH:"WAS",AZ:"ARI"}[t]??t):t;
function valuesFor(s,doc,p,values){return values(s,p);}
// A source-bound fact has actual independent observation clock as well as
// the verifiable public Git commit clock; no final without real participation.
function facts(entries,targets,fitAt,{values=require("../src/morning-prop-market-history.cjs").values}={}){
 const desired=new Set(targets.map(stat)),wantedEvents=new Set(targets.map(x=>key([x.sport,x.eventId]))),out=[],pp=[];
 const time=dt(fitAt);
 const add=(s,m,p,e,startAt,observedAt,v,tm,opp,entry,extra={})=>{
  const x={sport:s,market:m,playerId:String(p),eventId:String(e),startAt,availableAt:observedAt,value:v,team:team(s,tm),opponent:team(s,opp),
   officialFinal:true,finalDigest:entry.digest,finalReadbackAt:entry.committedAt,...extra};
  if(desired.has(stat(x))&&Number.isSafeInteger(v)&&ident(tm)&&ident(opp)&&tm!==opp&&
   dt(startAt)<dt(observedAt)&&dt(observedAt)<=dt(entry.committedAt)&&dt(entry.committedAt)<=time)out.push(x);
 };
 for(const entry of entries){
  const d=entry.doc,s=entry.sport;
  if(!hash(entry.digest)||!/^[a-f0-9]{40}$/.test(entry.commit??"")||!(dt(entry.committedAt)<=time))continue;
  if(s==="NBA"&&d?.kind==="nba_official_web_final_history_v1"&&d.source==="nba.com official game box score"&&
    d.officialFinalClockVerified===true&&String(d.gameId).padStart(10,"0").startsWith("002")&&hash(d.sourceResponseSha256)&&wantedEvents.has(key([s,String(d.gameId)]))){
   for(const p of d.rows??[])if(p.gameId===d.gameId&&p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true)
    for(const [m,v] of Object.entries(valuesFor(s,d,p,values)))add(s,m,p.playerId,d.gameId,d.startAt,d.capturedAt,v,p.team,p.opponent,entry);
  }else if(s==="NFL"&&d?.kind==="nflverse_public_native_history_v1"&&
   d.attribution?.url==="https://github.com/nflverse/nflverse-data"&&d.attribution?.licenseUrl==="https://creativecommons.org/licenses/by/4.0/"){
   const games=new Map((d.games??[]).filter(g=>g.completedScoreObserved===true&&wantedEvents.has(key([s,String(g.gameId)]))).map(g=>[g.gameId,g]));
   for(const p of d.playerRows??[]){
    const g=games.get(p.gameId);if(!g||p.gameStartAt!==g.startAt||p.team===p.opponent||
     ![[g.home,g.away],[g.away,g.home]].some(([a,b])=>a===p.team&&b===p.opponent))continue;
    for(const [m,v] of Object.entries(valuesFor(s,d,p,values)))add(s,m,p.playerId,g.gameId,g.startAt,d.observedAt,v,p.team,p.opponent,entry);
   }
  }else if(s==="NHL"&&d?.kind==="nhl_official_recent_final_stats_v1"&&dt(d.observedAt)<=dt(entry.committedAt)){
   for(const g of d.games??[]){
    const e=g.event;
    if(e?.namespace!=="nhl:official"||e.completed!==true||e.status!=="post"||!/^\d{4}02\d{4}$/.test(String(e.eventId))||
      !wantedEvents.has(key([s,String(e.eventId)]))||!hash(g.sourceDigest)||!(dt(g.observedAt)<=dt(d.observedAt))||
      !Array.isArray(e.teams)||e.teams.length!==2||e.teams[0].abbr===e.teams[1].abbr)continue;
    pp.push({g,entry});
    for(const p of g.rows??[])if(p.appeared===true&&e.teams.some(t=>t.abbr===p.team)){
     const opp=e.teams.find(t=>t.abbr!==p.team)?.abbr;
     for(const [m,v] of Object.entries(valuesFor(s,d,p,values)))add(s,m,p.playerId,e.eventId,e.startAt,g.observedAt,v,p.team,opp,entry);
     // The shared historical skater mapper intentionally omits goalie saves.
     // Admit only explicit official goalie rows with measured positive TOI.
     const t=/^(\d{1,2}):([0-5]\d)$/.exec(p.toi??"");
     if(p.listedGamePosition==="G"&&t&&+t[1]*60+ +t[2]>0&&Number.isSafeInteger(p.stats?.saves)&&p.stats.saves>=0)
      add(s,"saves",p.playerId,e.eventId,e.startAt,g.observedAt,p.stats.saves,p.team,opp,entry);
    }
   }
  }
 }
 // Explicit PPP reconciliation only; full-game assists from reconciled
 // skaters remain their own market. Never substitute regular points/assists
 // for PP values or assign a zero to a missing skater/stat.
 const ppBy=new Map();
 for(const e of entries)if(e.sport==="PPP"&&e.doc?.kind==="nhl_reconciled_power_play_v1"&&hash(e.digest)&&
   /^[a-f0-9]{40}$/.test(e.commit??"")&&hash(e.doc.boxDigest)&&hash(e.doc.landingDigest)&&hash(e.doc.verifiedBoxDigest)&&
   e.doc.source==="https://api-web.nhle.com/v1/gamecenter/"+e.doc.eventId+"/landing"&&
   dt(e.doc.startAt)<dt(e.doc.observedAt)&&dt(e.doc.observedAt)<=dt(e.committedAt)&&dt(e.committedAt)<=time&&e.doc.values&&Array.isArray(e.doc.skaters))
  (ppBy.get(key([e.doc.eventId,e.doc.startAt,e.doc.boxDigest]))??ppBy.set(key([e.doc.eventId,e.doc.startAt,e.doc.boxDigest]),[]).get(key([e.doc.eventId,e.doc.startAt,e.doc.boxDigest]))).push(e);
 for(const {g,entry} of pp){
  const e=g.event,receipts=ppBy.get(key([e.eventId,e.startAt,g.sourceDigest]))??[];
  for(const r of receipts){
   const d=r.doc;
   if(dt(d.observedAt)<dt(g.observedAt)||dt(entry.committedAt)>time)continue;
   const knownAt=new Date(Math.max(dt(r.committedAt),dt(entry.committedAt))).toISOString();
   const bound={...r,committedAt:knownAt};
   for(const p of d.skaters){
    const t=/^(\d{1,2}):([0-5]\d)$/.exec(p.toi??"");
    if(!t||+t[1]*60+ +t[2]<=0||!e.teams.some(x=>x.abbr===p.team))continue;
    const opp=e.teams.find(x=>x.abbr!==p.team)?.abbr,v=d.values[p.playerId];
    if(Number.isSafeInteger(v)&&v>=0)add("NHL","powerPlayPoints",p.playerId,e.eventId,e.startAt,d.observedAt,v,p.team,opp,bound,{boxDigest:entry.digest});
    if(Number.isSafeInteger(p.assists)&&p.assists>=0&&!g.rows.some(x=>x.playerId===p.playerId))add("NHL","assists",p.playerId,e.eventId,e.startAt,d.observedAt,p.assists,p.team,opp,bound,{boxDigest:entry.digest});
   }
  }
 }
 return out;
}
// Fixed counts-only breakdown. Preserve the established fail-closed error
// code and do not publish path, file digest, target, response or raw error.
class FinalReadBudget extends Error{
 constructor(kind,sport,counts,nextBytes=null){
  super("consensus_fit_final_budget");
  this.finalBudget=Object.freeze({kind,sport,files:counts.files,bytes:counts.bytes,nextBytes});
 }
}
// Reads only committed digest-addressed files in the existing official source
// directories. Bound time/bytes; incomplete discovery must not yield a fit.
function readCommitted(root,targets,fitAt,{clock=Date.now,deadlineMs=120000,maxBytes=1500000000,
 clocks=require("../src/committed-receipt-clock.cjs").clocks}={}){
 const deadline=clock()+deadlineMs,need=new Set(targets.map(x=>x.sport)),counts={files:0,bytes:0},result=[];
 if(targets.some(x=>x.sport==="NHL"&&["powerPlayPoints","assists"].includes(x.market)))need.add("PPP");
 for(const sport of need){
  if(!Object.hasOwn(DIR,sport))throw Error("consensus_fit_final_scope");
  const dir=DIR[sport],map=clocks(root,dir),actualSport=sport==="PPP"?"NHL":sport;
  const checkTime=()=>{if(clock()>=deadline)throw new FinalReadBudget("elapsed_time",sport,counts);};
  checkTime();
  const ids=new Set(targets.filter(x=>x.sport===actualSport).map(x=>x.eventId));
  const players=new Set(targets.filter(x=>x.sport===actualSport).map(x=>key([x.eventId,x.playerId])));
  for(const [file,v] of map){
   checkTime();
   if(!v||!(dt(v.first)<=dt(fitAt)))continue;
   const digest=file.split("/").at(-1).replace(/\.json$/,""),f=path.join(root,file),size=fs.statSync(f).size;
   if(!hash(digest))throw Error("consensus_fit_final_digest");
   if(size>64*1024*1024)throw new FinalReadBudget("file_bytes",sport,counts,size);
   if(counts.bytes+size>maxBytes)throw new FinalReadBudget("cumulative_bytes",sport,counts,size);
   const raw=fs.readFileSync(f);
   // Stat is a preflight. Enforce the same caps on the actual bytes read.
   if(raw.length>64*1024*1024)throw new FinalReadBudget("file_bytes",sport,counts,raw.length);
   if(counts.bytes+raw.length>maxBytes)throw new FinalReadBudget("cumulative_bytes",sport,counts,raw.length);
   counts.bytes+=raw.length;counts.files++;
   if(sha(raw)!==digest)throw Error("consensus_fit_final_digest");
   const doc=JSON.parse(raw);
   // Project strictly AFTER hashing the original committed document.
   // Keep only target game/player facts; do not retain repeated multi-year
   // NFL season files or large full-sport arrays across the fit.
   const wanted=(e,p)=>players.has(key([String(e),String(p)]));
   let projected=null;
   if(sport==="NBA"&&ids.has(String(doc.gameId)))projected={...fields(doc,["kind","source","gameId","officialFinalClockVerified","sourceResponseSha256","startAt","capturedAt"]),rows:(doc.rows??[]).filter(p=>wanted(doc.gameId,p.playerId)).map(p=>fields(p,["gameId","playerId","appeared","identityVerified","officialGameFinalVerified","team","opponent","points","rebounds","assists","threePointersMade","blocks","steals","turnovers"]))};
   else if(sport==="PPP"&&ids.has(String(doc.eventId)))projected={...fields(doc,["kind","source","eventId","boxDigest","landingDigest","verifiedBoxDigest","startAt","observedAt"]),skaters:(doc.skaters??[]).filter(p=>wanted(doc.eventId,p.playerId)).map(p=>fields(p,["playerId","toi","team","assists"])),
     values:doc.values?Object.fromEntries(Object.entries(doc.values).filter(([p])=>wanted(doc.eventId,p))):null};
   else if(sport==="NHL"){
    const games=(doc.games??[]).filter(g=>ids.has(String(g.event?.eventId))).map(g=>({...fields(g,["sourceDigest","observedAt"]),event:fields(g.event,["namespace","completed","status","eventId","startAt","teams"]),rows:(g.rows??[]).filter(p=>wanted(g.event.eventId,p.playerId)).map(p=>fields(p,["playerId","appeared","team","stats","toi","listedGamePosition"]))}));
    if(games.length)projected={...fields(doc,["kind","observedAt"]),games};
   }else if(sport==="NFL"){
    const games=(doc.games??[]).filter(g=>ids.has(String(g.gameId)));
    if(games.length)projected={...fields(doc,["kind","attribution","observedAt"]),games:games.map(g=>fields(g,["gameId","completedScoreObserved","startAt","home","away"])),playerRows:(doc.playerRows??[]).filter(p=>wanted(p.gameId,p.playerId)).map(p=>fields(p,["gameId","playerId","gameStartAt","team","opponent","stats"]))};
   }
   if(projected)result.push({sport,digest,commit:v.commit,committedAt:v.first,doc:projected});
   checkTime();
  }
 }
 return {entries:result,counts};
}
class FinalProjectionError extends Error{
 constructor(kind,counts){
  super("consensus_fit_final_projection");
  this.finalProjection=Object.freeze({kind,...counts});
 }
}
// Resume across ordinary executions without treating a partial scan as a
// complete final view. Chunks are keyed by exact committed membership,
// target projection and reader bytes; new/conflicting or removed source
// files change the manifest, not an old immutable checkpoint.
async function readCommittedResumable(a,root,targets,fitAt,{clock=Date.now,deadlineMs=90000,maxBytes=1500000000,
 chunkBytes=256*1024*1024,maxCheckpointBytes=64*1024*1024,protectedWindow=()=>true,
 clocks=require("../src/committed-receipt-clock.cjs").clocks}={}){
 const deadline=clock()+deadlineMs,counts={files:0,bytes:0},entries=[],manifest=[],order=new Map();
 const need=new Set(targets.map(x=>x.sport));
 if(targets.some(x=>x.sport==="NHL"&&["powerPlayPoints","assists"].includes(x.market)))need.add("PPP");
 const finish=()=>clock()>=deadline||protectedWindow(clock());
 const fail=kind=>{throw new FinalProjectionError(kind,{members:manifest.length,chunks:chunkCount,completedChunks,reusedChunks,checkpointBytes,files:counts.files,bytes:counts.bytes});};
 const code=sha(fs.readFileSync(__filename)),targetHash=sha(Buffer.from(key([...new Set(targets.map(x=>key([x.sport,x.market,x.eventId,x.playerId])))].sort())));
 let completedChunks=0,reusedChunks=0,checkpointBytes=0,chunkCount=0;
 const pending=()=>({complete:false,entries:[],counts,completedChunks,reusedChunks,checkpointBytes});
 if(!Number.isSafeInteger(chunkBytes)||chunkBytes<1||chunkBytes>maxBytes||!Number.isSafeInteger(maxCheckpointBytes)||maxCheckpointBytes<1)fail("scope");
 for(const sport of need){
  if(!Object.hasOwn(DIR,sport))throw Error("consensus_fit_final_scope");
  for(const [file,v] of clocks(root,DIR[sport])){
   if(finish())return pending();
   if(!v||!(dt(v.first)<=dt(fitAt)))continue;
   const digest=file.split("/").at(-1).replace(/\.json$/,""),size=fs.statSync(path.join(root,file)).size;
   if(!hash(digest)||! /^[a-f0-9]{40}$/.test(v.commit??""))throw Error("consensus_fit_final_digest");
   if(size>64*1024*1024)throw new FinalReadBudget("file_bytes",sport,counts,size);
   if(size>chunkBytes)throw new FinalReadBudget("cumulative_bytes",sport,counts,size);
   const member={sport,file,digest,commit:v.commit,first:v.first,size};
   order.set(key([sport,digest,v.commit,v.first]),manifest.length);manifest.push(member);
  }
 }
 const sorted=manifest.slice().sort((x,y)=>dt(x.first)-dt(y.first)||x.sport.localeCompare(y.sport)||x.file.localeCompare(y.file));
 const chunks=[];let group=[],size=0;
 for(const m of sorted){
  if(group.length&&size+m.size>chunkBytes){chunks.push({members:group,size});group=[];size=0;}
  group.push(m);size+=m.size;
 }
 if(group.length)chunks.push({members:group,size});
 chunkCount=chunks.length;if(chunkCount>128)fail("chunk_count");
 const enc=x=>Buffer.from(JSON.stringify(x)+"\n");
 const put=async(k,b)=>{
  if(finish())return false;
  await a.putIfAbsent(k,b);const got=await a.read(k,{missingOk:true});
  if(!Buffer.isBuffer(got)||!b.equals(got))fail("immutable_readback");
  return !finish();
 };
 for(const chunk of chunks){
  if(finish())return pending();
  const manifestDigest=sha(enc(chunk.members)),base="morning/same-score-consensus-fit-v1/final-projection/"+code+"/"+targetHash+"/"+manifestDigest+"/";
  const idx=await a.read(base+"index.json",{missingOk:true});
  if(finish())return pending();
  let doc;
  if(idx){
   if(!Buffer.isBuffer(idx)||idx.length>2048)fail("index_bytes");
   const r=JSON.parse(idx);
   if(!r||r.kind!=="restricted_same_score_final_projection_index_v1"||r.manifestDigest!==manifestDigest||r.targetHash!==targetHash||r.code!==code||!hash(r.digest))fail("index_contract");
   const raw=await a.read(base+r.digest+".json",{missingOk:true});
   if(!Buffer.isBuffer(raw))fail("checkpoint_digest");
   if(raw.length>maxCheckpointBytes){checkpointBytes+=raw.length;fail("checkpoint_bytes");}
   if(sha(raw)!==r.digest)fail("checkpoint_digest");
   checkpointBytes+=raw.length;if(checkpointBytes>maxCheckpointBytes)fail("checkpoint_bytes");
   doc=JSON.parse(raw);reusedChunks++;
  }else{
   if(counts.bytes+chunk.size>maxBytes||finish())return pending();
   const maps=new Map();
   for(const m of chunk.members){if(!maps.has(DIR[m.sport]))maps.set(DIR[m.sport],new Map());maps.get(DIR[m.sport]).set(m.file,{first:m.first,commit:m.commit});}
   let f;
   const canonical=targets.slice().sort((x,y)=>key([x.sport,x.market,x.eventId,x.playerId]).localeCompare(key([y.sport,y.market,y.eventId,y.playerId])));
   try{f=readCommitted(root,canonical,fitAt,{clock,deadlineMs:deadline-clock(),maxBytes:maxBytes-counts.bytes,clocks:(_r,d)=>maps.get(d)??new Map()});}
   catch(e){if(e instanceof FinalReadBudget&&e.finalBudget.kind==="elapsed_time")return pending();throw e;}
   if(f.counts.files!==chunk.members.length||f.counts.bytes!==chunk.size)fail("member_count");
   counts.files+=f.counts.files;counts.bytes+=f.counts.bytes;
   doc={kind:"restricted_same_score_final_projection_v1",code,targetHash,manifestDigest,files:f.counts.files,bytes:f.counts.bytes,entries:f.entries};
   const raw=enc(doc),digest=sha(raw);
   checkpointBytes+=raw.length;if(checkpointBytes>maxCheckpointBytes)fail("checkpoint_bytes");
   if(!await put(base+digest+".json",raw))return pending();
   if(!await put(base+"index.json",enc({kind:"restricted_same_score_final_projection_index_v1",code,targetHash,manifestDigest,digest})))return pending();
  }
  if(!doc||doc.kind!=="restricted_same_score_final_projection_v1"||doc.code!==code||doc.targetHash!==targetHash||doc.manifestDigest!==manifestDigest||
     doc.files!==chunk.members.length||doc.bytes!==chunk.size||!Array.isArray(doc.entries))fail("checkpoint_contract");
  const eligible=new Set(chunk.members.map(m=>key([m.sport,m.digest,m.commit,m.first]))),seen=new Set();
  for(const e of doc.entries){
   const k=key([e?.sport,e?.digest,e?.commit,e?.committedAt]);
   if(!eligible.has(k)||seen.has(k)||!e.doc||typeof e.doc!=="object")fail("entry_membership");
   seen.add(k);entries.push(e);
  }
  completedChunks++;
 }
 if(finish())return pending();
 // Restore original full-reader order, including same-clock tie ordering.
 entries.sort((x,y)=>order.get(key([x.sport,x.digest,x.commit,x.committedAt]))-order.get(key([y.sport,y.digest,y.commit,y.committedAt])));
 return {complete:true,entries,counts,completedChunks,reusedChunks,checkpointBytes};
}
function gradeExact(observations,finals,now,{grader=require("../src/morning-paper-calibration.cjs").grade}={}){
 const m=new Map(),conflicts=new Set();
 for(const f of finals){
  const k=stat(f),old=m.get(k);
  if(old&&(old.value!==f.value||dt(old.startAt)!==dt(f.startAt)||old.team!==f.team||old.opponent!==f.opponent)){conflicts.add(k);continue;}
  if(!old||dt(f.finalReadbackAt)<dt(old.finalReadbackAt))m.set(k,f);
 }
 const rows=[],diagnostics={missing:0,conflict:0,invalid:0},quarantinedBindings=new Set();
 const quarantine=(x,reason)=>{diagnostics[reason]++;quarantinedBindings.add(key([x.packetDigest,x.receiptDigest,x.offerId,x.side]));};
 for(const x of observations){
  const k=stat(x);if(conflicts.has(k)){quarantine(x,"conflict");continue;}
  const f=m.get(k);
  if(!f){diagnostics.missing++;continue;}
  if(team(x.sport,x.team)!==f.team||team(x.sport,x.opponent)!==f.opponent||dt(x.startAt)!==dt(f.startAt)||
   !(dt(x.readbackAt)<dt(f.startAt)-900000&&dt(f.availableAt)<=dt(f.finalReadbackAt)&&dt(f.finalReadbackAt)<=dt(now))){
   quarantine(x,"invalid");continue;
  }
  const g=grader({rows:[{...x,asOf:x.observedAt}]},[f],now)[0];
  if(!g||!["higher","lower","push","tie"].includes(g.outcome)||g.actual!==f.value||g.officialFinalAt!==f.availableAt){quarantine(x,"invalid");continue;}
  rows.push({...x,officialFinal:true,actual:g.actual,outcome:g.outcome==="push"?"tie":g.outcome,
   officialFinalAt:f.availableAt,finalReadbackAt:f.finalReadbackAt,finalDigest:f.finalDigest,...(f.boxDigest?{boxDigest:f.boxDigest}:{})});
 }
 return {rows,diagnostics,quarantinedBindings};
}

function protectedWindow(t){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(t)).map(v=>[v.type,v.value]));
 const m=Number(p.hour)*60+Number(p.minute);
 return m>=350&&m<=460||m>=530&&m<=640;
}
// Bounded rotating closed UTC day; each scheduled execution reuses the
// existing archive, and the next three ordinary hours cover three prior
// days when the scheduler runs on time. A delayed or missing run does not
// prove coverage. The partitions do not alter actual Pacific game dates.
function targetDate(t){
 const n=1+new Date(t).getUTCHours()%3,partition=d=>new Date(t-d*86400000).toISOString().slice(0,10);
 const {gradeDayClosed}=require("./full-context-consensus-fit-archive.cjs");
 const date=partition(n);
 // At 00:00–00:29 UTC the newest day is still inside its receipt grace.
 // Use the preceding rotation (four days back) rather than repeat the
 // two partitions scheduled in the next two hours. No extra scans.
 return gradeDayClosed(date,t)?date:partition(n+3);
}
// Only fixed codes and stage labels are emitted. Provider/OS/JSON messages,
// paths, IDs, URLs and stack traces can contain restricted material.
const ERROR_CODES=new Set(["consensus_fit_bound_receipt","consensus_fit_discovery_scope","consensus_fit_final_budget","consensus_fit_final_digest","consensus_fit_final_projection","consensus_fit_final_scope","consensus_fit_grade_byte_budget","consensus_fit_grade_checkout","consensus_fit_grade_day","consensus_fit_grade_index","consensus_fit_grade_index_full","consensus_fit_grade_readback","consensus_fit_grade_receipt","consensus_fit_grade_scope","consensus_fit_grade_validation","consensus_fit_immutable_readback","consensus_fit_index","consensus_fit_receipt","consensus_fit_result_contract","consensus_fit_result_digest","consensus_fit_result_index","consensus_fit_result_index_full","consensus_fit_result_protected","consensus_fit_result_readback","consensus_fit_slot","receipt_commit_clock"]);
const PHASES=new Set(["checkout","archive_setup","grade_discover","grade_prior_readback","grade_official_final_read","grade_final_reconcile","grade_write_data","grade_write_receipt","grade_write_index","grade_verify","fit_grade_readback","fit_original_readback","fit_pair","fit_publish"]);
function failureReport(phase,error){
 const code=error?.message;
 return {status:"independent_same_score_grade_unverified",phase:PHASES.has(phase)?phase:"unknown",reason:ERROR_CODES.has(code)?code:error?.name==="SyntaxError"?"invalid_json":"archive_or_runtime_unverified",...(error instanceof FinalReadBudget?{finalBudget:error.finalBudget}:{}),...(error instanceof FinalProjectionError?{finalProjection:error.finalProjection}:{}),paidRequests:0,rawRowsPublished:0};
}
// Publish the reader before CLI startup to avoid circular import of a partial export.
module.exports={facts,readCommitted,readCommittedResumable,gradeExact,targetDate,failureReport};
let phase="checkout";
const onPhase=value=>{phase=value;};
if(require.main===module)(async()=>{
 const env=process.env,clock=Date.now,at=clock();
 const root=path.resolve(__dirname,"..");
 if(env.GITHUB_REPOSITORY!=="Thedarkwillow/nhl-betting-platform1"||env.GITHUB_REF!=="refs/heads/main"||
   !["schedule","workflow_run","workflow_dispatch"].includes(env.GITHUB_EVENT_NAME)||env.RECORD_PREVIEW==="1"||
   protectedWindow(at)||protectedWindow(at+150000)){
   console.log(JSON.stringify({status:"grade_protected_or_preview",paidRequests:0,rawRowsPublished:0}));return;
 }
 const revision=require("node:child_process").execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8",timeout:5000}).trim();
 if(revision!==env.GITHUB_SHA||!/^[a-f0-9]{40}$/.test(revision))throw Error("consensus_fit_grade_checkout");
 onPhase("archive_setup");
 const a=require("./morning-board-identity-join.cjs").archiveFrom(env);
 const archive=require("./full-context-consensus-fit-archive.cjs");
 onPhase("grade_discover");
 // Do not supply the test-only legacy reader override: gradeDay must use
 // the archive-backed resumable projection and withhold fitting until complete.
 const summary=await archive.gradeDay(a,targetDate(at),{root,graderRevision:revision,clock,protectedWindow,onPhase});
 console.log(JSON.stringify(summary));
 if(["prior_grade_not_reverified","grade_observations_missing_after_receipt","grade_discovery_incomplete","grade_final_projection_pending"].includes(summary.status)){
  console.log(JSON.stringify({status:"fit_held_grade_membership_unverified",paidRequests:0,rawRowsPublished:0}));return;
 }
 const remaining=Math.min(90000,150000-(clock()-at));
 if(remaining<5000||protectedWindow(clock()+remaining)){console.log(JSON.stringify({status:"fit_remaining_budget",paidRequests:0,rawRowsPublished:0}));return;}
 onPhase("fit_grade_readback");
 const fit=await archive.fitArchivedDays(a,{clock,protectedWindow,deadlineMs:remaining,onPhase});
 console.log(JSON.stringify(fit));
})().catch(error=>{console.error(JSON.stringify(failureReport(phase,error)));process.exitCode=1;});

