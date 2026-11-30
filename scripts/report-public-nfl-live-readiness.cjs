"use strict";
const {archiveFrom,sha}=require("./morning-board-identity-join.cjs");
const {dayClock,morningCronSlot}=require("./public-morning-readiness.cjs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {build}=require("./report-nfl-live-prop-readiness.cjs");
const {KIND}=require("../src/nfl-point-in-time-readiness-v1.cjs");
const dt=Date.parse,digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const guard=r=>{
 if (r.kind!==KIND||r.researchOnly!==true||r.probabilitiesNotCalibrated!==true||
  r.automaticWagersPlaced!==0||r.payoutExpectedValue!==null||r.bookableApproved!==0||
  (r.rowsAudited>0&&r.firstGitSource?.firstGitVerified!==true))throw Error("unsafe_readiness_report");
 return r;
};
async function audit(a,now=new Date().toISOString()){
 const cut=dt(now),{date}=dayClock(cut);
 const read=key=>a.read(key,{missingOk:true});
 const get=async key=>{const raw=await read(key);return raw===null?null:JSON.parse(raw);};
 async function board(slot){
  const p="morning/"+date+"/"+slot+"/partner-prizepicks/NFL";
  const r=await get(p+"-scheduled-receipt.json");
  if(!r)return {slot,status:"no_scheduled_partner_receipt"};
  const raw=await read(p+".json");
  if (!Buffer.isBuffer(raw)||!digest(r.sha256)||sha(raw)!==r.sha256) return {slot,status:"receipt_unverified"};
  const d=JSON.parse(raw);
  if(r.kind!=="scheduled_direct_partner_scope_receipt_v1"||r.date!==date||r.slot!==slot||r.sport!=="NFL"||
    d.kind!=="original_partner_projection_snapshot_v1"||d.sport!=="NFL"||d.source!=="partner-api.prizepicks.com"||
    !/^\d+$/.test(r.runId??"")||d.schedule?.runId!==r.runId||d.schedule?.cron!==r.cron||morningCronSlot(r.cron,dt(r.observedAt),[3,13,33])!==slot||
    d.observedAt!==r.observedAt||!sameSlot(r.observedAt,date,slot)||!sameSlot(r.readbackAt,date,slot)||
    !(dt(r.observedAt)<=dt(r.readbackAt)&&dt(r.readbackAt)<=cut)||
    !Array.isArray(d.rows)||d.rows.length!==r.count||r.count<1000)return {slot,status:"receipt_unverified"};
  return {slot,status:"scheduled_partner_receipt_verified",partnerRows:r.count,ageMinutes:Math.floor((cut-dt(r.observedAt))/60000)};
 }
 async function injuries(slot){
  const p="morning/nfl-official-availability-v1/"+date+"/"+slot;
  const r=await get(p+"/receipt.json");
  if(!r)return {slot,status:"no_official_injury_receipt"};
  if(r.kind!=="nfl_official_availability_archive_receipt_v1"||!digest(r.sha256)||!Number.isFinite(dt(r.readbackAt))||dayClock(dt(r.readbackAt)).date!==date||
    !(dt(r.readbackAt)<=cut&&cut-dt(r.readbackAt)<=24*3600000))return {slot,status:"receipt_unverified"};
  const raw=await read(p+"/"+r.sha256+".json");
  if(!Buffer.isBuffer(raw)||sha(raw)!==r.sha256)return {slot,status:"receipt_unverified"};
  const d=JSON.parse(raw);
  if(d.kind!=="restricted_nfl_official_pregame_status_v1"||d.missingIsActive!==false||d.lineupsConfirmed!==false||
   !Array.isArray(d.rows)||!Array.isArray(d.sources)||d.rows.length>3000||!d.sources.length||
   !d.sources.every(x=>/^https:\/\/www\.nfl\.com\/news\/nfl-week-\d+-injury-report-20\d\d-season$/.test(x.url??"")&&digest(x.sha256)&&dt(x.capturedAt)<=dt(r.readbackAt))||
   !d.rows.every(x=>["out","doubtful","questionable"].includes(x.status)&&/^00-\d{7}$/.test(x.playerId??"")&&
     typeof x.eventId==="string"&&dt(x.reportedAt)<=dt(r.readbackAt)&&dt(r.readbackAt)<dt(x.startAt)-900000))
   return {slot,status:"receipt_unverified"};
  const upcoming=d.rows.filter(x=>dt(x.startAt)>cut);
  return {slot,status:"official_injury_report_only",upcomingInjuryRows:upcoming.length,upcomingGames:new Set(upcoming.map(x=>x.eventId)).size};
 }
 const [boards,injuryReports]=await Promise.all([Promise.all(["06","09"].map(board)),Promise.all(["5","8","manual"].map(injuries))]);
 // Partner rows and negative injury reports are not a first-Git forecast,
 // positive active roster, authenticated app offer, or payout.
 const report=guard(build({now}));
 return {kind:"public_nfl_live_readiness_evidence_audit_v1",date,asOf:now,
  status:"not_ready_unverified_live_inputs",boards,injuryReports,rowsAudited:report.rowsAudited,reason:report.reason,
  researchOnly:report.researchOnly,probabilitiesNotCalibrated:report.probabilitiesNotCalibrated,
  automaticWagersPlaced:report.automaticWagersPlaced,payoutExpectedValue:report.payoutExpectedValue,
  bookableApproved:report.bookableApproved,rawRowsPublished:0,paidProviderRequests:0,
  verifiedFullActiveRoster:false,authenticatedAppOffers:0,independentlyCalibrated:false};
}
if(require.main===module)audit(archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(()=>{
 console.error(JSON.stringify({status:"audit_storage_or_input_unverified",bookableApproved:0,paidProviderRequests:0,rawRowsPublished:0}));process.exitCode=1;
});
module.exports={audit,guard};
