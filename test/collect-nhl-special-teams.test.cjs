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
