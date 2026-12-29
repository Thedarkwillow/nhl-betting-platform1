"use strict";
const test=require("node:test"),a=require("node:assert/strict"),F=require("../scripts/collect-free-lineups.cjs"),N=require("../src/near-game-lineup-evidence.cjs");
const T=Date.parse("2026-12-27T00:36:00Z"),START="2026-12-27T01:00:00.000Z",memory=()=>{const m=new Map();return {m,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>m.has(k)?false:(m.set(k,Buffer.from(b)),true)};};
const roster=(team,base,n,g=2)=>Array.from({length:n},(_,i)=>({playerId:String(base+i),name:team+" Player "+i,team,position:i<g?"G":"C"}));
const nhl={sport:"NHL",eventId:"2026020555",startAt:START,teams:[{code:"BOS",homeAway:"home"},{code:"TBL",homeAway:"away"}],roster:[...roster("BOS",100,23),...roster("TBL",200,23)]};
const spots=(teamId,base,n)=>Array.from({length:n},(_,i)=>({teamId,playerId:base+i,positionCode:i<2?"G":"C"}));
const game=(o={})=>({id:2026020555,startTimeUTC:"2026-12-27T01:00:00Z",gameState:"PRE",homeTeam:{id:6,abbrev:"BOS"},awayTeam:{id:14,abbrev:"TBL"},rosterSpots:[...spots(6,100,20),...spots(14,200,23)],...o});
const rail={gameInfo:{homeTeam:{scratches:[{id:120},{id:121},{id:999}]},awayTeam:{scratches:[]}}};
const nba={sport:"NBA",eventId:"22600444",startAt:START,teams:[{code:"NYK",homeAway:"home"},{code:"BOS",homeAway:"away"}],roster:[...roster("NYK",300,12,0),...roster("BOS",400,12,0)]};
const espn=(home,away,o={},probables={})=>({id:"9",date:"2026-12-27T01:00Z",status:{type:{state:"pre"}},competitions:[{competitors:[{id:"1",homeAway:"home",team:{abbreviation:home},probables:probables.home},{id:"2",homeAway:"away",team:{abbreviation:away},probables:probables.away}]}],...o});
const goalie=(name,type)=>[{name:"probableStartingGoalie",status:{type},athlete:{fullName:name}}];
const five=(n=5)=>Array.from({length:12},(_,i)=>({playerId:9000+i,displayName:"Player",starter:i<n}));
const athletes=(team,o=0)=>Array.from({length:12},(_,i)=>({id:String(9000+i),fullName:team+" Player "+(i+o)}));

test("an NHL team counts only once it has filed exactly 20 dressed players; before that only filed scratches are used",()=>{
 const rows=F.nhlRows(nhl,game(),rail);a.equal(rows.filter(r=>r.kind==="available").length,20);a.deepEqual(rows.filter(r=>r.kind==="out").map(r=>r.playerId),["120","121"]);a.ok(rows.every(r=>r.team==="BOS"));
 for(const o of [{gameState:"LIVE"},{id:1},{startTimeUTC:"2026-12-27T02:00:00Z"},{homeTeam:{id:6,abbrev:"NYR"}}])a.equal(F.nhlRows(nhl,game(o),rail).length,0);
});
test("a scratch filed before the full list rules that player out without confirming the lineup",()=>{
 const rows=F.nhlRows(nhl,game({rosterSpots:spots(6,100,20).concat({teamId:6,playerId:121,positionCode:"C"},{teamId:6,playerId:122,positionCode:"C"})}),rail);
 a.deepEqual(rows.map(r=>[r.playerId,r.kind,r.partial]),[["120","out",true]]);
 const t=[...N.index(rows.map(r=>({...r,retainedAt:new Date(T).toISOString(),digest:"d"})),new Date(T).toISOString()).values()][0];a.equal(t.lineup,false);a.equal(t.players.get("120").scratched,true);
});
test("a goalie is used only when marked Confirmed and matched to one rostered goalie",()=>{
 const g=espn("BOS","TB",{},{home:goalie("BOS Player 1","confirmed"),away:goalie("TBL Player 0","expected")});
 a.deepEqual(F.goalieRows(nhl,g).map(r=>[r.team,r.playerId]),[["BOS","101"]]);
 a.equal(F.goalieRows(nhl,espn("BOS","TB",{},{home:goalie("BOS Player 5","confirmed")})).length,0);a.equal(F.goalieRows(nhl,espn("BOS","TB",{},{home:goalie("Someone Else","confirmed")})).length,0);
});
test("NBA starters need exactly five marked players, all on the roster; the game must match and not have started",()=>{
 a.equal(F.nbaRows(nba,"NYK",five(),athletes("NYK")).length,5);for(const n of [0,4,6])a.equal(F.nbaRows(nba,"NYK",five(n),athletes("NYK")).length,0);a.equal(F.nbaRows(nba,"NYK",five(),athletes("NYK",9)).length,0);a.equal(F.nbaRows(nba,"NYK",five(),[]).length,0);
 a.ok(F.espnGame(nba,[espn("NY","BOS")]));for(const x of [espn("BOS","NY"),espn("NY","BOS",{date:"2026-12-27T03:00Z"}),espn("NY","BOS",{status:{type:{state:"in"}}})])a.equal(F.espnGame(nba,[x]),null);
});
test("stores one read with counts only in the log, stops on a denied source and serves the newest read of a game",async()=>{
 const x=memory(),urls=[];let t=T,filed=true;const reply=u=>u.includes("/scoreboard")?{events:[u.includes("hockey")?espn("BOS","TB",{},{home:goalie("BOS Player 0","confirmed")}):espn("NY","BOS")]}:u.includes("play-by-play")?game(filed?{}:{rosterSpots:spots(6,100,23)}):u.includes("right-rail")?rail:u.includes("/teams/")?{athletes:athletes(u.includes("/teams/1/")?"NYK":"BOS")}:{entries:five()};
 const o={now:()=>t,delayMs:0,protectedWindow:()=>false,identity:async()=>[nhl,nba,{...nba,eventId:"2",startAt:"2026-12-27T04:00:00Z"}],fetcher:async u=>{urls.push(u);return new Response(JSON.stringify(reply(u)));}};
 const r=await F.collect(x,o);a.equal(r.status,"archived");a.deepEqual(r.games,{NHL:1,NBA:1});a.deepEqual(r.confirmedTeams,{NHL:1,NBA:2});a.equal(r.goalies,1);a.equal(r.scratches,2);a.ok(!JSON.stringify(r).includes("Player"));a.equal(urls.length,8);a.equal(r.espnFives,2);
 const at=m=>new Date(T+m*60000).toISOString();a.equal((await F.read(x,at(1))).length,r.rows);a.equal((await F.read(x,at(-1))).length,0);a.equal((await F.read(x,at(10))).length,0);
 filed=false;t+=60000;await F.collect(x,o);a.equal((await F.read(x,at(2))).filter(q=>q.sport==="NHL"&&q.kind!=="confirmed_goalie").length,0);
 urls.length=0;const d=await F.collect(memory(),{...o,fetcher:async u=>{urls.push(u);return new Response("",{status:403});}});a.deepEqual(d.failures,{espn_http_403:1,nhl_http_403:1});a.equal(urls.length,2);
 a.equal((await F.collect(x,{...o,protectedWindow:()=>true})).status,"protected_window");
});
test("the free feeds only fill teams PropLine does not confirm",()=>{
 const row=(team,playerId,kind,o={})=>({sport:"NHL",eventId:"1",startAt:START,team,playerId,kind,providerStatus:"confirmed",retainedAt:new Date(T).toISOString(),digest:"d",...o});
 const out=F.fill([row("BOS","1","available"),row("TB","9","out",{reportScope:"current_team_injury_report",providerStatus:"reported"})],[row("BOS","2","out"),row("BOS","1","confirmed_goalie"),row("TBL","5","available"),row("TBL","9","confirmed_goalie")]);
 a.deepEqual(out.slice(2).map(r=>[r.playerId,r.kind]),[["1","confirmed_goalie"],["5","available"]]);
 const teams=N.index([row("BOS","1","confirmed_goalie")],new Date(T).toISOString());a.equal([...teams.values()][0].lineup,false);
});
