"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const c=require("../scripts/collect-partner-esports.cjs");
const fakeArchive=()=>{const m=new Map();return {m,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));return true;},read:async(k)=>m.get(k)??null};};
const doc={meta:{total_pages:1},data:[
 {id:"p1",type:"projection",attributes:{status:"pre_game",stat_type:"MAPS 1-2 Kills",line_score:32.5,odds_type:"standard",start_time:"2026-12-07T18:00:00Z",game_id:"g1",updated_at:"2026-12-07T01:00:00Z"},relationships:{new_player:{data:{id:"n1"}},game:{data:{id:"g1"}}}},
 {id:"p2",type:"projection",attributes:{status:"pre_game",stat_type:"MAPS 1-2 Headshots",line_score:15.5,odds_type:"demon",start_time:"2026-12-07T18:00:00Z",game_id:"g1"},relationships:{new_player:{data:{id:"n1"}},game:{data:{id:"g1"}}}},
 {id:"p3",type:"projection",attributes:{status:"in_game",stat_type:"MAPS 1-2 Kills",line_score:30.5},relationships:{new_player:{data:{id:"n1"}}}}],
 included:[{type:"new_player",id:"n1",attributes:{display_name:"Some Player",team:"AAA",ppid:"n1"}},{type:"game",id:"g1",attributes:{metadata:{game_info:{teams:{home:{abbreviation:"AAA"},away:{abbreviation:"BBB"}}}}}}]};
test("map scope parsing",()=>{
 a.deepEqual(c.scope("MAPS 1-2 Kills"),{maps:[1,2],stat:"kills",statLabel:"Kills"});
 a.deepEqual(c.scope("MAP 3 Headshots").maps,[3]);a.equal(c.scope("Fantasy Score").maps,null);
});
test("collects pre-game offers only, immutable with readback, counts-only result, honours Retry-After",async()=>{
 const arc=fakeArchive();let calls=0;const waits=[];
 const client=async u=>{calls++;if(u.includes("league_id=265")&&calls===1)return {ok:false,status:429,headers:{get:()=> "45"}};
  if(u.includes("league_id=265"))return {ok:true,status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(doc))};
  return {ok:false,status:404,headers:{get:()=>null}};};
 const r=await c.collect(arc,{client,now:()=>new Date("2026-12-07T01:00:00Z"),pause:async ms=>waits.push(ms),leagues:c.LEAGUES.slice(0,2)});
 a.equal(r.results[0].status,"captured_immutable_readback_verified");a.equal(r.results[0].rows,2);a.equal(r.results[0].withMapScope,2);
 a.equal(r.results[1].status,"unavailable");a.ok(waits.includes(45000));
 a.ok(!JSON.stringify(r).includes("Some Player"));
 const [k,v]=[...arc.m][0];a.match(k,/^morning\/esports-partner-offers-v1\/2026-12-06\/1700-CS2\.json$/);
 const d=JSON.parse(v.toString());a.equal(d.rows[1].tier,"demon");a.equal(d.rows[0].opponent,"BBB");a.equal(d.identityBoundToIndependentStats,false);
});
test("skips the morning capture windows",async()=>{
 const r=await c.collect(fakeArchive(),{now:()=>new Date("2026-12-07T15:00:00Z")});a.equal(r.status,"skipped_protected_morning_window");
});
test("a response without included records is parsed, and missing players are counted",()=>{
 const r=c.parse({data:[{id:"x",type:"projection",attributes:{status:"pre_game",stat_type:"MAPS 1-3 Kills"},relationships:{new_player:{data:{id:"n"}}}}]},"COD");
 a.equal(r.rows.length,0);a.equal(r.counts.missingPlayer,1);
 const u=c.parse({data:[{id:"y",type:"projection",attributes:{status:"pre_game",stat_type:"MAPS 1-2 AWP Kills"},relationships:{new_player:{data:{id:"n"}}}}],included:[{type:"new_player",id:"n",attributes:{}}]},"CS2");
 a.deepEqual(u.counts.unknownLabels,{"MAPS 1-2 AWP Kills":1});
});
test("a storage failure on one league is reported and later leagues are still captured",async()=>{
 const arc=fakeArchive(),put=arc.putIfAbsent;let tries=0;arc.putIfAbsent=async(k,b)=>{if(k.endsWith("-CS2.json")){tries++;throw Error("R2 request failed 503");}return put(k,b);};
 const client=async()=>({ok:true,status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(doc))});
 const r=await c.collect(arc,{client,now:()=>new Date("2026-12-07T01:00:00Z"),pause:async()=>{},leagues:c.LEAGUES.slice(0,2)});
 a.equal(tries,2);a.equal(r.results[0].status,"archive_failed");a.equal(r.results[0].reason,"unclassified");
 a.equal(r.results[1].status,"captured_immutable_readback_verified");a.equal(c.failed(r),true);
});
test("dropped connections are retried within the attempt limit, then only that league is unavailable",async()=>{
 let n=0;const ok={ok:true,status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(doc))};
 const once=await c.fetchLeague(c.LEAGUES[0],{client:async()=>{if(!n++)throw Error("socket");return ok;},pause:async()=>{}});a.equal(once.attempts,2);a.ok(once.body);
 const r=await c.collect(fakeArchive(),{client:async u=>{if(u.includes("league_id=265"))throw Error("socket");return ok;},now:()=>new Date("2026-12-07T01:00:00Z"),pause:async()=>{},leagues:c.LEAGUES.slice(0,2)});
 a.deepEqual([r.results[0].status,r.results[0].httpStatus,r.requests],["unavailable","network_error",4]);a.equal(r.results[1].status,"captured_immutable_readback_verified");a.equal(c.failed(r),false);
});
test("the command always prints one JSON result, also when it cannot start",()=>{
 const p=require("node:child_process").spawnSync(process.execPath,[require.resolve("../scripts/collect-partner-esports.cjs")],{env:{PATH:process.env.PATH},encoding:"utf8"});
 const x=JSON.parse(p.stdout);a.equal(c.failed(x)||x.status==="skipped_protected_morning_window",true);
});
