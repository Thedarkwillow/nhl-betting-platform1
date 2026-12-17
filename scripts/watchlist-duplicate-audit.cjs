"use strict";
// Counts-only reconciliation of confirmed watchlist posts (owner priority, Dec 17 PT). Reads the append-only
// manifests of confirmed Discord sends only: never posts, replays, redispatches or writes. Output is counts only,
// never names, lines, offer IDs, channels or message content. A manifest holds one delivery run (or, after the
// Dec 17 repair, one confirmed batch), so two manifests are always two distinct Discord messages.
const {readManifests}=require("./goblin-watchlist-record.cjs");
const J=JSON.stringify,dt=Date.parse;
const norm=x=>typeof x==="string"?x.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,""):x;
const lineOf=x=>typeof x==="string"&&x.trim()!==""&&Number.isFinite(Number(x))?Number(x):x;
const sideOf=x=>typeof x==="string"?x.toLowerCase():x;
const REQUIRED=["sport","player","team","opponent","market","line","side","gameStartAt"];
const CATS=["new","exact_repeat","exact_repeat_reissued_offer","same_manifest_repeat","label_drift","reschedule","changed_line","changed_side","incomplete_member"];
function keys(m){
 const pair=[norm(m.team),norm(m.opponent)].sort(),start=dt(m.gameStartAt),line=lineOf(m.line),side=sideOf(m.side);
 return {
  exact:J([m.sport,start,[m.team,m.opponent].sort(),m.team,m.player,m.market,m.line,m.side]),
  offer:m.offerId==null?null:J([m.sport,start,String(m.offerId),line,side]),
  label:J([m.sport,start,pair,norm(m.team),norm(m.player),m.market,line,side]),
  noClock:J([m.sport,pair,norm(m.player),m.market,line,side]),
  market:J([m.sport,start,pair,norm(m.player),m.market]),
  line,side
 };
}
// manifests: [{date,n,postedAt,members}] for one tier/sport scope. cutoff splits before/after a deployment.
function reconcile(manifests,{tier="standard",sport="NFL",cutoff=null}={}){
 const ordered=[...manifests].sort((x,y)=>dt(x.postedAt)-dt(y.postedAt)||(x.date<y.date?-1:x.date>y.date?1:x.n-y.n));
 const period=d=>cutoff===null?"all":dt(d.postedAt)<dt(cutoff)?"before":"after";
 const out={};
 const seen={exact:new Map(),offer:new Set(),label:new Set(),noClock:new Set(),market:new Map()};
 for(const d of ordered){
  const p=period(d),o=out[p]??={manifests:0,members:0,counts:Object.fromEntries(CATS.map(c=>[c,0])),repeatOfEarlierPeriod:0};
  const scoped=d.members.filter(m=>(m?.tier??"goblin")===tier&&(sport==="all"||m?.sport===sport));
  if(!scoped.length)continue;
  o.manifests++;o.members+=scoped.length;
  const local=new Set(),added=[];
  for(const m of scoped){
   if(REQUIRED.some(k=>m[k]==null)||!Number.isFinite(dt(m.gameStartAt))){o.counts.incomplete_member++;continue;}
   const k=keys(m);let cat;
   if(local.has(k.exact))cat="same_manifest_repeat";
   else if(seen.exact.has(k.exact)){
    const prior=seen.exact.get(k.exact);
    cat=prior.offers.has(String(m.offerId))?"exact_repeat":"exact_repeat_reissued_offer";
    if(prior.period!==p)o.repeatOfEarlierPeriod++;
   }
   else if((k.offer&&seen.offer.has(k.offer))||seen.label.has(k.label))cat="label_drift";
   else if(seen.noClock.has(k.noClock))cat="reschedule";
   else if(seen.market.has(k.market)){const prev=seen.market.get(k.market);cat=prev.some(x=>x.line===k.line)?"changed_side":"changed_line";}
   else cat="new";
   o.counts[cat]++;local.add(k.exact);added.push([m,k]);
  }
  for(const [m,k] of added){
   const e=seen.exact.get(k.exact)??{period:p,offers:new Set()};e.offers.add(String(m.offerId));seen.exact.set(k.exact,e);
   if(k.offer)seen.offer.add(k.offer);seen.label.add(k.label);seen.noClock.add(k.noClock);
   if(!seen.market.has(k.market))seen.market.set(k.market,[]);seen.market.get(k.market).push({line:k.line,side:k.side});
  }
 }
 return out;
}
function datesBetween(from,to){
 const out=[];for(let t=dt(from+"T12:00:00Z");t<=dt(to+"T12:00:00Z");t+=86400000)out.push(new Date(t).toISOString().slice(0,10));
 if(!out.length||out.length>31)throw Error("invalid_audit_dates");return out;
}
async function audit(a,{from,to,tier,sport,cutoff}){
 const manifests=[],incomplete=[];
 for(const date of datesBetween(from,to)){
  try{for(const d of await readManifests(a,date))manifests.push({date,...d});}
  catch{incomplete.push(date);}
 }
 return {kind:"watchlist_duplicate_audit_v1",tier,sport,from,to,cutoff,datesRead:datesBetween(from,to).length,
  incompleteHistoryDates:incomplete.length,manifestsRead:manifests.length,periods:reconcile(manifests,{tier,sport,cutoff}),
  receiptsReplayed:0,messagesSent:0,paidRequests:0};
}
module.exports={reconcile,audit,datesBetween,CATS};
if(require.main===module)(async()=>{
 const e=process.env,{archiveFrom}=require("./morning-board-identity-join.cjs");
 const day=x=>/^\d{4}-\d\d-\d\d$/.test(x??"")?x:null;
 const from=day(e.AUDIT_FROM),to=day(e.AUDIT_TO),tier=["standard","goblin"].includes(e.AUDIT_TIER)?e.AUDIT_TIER:null;
 const sport=["NFL","NBA","NHL","all"].includes(e.AUDIT_SPORT)?e.AUDIT_SPORT:null,cutoff=e.AUDIT_CUTOFF&&Number.isFinite(dt(e.AUDIT_CUTOFF))?e.AUDIT_CUTOFF:null;
 if(!from||!to||!tier||!sport)throw Error("invalid_audit_scope");
 console.log(JSON.stringify(await audit(archiveFrom(e),{from,to,tier,sport,cutoff})));
})().catch(err=>{console.error(JSON.stringify({status:"watchlist_duplicate_audit_failed",reason:/^[a-z_]+$/.test(err?.message)?err.message:"unclassified"}));process.exitCode=1;});
