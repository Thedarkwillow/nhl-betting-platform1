"use strict";
// The upstream parser reads only official NBA public injury reports.
const {execFile}=require("node:child_process"),{promisify}=require("node:util"),{Readable}=require("node:stream");
const {build}=require("./build-current-prop-identity-context.cjs");
const {history}=require("./pickfinder-public-model-validation.cjs");
const {collect}=require("./pickfinder-nba-official-availability.cjs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse, now=()=>new Date().toISOString(),digest=x=>/^[0-9a-f]{64}$/.test(x??"");
const bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const easternDate=t=>new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(dt(t)));
const H=18*3600000;
// Use only the already-read independent identity as a date routing hint.
// The preview collector still verifies official + independent schedule,
// and the injury parser still binds the actual game/date and report clock.
function previewDate(events,at){
 const near=(events??[]).filter(e=>e.sport==="NBA"&&dt(e.observedAt)<=dt(at)&&dt(at)-dt(e.observedAt)<=36*3600000&&
  dt(e.startAt)>dt(at)+900000&&dt(e.startAt)<=dt(at)+H&&typeof e.eventId==="string"&&/^\d+$/.test(e.eventId)&&
  Array.isArray(e.identityProofs)&&new Set(e.identityProofs).size>=2&&e.identityProofs.every(digest));
 near.sort((a,b)=>dt(a.startAt)-dt(b.startAt));
 return easternDate(near[0]?.startAt??at);
}
const index="https://www.nba.com/players/injury-report";
const pdf=/^https:\/\/(?:ak-static\.cms\.nba\.com|official\.nba\.com)\/referee\/injury\/Injury-Report_\d{4}-\d\d-\d\d_\d\d_\d\d(?:AM|PM)\.pdf$/;
function recentPdfUrls(at){
 const fmt=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",
  hour:"2-digit",minute:"2-digit",hour12:true});
 return [0,1,2,3].map(i=>{
  const t=new Date(Math.floor(dt(at)/900000)*900000-i*900000),v=Object.fromEntries(fmt.formatToParts(t).map(x=>[x.type,x.value]));
  return "https://ak-static.cms.nba.com/referee/injury/Injury-Report_"+v.year+"-"+v.month+"-"+v.day+"_"+v.hour+"_"+v.minute+v.dayPeriod+".pdf";
 });
}
function sourceClient(at,load=async url=>(await promisify(execFile)("curl",["-fsS","--max-time","12","--max-filesize","4000000",url],
 {encoding:"buffer",maxBuffer:4100000})).stdout){
 const saved=new Map();let transportRequests=0;
 async function get(url){
  if(url!==index&&!pdf.test(url))throw Error("unexpected_official_url");
  if(url===index){
   // Match the public official static naming scheme. A candidate is evidence
   // only if the NBA CDN returns actual PDF bytes. Try at most four slots.
   for(const candidate of recentPdfUrls(at)){
    transportRequests++;
    let raw;try{raw=await load(candidate);}catch{continue;}
    if(!Buffer.isBuffer(raw)||raw.subarray(0,4).toString()!=="%PDF")continue;
    saved.set(candidate,raw);
    return {ok:true,body:Readable.from([Buffer.from('<a href="'+candidate+'">Official injury report</a>')])};
   }
   throw Error("official_pdf_unavailable");
  }
  if(!saved.has(url))throw Error("no_observed_pdf");
  return {ok:true,body:Readable.from([saved.get(url)])};
 }
 return {get,requests:()=>transportRequests};
}
function verifiedSchedule(events,docs,at){
 // The retained schedule must use the same horizon as the report collector.
 // Otherwise a distant verified event suppresses the one allowed preview
 // recovery even when there is no retained game eligible for collection.
 const roster=events.filter(e=>e.sport==="NBA"&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000&&dt(e.startAt)<=dt(at)+H);
 const games=[];
 for(const e of roster){
  const pair=JSON.stringify(e.teams.map(t=>t.code).sort());
  const fits=docs.filter(d=>d.doc.kind==="nba_official_schedule_v1"&&digest(d.digest)&&dt(d.first)<=dt(at)&&
   dt(d.doc.capturedAt??d.doc.observedAt)<=dt(at)).flatMap(d=>d.doc.games.filter(g=>g.status===1&&
   String(g.gameId)===e.eventId&&dt(g.startAt)===dt(e.startAt)&&digest(g.sourceResponseSha256)&&
   JSON.stringify([g.home,g.away].sort())===pair));
  if(fits.length&&new Set(fits.map(g=>g.home+"|"+g.away)).size===1){
   const {status,startAt,home,away}=fits[0];games.push({status,startAt,home,away,eventId:e.eventId});
  }
 }
 return {games:games.filter(x=>games.filter(g=>g.eventId===x.eventId).length===1)};
}
// Injury documents are game-scoped; a fresh independently corroborated
// official preview can authorize collection, but not active-player inference.
async function freshPreviewSchedule(at,clock,collector=require("./nba-official-preview-schedule.cjs").collect,date=easternDate(at)){
 if(![easternDate(at),easternDate(new Date(dt(at)+H).toISOString())].includes(date))throw Error("preview_scope_unverified");
 const d=await collector(date,at,fetch,clock),knownAt=clock();
 if(d?.kind!=="nba_official_schedule_v1"||d.scope!=="dated_preview_crosscheck"||!digest(d.sourceResponseSha256)||!digest(d.independentResponseSha256)||
  !(dt(at)<=dt(d.capturedAt)&&dt(d.capturedAt)<=dt(knownAt))||!Array.isArray(d.games)||d.games.length>15)throw Error("preview_evidence_unverified");
 const games=d.games.filter(g=>g.status===1&&Number.isSafeInteger(g.gameId)&&/^002\d{7}$/.test(String(g.gameId).padStart(10,"0"))&&
  /^[A-Z]{3}$/.test(g.home)&&/^[A-Z]{3}$/.test(g.away)&&g.home!==g.away&&digest(g.sourceResponseSha256)&&
  dt(g.startAt)>dt(knownAt)+900000&&dt(g.startAt)<=dt(knownAt)+H&&easternDate(g.startAt)===date).map(g=>({eventId:String(g.gameId),startAt:g.startAt,home:g.home,away:g.away,status:1}));
 if(!games.length||new Set(games.map(g=>g.eventId)).size!==games.length||new Set(games.map(g=>g.home+"|"+g.away+"|"+g.startAt)).size!==games.length)throw Error("preview_scope_unverified");
 return {games,evidence:{kind:d.kind,source:d.source,scope:d.scope,capturedAt:d.capturedAt,knownAt,sourceResponseSha256:d.sourceResponseSha256,independentResponseSha256:d.independentResponseSha256,gameProofs:d.games.filter(g=>games.some(x=>x.eventId===String(g.gameId))).map(g=>({eventId:String(g.gameId),sourceResponseSha256:g.sourceResponseSha256}))}};
}
async function run(a,{clock=now,get,sources=at=>({events:build(ROOT,at).events,docs:history(ROOT,"nba-schedule")}),fresh=get?null:freshPreviewSchedule,currentIdentity=(a,at)=>require("./current-independent-identity.cjs").read(a,at),slot="manual"}={}){
 const at=clock(),{date}=dayClock(dt(at)),base="morning/nba-official-availability-v1/"+date+"/"+slot;
 if(await a.read(base+"/receipt.json",{missingOk:true}))return {status:"already_archived",paidRequests:0};
 let schedule={games:[]},scheduleMode="retained_identity_schedule",scheduleRecovery="not_needed",previewTargetDate=null;
 try{const {events,docs}=sources(at);schedule=verifiedSchedule(events,docs,at);}catch{scheduleRecovery="retained_schedule_unavailable";}
 if(!schedule.games.length&&fresh){
  previewTargetDate=easternDate(at);
  // A verified tomorrow game can enter the existing 18-hour horizon before
  // Eastern midnight. Use a single existing preview call for that date.
  try{const {events}=await currentIdentity(a,at);previewTargetDate=previewDate(events,at);}catch{}
  try{schedule=await fresh(at,clock,undefined,previewTargetDate);scheduleMode="fresh_official_preview_plus_independent_schedule";scheduleRecovery="verified";}catch{scheduleRecovery="fresh_preview_unverified";}
 }
 const asOf=clock();if(dayClock(dt(asOf)).date!==date)return {status:"capture_date_changed",paidRequests:0};
 const web=sourceClient(asOf);
 const r=await collect(schedule,[],asOf,get??web.get,clock,{gameHorizonMs:H});
 const requested=get?r.calls:web.requests();
 if(!r.receipt)return {status:r.state,verifiedEvents:schedule.games.length,scheduleMode,scheduleRecovery,previewTargetDate,sourceRequests:requested,paidRequests:0};
 const p=bytes({...r.receipt,...(schedule.evidence?{freshScheduleEvidence:schedule.evidence}:{})}),h=sha(p);
 await immutable(a,base+"/"+h+".json",p);
 const readbackAt=clock();
 if(!(dt(r.receipt.capturedAt)<=dt(readbackAt)))throw Error("invalid_source_clock");
 await immutable(a,base+"/receipt.json",bytes({kind:"nba_official_availability_archive_receipt_v1",sha256:h,readbackAt,
  officialSourceObservedAt:r.receipt.capturedAt,positiveParticipationVerified:false}));
 return {status:"official_availability_readback_verified",verifiedEvents:schedule.games.length,
  reportedStatuses:r.receipt.rows.length,notSubmitted:r.receipt.notSubmitted.length,readbackAt,sha256:h,scheduleMode,scheduleRecovery,previewTargetDate,
  sourceRequests:requested,paidRequests:0,rawRowsPublished:0,positiveParticipationVerified:false,
  lineupsConfirmed:false};
}
if(require.main===module)(async()=>{
 const cron=process.env.GITHUB_EVENT_SCHEDULE??"";
 const slot=process.env.GITHUB_EVENT_NAME==="schedule"?(/^55 (5|8) \* \* \*$/.exec(cron)?.[1]??null):"manual";
 if(!slot)throw Error("unknown_schedule");
 const r=await run(archiveFrom(process.env),{slot});console.log(JSON.stringify(r));
})().catch(()=>{console.error("Official NBA availability archive unavailable");process.exitCode=1;});
module.exports={verifiedSchedule,run,recentPdfUrls,sourceClient,freshPreviewSchedule,previewDate};
