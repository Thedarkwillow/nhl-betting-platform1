"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {collect,playerIndex,matchRows}=require("../scripts/collect-golgg-lol.cjs");
const listHtml='<table><tr><th>Player</th><th>Country</th><th>Games</th><th>Avg kills</th></tr>'+
 '<tr><td><a href="./player-stats/7053/season-S16/split-ALL/tournament-ALL/">Faker</a></td><td>KR</td><td>40</td><td>3.1</td></tr>'+
 '<tr><td><a href="./player-stats/11/season-S16/split-ALL/tournament-ALL/">Chovy</a></td><td>KR</td><td>50</td><td>3.5</td></tr></table>';
const mlHtml='<table><tr><th>Champion</th><th>Result</th><th>Duration</th><th>KDA</th><th>CSM</th><th>DPM</th><th>KP%</th><th>Build</th><th>Date</th><th>Game</th><th>Tournament</th></tr>'+
 '<tr><td>Ahri</td><td>Victory</td><td>31:02</td><td>5/1/7</td><td>9.1</td><td>700</td><td>60%</td><td></td><td>2026-11-02</td><td><a href="../game/stats/80283/page-game/">G1</a></td><td>Worlds 2026</td></tr>'+
 '<tr><td>Orianna</td><td>Defeat</td><td>28:10</td><td>-</td><td>8.0</td><td>500</td><td>40%</td><td></td><td>2026-11-01</td><td><a href="../game/stats/80282/page-game/">G2</a></td><td>Worlds 2026</td></tr></table>';

test("player index maps normalized names to gol.gg ids",()=>{
 const i=playerIndex(listHtml);
 assert.deepEqual(i.get("faker"),{playerId:7053,name:"Faker",games:40});
});

test("match rows are mapped by header and validated",()=>{
 const {rows,rejected}=matchRows(mlHtml);
 assert.deepEqual(rows,[{gameId:80283,date:"2026-11-02",champion:"Ahri",result:"win",kills:5,deaths:1,assists:7,csm:9.1,duration:"31:02",tournament:"Worlds 2026"}]);
 assert.deepEqual(rejected,{kda:1});
});

test("collect paces requests, reports unmatched names and seeds by games when no names are given",async()=>{
 const calls=[],pauses=[];const res=(s,h)=>({status:s,arrayBuffer:async()=>Buffer.from(h)});
 const client=async u=>{calls.push(new URL(u).pathname);return res(200,u.includes("/players/list/")?listHtml:mlHtml);};
 const a=await collect({players:["Faker","Nobody"],client,pause:async ms=>pauses.push(ms)});
 assert.equal(a.report.failures.name_not_indexed,1);assert.equal(a.docs.length,1);assert.deepEqual(pauses,[5000]);
 const b=await collect({seedTop:1,client,pause:async()=>{}});
 assert.equal(b.docs[0].playerId,11);
});

test("historical backfill lists each season once and never refetches a finished player",async()=>{
 const {historical}=require("../scripts/collect-golgg-lol.cjs");
 const store=new Map(),a={putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);},read:async k=>store.get(k)??null};
 const calls=[];const res=(s,h)=>({status:s,arrayBuffer:async()=>Buffer.from(h)});
 const client=async u=>{calls.push(new URL(u).pathname);return res(200,u.includes("/players/list/")?listHtml:mlHtml);};
 const opts={client,pause:async()=>{},seasons:["S16"]};
 const r1=await historical(a,opts);
 assert.equal(r1.playersArchived,2);assert.equal(calls.length,3);
 calls.length=0;const r2=await historical(a,opts);
 assert.equal(calls.length,0);assert.equal(r2.playersAlreadyDone,2);
});

test("full-stats page maps stat rows to ten linked player columns",()=>{
 const {fullStats}=require("../scripts/collect-golgg-lol.cjs");
 const players=Array.from({length:10},(_,i)=>'<td><a href="../players/player-stats/'+(100+i)+'/season-S16/">P'+i+'</a></td>').join("");
 const row=(label,vals)=>'<tr><td>'+label+'</td>'+vals.map(v=>'<td>'+v+'</td>').join("")+'</tr>';
 const html='<table><tr><td>Player</td>'+players+'</tr>'+row("Role",Array(10).fill("MID"))+row("Kills",[1,2,3,4,5,6,7,8,9,10])+row("Deaths",Array(10).fill(2))+row("Assists",Array(10).fill(3))+row("Golds",Array(10).fill(12000))+row("KP%",Array(10).fill("55.5%"))+'</table>';
 const p=fullStats(html,80283);assert.equal(p.length,10);assert.deepEqual([p[0].playerId,p[0].kills,p[0].gold,p[0].killParticipation,p[0].side,p[9].side],[100,1,12000,55.5,"blue","red"]);
 assert.throws(()=>fullStats(html.replace(/Kills/,"Kilos"),1),/fullstats_table_missing|kda_missing/);
});

test("plain-text player cells resolve through the season name index; unmatched names are flagged",()=>{
 const {fullStats}=require("../scripts/collect-golgg-lol.cjs");
 const players=Array.from({length:10},(_,i)=>'<td>P'+i+'</td>').join("");
 const row=(label,vals)=>'<tr><td>'+label+'</td>'+vals.map(v=>'<td>'+v+'</td>').join("")+'</tr>';
 const html='<table><tr><td>Player</td>'+players+'</tr>'+row("Kills",Array(10).fill(1))+row("Deaths",Array(10).fill(2))+row("Assists",Array(10).fill(3))+row("Golds",Array(10).fill(9000))+'</table>';
 const p=fullStats(html,5,new Map([["p0",77]]));assert.equal(p[0].playerId,77);assert.equal(p[0].identity,"season_name_index");assert.equal(p[1].identity,"name_unmatched");assert.equal(p[1].playerId,null);
});
