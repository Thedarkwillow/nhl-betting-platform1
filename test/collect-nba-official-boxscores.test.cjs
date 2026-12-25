"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {parse,run,gameId,minutes,key}=require("../scripts/collect-nba-official-boxscores.cjs");
const pl=(id,o={})=>({personId:id,played:"1",starter:o.s?"1":"0",position:o.pos??"",statistics:{minutes:o.min??"PT10M30.00S",fieldGoalsAttempted:o.fga??5,fieldGoalsMade:2,freeThrowsAttempted:o.fta??2,freeThrowsMade:1,turnovers:o.tov??1,threePointersAttempted:1,points:o.pts??5,reboundsTotal:3,assists:2}});
const team=(id,ps,ts)=>({teamId:id,players:ps,statistics:ts});
const doc=(id,status=3)=>({game:{gameId:id,gameStatus:status,gameTimeUTC:"2024-01-01T00:00:00Z",
 awayTeam:team(1,[pl(1,{s:1,pos:"G"}),pl(2)],{fieldGoalsAttempted:10,freeThrowsAttempted:4,turnovers:2,points:10}),
 homeTeam:team(2,[pl(3,{s:1,pos:"F"}),pl(4,{fga:6})],{fieldGoalsAttempted:12,freeThrowsAttempted:4,turnovers:2,points:10})}});
const ok=o=>({ok:true,status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(o))});
const arch=()=>{const m=new Map();return {m,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}};};
test("ids and minutes",()=>{assert.equal(gameId(2023,1),"0022300001");assert.equal(gameId(2026,1230),"0022601230");assert.equal(minutes("PT34M12.50S"),2052.5);assert.equal(minutes(""),null);});
test("starter position is the game label, bench is null, and team totals reconcile or not honestly",()=>{
 const p=parse(Buffer.from(JSON.stringify(doc("0022300001"))),"0022300001");
 assert.deepEqual(p.teams[0].players.map(x=>x.position),["G",null]);assert.equal(p.teams[0].reconciliation.fga,true);assert.equal(p.teams[1].reconciliation.fga,false);
 assert.equal(parse(Buffer.from(JSON.stringify(doc("0022300001",2))),"0022300001").final,false);
 assert.throws(()=>parse(Buffer.from(JSON.stringify(doc("0022300002"))),"0022300001"),/schema/);
});
const sched={leagueSchedule:{gameDates:[{games:[{gameId:"0022300001",gameStatus:3,gameDateTimeUTC:"2023-10-25T00:00:00Z"},{gameId:"0022300002",gameStatus:1,gameDateTimeUTC:"2023-10-26T00:00:00Z"},{gameId:"0042300101",gameStatus:3,gameDateTimeUTC:"2024-05-01T00:00:00Z"},{gameId:"0022300003",gameStatus:3,gameDateTimeUTC:"2023-10-27T00:00:00Z"}]}]}};
test("schedule finals are regular-season, final, newest first",()=>{assert.deepEqual(require("../scripts/collect-nba-official-boxscores.cjs").finals(sched),["0022300003","0022300001"]);});
test("run stores finals once, ends after five consecutive CDN misses, stops on 429",async()=>{
 const a=arch();const client=async u=>{u=String(u);if(u.includes("schedule"))return ok(sched);const id=u.match(/boxscore_(\d+)/)[1];return id==="0022300003"?ok(doc(id)):{ok:false,status:403};};
 const r=await run({archive:a,client,delayMs:0});assert.equal(r.stored,1);assert.equal(r.statuses[403],1);assert.equal(r.startersWithPosition,2);
 assert.equal(JSON.parse(a.m.get(key("0022300003"))).teams[0].players[1].position,null);
 assert.equal((await run({archive:a,client,delayMs:0})).already,1);
 const l=await run({archive:arch(),client:async u=>String(u).includes("schedule")?ok(sched):{ok:false,status:429},delayMs:0});assert.equal(l.stoppedBy,"http_429");assert.equal(l.requests,1);
});

test("a real schedule denial is counted and held across UTC rollover; no provider call on hold",async()=>{
 const a=arch(),calls=[];let at="2026-12-25T23:59:00Z";
 const client=async u=>{calls.push(u);return {ok:false,status:403};};
 const opts={archive:a,client,now:()=>at,delayMs:0};
 const first=await run(opts);assert.equal(first.scheduleRequests,1);assert.equal(first.stoppedBy,"schedule_http_403");assert.equal(first.holdReadbackVerified,true);
 at="2026-12-26T00:02:00Z";const second=await run(opts);
 assert.equal(second.scheduleRequests,0);assert.equal(second.stoppedBy,"schedule_denial_hold");assert.equal(second.holdReadbackVerified,true);assert.equal(calls.length,1);
 at="2026-12-28T23:58:59Z";assert.equal((await run(opts)).scheduleRequests,0);assert.equal(calls.length,1);
 at="2026-12-28T23:59:00Z";assert.equal((await run(opts)).scheduleRequests,1);assert.equal(calls.length,2);
});
test("invalid durable schedule-denial receipt and failed archive read prevent requests",async()=>{
 const a=arch(),at="2026-12-25T01:00:00Z",client=async()=>{throw Error("unexpected provider call");};
 a.m.set("morning/nba-official-boxscore/v1/schedule-denial/2026-12-25.json",Buffer.from("corrupt"));
 assert.equal((await run({archive:a,client,now:()=>at})).stoppedBy,"schedule_hold_unverified");
 assert.equal((await run({archive:{read:async()=>{throw Error("storage");}},client,now:()=>at})).stoppedBy,"schedule_hold_unverified");
});

test("known prior ordinary deployment denial avoids replay without fabricating an archive receipt",async()=>{
 const a=arch(),calls=[];let at="2026-12-25T10:00:00Z";
 const priorDenialAt="2026-12-25T09:29:34.153Z",client=async u=>{calls.push(u);return {ok:false,status:403};};
 const opts={archive:a,client,now:()=>at,priorDenialAt,delayMs:0};
 const first=await run(opts);
 assert.equal(first.stoppedBy,"schedule_prior_denial_hold");assert.equal(first.holdReadbackVerified,false);
 assert.equal(first.scheduleRequests,0);assert.equal(a.m.size,0);
 at="2026-12-28T09:29:34.152Z";assert.equal((await run(opts)).scheduleRequests,0);
 at="2026-12-28T09:29:34.153Z";assert.equal((await run(opts)).scheduleRequests,1);
 assert.equal(calls.length,1);
});
