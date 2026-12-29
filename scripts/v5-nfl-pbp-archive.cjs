"use strict";
// Once daily, in the existing V5 role workflow and outside capture protection.
// Paid provider credits: zero. Restricted normalized readback, no raw public data.
const {createHash}=require("node:crypto"),{gunzipSync}=require("node:zlib");
const P=require("../src/v5-nfl-pbp-context.cjs"),dt=Date.parse,DAY=86400000,
 sha=b=>createHash("sha256").update(b).digest("hex"),prefix="morning/v5-nfl-pbp-v1/";
const pacificDate=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}),date=t=>pacificDate.format(new Date(t));
async function readReceipt(a,d){
 const b=await a.read(prefix+d+"/receipt.json",{missingOk:true});if(!b)return null;
 const r=JSON.parse(b);if(r.kind!=="restricted_v5_nfl_pbp_receipt_v1"||!/^([a-f0-9]{64})$/.test(r.digest??"")||r.key!==prefix+d+"/"+r.digest+".json"||!Number.isFinite(dt(r.readbackAt)))throw Error("nfl_pbp_receipt_contract");
 return r;
}
async function readPacket(a,r){
 const raw=await a.read(r.key);if(sha(raw)!==r.digest)throw Error("nfl_pbp_digest");
 const packet=JSON.parse(raw);if(!P.packetOK(packet)||!(dt(packet.observedAt)<=dt(r.readbackAt)))throw Error("nfl_pbp_packet_contract");
 return {...packet,readbackAt:r.readbackAt};
}
async function readDay(a,d){const r=await readReceipt(a,d);return r?readPacket(a,r):null;}
async function load(a,offers,{lookbackDays=7}={}){
 if(!Number.isSafeInteger(lookbackDays)||lookbackDays<0||lookbackDays>7)throw Error("nfl_pbp_lookback");
 const daysFor=t=>new Set(Array.from({length:lookbackDays+1},(_,i)=>date(t-i*DAY)));
 const clocks=[...new Set(offers.filter(r=>r.sport==="NFL"&&Number.isFinite(dt(r.asOf))).map(r=>dt(r.asOf)))].sort((a,b)=>a-b);
 const dates=new Map();for(const t of clocks)for(const d of daysFor(t)){if(!dates.has(d))dates.set(d,[]);dates.get(d).push(t);}
 const packets=[],retained=[],available=new Map(),diagnostics={targetDates:dates.size,distinctOfferClocks:clocks.length,receipts:0,lateReceipts:0,eligibleClocks:0,coveredClocks:0,latestClockMatches:0,packets:0,unreadable:0,bytes:0,budgetLimited:false};
 // Inspect only small immutable receipt metadata across the original date
 // scope before loading payloads. Newest-first payload reads used to spend
 // the whole 16MB cap on recent dates, even on receipts AFTER an offer.
 // Count distinct original clocks, never outcomes or repeated offer rows.
 const candidates=[];
 for(const [d,ts] of [...dates].sort((a,b)=>b[0].localeCompare(a[0]))){try{
  const r=await readReceipt(a,d);if(!r)continue;diagnostics.receipts++;
  const at=dt(r.readbackAt),eligible=ts.filter(t=>at<=t);
  if(!eligible.length){diagnostics.lateReceipts++;continue;}
  const c={d,r,at,eligible};candidates.push(c);
  for(const t of eligible){const old=available.get(t);if(!old||at>old.at||at===old.at&&d>old.d)available.set(t,c);}
 }catch{diagnostics.unreadable++;}}
 diagnostics.eligibleClocks=available.size;
 const selected=new Map();
 // Cover as many chronological cohorts as possible under the identical
 // payload cap. Once a clock is covered, favor its freshest eligible
 // receipt; a single-clock live request retains newest-first behavior.
 while(candidates.length){
  const ranked=candidates.map(c=>({c,uncovered:c.eligible.filter(t=>!selected.has(t)).length,improved:c.eligible.filter(t=>!selected.has(t)||selected.get(t).at<c.at||selected.get(t).at===c.at&&selected.get(t).d<c.d).length,latest:c.eligible.filter(t=>available.get(t)===c).length}))
    .filter(x=>x.improved>0).sort((a,b)=>b.uncovered-a.uncovered||b.latest-a.latest||b.improved-a.improved||b.c.at-a.c.at||b.c.d.localeCompare(a.c.d));
  if(!ranked.length)break;
  const {c}=ranked[0];candidates.splice(candidates.indexOf(c),1);
  try{const p=await readPacket(a,c.r),n=Buffer.byteLength(JSON.stringify(p));
   if(diagnostics.bytes+n>16e6){diagnostics.budgetLimited=true;break;}
   diagnostics.bytes+=n;packets.push(p);retained.push({c,lookup:P.lookup([p])});
   for(const t of c.eligible)if(!selected.has(t)||selected.get(t).at<c.at||selected.get(t).at===c.at&&selected.get(t).d<c.d)selected.set(t,c);
  }catch{diagnostics.unreadable++;}
 }
 retained.sort((a,b)=>b.c.at-a.c.at||b.c.d.localeCompare(a.c.d));
 packets.sort((a,b)=>dt(b.readbackAt)-dt(a.readbackAt));diagnostics.packets=packets.length;diagnostics.coveredClocks=selected.size;
 diagnostics.latestClockMatches=[...selected].filter(([t,c])=>available.get(t)===c).length;
 const lookupByCandidate=new Map(retained.map(x=>[x.c,x.lookup])),clockSet=new Set(clocks);
 // No cross-cohort stale fallback: each offer must be within its own
 // original lookback dates and after the digest-verified receipt clock.
 const forOffer=(g,rs)=>{
  if(g.sport!=="NFL"||!Number.isFinite(dt(g.asOf)))return {};
  const t=dt(g.asOf);
  if(clockSet.has(t)){const lookup=lookupByCandidate.get(selected.get(t));return lookup?lookup(g,rs):{};}
  const days=daysFor(t),entry=retained.find(({c})=>c.at<=t&&days.has(c.d));
  return entry?entry.lookup(g,rs):{};
 };
 // Keep the established empty-archive summary contract used by the evaluator.
 // Always expose explicit clock diagnostics to callers; include them in the
 // evaluator's counts-only summary when receipt metadata actually exists.
 const {distinctOfferClocks,receipts,lateReceipts,eligibleClocks,coveredClocks,latestClockMatches,...legacy}=diagnostics;
 const clockDiagnostics={distinctOfferClocks,receipts,lateReceipts,eligibleClocks,coveredClocks,latestClockMatches};
 return {packets,forOffer,diagnostics:receipts?diagnostics:legacy,clockDiagnostics};
}
async function capture(a,{now=()=>Date.now(),client=fetch,history,events,protect}={}){
 const t=now(),d=date(t);if(protect(t))return {status:"protected_window_skip",paidRequests:0};
 if(await readDay(a,d))return {status:"already_readback_verified",date:d,paidRequests:0};
 if(!events.some(e=>e.sport==="NFL"&&dt(e.startAt)>t&&dt(e.startAt)<t+7*DAY))return {status:"no_verified_upcoming_nfl_event",paidRequests:0};
 // Single attempt per day; do not repeatedly download even on failure.
 if(!await a.putIfAbsent(prefix+d+"/attempt.json",Buffer.from(JSON.stringify({at:new Date(t).toISOString()}))))return {status:"daily_attempt_already_claimed",paidRequests:0};
 const yr=new Date(t).getUTCFullYear(),season=new Date(t).getUTCMonth()<3?yr-1:yr,url=P.SOURCE+season+".csv.gz";
 const res=await client(url,{signal:AbortSignal.timeout(90000),redirect:"follow"});if(!res.ok)throw Error("nfl_pbp_source_unavailable");
 if(Number(res.headers?.get("content-length"))>35e6)throw Error("nfl_pbp_source_size");
 const raw=Buffer.from(await res.arrayBuffer());if(!raw.length||raw.length>35e6)throw Error("nfl_pbp_source_size");
 const observedAt=new Date(now()).toISOString(),data=P.aggregate(gunzipSync(raw,{maxOutputLength:180e6}),history(observedAt),observedAt);
 const packet={kind:P.KIND,season,source:url,attribution:"nflverse contributors; CC BY 4.0; normalized exact verified final game and reconciled player opportunity aggregates",observedAt,sourceDigest:sha(raw),sourceBytes:raw.length,...data};
 if(!P.packetOK(packet))throw Error("nfl_pbp_no_reconciled_rows");
 if(protect(now()))return {status:"protected_window_skip",paidRequests:0};
 const bytes=Buffer.from(JSON.stringify(packet)),digest=sha(bytes),key=prefix+d+"/"+digest+".json";
 await a.putIfAbsent(key,bytes);const checked=await a.read(key);if(!checked.equals(bytes))throw Error("nfl_pbp_readback_mismatch");
 const readbackAt=new Date(now()).toISOString(),receipt=Buffer.from(JSON.stringify({kind:"restricted_v5_nfl_pbp_receipt_v1",key,digest,readbackAt}));
 await a.putIfAbsent(prefix+d+"/receipt.json",receipt);if(!(await a.read(prefix+d+"/receipt.json")).equals(receipt))throw Error("nfl_pbp_receipt_readback_mismatch");
 return {status:"nfl_pbp_readback_verified",date:d,sourceBytes:raw.length,sourcePlays:data.accepted,teamGameRows:data.teams.length,playerGameRows:data.players.length,readbackAt,paidRequests:0};
}
if(require.main===module)(async()=>{
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),a=archiveFrom(process.env),S=require("./challenger-pregame-snapshot.cjs"),root=require("./build-current-prop-nfl-rush-context.cjs").ROOT;
 const {events}=await require("./current-independent-identity.cjs").read(a,new Date().toISOString());
 const result=await capture(a,{events,protect:S.protectedWindow,history:at=>require("./morning-paper-research.cjs").history(root,at,{sport:"NFL",context:true})});console.log(JSON.stringify(result));
})().catch(e=>{console.error(JSON.stringify({status:"nfl_pbp_capture_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"source_unclassified",paidRequests:0}));process.exitCode=1;});
module.exports={capture,load,readDay};
