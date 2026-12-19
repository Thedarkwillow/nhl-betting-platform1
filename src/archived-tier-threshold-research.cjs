"use strict";
// Historical threshold distributions are independent of platform payout rules.
// Never feed these rows into the Standard prospective freeze or calibrated fit.
const {historyIndex}=require("./model-parity-context.cjs");
const {dt,isSport,lineHistoryFeatures,mass}=require("./morning-paper-calibration.cjs");
const keys=["higher","lower","tie"],key=a=>JSON.stringify(a);
function historicalProfile(h,line,opponent){
 const sample=a=>{const v=lineHistoryFeatures(a,line).allAvailable;return {...v,mean:a.length?a.reduce((s,x)=>s+x.value,0)/a.length:null};};
 const outcome=x=>x.value>line?"higher":x.value<line?"lower":"tie";
 let n=0;const state=h.length?outcome(h[0]):null;
 for(const x of h){if(outcome(x)!==state)break;n++;}
 const seasons={};for(const x of h){const y=String(x.season??"");if(/^20\d{2}$/.test(y))(seasons[y]??=[]).push(x);}
 const latest=h.slice(0,10).filter(x=>Number.isFinite(x.workload?.value)&&x.workload.value>=0&&/^[a-zA-Z0-9_ -]{1,30}$/.test(x.workload?.unit??""));
 const units=new Set(latest.map(x=>x.workload.unit));
 return {windows:[5,10,15,20].map(limit=>({limit,...sample(h.slice(0,limit))})),headToHead:sample(h.filter(x=>x.opponent===opponent)),
 seasons:Object.keys(seasons).sort().reverse().slice(0,4).map(season=>({season,...sample(seasons[season])})),
 streak:state?{outcome:state,n}:null,workload:units.size===1?{unit:latest[0].workload.unit,n:latest.length,mean:latest.reduce((s,x)=>s+x.workload.value,0)/latest.length}:null};
}
const {sideTier,ALTERNATE_LOWER_FROM}=require("./partner-prizepicks-board.cjs");
// Split only after verifying the native side map. Other archived lanes retain their original eligibility.
function splitNhlSides(o,at){
 if(o.sport!=="NHL"||o.platform!=="PrizePicks"||!["assists","powerPlayPoints"].includes(o.market)||
   !["goblin","demon"].includes(o.tier)||!(dt(at)>=dt(ALTERNATE_LOWER_FROM))||
   !Array.isArray(o.sides)||!o.sides.includes("Lower")||new Set(o.sides).size!==o.sides.length||
   !o.sides.every(s=>["Higher","Lower"].includes(s)&&o.sideTiers?.[s]===sideTier(o.tier,s)))return null;
 return o.sides.map(side=>({...o,boardTier:o.tier,tier:o.sideTiers[side],sides:[side]}));
}
function tierResearch(offers,history,at){
 if(!Number.isFinite(dt(at)))throw Error("tier_research_clock");
 const index=historyIndex(history,at),rows=[],counts={},states={},seen=new Set();
 const skip=k=>states[k]=(states[k]??0)+1;
 for(const o of offers){
  const split=splitNhlSides(o,at);
  const knownTier=o.platform==="PrizePicks"?["standard","goblin","demon"].includes(o.tier):
    o.platform==="Underdog"&&["standard","native_variant"].includes(o.tier);
  if(!knownTier||!isSport(o.sport,o.market)||o.period!=="full_game"||
   ![o.offerId,o.providerPlayerId,o.providerEventId,o.eventId,o.playerId,o.team,o.opponent].every(x=>typeof x==="string"&&x)||
   !Number.isFinite(o.line)||!Number.isSafeInteger(o.line*2)||o.team===o.opponent||!(dt(o.startAt)>dt(at)+900000)||
   !Array.isArray(o.sides)||o.sides.length<1||o.sides.length>2||new Set(o.sides).size!==o.sides.length||
   !o.sides.every(s=>["Higher","Lower"].includes(s))||
   o.platform==="PrizePicks"&&o.tier!=="standard"&&!split&&(o.sides.length!==1||o.sides[0]!=="Higher")){skip("unverified_scope");continue;}
  if(o.platform==="Underdog"){
   const n=o.nativeOffer;
   if(!n||typeof n.lineType!=="string"||!n.lineType||!Number.isFinite(dt(n.updatedAt))||dt(n.updatedAt)>dt(at)+2000||
    !Object.hasOwn(n,"expiresAt")||n.expiresAt!==null&&!(dt(n.expiresAt)>dt(at)+120000)||
    !Array.isArray(n.selections)||n.selections.length!==o.sides.length||
    new Set(n.selections.map(x=>x.id)).size!==n.selections.length||
    new Set(n.selections.map(x=>x.side)).size!==n.selections.length||
    !n.selections.every(x=>typeof x.id==="string"&&x.id&&typeof x.payoutMultiplier==="number"&&Number.isFinite(x.payoutMultiplier)&&x.payoutMultiplier>0&&
     (x.side==="higher"?o.sides.includes("Higher"):x.side==="lower"&&o.sides.includes("Lower")))){skip("unverified_native_variant");continue;}
  }
  const id=key([o.platform,o.offerId]);
  if(seen.has(id))throw Error("duplicate_tier_offer");seen.add(id);
  for(const selection of split??[o]){
  const k=selection.tier,group=counts[k]??={matched:0,historyReady:0,byMarket:{}},m=group.byMarket[o.market]??={matched:0,historyReady:0};
  group.matched++;m.matched++;
  const h=[...(index.get(key([o.sport,o.market,o.playerId]))?.values()??[])].filter(x=>x&&x.eventId!==o.eventId&&dt(x.startAt)<dt(at))
   .sort((a,b)=>dt(b.startAt)-dt(a.startAt)||a.eventId.localeCompare(b.eventId));
  const recent=h.slice(0,20);
  if(recent.length<7){skip("insufficient_prior_appearances");continue;}
  const historyFeatures=lineHistoryFeatures(h,o.line),bySeason={};
  for(const x of h){if(x.season!==null&&x.season!==undefined){const a=bySeason[String(x.season)]??=[];a.push(x);}}
  const h2h=h.filter(x=>x.opponent===o.opponent);
  const workload=recent.filter(x=>Number.isFinite(x.workload?.value)&&x.workload.value>=0&&typeof x.workload.unit==="string");
  const unit=new Set(workload.map(x=>x.workload.unit));
  const probability=mass(historyFeatures.modelLast20,recent,o.line);
  rows.push({...selection,researchAsOf:at,model:"archived-tier-threshold-distribution-v1",historyFeatures,historyProfile:historicalProfile(h,o.line,o.opponent),
   historicalSeasons:Object.fromEntries(Object.entries(bySeason).map(([y,a])=>[y,lineHistoryFeatures(a,o.line).allAvailable])),
   headToHead:lineHistoryFeatures(h2h,o.line).allAvailable,
   historicalWorkload:unit.size===1?{unit:workload[0].workload.unit,n:workload.length,mean:workload.reduce((s,x)=>s+x.workload.value,0)/workload.length}:null,
   estimatedOutcomeMass:probability,empiricalBenchmark:mass(historyFeatures.modelLast20,null,o.line),
   offeredSideMass:Object.fromEntries(selection.sides.map(s=>[s,probability[s.toLowerCase()]])),
   modelCalibrated:false,positiveParticipationVerified:false,entryPayoutVerified:false,platformSettlementVerified:false});
  group.historyReady++;m.historyReady++;
  }
 }
 return {rows,counts,states,retrospectiveOnly:true,modelCalibrated:false,entryPayoutVerified:false};
}
module.exports={splitNhlSides,tierResearch,historicalProfile};
