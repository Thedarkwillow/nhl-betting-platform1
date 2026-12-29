"use strict";
const test=require("node:test"),a=require("node:assert/strict"),S=require("../scripts/nhl-goalie-starts-archive.cjs"),G=require("../src/nhl-goalie-start-probability.cjs");
const NOW=Date.parse("2026-12-29T03:00:00Z"),memory=()=>{const m=new Map();return {m,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>m.has(k)?false:(m.set(k,Buffer.from(b)),true)};};
const goalies=(id,other)=>({goalies:[{playerId:id,starter:true,name:{default:"G "+id}},{playerId:other,starter:false,name:{default:"G "+other}}]});
const box=(id,start,o={})=>({id,gameType:2,gameState:"OFF",startTimeUTC:start,homeTeam:{abbrev:"BOS"},awayTeam:{abbrev:"TOR"},playerByGameStats:{homeTeam:goalies(1,2),awayTeam:goalies(3,4)},...o});
test("one starter per team from a final boxscore; anything else is not used",()=>{
 const r=S.rowsOf(box(10,"2026-12-01T00:00:00Z"),"10");a.deepEqual(r.map(x=>[x.teamAbbrev,x.playerId]),[["BOS",1],["TOR",3]]);a.equal(G.starts(r).length,2);
 for(const o of [{gameState:"LIVE"},{gameType:1},{id:11},{playerByGameStats:{homeTeam:{goalies:[]},awayTeam:goalies(3,4)}}])a.equal(S.rowsOf(box(10,"2026-12-01T00:00:00Z",o),"10"),null);
});
test("each game is read once, later runs only add new games, and a denied source stops the run",async()=>{
 const x=memory(),urls=[];let games=[10,11],deny=false;
 const o={now:()=>NOW,delayMs:0,protectedWindow:()=>false,fetcher:async u=>{urls.push(u);if(deny)return new Response("",{status:403});
  return new Response(JSON.stringify(u.includes("/schedule/")?{gameWeek:[{games:games.map(id=>({id,gameType:2,gameState:"OFF",startTimeUTC:"2026-12-01T00:00:00Z"}))}],nextStartDate:u.endsWith("10-01")?"2026-10-08":undefined}:box(Number(u.match(/center\/(\d+)/)[1]),"2026-12-01T00:00:00Z")));}};
 const r=await S.run(x,o);a.equal(r.added,2);a.equal(r.requests,4);a.equal((await S.load(x,new Date(NOW).toISOString())).rows.length,4);a.equal(await S.load(x,new Date(NOW-1).toISOString()),null);
 games=[10,11,12];const s=await S.run(x,o);a.equal(s.known,2);a.equal(s.added,1);a.equal((await S.load(x,new Date(NOW).toISOString())).rows.length,6);a.equal((await S.run(x,o)).stored,undefined);
 const later=NOW+21*3600000;a.equal((await S.run(x,{...o,now:()=>later})).stored,true);a.equal((await S.load(x,new Date(later).toISOString(),{lookbackDays:0,complete:true})).rows.length,6);
 deny=true;urls.length=0;a.equal((await S.run(x,o)).stoppedBy,"http_403");a.equal(urls.length,1);a.equal((await S.run(x,{...o,protectedWindow:()=>true})).stoppedBy,"protected_window");
});
