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

test("done-marker reads run with bounded concurrency and keep key order",async()=>{
 const {readMany}=require("../scripts/collect-golgg-lol.cjs");
 let live=0,peak=0;const a={read:async k=>{live++;peak=Math.max(peak,live);await new Promise(r=>setTimeout(r,1));live--;return k.endsWith("7")?null:Buffer.from(k);}};
 const keys=Array.from({length:50},(_,i)=>"k"+i),out=await readMany(a,keys,16);
 assert.equal(peak,16);assert.equal(out[3].toString(),"k3");assert.equal(out[7],null);assert.equal(out.length,50);
});

test("history skips done players across chunks and stops at the request budget in list order",async()=>{
 const {historical}=require("../scripts/collect-golgg-lol.cjs");
 const store=new Map(),a={putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);},read:async k=>store.get(k)??null};
 const base="morning/esports-golgg-lol-v1/history/";
 const players=Array.from({length:150},(_,i)=>({playerId:1000+i,name:"P"+i,games:150-i}));
 store.set(base+"S16-players.json",Buffer.from(JSON.stringify({players})));
 for(let i=0;i<140;i++)if(i!==70)store.set(base+"done/S16/"+(1000+i)+".json",Buffer.from("{}"));
 const calls=[];const client=async u=>{calls.push(new URL(u).pathname);return {status:200,arrayBuffer:async()=>Buffer.from(mlHtml)};};
 const r=await historical(a,{client,pause:async()=>{},seasons:["S16"],maxRequests:4});
 assert.deepEqual(calls.map(p=>Number(p.split("/")[3])),[1070,1140,1141,1142]);
 assert.equal(r.playersArchived,4);assert.equal(r.playersAlreadyDone,139);
 const r2=await historical(a,{client,pause:async()=>{},seasons:["S16"],maxRequests:100});
 assert.equal(r2.playersArchived,7);assert.equal(r2.playersAlreadyDone,143);
});

test("full-stats backfill skips done games across chunks, newest first, within budget",async()=>{
 const {fullStatsBackfill}=require("../scripts/collect-golgg-lol.cjs");
 const store=new Map(),a={putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);},read:async k=>store.get(k)??null};
 const base="morning/esports-golgg-lol-v1/";
 store.set(base+"history/S16-players.json",Buffer.from(JSON.stringify({players:[{playerId:1,name:"A"},{playerId:2,name:"B"}]})));
 const rows=Array.from({length:100},(_,i)=>({gameId:500+i}));
 store.set(base+"history/done/S16/1.json",Buffer.from(JSON.stringify({key:"doc1"})));store.set("doc1",Buffer.from(JSON.stringify({rows})));
 store.set(base+"history/done/S16/2.json",Buffer.from(JSON.stringify({key:null})));
 for(let id=520;id<600;id++)store.set(base+"fullstats/done/"+id+".json",Buffer.from("{}"));
 const players=Array.from({length:10},(_,i)=>'<td><a href="../players/player-stats/'+(100+i)+'/season-S16/">P'+i+'</a></td>').join("");
 const row=(label,v)=>'<tr><td>'+label+'</td>'+Array(10).fill('<td>'+v+'</td>').join("")+'</tr>';
 const html='<table><tr><td>Player</td>'+players+'</tr>'+row("Kills",1)+row("Deaths",2)+row("Assists",3)+row("Golds",9000)+'</table>';
 const calls=[];const client=async u=>{calls.push(Number(new URL(u).pathname.split("/")[3]));return {status:200,arrayBuffer:async()=>Buffer.from(html)};};
 const r=await fullStatsBackfill(a,{client,pause:async()=>{},seasons:["S16"],maxRequests:3});
 assert.equal(r.playersScanned,1);assert.equal(r.gamesSeen,100);assert.equal(r.gamesAlreadyDone,80);
 assert.deepEqual(calls,[519,518,517]);assert.equal(r.gamesArchived,3);
});

// A season list and match lists whose length follows `games` ({playerId:count}); two players share a name.
function seasonSite(games){
 const calls=[],bySeason=u=>games[/season-(S\d+)/.exec(u)[1]]??{};
 const ok=h=>({status:200,arrayBuffer:async()=>Buffer.from(h)});
 return {calls,client:async u=>{calls.push(new URL(u).pathname);const g=bySeason(u);
  if(u.includes("/players/list/"))return ok('<table><tr><th>Player</th><th>Games</th><th>Avg kills</th></tr>'+Object.entries(g).map(([id,n])=>'<tr><td><a href="./player-stats/'+id+'/x/">'+(id<3?"Twin":"P"+id)+'</a></td><td>'+n+'</td><td>2</td></tr>').join("")+'</table>');
  const id=Number(u.split("/player-matchlist/")[1].split("/")[0]);
  return ok('<table><tr><th>Champion</th><th>Result</th><th>KDA</th><th>Date</th><th>Game</th></tr>'+Array.from({length:g[id]},(_,i)=>'<tr><td>Ahri</td><td>Victory</td><td>'+i+'/1/2</td><td>2027-01-20</td><td><a href="../game/stats/'+(9000+i)+'/page-game/">x</a></td></tr>').join("")+'</table>');}};
}
const memory=()=>{const store=new Map();return {store,putIfAbsent:async(k,b)=>{if(store.has(k))return false;store.set(k,b);return true;},read:async k=>store.get(k)??null};};

test("a running season is listed again and only changed players are fetched again",async()=>{
 const {refresh,seasonPlayers}=require("../scripts/collect-golgg-lol.cjs"),K=require("../scripts/evaluate-esports-kill-models.cjs");
 const a=memory(),base="morning/esports-golgg-lol-v1/history/",now=()=>new Date("2027-01-21T00:00:00Z"),games={S17:{},S16:{1:4,5:2}},opt=s=>({client:s.client,pause:async()=>{},now});
 a.store.set(base+"S16-players.json",Buffer.from(JSON.stringify({players:[{playerId:1,name:"Twin",games:3},{playerId:5,name:"P5",games:2}]})));
 for(const id of [1,5]){a.store.set("old"+id,Buffer.from(JSON.stringify({kind:"golgg_lol_player_matchlist_v1",playerId:id,rows:[]})));a.store.set(base+"done/S16/"+id+".json",Buffer.from(JSON.stringify({key:"old"+id})));}
 // The new season has no games yet: nothing may be saved for it. Last season's late games are picked up.
 let s=seasonSite(games),r=await refresh(a,opt(s));
 assert.deepEqual(r.seasons.map(x=>[x.season,x.changed,x.archived]),[["S17",0,0],["S16",1,1]]);
 assert.ok(![...a.store.keys()].some(k=>k.includes("S17")));
 // First games, both players of the shared name included; then one player plays on.
 games.S17={1:1,2:1,3:2};r=await refresh(a,opt(s=seasonSite(games)));assert.equal(r.playersArchived,3);
 games.S17[2]=6;r=await refresh(a,opt(s=seasonSite(games)));assert.equal(r.playersArchived,1);assert.ok(s.calls.includes("/players/player-matchlist/2/season-S17/split-ALL/tournament-ALL/"));
 r=await refresh(a,opt(s=seasonSite(games)));assert.equal(s.calls.length,2);assert.equal(r.playersArchived,0);
 assert.deepEqual((await seasonPlayers(a,"S17")).map(p=>[p.playerId,p.games]),[[2,6],[3,2],[1,1]]);
 // Readers get the newest list of each player and the backfilled document of unchanged ones.
 const x=await K.lolDocs(a,{now});assert.equal(x.report.documents,5);assert.equal(x.report.notArchived,0);
 assert.deepEqual(x.docs.map(d=>[d.season??"old",d.playerId,d.rows.length]).sort().map(String),["S16,1,4","S17,1,1","S17,2,6","S17,3,2","old,5,0"]);
});

test("a stopped refresh keeps what it archived and resumes",async()=>{
 const {refresh}=require("../scripts/collect-golgg-lol.cjs"),a=memory(),s=seasonSite({S17:{3:1,4:2,5:3}}),base={pause:async()=>{},seasons:["S17"]};let n=0;
 const r=await refresh(a,{...base,client:async u=>++n>2?{status:429,arrayBuffer:async()=>Buffer.from("")}:s.client(u)});assert.equal(r.stopped,"http_429");assert.equal(r.playersArchived,1);assert.equal(n,3);
 const again=await refresh(a,{...base,client:s.client});assert.equal(again.seasons[0].changed,2);assert.equal(again.playersArchived,2);
 const down=await refresh(memory(),{...base,seasons:["S17","S16"],client:async()=>{throw Error("x");}});assert.equal(down.failures.network,2);assert.equal(down.playersArchived,0);
});
