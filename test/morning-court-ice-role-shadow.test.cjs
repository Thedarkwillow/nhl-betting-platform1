"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {validate,persist,readPacket,prepare}=require("../scripts/morning-court-ice-role-shadow.cjs");
const at="2026-11-29T17:23:43.921Z",readAt="2026-11-29T16:00:01.000Z",observedAt="2026-11-29T16:00:00.000Z";
function fixture(sport){
 const hockey=sport==="NHL",market=hockey?"sog":"points",role=hockey?"LW":"PG";
 const identifier=i=>(hockey?"202602":"00226")+String(i).padStart(hockey?4:5,"0");
 const opponents=["OPP","ABA","ABB","ABC","ABD","ABE","ABF","ABG","ABH"],rows=[];
 for(let i=1;i<=35;i++){
  const own=i<=8,op=i<=8?"ABC":i<=13?"OPP":opponents[1+(i%8)];
  const slots=hockey?[...Array(4).fill("LW"),...Array(4).fill("C"),...Array(4).fill("RW"),...Array(6).fill("D")]:["PG","SG","SF","PF","C"];
  for(const [j,position] of slots.entries())rows.push({eventId:identifier(i),playerId:own&&j===0?"111":String(200+j+i*100),
   position,team:own?"OWN":"TST",opponent:op,minutes:20, value:op==="OPP"?8:3,
   startAt:new Date(Date.UTC(2026,9,i,18)).toISOString()});
 }
 const doc={kind:"independent_court_ice_position_packet_v1",sport,observedAt,sourceDigests:["a".repeat(64)],rows};
 const offer={eventId:identifier(43),playerId:"111",sport,market,period:"full_game",team:"OWN",opponent:"OPP",line:3.5,startAt:"2026-11-29T18:00:00.000Z"};
 const events=[{sport,eventId:offer.eventId,startAt:offer.startAt,observedAt,teams:[{code:"OWN"},{code:"OPP"}],
  roster:[{playerId:"111",team:"OWN",position:hockey?"L":role}]}];
 return {doc,offer,events};
}
function store(){
 const m=new Map();
 return {m,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},
  read:async(k,{missingOk=false}={})=>{if(m.has(k))return m.get(k);if(missingOk)return null;throw Error("missing");}};
}
for(const sport of ["NBA","NHL"])test(sport+" uses proven full position cohorts and retains immutable readback",async()=>{
 const {doc,offer,events}=fixture(sport),bucket=store(),raw=Buffer.from(JSON.stringify(doc));
 const rr=await persist(raw,bucket,()=>readAt);
 a.equal(rr.games,35);a.equal(rr.rawRowsPublished,0);
 a.equal((await persist(raw,bucket,()=>readAt)).status,"daily_position_packet_already_retained");
 a.equal(await readPacket(bucket,sport,observedAt),null);
 const d=await readPacket(bucket,sport,at),f=prepare(d,at,events);
 const r=f(offer);
 a.equal(r.opponentGames,5);a.ok(r.positionFactor>1);a.equal(r.approved,false);
 a.equal(r.probability.tie,0);
 a.equal(f({...offer,period:"first_half"}),null);
 a.equal(prepare(d,at,[{...events[0],roster:[{playerId:"111",team:"OWN",position:"F"}]}])(offer),null);
 a.equal(prepare({...d,readbackAt:"2026-11-29T19:00:00Z"},at,events)(offer),null);
 a.throws(()=>validate({...doc,rows:doc.rows.slice(1)}),/incomplete_position_side/);
 const packetKey=[...bucket.m.keys()].find(k=>k.endsWith(rr.sha256+".json"));
 bucket.m.set(packetKey,Buffer.from("corruption"));
 await a.rejects(readPacket(bucket,sport,at),/bad_position_packet_digest/);
});

test("role packet diagnostics distinguish missing, late, invalid clock, corrupt and read failure without weakening replay",async()=>{
 const {doc}=fixture("NBA"),bucket=store(),diag={};
 a.equal(await readPacket(bucket,"NBA",at,{diagnostics:diag}),null);
 a.deepEqual(diag,{rolePacketReceiptMissing:16});
 const raw=Buffer.from(JSON.stringify(doc)),r=await persist(raw,bucket,()=>readAt);
 const late={};a.equal(await readPacket(bucket,"NBA",observedAt,{diagnostics:late}),null);
 a.deepEqual(late,{rolePacketReceiptMissing:15,rolePacketReceiptLate:1});
 const good={};a.ok(await readPacket(bucket,"NBA",at,{diagnostics:good}));
 a.deepEqual(good,{rolePacketReceiptMissing:1,rolePacketVerified:1});
 const receiptKey=[...bucket.m.keys()].find(k=>k.endsWith("/receipt.json")),receipt=bucket.m.get(receiptKey);
 bucket.m.set(receiptKey,Buffer.from(JSON.stringify({...JSON.parse(receipt),readbackAt:"unverified"})));
 const badClock={};await a.rejects(readPacket(bucket,"NBA",at,{diagnostics:badClock}),/bad_position_receipt/);
 a.equal(badClock.rolePacketReceiptClockInvalid,1);a.equal(badClock.rolePacketVerified,undefined);
 bucket.m.set(receiptKey,Buffer.from("{"));const badReceipt={};
 await a.rejects(readPacket(bucket,"NBA",at,{diagnostics:badReceipt}));a.equal(badReceipt.rolePacketReceiptInvalid,1);
 bucket.m.set(receiptKey,receipt);
 const bodyKey=[...bucket.m.keys()].find(k=>k.endsWith(r.sha256+".json"));
 bucket.m.delete(bodyKey);const missingBody={};
 const strictArchive={read:async(k,{missingOk=false}={})=>{if(!bucket.m.has(k)&&!missingOk)throw Error("fixture 404");return bucket.m.get(k)??null;}};
 await a.rejects(readPacket(strictArchive,"NBA",at,{diagnostics:missingBody}),/missing_position_packet/);a.equal(missingBody.rolePacketPayloadMissing,1);a.equal(missingBody.rolePacketArchiveReadFailed,undefined);
 const badDigest={};bucket.m.set(bodyKey,Buffer.from("corrupt"));
 await a.rejects(readPacket(bucket,"NBA",at,{diagnostics:badDigest}),/bad_position_packet_digest/);a.equal(badDigest.rolePacketDigestInvalid,1);
 const unavailable={};await a.rejects(readPacket({read:async()=>{throw Error("fixture unavailable");}},"NBA",at,{diagnostics:unavailable}),/fixture unavailable/);a.equal(unavailable.rolePacketArchiveReadFailed,1);
});
