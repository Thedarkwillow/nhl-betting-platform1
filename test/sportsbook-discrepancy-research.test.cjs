"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const X=require("../src/sportsbook-discrepancy-research.cjs");
test("margin removal and exact-line consensus, never later quotes",()=>{
 a.ok(Math.abs(X.devig(1.8,2.0)-0.5263)<1e-3);
 const g=[];const quotes=[];
 for(let i=0;i<40;i++){const asOf="2026-12-1"+(i%3)+"T14:00:00Z";
  g.push({platform:"PrizePicks",sport:"NBA",market:"points",eventId:"e"+i,playerId:"p"+i,line:20.5,tier:"standard",asOf,outcome:i%4?"higher":"lower",probability:{higher:0.55,lower:0.45,tie:0},baseline:{higher:0.5,lower:0.5,tie:0}});
  quotes.push({sport:"NBA",market:"points",eventId:"e"+i,playerId:"p"+i,book:"draftkings",line:20.5,overPrice:1.6,underPrice:2.3,observedAt:asOf.replace("14:00","13:35")});
  quotes.push({sport:"NBA",market:"points",eventId:"e"+i,playerId:"p"+i,book:"fanduel",line:20.5,overPrice:3,underPrice:1.3,observedAt:asOf.replace("14:00","15:00")});}
 const s=X.study(g,quotes);
 a.equal(s.rowsWithExactLineQuote,40);a.equal(s.identicalRowComparison.all.sportsbook.n,40);
 a.ok(s.identicalRowComparison.all.sportsbook.brier<s.identicalRowComparison.all.historical.brier);
 a.equal(s.followTheBooks["bookLean>=0.05"].hitRate,0.75);
 a.ok(X.validatePublic(X.report(g,quotes,{generatedAt:"x",quoteSources:{}})));
});
test("Underdog variant implied probability from multipliers",()=>{
 a.ok(Math.abs(X.underdogImplied({platform:"Underdog",nativeOffer:{selections:[{side:"higher",payoutMultiplier:0.8},{side:"lower",payoutMultiplier:1.2}]}})-0.6)<1e-9);
 a.equal(X.underdogImplied({platform:"Underdog",nativeOffer:{selections:[{side:"higher",payoutMultiplier:1},{side:"lower",payoutMultiplier:1}]}}),null);
});
test("Underdog variant price applied to the matching PrizePicks Standard offer, same slot only",()=>{
 const base={sport:"NHL",market:"sog",eventId:"e",playerId:"p",line:2.5,slot:"06",asOf:"2026-12-10T14:00:00Z",outcome:"higher",probability:{higher:0.5,lower:0.5}};
 const g=[{...base,platform:"Underdog",tier:"native_variant",nativeOffer:{selections:[{side:"higher",payoutMultiplier:0.8},{side:"lower",payoutMultiplier:1.2}]}},{...base,platform:"PrizePicks",tier:"standard"},
  {...base,eventId:"f",platform:"PrizePicks",tier:"standard"}];
 const s=X.study(g,[]);a.equal(s.underdogVariantOnPrizePicksStandard.rows,1);a.equal(s.underdogVariantOnPrizePicksStandard.followUnderdogLean05.hitRate,1);
});
test("cached quote identities equal a fresh read at every clock and keep each clock's own cutoff",async()=>{
 const {identityReader}=require("../scripts/report-sportsbook-discrepancy.cjs"),{build}=require("../scripts/build-current-prop-identity-context.cjs");
 const {ROOT}=require("../scripts/build-current-prop-nfl-rush-context.cjs"),{asOfIdentity}=require("../scripts/current-independent-identity.cjs");
 const {createHash}=require("node:crypto"),clocks=["2026-12-20T13:36:00.000Z","2026-11-28T21:07:54.806Z","2026-12-20T16:36:00.000Z"];
 // One archived roster packet, available only from its receipt clock.
 const event={sport:"NHL",eventId:"x1",startAt:"2026-12-20T23:00:00.000Z",observedAt:"2026-12-20T14:00:00.000Z",identityProofs:["a".repeat(64),"b".repeat(64)],
  teams:[{code:"BOS",homeAway:"home"},{code:"NYR",homeAway:"away"}],roster:[{playerId:"1",team:"BOS",name:"A"}]};
 const raw=Buffer.from(JSON.stringify({kind:"restricted_current_independent_identity_v1",capturedAt:"2026-12-20T14:00:00.000Z",events:[event],sourceProofs:[]})),h=createHash("sha256").update(raw).digest("hex");
 const base="morning/current-independent-identity-v1/2026-12-20/early",files=new Map([[base+"/"+h+".json",raw],
  [base+"/receipt.json",Buffer.from(JSON.stringify({kind:"current_identity_receipt_v1",date:"2026-12-20",slot:"early",sha256:h,readbackAt:"2026-12-20T14:01:00.000Z"}))]]);
 let calls=0,fail=true;const archive={read:async k=>{calls++;return files.get(k)??null;}};
 const cached=identityReader(archive);let seen=0,local=0;
 for(const sport of ["NHL","NBA"])for(const at of clocks){
  const fresh=(await asOfIdentity(archive,at,{local:()=>build(ROOT,at,{sport}).events})).events;
  a.deepEqual(await cached(at,sport),fresh);seen+=fresh.filter(e=>e.eventId==="x1").length;local+=fresh.filter(e=>e.eventId!=="x1").length;
 }
 a.equal(seen,2);a.ok(local>10);
 const before=calls;await cached(clocks[0],"NHL");a.equal(calls,before);
 // A failed archive read is retried by the next clock instead of being remembered.
 const flaky=identityReader({read:async k=>{if(fail)throw Error("r2_transport_failed");return files.get(k)??null;}});
 a.equal((await flaky(clocks[2],"NHL")).some(e=>e.eventId==="x1"),false);fail=false;
 a.equal((await flaky(clocks[2],"NHL")).some(e=>e.eventId==="x1"),true);
});
