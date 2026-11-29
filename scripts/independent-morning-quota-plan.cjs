'use strict';
const hourFormat=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'2-digit',hourCycle:'h23'});
const core=['NBA','NHL','NFL'], esports=['CS2','VALORANT','DOTA2','LOL','COD'];
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const hour=3600000;
function slotCount(now,reset){
 if(!Number.isFinite(now)||!Number.isFinite(reset)||reset<=now||reset-now>32*24*hour)return null;
 let slots=0;
 for(let t=Math.ceil(now/hour)*hour;t<reset;t+=hour)
  if(['06','09'].includes(hourFormat.format(new Date(t))))slots++;
 return slots;
}
function plan(meta,clock,{pagesize,protect}){
 const at=Date.parse(clock);
 const seen=Date.parse(meta?.checkedAt), reset=Date.parse(meta?.quota?.resetAt);
 const unit=meta?.quota?.usageUnit;
 const mode=['credit','credits'].includes(unit)?'credits':['request','requests'].includes(unit)?'requests':null;
 const balance=mode==='credits'?meta?.quota?.remainingCredits:mode==='requests'?meta?.quota?.remainingRequests:null;
 const timeSlots=slotCount(at,reset);
 const ok=meta?.status==='authenticated_independent_metadata'&&[null,0].includes(meta.chargedCredits)&&
  Number.isFinite(seen)&&seen<=at&&at-seen<=120000&&integer(balance)&&timeSlots!==null;
 // Do not infer credit-mode endpoint entitlement or plan limits from coverage.
 // Page size is an explicit modelling assumption, not a provider capability proof.
 if(!integer(pagesize)||pagesize<1||pagesize>1000||!protect||!integer(protect.requests)||!integer(protect.credits))throw Error('Invalid plan assumptions');
 const entries=[...core,...esports].map(title=>{
  const matches=(core.includes(title)?meta?.traditionalSportRows:meta?.rows)?.filter(x=>x.title===title)??[];
  if(matches.length!==1)return {title,status:matches.length?'ambiguous_metadata':'no_metadata'};
  const row=matches[0], observation=Date.parse(row.observedAt);
  if(row.freshnessVerified!==true||!Number.isFinite(observation)||observation>at||at-observation>900000||
     !['fresh','live','recent'].includes(row.sourceStatus)||!integer(row.offers))
   return {title,status:'unverified_or_stale_metadata'};
  if(!row.offers)return {title,status:'reported_empty_not_offseason',offers:0};
  return {title,status:'observed_nonempty',offers:row.offers,pages:Math.ceil(row.offers/pagesize)};
 });
 const reserve=mode?protect[mode]:null;
 const pages=entries.filter(x=>core.includes(x.title)&&x.pages).reduce((sum,x)=>sum+x.pages,0);
 const coreRows=entries.filter(x=>core.includes(x.title));
 const coreVerified=coreRows.every(x=>['reported_empty_not_offseason','observed_nonempty'].includes(x.status));
 const coreHasOffers=coreRows.some(x=>x.status==='observed_nonempty');
 const estimatesEnabled=mode&&coreVerified&&coreHasOffers;
 const perSlot=estimatesEnabled?pages*(mode==='credits'?Math.ceil(pagesize/100):1):null;
 const throughReset=ok&&perSlot!==null?perSlot*timeSlots:null;
 return {platform:meta?.platform??null,metadataStatus:meta?.status??'unavailable',clock,
  quotaUnit:mode,verifiedBalance:ok?balance:null,reportedResetAt:ok?meta.quota.resetAt:null,
  remainingPacificSlots:ok?timeSlots:null,pageSizeAssumption:pagesize,protectedReserve:reserve,
  corePerSlotEstimate:perSlot,coreThroughResetEstimate:throughReset,
  coreEstimateFitsCurrentCycle:throughReset===null||timeSlots===0?null:throughReset+reserve<=balance,
  titles:entries,exactOffersRead:0,meteredEndpointsCalled:0,automaticCaptureEnabled:false,
  archiveReadbackVerified:false,prospectiveGradingEnabled:false};
}
function quotaEvidence(results,clock){
 return {kind:'independent_morning_quota_evidence_v1',plans:results.map(x=>plan(x,clock,{
  pagesize:1000,protect:x.platform==='PrizePicks'?{requests:100,credits:0}:{requests:0,credits:30}}))};
}
module.exports={plan,slotCount,quotaEvidence};
