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
 const at=m=>new Date(T+m*60000).toISOString();const kept=await F.read(x,at(1));a.equal(kept.length,r.rows);a.equal((await F.read(x,at(-1))).length,0);
 a.deepEqual([...new Set(kept.map(q=>q.sourceKind))].sort(),["espn_event_roster","espn_scoreboard","nhl_game_feed"]);a.ok(kept.every(q=>q.officialParticipationVerified===false&&/^[a-f0-9]{64}$/.test(q.sourceDigest)));a.equal((await F.read(x,at(10))).length,0);
 filed=false;t+=60000;await F.collect(x,o);a.equal((await F.read(x,at(2))).filter(q=>q.sport==="NHL"&&q.kind!=="confirmed_goalie").length,0);
 urls.length=0;const d=await F.collect(memory(),{...o,fetcher:async u=>{urls.push(u);return new Response("",{status:403});}});a.deepEqual(d.failures,{espn_http_403:1,nhl_http_403:1});a.equal(urls.length,2);
 a.equal((await F.collect(x,{...o,protectedWindow:()=>true})).status,"protected_window");
});
const setup=()=>{
 const x=memory();let t=T,goalieState="confirmed",body=null;
 const o={now:()=>t,delayMs:0,protectedWindow:()=>false,identity:async()=>[nhl],fetcher:async u=>new Response(body??JSON.stringify(u.includes("/scoreboard")?{events:[espn("BOS","TB",{},{home:goalie("BOS Player 0",goalieState)})]}:u.includes("play-by-play")?game():rail))};
 return {x,o,tick:(ms=60000)=>{t+=ms;},goalie:v=>{goalieState=v;},body:v=>{body=v;},find:s=>[...x.m.keys()].filter(k=>k.includes(s))};
};
const at=m=>new Date(T+m*60000).toISOString();
test("rows count only from the receipt written after every readback",async()=>{
 const s=setup();let n=0;const now=s.o.now;s.o.now=()=>now()+1000*n++;await F.collect(s.x,s.o);
 const [k]=s.find(".receipt.json"),receipt=JSON.parse(s.x.m.get(k)),payload=JSON.parse(s.x.m.get(k.replace(".receipt","")));
 a.ok(Date.parse(receipt.retainedAt)>Date.parse(payload.observedAt));a.equal(receipt.sources.length,3);
 a.deepEqual((await F.inspect(s.x,payload.observedAt)).diagnostics.games,{receipt_after_clock:1});
 const rows=await F.read(s.x,receipt.retainedAt);a.ok(rows.length);a.ok(rows.every(r=>r.retainedAt===receipt.retainedAt&&r.digest===receipt.digest&&Date.parse(r.observedAt)<=Date.parse(payload.observedAt)));
});
test("a damaged, missing or edited newest read holds its game instead of returning an earlier one",async()=>{
 const change=(m,k,f)=>m.set(k,Buffer.from(JSON.stringify(f(JSON.parse(m.get(k))))+"\n")),sha=b=>require("node:crypto").createHash("sha256").update(b).digest("hex");
 for(const [why,damage] of [
  ["receipt_missing",(m,p,r)=>m.delete(r)],["receipt_invalid",(m,p)=>change(m,p,d=>({...d,failures:{x:1}}))],
  ["source_digest",(m,p)=>{const d=JSON.parse(m.get(p));m.set("morning/free-lineups-v2/sources/"+d.sources[0].digest+".json",Buffer.from("{}"));}],
  ["rows_not_reproduced",(m,p,r)=>{change(m,p,d=>({...d,rows:d.rows.slice(1)}));change(m,r,q=>({...q,digest:sha(m.get(p))}));}],
  ["source_identity",(m,p,r)=>{change(m,p,d=>({...d,sources:d.sources.map(q=>({...q,url:"https://example.com/"}))}));change(m,r,q=>({...q,digest:sha(m.get(p))}));}]]){
  const s=setup();await F.collect(s.x,s.o);s.tick();await F.collect(s.x,s.o);const p=s.find("/1.json")[0];a.ok((await F.read(s.x,at(2))).length);
  damage(s.x.m,p,p.replace(".json",".receipt.json"));const r=await F.inspect(s.x,at(2));a.equal(r.rows.length,0,why);a.deepEqual(r.diagnostics.games,{[why]:1});
 }
 const s=setup();await F.collect(s.x,s.o);s.x.m.set(s.find("/0.json")[0],Buffer.from("not json"));const r=await F.inspect(s.x,at(1));a.equal(r.rows.length,0);a.equal(r.diagnostics.unreadable,1);
});
test("a withdrawn goalie is not revived, and a goalie the team filed as scratched is used by neither source",async()=>{
 const s=setup();await F.collect(s.x,s.o);const goalies=async m=>(await F.read(s.x,at(m))).filter(r=>r.kind==="confirmed_goalie").length;a.equal(await goalies(0),1);
 s.goalie("expected");s.tick();await F.collect(s.x,s.o);a.equal(await goalies(1),0);
 const c=setup(),filed={gameInfo:{homeTeam:{scratches:[{id:100}]},awayTeam:{scratches:[]}}},plain=c.o.fetcher;
 c.o.fetcher=async u=>u.includes("right-rail")?new Response(JSON.stringify(filed)):u.includes("play-by-play")?new Response(JSON.stringify(game({rosterSpots:spots(6,101,19)}))):plain(u);
 const r=await F.collect(c.x,c.o);a.equal(r.conflicts,1);a.equal(r.goalies,0);a.equal((await F.read(c.x,at(0))).filter(q=>q.playerId==="100").length,0);
});
test("an oversized source body is refused",async()=>{
 const s=setup();s.body(Buffer.alloc(8*1024*1024+1,32));const r=await F.collect(s.x,s.o);a.equal(r.rows,0);a.deepEqual(r.failures,{espn_too_large:1,nhl_too_large:1});a.equal(r.status,"archived");
});
test("the free feeds only fill teams PropLine does not confirm",()=>{
 const row=(team,playerId,kind,o={})=>({sport:"NHL",eventId:"1",startAt:START,team,playerId,kind,providerStatus:"confirmed",retainedAt:new Date(T).toISOString(),digest:"d",...o});
 const out=F.fill([row("BOS","1","available"),row("TB","9","out",{reportScope:"current_team_injury_report",providerStatus:"reported"})],[row("BOS","2","out"),row("BOS","1","confirmed_goalie"),row("TBL","5","available"),row("TBL","9","confirmed_goalie")]);
 a.deepEqual(out.slice(2).map(r=>[r.playerId,r.kind]),[["1","confirmed_goalie"],["5","available"]]);
 const teams=N.index([row("BOS","1","confirmed_goalie")],new Date(T).toISOString());a.equal([...teams.values()][0].lineup,false);
});
test("listed NBA starters are positive research claims with an exact clock, and any report against the five holds the team",async()=>{
 const event={...nba,observedAt:at(-5)};
 const run=async({date="2026-12-27T01:00Z",events=[event],n=()=>5}={})=>{
  const x=memory();let t=T;const o={now:()=>t,delayMs:0,protectedWindow:()=>false,identity:async()=>events,fetcher:async u=>new Response(JSON.stringify(u.includes("/scoreboard")?{events:[espn("NY","BOS",{date})]}:u.includes("/teams/")?{athletes:athletes(u.includes("/teams/1/")?"NYK":"BOS")}:{entries:five(n())}))};
  await F.collect(x,o);return {x,o,tick:()=>{t+=60000;}};};
 const s=await run(),r=await F.listedStarters(s.x,at(1),[]);a.equal(r.teams,2);a.deepEqual(r.holds,{});
 a.deepEqual(r.claims.filter(c=>c.team==="NYK").map(c=>c.playerId),["300","301","302","303","304"]);
 a.ok(r.claims.every(c=>c.kind==="espn_listed_starter"&&c.source==="ESPN"&&c.researchOnly===true&&c.officialParticipationVerified===false&&/^[a-f0-9]{64}$/.test(c.sourceDigest)&&Date.parse(c.observedAt)<=Date.parse(c.retainedAt)));
 await a.rejects(F.listedStarters(s.x,at(1)),/starter_reports_required/);a.equal((await F.listedStarters(s.x,at(-1),[])).teams,0);a.equal((await F.listedStarters(s.x,at(10),[])).teams,0);
 const report=q=>({sport:"NBA",eventId:"22600444",startAt:START,team:"NYK",playerId:"300",kind:"out",retainedAt:at(0),...q});
 for(const q of [{},{kind:"questionable"},{kind:"Doubtful"},{kind:"nba_not_listed_starter"},{kind:"nba_published_starter",playerId:"309"},{kind:"available",team:"BOS"},{kind:"available",startAt:at(60)}]){
  const h=await F.listedStarters(s.x,at(1),[report(q)]);a.deepEqual(h.holds,{conflicting_report:1},JSON.stringify(q));a.deepEqual([...new Set(h.claims.map(c=>c.team))],["BOS"]);}
 for(const q of [{playerId:"309"},{kind:"available"},{kind:"nba_published_starter"},{eventId:"1"},{retainedAt:at(5)}])a.equal((await F.listedStarters(s.x,at(1),[report(q)])).teams,2,JSON.stringify(q));
 const only=async(o,why)=>{const q=await run(o),h=await F.listedStarters(q.x,at(1),[]);a.equal(h.teams,0);a.deepEqual(h.holds,{[why]:o.count??2});};
 await only({date:"2026-12-27T01:10Z"},"start_not_exact");await only({events:[nba]},"identity_clock");await only({events:[event,{...event,eventId:"7"}],count:4},"event_not_unique");
 await only({events:[{...event,roster:[...event.roster,{playerId:"300",name:"Other",team:"BOS",position:"C"},{playerId:"400",name:"Other",team:"NYK",position:"C"}]}]},"player_not_unique");
 let n=5;const w=await run({n:()=>n});n=0;w.tick();await F.collect(w.x,w.o);a.equal((await F.listedStarters(w.x,at(1),[])).teams,0);
});
