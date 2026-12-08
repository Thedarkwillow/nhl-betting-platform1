"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {run,reconstruct,summarize,reconcileOfficial}=require("../scripts/collect-nhl-special-teams.cjs");
const pbp={homeTeam:{id:1},awayTeam:{id:2},plays:[
 {typeDescKey:"period-start",periodDescriptor:{number:1,periodType:"REG"},timeInPeriod:"00:00"},
 {typeDescKey:"penalty",periodDescriptor:{number:1,periodType:"REG"},timeInPeriod:"05:00",details:{eventOwnerTeamId:2,typeCode:"MIN",duration:2}},
 {typeDescKey:"shot-on-goal",periodDescriptor:{number:1,periodType:"REG"},timeInPeriod:"05:30",situationCode:"1451"},
 {typeDescKey:"period-end",periodDescriptor:{number:1,periodType:"REG"},timeInPeriod:"20:00"}]};
const shifts=[{playerId:10,teamId:1,period:1,startTime:"04:50",endTime:"05:50"},{playerId:20,teamId:2,period:1,startTime:"05:10",endTime:"05:40"},{playerId:30,teamId:9,period:1,startTime:"00:00",endTime:"00:10"}];
test("reconstruct attributes PP to the home skater and PK to the away skater, ignoring unknown teams",()=>{
 const r=reconstruct(pbp,shifts);const by=Object.fromEntries(r.players.map(p=>[p.playerId,p]));
 assert.equal(by[10].pp,50);assert.equal(by[10].ev,10);assert.equal(by[20].pk,30);assert.equal(by[30],undefined);assert.equal(r.situation.agree,1);
});
test("collection reports failures by class and never claims official reconciliation",async()=>{
 const client=async()=>({ok:false,status:503});
 const r=await run("/nonexistent",{client,ids:["2024020001"]});
 assert.deepEqual(r.failures,{http_503:1});assert.equal(r.officialTotalsReconciled,false);assert.equal(summarize(r).games,0);
});
test("official reconciliation counts exact, near and missing players",()=>{
 const o=new Map([[1,{pp:60,sh:0}],[2,{pp:0,sh:31}]]);
 const r=reconcileOfficial([{playerId:1,pp:60,pk:0},{playerId:2,pp:0,pk:30},{playerId:3,pp:5,pk:0}],o);
 assert.deepEqual([r.matched,r.exact,r.within2s,r.missingOfficial],[2,1,2,1]);assert.equal(r.meanAbsSeconds,0.5);
});
test("rate limiting stops the collection instead of hammering the official API",async()=>{
 let calls=0;const client=async()=>{calls++;return {ok:false,status:429};};
 const r=await run("/x",{client,ids:["2024020001","2024020002","2024020003"]});
 assert.equal(calls,1);assert.deepEqual(r.failures,{http_429:1});
});
test("goalies are excluded from the skater reconciliation and counted; unknown positions stay visible",()=>{
 const r=reconcileOfficial([{playerId:1,pos:"C",pp:10,pk:0},{playerId:2,pos:"G",pp:0,pk:0},{playerId:3,pos:null,pp:5,pk:0}],new Map([[1,{pp:10,sh:0}]]));
 assert.deepEqual([r.goaliesExcluded,r.unknownPosition,r.matched,r.missingOfficial],[1,1,1,1]);
});
test("incomplete shift pagination reports counts-only diagnostics",async()=>{
 const client=async u=>{const s=String(u);if(s.includes("play-by-play"))return {ok:true,arrayBuffer:async()=>Buffer.from(JSON.stringify(pbp))};
  if(s.includes("shiftcharts"))return {ok:true,arrayBuffer:async()=>Buffer.from(JSON.stringify({total:3,data:s.includes("start=0")?[{id:1,gameId:2024020001,playerId:1,period:1,typeCode:517,startTime:"00:00",endTime:"00:30",duration:"00:30"}]:[]}))};
  return {ok:false,status:404};};
 const r=await run("/x",{client,ids:["2024020001"]});
 assert.equal(r.diagnostics.length,1);assert.deepEqual([r.diagnostics[0].total,r.diagnostics[0].loaded,r.diagnostics[0].pages],[3,1,2]);
});
const {runArchive,gameKey}=require("../scripts/collect-nhl-special-teams.cjs");
function fakeArchive(){const m=new Map();return {m,read:async(k,o)=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}};}
const j=o=>({ok:true,arrayBuffer:async()=>Buffer.from(JSON.stringify(o))});
const fin={...pbp,gameState:"OFF"};
const sh=id=>({total:1,data:[{id:7,gameId:id,playerId:10,teamId:1,period:1,typeCode:517,startTime:"04:50",endTime:"05:50",duration:"01:00"}]});
const toi={total:1,data:[{playerId:10,ppTimeOnIce:50,shTimeOnIce:0}]};
function mkClient(ids){return async u=>{u=String(u);const id=Number((u.match(/(\d{10})/)||[])[1]);
 if(u.includes("play-by-play"))return ids.has(id)?j(fin):j({...pbp,gameState:"FUT"});
 if(u.includes("shiftcharts"))return j(sh(id));if(u.includes("timeonice"))return j(toi);return {ok:false,status:404};};}
test("archive run stores a final game once, never re-requests it, and ends a season frontier after two non-final games",async()=>{
 const archive=fakeArchive(),ids=new Set([2026020001]);
 const r=await runArchive({archive,client:mkClient(ids),seasons:[2026],delayMs:0,maxGames:5});
 assert.equal(r.stored,1);assert.equal(r.notFinal,2);assert.equal(archive.m.size,1);
 const rec=JSON.parse(archive.m.get(gameKey(2026020001)));assert.equal(rec.reconciliation.exact,1);
 const again=await runArchive({archive,client:mkClient(ids),seasons:[2026],delayMs:0,maxGames:5});
 assert.equal(again.stored,0);assert.equal(again.alreadyArchived,1);
});
test("archive run does not store games whose shift chart is not yet published, and stops on 429",async()=>{
 const archive=fakeArchive();
 const empty=async u=>String(u).includes("play-by-play")?j(fin):String(u).includes("shiftcharts")?j({total:0,data:[]}):{ok:false,status:404};
 const r=await runArchive({archive,client:empty,seasons:[2026],delayMs:0,maxGames:2,maxRequests:6});
 assert.equal(r.stored,0);assert.ok(r.shiftsNotPublished>=1);assert.equal([...archive.m.keys()].filter(k=>!k.includes("/noshifts/")).length,0);
 const lim=await runArchive({archive:fakeArchive(),client:async()=>({ok:false,status:429}),seasons:[2026],delayMs:0});
 assert.equal(lim.stoppedBy,"http_429");assert.equal(lim.requests,1);
});

test("unpublished shift charts are rechecked only after 3 days, and a streak of 10 yields the budget to the next season",async()=>{
 const archive=fakeArchive();let calls=0;
 const client=async u=>{u=String(u);calls++;const id=Number((u.match(/(\d{10})/)||[])[1]);
  if(u.includes("play-by-play"))return id<2025020000||id<2026020013?j(fin):j({...pbp,gameState:"FUT"});
  if(u.includes("shiftcharts"))return id>=2026000000?j({total:0,data:[]}):j(sh(id));if(u.includes("timeonice"))return j(toi);return {ok:false,status:404};};
 const t0="2026-12-08T12:00:00Z";
 const r=await runArchive({archive,client,seasons:[2026,2025],delayMs:0,maxGames:2,maxRequests:200,now:()=>t0});
 assert.deepEqual(r.seasonsSkippedForUnpublishedShifts,[2026]);assert.equal(r.shiftsNotPublished,10);assert.equal(r.stored,2);assert.equal(r.perSeason[2025].stored,2);
 // Next day: the 10 markers are honoured without requests and the season is skipped again.
 calls=0;const r2=await runArchive({archive,client,seasons:[2026,2025],delayMs:0,maxGames:1,maxRequests:200,now:()=>"2026-12-09T12:00:00Z"});
 assert.equal(r2.recentlyUnpublishedSkipped,10);assert.equal(r2.shiftsNotPublished,0);assert.deepEqual(r2.seasonsSkippedForUnpublishedShifts,[2026]);
 // After 3 days the games are rechecked.
 const r3=await runArchive({archive,client,seasons:[2026],delayMs:0,maxGames:1,maxRequests:40,now:()=>"2026-12-12T12:00:00Z"});
 assert.equal(r3.recentlyUnpublishedSkipped,0);assert.ok(r3.shiftsNotPublished>=1);
});
