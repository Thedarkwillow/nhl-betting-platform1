"use strict";
// Current-clock schedule/roster context only; never used to backdate original offers.
const {collect,uniqueRoster}=require("./odds-dfs-independent-identity.cjs");
const {sha,immutable}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,now=()=>new Date().toISOString(),hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const slots=["early","midday","afternoon","manual","repair","nba-repair"],bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const root=(date,slot)=>"morning/current-independent-identity-v1/"+date+"/"+slot;
const horizon=s=>s==="NFL"?168:36;
function current(events,at){
 const m=new Map(),bad=new Set();
 for(const e of events??[]){
  if(!["NBA","NHL","NFL"].includes(e.sport)||typeof e.eventId!=="string"||!e.eventId||!Array.isArray(e.roster)||!Array.isArray(e.teams)||e.teams.length!==2||e.teams.filter(t=>t.homeAway==="home").length!==1||e.teams.filter(t=>t.homeAway==="away").length!==1||e.teams[0].code===e.teams[1].code||!e.identityProofs?.length||new Set(e.identityProofs).size<2||!e.identityProofs.every(hash)||!(dt(e.observedAt)<=dt(at)&&dt(at)-dt(e.observedAt)<=36*3600000&&dt(e.startAt)>dt(at)+900000&&dt(e.startAt)<=dt(at)+horizon(e.sport)*3600000))continue;
  const k=JSON.stringify([e.sport,e.eventId]),old=m.get(k),scope=x=>JSON.stringify([dt(x.startAt),x.teams.find(t=>t.homeAway==="home").code,x.teams.find(t=>t.homeAway==="away").code]);
  if(old&&scope(old)!==scope(e)){bad.add(k);continue;}
  const roster=uniqueRoster(e.roster.filter(p=>e.teams.some(t=>t.code===p.team)));
  // ESPN uses YYYY-MM-DDTHH:mmZ in schedule responses. The browser identity matcher
  // requires seconds. Normalize the verified UTC instant without shifting it.
  if(roster.length&&(!old||dt(e.observedAt)>dt(old.observedAt)))m.set(k,{...e,startAt:new Date(dt(e.startAt)).toISOString(),roster});
 }
 return [...m].filter(([k])=>!bad.has(k)).map(([,e])=>e);
}
async function read(a,at){
 const events=[],digests=[];
 for(let i=0;i<2;i++)for(const slot of slots){
  const date=dayClock(dt(at)-i*86400000).date,k=root(date,slot),r=await a.read(k+"/receipt.json",{missingOk:true});if(!r)continue;
  const p=JSON.parse(r);if(p.kind!=="current_identity_receipt_v1"||p.date!==date||p.slot!==slot||!hash(p.sha256)||!Number.isFinite(dt(p.readbackAt)))throw Error("current_identity_receipt");
  if(dt(p.readbackAt)>dt(at)||dt(at)-dt(p.readbackAt)>36*3600000)continue;
  const raw=await a.read(k+"/"+p.sha256+".json");if(!raw||sha(raw)!==p.sha256)throw Error("current_identity_digest");
  const d=JSON.parse(raw);if(d.kind!=="restricted_current_independent_identity_v1"||!Array.isArray(d.events)||!Array.isArray(d.sourceProofs)||!(dt(d.capturedAt)<=dt(p.readbackAt))||d.events.some(e=>!(dt(e.observedAt)<=dt(d.capturedAt))))throw Error("current_identity_scope");
  events.push(...d.events.map(e=>({...e,observedAt:p.readbackAt})));digests.push(p.sha256);
 }
 return {events:current(events,at),digests};
}
async function refresh(a,{clock=now,discover=collect,slot="manual"}={}){
 if(!slots.includes(slot))throw Error("identity_slot");
 const at=clock(),date=dayClock(dt(at)).date,k=root(date,slot);
 if(await a.read(k+"/receipt.json",{missingOk:true}))return {...await read(a,at),status:"existing_current_identity",requests:0,paidRequests:0};
 const targeted=slot==="nba-repair";
 if(targeted&&!await a.putIfAbsent(k+"/attempt.json",bytes({kind:"nba_only_identity_repair_attempt_v1",at})))return {...await read(a,at),status:"nba_identity_repair_already_attempted",requests:0,paidRequests:0};
 const q=await discover([],{discover:true,clock,...(targeted?{discoverSports:["NBA"]}:{})}),capturedAt=clock(),events=current(q.events.filter(e=>!targeted||e.sport==="NBA"),capturedAt);
 if(dayClock(dt(capturedAt)).date!==date)throw Error("identity_date_changed");
 if(!events.length)return {events:[],digests:[],status:"no_verified_current_identity",requests:q.requests,failures:q.failureKinds,byStage:q.byStage,bySport:Object.fromEntries(["NBA","NHL","NFL"].map(s=>[s,events.filter(e=>e.sport===s).length])),paidRequests:0};
 const raw=bytes({kind:"restricted_current_independent_identity_v1",capturedAt,events,sourceProofs:q.sourceProofs}),h=sha(raw);
 await immutable(a,k+"/"+h+".json",raw);const readbackAt=clock();if(dt(readbackAt)<dt(capturedAt))throw Error("identity_clock");
 await immutable(a,k+"/receipt.json",bytes({kind:"current_identity_receipt_v1",date,slot,sha256:h,readbackAt}));
 // Receipt clock is the earliest availability of this reusable identity packet.
 return {events:current(events.map(e=>({...e,observedAt:readbackAt})),readbackAt),digests:[h],status:"current_identity_readback_verified",requests:q.requests,failures:q.failureKinds,paidRequests:0};
}
// Shared read-only bridge for actual board observation clocks. Current receipts
// are already digest/readback checked by read(); no fresh collection or backdating.
async function asOfIdentity(a,at,{local=()=>require("./build-current-prop-identity-context.cjs").build(require("./build-current-prop-nfl-rush-context.cjs").ROOT,at).events,readPacket=read}={}){
 if(!Number.isFinite(dt(at)))throw Error("identity_clock");
 let events=[],localStatus="verified";
 try{events=local();if(!Array.isArray(events))throw Error("local_identity");}catch{events=[];localStatus="unavailable";}
 const localEvents=events.length;
 let archiveStatus="unavailable",archiveEvents=0,digests=[];
 try{
  const p=await readPacket(a,at);
  if(!Array.isArray(p.digests)||!p.digests.every(hash)||!Array.isArray(p.events))throw Error("identity_contract");
  const accepted=p.digests.length?current(p.events,at).map(e=>({...e,source:"Independent schedule and roster archive"})):[];
  events=[...events,...accepted];archiveEvents=accepted.length;digests=p.digests;
  archiveStatus=digests.length?"verified":"no_receipt";
 }catch{archiveStatus="unverified";}
 return {events,diagnostics:{localEvents,localStatus,archiveEvents,archiveStatus,digests}};
}
module.exports={current,read,refresh,asOfIdentity};
