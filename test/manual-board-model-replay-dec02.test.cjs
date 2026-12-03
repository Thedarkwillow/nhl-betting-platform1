"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{readScope,nbaExisting,pinned}=require("../scripts/manual-board-model-replay-dec02.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs");
const at="2026-12-02T17:11:32.298Z",base="morning/manual-recovery/2026-12-02/v2",enc=x=>Buffer.from(JSON.stringify(x)+"\n");
test("manual archive reader checks source contract, receipt digest and exact count",async()=>{
 const d={kind:"manual_native_underdog_observation_v1",source:"https://api.underdogfantasy.com/v1/over_under_lines",sport:"NBA",observedAt:at,httpDate:at,sourceDigest:"a".repeat(64),originalAppVerified:false,rows:[{offerId:"x"}]},body=enc(d),hash=sha(body);
 const r={platform:"Underdog",sport:"NBA",count:1,observedAt:at,readbackAt:at,sha256:hash,status:"manual_archive_readback_verified"},s={startedAt:at,scopes:[r]},m=new Map([[base+"/Underdog/NBA-receipt.json",enc(r)],[base+"/Underdog/NBA-"+hash+".json",body]]);
 const vault={read:async k=>m.get(k)??null};
 a.equal((await readScope(vault,["Underdog","NBA",1,hash],s)).d.rows.length,1);
 m.set(base+"/Underdog/NBA-"+hash+".json",enc({...d,rows:[]}));await a.rejects(readScope(vault,["Underdog","NBA",1,hash],s),/digest/);
 a.equal(pinned.reduce((n,x)=>n+x[2],0),10536);
});
test("NBA archive recovery never calls a provider and distinguishes missing receipt",async()=>{const calls=[];const r=await nbaExisting({read:async k=>{calls.push(k);return null;}});a.equal(calls.length,2);a.ok(r.every(x=>x.status==="no_verified_partner_receipt"));});

test("verified restricted identity contexts keep packet availability and exact join diagnostics",async()=>{
 const {identityContext,diagnostics}=require("../scripts/manual-board-model-replay-dec02.cjs");
 const startAt="2026-12-04T01:15:00Z",before="2026-12-02T17:00:00Z",after="2026-12-02T17:20:00Z";
 const e={sport:"NFL",eventId:"event",observedAt:before,startAt,teams:[{code:"KC",homeAway:"home"},{code:"LAR",homeAway:"away"}],roster:[{playerId:"p",team:"KC",name:"Example Player",position:"RB"}],identityProofs:["a".repeat(64),"b".repeat(64)]};
 const docs=[before,after].map(computedAt=>enc({kind:"independent_dfs_identity_replay_context_v1",sourceRun:46724091869,computedAt,events:[e]}));
 const hashes=docs.map(sha), mem={read:async k=>docs[hashes.indexOf(k.split("replay-identity-")[1].replace(".json",""))]};
 const q=await identityContext(mem,at,{local:()=>[],read:async()=>({events:[],digests:[]}),cached:async()=>({reusedIdentityDigests:hashes})});
 a.equal(q.events.length,1);a.equal(q.events[0].observedAt,before);
 const offer={offerId:"o",providerPlayerId:"native",providerEventId:"native-event",market:"rushing_yards",identity:{sport:"NFL",player:"Example Player",team:"KC",opponent:"LAR",startAt,observedAt:at,position:"RB"}};
 const d=diagnostics([offer],"NFL",q.events,at);
 a.equal(d.matched,1);a.equal(d.byMarket.rushing_yards.matched,1);
 const missing=diagnostics([offer],"NFL",[],at);a.equal(missing.counts.identity_event_not_matched,1);
});

test("alternate research keeps exact offered sides, original identities and past-only statistics",()=>{
 const {fromPartner}=require("../scripts/morning-paper-research.cjs"),{COLUMNS}=require("../src/partner-prizepicks-board.cjs");
 const {tierResearch}=require("../src/archived-tier-threshold-research.cjs");
 const startAt="2026-12-02T22:30:00Z",r={projectionId:"o",providerPlayerId:"np",providerGameId:"ng",player:"Example Player",team:"BOS",opponent:"NYR",market:"Shots on Goal",period:"full_game",tier:"goblin",line:1.5,offeredWagerTypes:"under_or_over",status:"pre_game",combo:false,inGame:false,isLive:false,eventStartsAt:startAt,lineUpdatedAt:at};
 const tuple=x=>COLUMNS.map(k=>x[k]??null);
 a.deepEqual(fromPartner("NHL",[tuple(r)],at),[{}]);
 const g=fromPartner("NHL",[tuple(r)],at,{allTiers:true})[0];
 a.equal(g.tier,"goblin");a.deepEqual(g.sides,["Higher"]);
 a.deepEqual(fromPartner("NHL",[tuple({...r,offeredWagerTypes:"under"})],at,{allTiers:true}),[{}]);
 const offer={...g,platform:"PrizePicks",sport:"NHL",playerId:"p",eventId:"current",team:"BOS",opponent:"NYR",startAt};
 const hist=Array.from({length:9},(_,i)=>({sport:"NHL",market:"sog",playerId:"p",eventId:"old"+i,value:i%3,startAt:new Date(Date.parse(at)-(i+2)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+1)*86400000).toISOString(),officialFinal:true,season:2026,opponent:"NYR",workload:{unit:"ice_minutes",value:15}}));
 hist.push({...hist[0],eventId:"future",availableAt:startAt,value:99});
 const q=tierResearch([offer,{...offer,tier:"demon",offerId:"other",line:4.5}],hist,at);
 a.equal(q.rows.length,2);a.equal(q.rows[0].historyFeatures.allAvailable.n,9);a.equal(q.rows[0].headToHead.n,9);
 a.equal(q.rows[0].historicalSeasons["2026"].n,9);a.deepEqual(Object.keys(q.rows[0].offeredSideMass),["Higher"]);
 a.ok(q.rows[0].estimatedOutcomeMass.higher>q.rows[1].estimatedOutcomeMass.higher);
 a.equal(q.rows[0].modelCalibrated,false);a.equal(q.rows[0].entryPayoutVerified,false);
 a.equal(tierResearch([{...offer,sides:["Higher","Lower"]}],hist,at).rows.length,0);
});
test("native Underdog variants retain actual side IDs and multipliers without recoding tier or payout",()=>{
 const {offers}=require("../scripts/morning-underdog-paper-input.cjs");
 const startAt="2026-12-02T22:30:00Z",r={offerId:"offer",providerPlayerId:"player",providerEventId:"event",
  identity:{sport:"NHL",player:"Example Player",team:"BOS",opponent:"NYR",startAt,observedAt:at},
  scope:{market:"sog",period:"full_game"},native:{sourceMarket:"shots",displayMarket:"Shots on Goal",threshold:1.5,startAt,updatedAt:at,expiresAt:null,lineType:"alternate",sides:[{id:"side",side:"higher",payoutMultiplier:.75}]}};
 const d={sport:"NHL",at,rows:[r]};
 a.equal(offers(d,at,"NHL").length,0);
 const x=offers(d,at,"NHL",{allTiers:true})[0];
 a.equal(x.tier,"native_variant");a.deepEqual(x.sides,["Higher"]);a.equal(x.nativeOffer.selections[0].payoutMultiplier,.75);
 a.equal(x.nativeOffer.variantStatus,"unqualified_native_line_type");
 a.equal(offers({...d,rows:[{...r,native:{...r.native,sides:[{id:"side",side:"higher",payoutMultiplier:null}]}}]},at,"NHL",{allTiers:true}).length,0);
});
