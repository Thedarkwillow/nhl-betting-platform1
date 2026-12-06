"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {fetchRoster,run}=require("../scripts/collect-nba-roster-positions.cjs");
const body=(team,rows)=>({ok:true,arrayBuffer:async()=>Buffer.from(JSON.stringify({resultSets:[{name:"CommonTeamRoster",headers:["TeamID","SEASON","PLAYER_ID","POSITION"],rowSet:rows.map(r=>[team,"2023",...r])}]}))});
const arch=()=>{const m=new Map();return {m,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}};};
test("roster rows keep the season label and a null position stays null",async()=>{
 const r=await fetchRoster(async()=>body(1610612747,[[1,"G"],[2,""]]),1610612747,"2023-24");
 assert.deepEqual(r.map(x=>x.position),["G",null]);
});
test("scope mismatches are rejected",async()=>{
 await assert.rejects(fetchRoster(async()=>body(1610612740,[[1,"G"]]),1610612747,"2023-24"),/scope/);
});
test("run stores once with provenance, skips archived keys and stops on 403",async()=>{
 const a=arch();const client=async u=>body(Number(String(u).match(/TeamID=(\d+)/)[1]),[[1,"F"]]);
 const r=await run({archive:a,client,seasons:["2023-24"],teams:[1610612747],delayMs:0});assert.equal(r.stored,1);
 const rec=JSON.parse([...a.m.values()][0]);assert.match(rec.semantics,/not date-effective/);
 assert.equal((await run({archive:a,client,seasons:["2023-24"],teams:[1610612747],delayMs:0})).already,1);
 const d=await run({archive:arch(),client:async()=>({ok:false,status:403}),seasons:["2023-24"],teams:[1,2],delayMs:0});
 assert.equal(d.stoppedBy,"http_403");assert.equal(d.requests,1);
});
