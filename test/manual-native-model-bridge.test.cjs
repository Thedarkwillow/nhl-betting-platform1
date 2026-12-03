"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {run,readScope}=require("../scripts/manual-native-model-bridge.cjs");
const {sha}=require("../scripts/morning-board-identity-join.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const at="2026-12-03T17:28:24.220Z",readback="2026-12-03T17:28:25.748Z",evaluated="2026-12-03T19:30:00Z",startAt="2026-12-04T00:00:00Z",base="morning/manual-recovery/2026-12-03/v1";
const enc=x=>Buffer.from(JSON.stringify(x)+"\n");
function fixture(){
 const row={projectionId:"o",providerPlayerId:"np",providerGameId:"ng",player:"Example Player",team:"BOS",opponent:"NYR",market:"Shots on Goal",period:"full_game",tier:"standard",line:2.5,offeredWagerTypes:"under_or_over",status:"pre_game",combo:false,inGame:false,isLive:false,eventStartsAt:startAt,lineUpdatedAt:at};
 const rows=[row,{...row,projectionId:"g",tier:"goblin",line:1.5},{...row,projectionId:"d",tier:"demon",line:4.5}].map(x=>COLUMNS.map(k=>x[k]??null));
 const doc={kind:"manual_direct_partner_observation_v1",source:"partner-api.prizepicks.com",sport:"NHL",observedAt:at,columns:COLUMNS,rows,originalAppVerified:false};
 const raw=enc(doc),digest=sha(raw),m={date:"2026-12-03",version:"v1",runId:"123",sport:"NHL",count:3,digest};
 const receipt={platform:"PrizePicks",sport:"NHL",count:3,observedAt:at,readbackAt:readback,sha256:digest,status:"manual_archive_readback_verified"};
 const summary={kind:"manual_board_recovery_receipt_v1",trigger:"push",originalSlot:null,scheduledCaptureVerified:false,paidRequests:0,rawRowsPublished:0,status:"manual_recovery_evaluated",startedAt:at,scopes:[receipt]};
 const data=new Map([[base+"/summary.json",enc(summary)],[base+"/claim.json",enc({at,runId:"123"})],[base+"/PrizePicks/NHL-receipt.json",enc(receipt)],[base+"/PrizePicks/NHL-"+digest+".json",raw]]);
 const archive={read:async k=>data.get(k)??null,putIfAbsent:async(k,b)=>{if(data.has(k))return false;data.set(k,b);return true;}};
 const events=[{sport:"NHL",eventId:"g-current",observedAt:"2026-12-03T17:00:00Z",startAt,source:"Independent schedule and roster archive",teams:[{code:"BOS",homeAway:"home"},{code:"NYR",homeAway:"away"}],roster:[{playerId:"official-p",team:"BOS",name:"Example Player"}]}];
 const hist=Array.from({length:9},(_,i)=>({sport:"NHL",market:"sog",playerId:"official-p",eventId:"old-"+i,startAt:new Date(Date.parse(at)-(i+2)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+1)*86400000).toISOString(),officialFinal:true,value:3,season:2026,opponent:"NYR",workload:{unit:"ice_minutes",value:15}}));
 const opts={m,clock:()=>evaluated,revision:"a".repeat(40),loadIdentities:async t=>{a.equal(t,at);return {events,diagnostics:{}};},loadHistory:(_root,t)=>{a.equal(t,at);return [...hist,{...hist[0],eventId:"future",availableAt:evaluated,value:0}];}};
 return {archive,data,m,opts,events,receipt,summary};
}
test("native manual archive reaches all tiers and standard model, but not a current or scheduled freeze",async()=>{
 const {archive,data,opts}=fixture(),x=await run(archive,opts);
 a.equal(x.archivedRows,3);a.equal(x.matchedOffers,3);a.equal(x.historyReady,3);a.equal(x.standardModelRows,1);a.equal(x.rankedResearchSides,4);
 a.equal(x.currentBoardFresh,false);a.equal(x.currentQualifiedPicks,0);a.equal(x.prospectiveFreeze,false);a.equal(x.modelApproved,false);
 a.equal(x.providerRequests,0);a.equal(x.rawRowsPublished,0);a.ok(!JSON.stringify(x).includes("Example Player"));
 const key=[...data.keys()].find(k=>k.includes("/model-research-v1/"));
 const d=JSON.parse(data.get(key));a.equal(d.rankedRows[0].historyFeatures.allAvailable.n,9);a.equal(d.standardRows[0].replayAsOf,at);
 a.equal(d.rankedRows.filter(x=>x.tier==="goblin").length,1);a.equal(d.rankedRows.find(x=>x.tier==="goblin").side,"Higher");
 a.equal(d.positiveParticipationVerified,false);a.ok(![...data.keys()].some(k=>k.includes("/paper-cal-v1/")));
});
test("wrong digest, future readback or mismatched claim fails before model evaluation",async()=>{
 const {archive,data,m}=fixture();
 await a.rejects(readScope(archive,m,"2026-12-03T17:28:24.500Z"),/invalid_manual_receipt/);
 data.set(base+"/PrizePicks/NHL-"+m.digest+".json",enc({rows:[]}));await a.rejects(readScope(archive,m,evaluated),/invalid_manual_digest/);
 data.set(base+"/claim.json",enc({at,runId:"999"}));await a.rejects(readScope(archive,m,evaluated),/invalid_manual_receipt/);
});
test("later roster evidence cannot backdate match or model rows",async()=>{
 const {archive,opts,events}=fixture(),x=await run(archive,{...opts,loadIdentities:async()=>({events:events.map(e=>({...e,observedAt:evaluated})),diagnostics:{}})});
 a.equal(x.matchedOffers,0);a.equal(x.historyReady,0);a.equal(x.currentQualifiedPicks,0);
});
