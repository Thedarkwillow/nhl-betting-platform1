"use strict";
// Restricted current-board proof harvested from the existing free early-line poll.
// No extra provider calls, no paid requests, no morning-slot or frozen prediction writes.
const {createHash}=require("node:crypto"),{COLUMNS}=require("../src/partner-prizepicks-board.cjs"),L=require("../src/early-line-ledger.cjs");
const SPORTS=["NBA","NHL","NFL"],Q=15*60000,AGE=30*60000,MAX=32*1024*1024;
const PREFIX="morning/early-line-v1/watchlist-board-v1",SOURCE="partner-api.prizepicks.com";
const hash=b=>createHash("sha256").update(b).digest("hex"),digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),dt=Date.parse,enc=x=>Buffer.from(JSON.stringify(x)+"\n");
const base=t=>PREFIX+"/"+Math.floor(t/Q);
const iso=t=>new Date(t).toISOString();
function validateRows(sport,rows,observedAt){
 if(!Array.isArray(rows)||rows.length>25000)throw Error("fresh_board_rows");
 const ids=new Set();
 for(const r of rows){
  const o=L.fromPartnerTuple(sport,r,COLUMNS,observedAt);
  if(!o||ids.has(o.offerId))throw Error("fresh_board_offer");
  ids.add(o.offerId);
 }
}
async function write(a,key,b){
 await a.putIfAbsent(key,b);
 const got=await a.read(key,{missingOk:true});
 if(!Buffer.isBuffer(got)||!b.equals(got))throw Error("fresh_board_readback");
 return hash(got);
}
async function capture(a,{startedAt,observations,scopes,now=Date.now}){
 const t=dt(startedAt),b=base(t),end=now();
 if(!Number.isFinite(t)||end<t||end-t>=Q)throw Error("fresh_poll_clock");
 if(await a.read(b+"/manifest.json",{missingOk:true}))return {status:"slot_already_archived"};
 const entries=[];
 for(const sport of SPORTS){
  const matches=scopes.filter(s=>s.scope==="PrizePicks|"+sport),s=matches[0];
  if(matches.length!==1||s.status!=="ok"){
   entries.push({sport,status:"source_unavailable"});continue;
  }
  try{
   const obs=s.at,rows=observations.filter(o=>o.platform==="PrizePicks"&&o.sport===sport);
   if(!(t<=dt(obs)&&dt(obs)<=end)||!Number.isSafeInteger(s.sourceRows)||s.sourceRows<rows.length||s.pregame!==rows.length||
      rows.some(o=>o.observedAt!==obs))throw Error("fresh_scope_clock");
   const data=rows.map(o=>o.source);validateRows(sport,data,obs);
   const packet={kind:"restricted_early_line_pregame_partner_board_v1",source:SOURCE,sport,observedAt:obs,sourceRows:s.sourceRows,
    scope:"pregame_single_player_subset",originalAppVerified:false,columns:COLUMNS,rows:data};
   const bytes=enc(packet);if(bytes.length>MAX)throw Error("fresh_board_size");
   const d=hash(bytes);await write(a,b+"/"+sport+"-"+d+".json",bytes);
   entries.push({sport,status:"archive_readback_verified",observedAt:obs,readbackAt:iso(now()),sha256:d,count:data.length,sourceRows:s.sourceRows});
  }catch{entries.push({sport,status:"archive_unverified"});}
 }
 const manifest={kind:"restricted_early_line_watchlist_board_manifest_v1",startedAt,finishedAt:iso(now()),slot:Math.floor(t/Q),entries,paidRequests:0,rawRowsPublished:0};
 if(dt(manifest.finishedAt)-t>=Q)throw Error("fresh_poll_expired");
 await write(a,b+"/manifest.json",enc(manifest));
 return {status:"fresh_watchlist_board_readback_verified",entries:entries.map(({sport,status,count})=>({sport,status,count:count??0}))};
}
async function load(a,at,{onlySlot=null}={}){
 const now=dt(at);if(!Number.isFinite(now))throw Error("fresh_read_clock");
 for(let i=0;i<=(onlySlot===null?2:0);i++){
  const slot=onlySlot??Math.floor((now-i*Q)/Q),b=PREFIX+"/"+slot,raw=await a.read(b+"/manifest.json",{missingOk:true});
  if(!raw)continue;
  if(!Buffer.isBuffer(raw)||raw.length>64000)throw Error("fresh_manifest_size");
  const m=JSON.parse(raw);
  if(m.kind!=="restricted_early_line_watchlist_board_manifest_v1"||m.slot!==slot||base(dt(m.startedAt))!==b||
    !(dt(m.startedAt)<=dt(m.finishedAt)&&dt(m.finishedAt)<=now&&dt(m.finishedAt)-dt(m.startedAt)<Q)||m.paidRequests!==0||m.rawRowsPublished!==0||
    !Array.isArray(m.entries)||m.entries.length!==SPORTS.length||new Set(m.entries.map(x=>x.sport)).size!==SPORTS.length||!m.entries.every(x=>SPORTS.includes(x.sport)))throw Error("fresh_manifest_contract");
  const inputs=[],states={};
  for(const r of m.entries){
   const sport=r.sport;
   if(r.status!=="archive_readback_verified"){states[sport]=r.status==="source_unavailable"?"source_unavailable":"archive_unverified";continue;}
   if(!digest(r.sha256)||!(dt(m.startedAt)<=dt(r.observedAt)&&dt(r.observedAt)<=dt(r.readbackAt)&&dt(r.readbackAt)<=dt(m.finishedAt))||
      now-dt(r.observedAt)>AGE||!Number.isSafeInteger(r.count)||r.count<0||r.count>25000){states[sport]="stale_or_invalid_receipt";continue;}
   try{
    const bytes=await a.read(b+"/"+sport+"-"+r.sha256+".json",{missingOk:true});
    if(!Buffer.isBuffer(bytes)||bytes.length>MAX||hash(bytes)!==r.sha256)throw Error("fresh_board_digest");
    const d=JSON.parse(bytes);
    if(d.kind!=="restricted_early_line_pregame_partner_board_v1"||d.source!==SOURCE||d.sport!==sport||d.scope!=="pregame_single_player_subset"||
       d.originalAppVerified!==false||d.observedAt!==r.observedAt||d.sourceRows!==r.sourceRows||!Number.isSafeInteger(d.sourceRows)||d.sourceRows<r.count||
       JSON.stringify(d.columns)!==JSON.stringify(COLUMNS)||!Array.isArray(d.rows)||d.rows.length!==r.count)throw Error("fresh_board_contract");
    validateRows(sport,d.rows,r.observedAt);
    states[sport]=r.count?"verified":"verified_empty";
    if(r.count)inputs.push({platform:"PrizePicks",sport,r,d,sourceRun:null,lane:"early_line_watchlist",base:b});
   }catch{states[sport]="archive_unverified";}
  }
  // A newer failed/empty scope supersedes earlier observations; never look
  // backward for an offer that might have been removed or changed.
  return {status:"manifest_verified",manifestDigest:hash(raw),inputs,states};
 }
 return {status:"manifest_missing",inputs:[],states:{}};
}
// For grading confirmed posts only: recover the exact historical quote,
// never substitute a newer threshold. The old source receipt had to be
// retained within the same 30-minute eligibility window.
async function findArchived(a,p,now){
 const t=dt(p.observedAt),cutoff=Math.min(now,t+AGE);
 if(!Number.isFinite(t)||t>now||!digest(p.sourceDigest)||!SPORTS.includes(p.sport))return null;
 for(const slot of [Math.floor(t/Q),Math.floor(t/Q)-1]){
  try{
   const f=await load(a,iso(cutoff),{onlySlot:slot});
   const x=f.inputs.find(x=>x.sport===p.sport&&x.r.sha256===p.sourceDigest&&x.r.observedAt===p.observedAt);
   if(x)return x;
  }catch{}
 }
 return null;
}
module.exports={capture,load,base,SPORTS,findArchived};
