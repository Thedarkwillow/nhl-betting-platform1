"use strict";
// Once daily, in the existing V5 role workflow and outside capture protection.
// Paid provider credits: zero. Restricted normalized readback, no raw public data.
const {createHash}=require("node:crypto"),{gunzipSync}=require("node:zlib");
const P=require("../src/v5-nfl-pbp-context.cjs"),dt=Date.parse,DAY=86400000,
 sha=b=>createHash("sha256").update(b).digest("hex"),prefix="morning/v5-nfl-pbp-v1/";
const date=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
async function readDay(a,d){
 const b=await a.read(prefix+d+"/receipt.json",{missingOk:true});if(!b)return null;
 const r=JSON.parse(b);if(r.kind!=="restricted_v5_nfl_pbp_receipt_v1"||!/^([a-f0-9]{64})$/.test(r.digest??"")||r.key!==prefix+d+"/"+r.digest+".json")throw Error("nfl_pbp_receipt_contract");
 const raw=await a.read(r.key);if(sha(raw)!==r.digest)throw Error("nfl_pbp_digest");
 const packet=JSON.parse(raw);if(!P.packetOK(packet)||!(dt(packet.observedAt)<=dt(r.readbackAt)))throw Error("nfl_pbp_packet_contract");
 return {...packet,readbackAt:r.readbackAt};
}
async function load(a,offers,{lookbackDays=7}={}){
 const dates=new Set();for(const r of offers)if(r.sport==="NFL"&&Number.isFinite(dt(r.asOf)))for(let i=0;i<=lookbackDays;i++)dates.add(date(dt(r.asOf)-i*DAY));
 const packets=[],diagnostics={targetDates:dates.size,packets:0,unreadable:0,bytes:0,budgetLimited:false};
 for(const d of [...dates].sort().reverse()){try{const p=await readDay(a,d);if(p){const n=Buffer.byteLength(JSON.stringify(p));if(diagnostics.bytes+n>16e6){diagnostics.budgetLimited=true;break;}diagnostics.bytes+=n;packets.push(p);}}catch{diagnostics.unreadable++;}}
 packets.sort((a,b)=>dt(b.readbackAt)-dt(a.readbackAt));diagnostics.packets=packets.length;
 return {packets,forOffer:P.lookup(packets),diagnostics};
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
