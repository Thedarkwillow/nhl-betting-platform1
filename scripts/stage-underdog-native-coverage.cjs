"use strict";
const fs=require("node:fs"),path=require("node:path");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const safeInt=x=>Number.isSafeInteger(x)&&x>=0;
const sports=new Set(["NBA","NHL","NFL","CS2","VALORANT","DOTA2","LOL","COD"]);
function stage(items){
 const runs=[];
 for(const {id,data:d} of items){
  if(!/^\d{1,20}$/.test(id)||d?.kind!=="underdog_native_morning_verification_v1"||d.rawRowsPublished!==0||
   d.paidRequests!==0||d.appAvailabilityVerified!==false||
   d.status!=="live_original_source_lines_observed"||d.source!=="https://api.underdogfantasy.com/v1/over_under_lines"||
   !/^[a-f0-9]{64}$/.test(d.sourceDigest)||d.sourceRequests!==1||
   !Number.isFinite(Date.parse(d.at))||!(Math.abs(Date.parse(d.at)-Date.parse(d.httpDate))<=120000)||
   !Array.isArray(d.groups)||d.groups.length>sports.size||!d.groups.length||new Set(d.groups.map(g=>g.sport)).size!==d.groups.length)continue;
  if(!d.groups.every(g=>sports.has(g.sport)&&g.appAvailabilityVerified===false&&safeInt(g.activePregameNativeLines)&&
    g.activePregameNativeLines===g.sourceRows&&safeInt(g.activeFantasySides)&&g.activeFantasySides>=g.sourceRows&&g.activeFantasySides<=g.sourceRows*2&&
    safeInt(g.matchedRows)&&g.matchedRows<=g.sourceRows))continue;
  const inSlot=!!d.slot&&sameSlot(d.at,d.date,d.slot);
  const groups=d.groups.map(g=>({sport:g.sport,lines:g.sourceRows,sides:g.activeFantasySides,rosterMatches:g.matchedRows,
   archived:inSlot&&g.archiveReadbackVerified===true&&/^[a-f0-9]{64}$/.test(g.archiveDigest)}));
  runs.push({runId:id,observedAt:d.at,date:d.date,slot:inSlot?d.slot:null,
   trigger:d.trigger,triggerIdentification:d.triggerIdentification??null,scheduledArchive:(d.trigger==="schedule"||d.trigger==="workflow_dispatch"&&d.triggerIdentification==="external_in_hour_dispatch")&&d.requestedSlot===d.slot&&d.scheduledCaptureVerified===true&&groups.every(g=>g.archived),
   groups});
 }
 return {kind:"public_underdog_native_coverage_v1",rawRowsPublished:0,appAvailabilityVerified:false,runs:runs.sort((a,b)=>b.observedAt.localeCompare(a.observedAt))};
}
if(require.main===module){
 const [dir,out]=process.argv.slice(2),items=[];
 for(const id of fs.readdirSync(dir).filter(x=>/^\d{1,20}$/.test(x))){
  try{const f=path.join(dir,id,"native-underdog-morning.json");if(fs.lstatSync(f).isFile()&&fs.statSync(f).size<1e6)items.push({id,data:JSON.parse(fs.readFileSync(f))});}catch{}
 }
 fs.writeFileSync(out,JSON.stringify(stage(items))+"\n",{flag:"wx"});
}
module.exports={stage};
