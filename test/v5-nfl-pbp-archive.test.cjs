"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {load,readDay}=require("../scripts/v5-nfl-pbp-archive.cjs"),P=require("../src/v5-nfl-pbp-context.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex"),root="morning/v5-nfl-pbp-v1/";
function archive(){
 const docs=new Map(),payloadReads=[];
 function put(day,{readback=day+"T18:30:00Z",padding=0,air=10,corrupt=false}={}){
  const players=Array.from({length:8},(_,i)=>({playerId:"00-0000001",team:"DAL",eventId:"old-"+i,startAt:new Date(Date.parse("2026-10-01T00:00:00Z")+i*86400000).toISOString(),targets:2,airTargets:2,airYards:(i<3?10:air)*2,reconciled:{targets:true}}));
  const packet={kind:P.KIND,season:2026,source:P.SOURCE+"2026.csv.gz",sourceDigest:"a".repeat(64),observedAt:day+"T18:00:00Z",teams:[],players,padding:"x".repeat(padding)};
  const raw=Buffer.from(JSON.stringify(packet)),digest=sha(raw),key=root+day+"/"+digest+".json";
  docs.set(root+day+"/receipt.json",Buffer.from(JSON.stringify({kind:"restricted_v5_nfl_pbp_receipt_v1",key,digest,readbackAt:readback})));
  docs.set(key,corrupt?Buffer.from("{}"):raw);
 }
 return {put,payloadReads,async read(key,{missingOk}={}){if(!key.endsWith("/receipt.json"))payloadReads.push(key);if(docs.has(key))return docs.get(key);if(missingOk)return null;throw Error("missing");}};
}
const offer=asOf=>({sport:"NFL",asOf,team:"DAL",opponent:"NYG",playerId:"00-0000001",eventId:"next",market:"receiving_yards",line:50.5});
const prior=Array.from({length:8},()=>({value:50}));
test("bounded NFL archive selection covers separated old and recent offer clocks before exhausting recent payload budget",async()=>{
 const a=archive();
 a.put("2026-11-01",{padding:2300000});
 for(let d=20;d<=27;d++)a.put("2026-11-"+d,{padding:2300000});
 const clocks=[offer("2026-11-02T20:00:00Z"),...Array.from({length:7},(_,i)=>offer("2026-11-"+(21+i)+"T20:00:00Z"))];
 const r=await load(a,clocks);
 assert.ok(r.diagnostics.bytes<=16000000);
 assert.ok(a.payloadReads.some(k=>k.includes("2026-11-01/")));
 assert.ok(r.forOffer(clocks[0],prior).nflObservedAirYardsTrend>0);
 assert.ok(r.forOffer(clocks.at(-1),prior).nflObservedAirYardsTrend>0);
 assert.equal(r.diagnostics.coveredClocks,8);
 assert.equal(r.diagnostics.budgetLimited,true);
});
test("skip after-offer same-day receipt without reading its payload; only newest valid live receipt",async()=>{
 const a=archive();a.put("2026-11-25");a.put("2026-11-26",{air:20});a.put("2026-11-27",{readback:"2026-11-27T23:00:00Z"});
 const g=offer("2026-11-27T20:00:00Z"),r=await load(a,[g]);
 assert.equal(r.packets.length,1);assert.equal(r.packets[0].readbackAt,"2026-11-26T18:30:00Z");
 assert.equal(a.payloadReads.length,1);assert.ok(r.forOffer(g,prior).nflObservedAirYardsTrend>0);
 assert.deepEqual(r.forOffer(offer("2026-12-10T20:00:00Z"),prior),{});
 assert.deepEqual(r.forOffer(offer("2026-11-25T20:00:00Z"),prior),{});
 assert.equal(r.diagnostics.lateReceipts,1);assert.equal(r.diagnostics.coveredClocks,1);
});
test("digest-invalid latest receipt is never admitted and may fall back to earlier exact valid receipt",async()=>{
 const a=archive();a.put("2026-11-26");a.put("2026-11-27",{corrupt:true});
 const r=await load(a,[offer("2026-11-27T20:00:00Z")]);
 assert.equal(r.diagnostics.unreadable,1);assert.equal(r.diagnostics.coveredClocks,1);
 assert.equal(r.packets.length,1);assert.equal(r.packets[0].readbackAt,"2026-11-26T18:30:00Z");
 await assert.rejects(readDay(a,"2026-11-27"),/nfl_pbp_digest/);
});

test("empty archive retains exact legacy summary and newest-first receipt keys across Pacific DST, with separate clock diagnostics",async()=>{
 const clocks=["2026-03-08T09:59:59Z","2026-03-08T10:00:00Z","2026-03-09T07:00:00Z","2026-11-01T08:59:59Z","2026-11-01T09:00:00Z","2026-12-21T20:00:00Z"];
 const rows=Array.from({length:10000},(_,i)=>offer(clocks[i%clocks.length]));
 const date=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
 const expected=new Set();for(const at of clocks)for(let i=0;i<=7;i++)expected.add(date(Date.parse(at)-i*86400000));
 const keys=[],r=await load({read:async k=>{keys.push(k);return null;}},rows);
 assert.deepEqual(keys,[...expected].sort().reverse().map(d=>root+d+"/receipt.json"));
 assert.deepEqual(r.diagnostics,{targetDates:expected.size,packets:0,unreadable:0,bytes:0,budgetLimited:false});
 assert.deepEqual(r.clockDiagnostics,{distinctOfferClocks:clocks.length,receipts:0,lateReceipts:0,eligibleClocks:0,coveredClocks:0,latestClockMatches:0});
 assert.deepEqual(r.forOffer(rows[0]),{});
});
