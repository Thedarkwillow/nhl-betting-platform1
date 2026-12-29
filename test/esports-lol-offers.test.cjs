"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const S=require("../scripts/esports-lol-offers.cjs"),L=require("../src/esports-lol-forecast.cjs"),G=require("../scripts/collect-golgg-lol.cjs");
const five=t=>[1,2,3,4,5].map(i=>t*10+i),tag=id=>"nick"+id,day=n=>new Date(Date.parse("2026-01-10T00:00:00Z")+n*86400000).toISOString().slice(0,10);
// gol.gg match lists: teams 1-4, two games a day for each pairing; the first team wins game 1.
function docs(days=60){const rows=new Map(),put=(p,r)=>(rows.get(p)??rows.set(p,[]).get(p)).push(r);let id=100;
 for(let d=0;d<days;d++)for(const [x,y] of [[1,2],[3,4]])for(let g=0;g<2;g++){id++;for(const [t,won] of [[x,g===0],[y,g===1]])five(t).forEach((p,i)=>put(p,{gameId:id,date:day(d),result:won?"win":"loss",kills:(p*7+d*3+g)%6+i%2}));}
 return [...rows].map(([playerId,r])=>({kind:"golgg_lol_player_matchlist_v1",playerId,player:tag(playerId),rows:r}));}
const NOW=new Date("2026-04-01T09:00:00Z"),START="2026-04-01T18:00:00Z",KEY="morning/esports-partner-offers-v1/2026-04-01/0200-LOL.json";
function mem(){const s=new Map();return {s,read:async(k,{missingOk}={})=>{if(!s.has(k)){if(missingOk)return null;throw Error("missing:"+k);}return s.get(k);},putIfAbsent:async(k,b)=>{if(s.has(k))return false;s.set(k,Buffer.from(b));return true;}};}
const offer=(id,team,o={})=>({projectionId:"pj"+id,providerGameId:"g1",providerPlayerId:"pp"+id,player:tag(id),team,stat:"kills",maps:[1,2],line:5.5,eventStartsAt:START,market:"MAPS 1-2 Kills",tier:"standard",...o});
const capture=rows=>Buffer.from(JSON.stringify({kind:"restricted_partner_esports_offer_capture_v1",title:"LOL",capturedAt:"2026-04-01T08:59:00Z",rows}));
const series=(id,at,a=1,b=2)=>({id:String(id),startTimeScheduled:at,title:{id:"3",nameShortened:"lol"},teams:[a,b].map(t=>({baseInfo:{id:String(t),name:"T"+t}})),tournament:{id:"7",name:"x"}});
const state=(kills=3,o={})=>({id:"900",valid:true,started:true,finished:true,teams:[{id:"1",name:"T1",won:true},{id:"2",name:"T2",won:false}],
 games:[1,2].map(n=>({id:"g"+n,sequenceNumber:n,started:true,finished:true,teams:[1,2].map(t=>({id:String(t),won:t===1,players:five(t).map(p=>({id:String(p),name:tag(p),kills,deaths:1}))}))})),...o});
const env={GRID_API_KEY:"k",GRID_BETTING_DATA_AUTHORIZED:"1",GRID_NO_CHARGE_CONFIRMED:"1"};
// One client for both sources. o: list (GRID series), rosters, st (series state), names (gol.gg list), grid/gg status codes.
function web(o={}){const calls=[];const names=o.names??[1,2].flatMap(five).map(p=>[p,tag(p)]);
 const json=x=>new Response(JSON.stringify(x),{status:200,headers:{"content-type":"application/json"}}),html=x=>new Response(x,{status:200});
 return {calls,client:async(u,opt)=>{calls.push(u);
  if(u.includes("grid.gg")){if(o.grid)return new Response("",{status:o.grid});const q=JSON.parse(opt.body).query;
   if(q.includes("allSeries"))return json({data:{allSeries:{pageInfo:{hasNextPage:false},edges:(o.list??[series(900,START)]).map(node=>({node}))}}});
   if(q.includes("players(first")){const t=Number(/id:"(\d+)"/.exec(q)[1]);return json({data:{players:{edges:(o.rosters?.[t]??five(t)).map(p=>({node:{id:String(p),nickname:tag(p)}}))}}});}
   return json({data:{seriesState:o.st===undefined?state():o.st}});}
  if(o.gg)return new Response("",{status:o.gg});
  if(u.includes("/players/list/"))return html("<table><tr><th>Player</th><th>Games</th><th>Avg kills</th></tr>"+names.map(([id,n])=>`<tr><td><a href="./player-stats/${id}/x/">${n}</a></td><td>9</td><td>2</td></tr>`).join("")+"</table>");
  return html("<table><tr><th>Champion</th><th>Result</th><th>KDA</th><th>Date</th><th>Game</th></tr></table>");}};}
const board=[offer(11,"A"),offer(12,"A"),offer(13,"A"),offer(21,"B",{line:4.5})],history={docs:docs()};
async function frozen(o={},rows=board,extra={}){const a=mem(),w=web(o);a.s.set(KEY,capture(rows));const r=await S.freeze(a,KEY,{env,client:w.client,pause:async()=>{},now:()=>NOW,history,...extra});return {a,r,w};}
test("games are grouped into series by the same two teams on one day, in game-id order",()=>{
 const g=L.gameRows(docs(3));assert.equal(g.games,12);assert.equal(g.series,6);assert.deepEqual([...new Set(g.rows.map(r=>r.mapNo))].sort(),[1,2]);
 // Two single games on one day against different opponents are two series.
 const rows=(p,...x)=>({kind:"golgg_lol_player_matchlist_v1",playerId:p,rows:x.map(([gameId,result])=>({gameId,date:"2026-02-01",result,kills:1}))});
 const day=L.gameRows([...five(1).map(p=>rows(p,[1,"win"],[2,"win"])),...five(2).map(p=>rows(p,[1,"loss"])),...five(3).map(p=>rows(p,[2,"loss"]))]);assert.equal(day.series,2);assert.ok(day.rows.every(r=>r.mapNo===1));
 const bad=L.gameRows([{...rows(11,[1,"win"])},{kind:"golgg_lol_player_matchlist_v1",playerId:12,rows:[{gameId:1,date:"2026-02-02",result:"win",kills:1}]}]);assert.equal(bad.games,0);assert.equal(bad.conflictingGames,1);
});
test("a forecast uses earlier games only and abstains on short history",()=>{
 const rows=L.gameRows(docs()).rows,f=L.fit(rows),x=L.forecast(f,11,{maps:[1,2],line:5.5,beforeMs:NOW.getTime()});assert.equal(x.status,"forecast");assert.ok(Math.abs(x.model.pHigher+x.model.pLower+x.model.pPush-1)<1e-3);assert.equal(x.historicalFrequency.n,60);
 assert.equal(L.forecast(f,11,{maps:[1,2],line:5.5,beforeMs:Date.parse(day(2)+"T00:00:00Z")}),null);assert.equal(L.forecast(f,999,{maps:[1],line:1.5,beforeMs:NOW.getTime()}),null);
 const b=L.backtest(rows);assert.equal(b.status,"ok");assert.ok(b.playerSeries>100&&b.model.brier>0);
});
test("freeze binds to one GRID series, saves once and stays pregame; grade settles from the finished series",async()=>{
 const {a,r,w}=await frozen();assert.equal(r.status,"frozen_immutable_readback_verified");assert.equal(r.binding.boundOffers,4);assert.equal(r.forecasts.forecast,4);assert.equal(r.prospective,4);
 const text=a.s.get(r.key).toString(),doc=JSON.parse(text);assert.ok(!text.includes("nick"));assert.deepEqual([doc.rows[3].bp.matchId,doc.rows[3].bp.teamId,doc.rows[3].bp.opponentId,doc.rows[3].bp.golggPlayerId],[900,2,1,21]);
 const n=w.calls.length,again=await S.freeze(a,KEY,{env,client:w.client,pause:async()=>{},now:()=>NOW,history});assert.equal(again.forecasts.alreadyFrozen,4);assert.equal(again.status,"nothing_to_freeze");assert.equal(w.calls.length,n);
 const g=(when,o,x={})=>S.grade(a,{env,client:web(o).client,pause:async()=>{},now:()=>new Date(when),...x}),later="2026-04-02T09:00:00Z";
 assert.equal((await g("2026-04-01T12:00:00Z")).pending.not_started,4);
 assert.equal((await g(later,{st:state(3,{finished:false})})).pending.not_final,4);assert.equal((await g(later,{st:null})).pending.series_state_missing,4);assert.equal((await g(later,{grid:429})).pending.series_state_unavailable,4);
 const unnumbered=state();delete unnumbered.games[0].sequenceNumber;assert.equal((await g(later,{st:unnumbered})).pending.final_record_rejected,4);
 const size=a.s.size,dry=await g(later,{},{dry:true});assert.equal(dry.graded.higher,4);assert.equal(a.s.size,size);
 const done=await g(later);assert.equal(done.graded.higher,4);assert.equal(done.written,1);assert.equal(done.scores["prospective:standard"].n,4);
 const repeat=await g(later,{grid:500});assert.equal(repeat.alreadyGraded,1);assert.equal(repeat.graded.higher,4);
});
test("an unplayed listed game or an absent player is void",()=>{
 const C=require("../src/esports-cod-offers.cjs"),row={maps:[1,2,3],line:5.5,startAt:START,bp:{matchId:900,teamId:1,opponentId:2,playerId:11}},f=S.finals(state(),row);
 assert.equal(C.settle(row,f.g,{now:NOW}).reason,"listed_map_not_played");assert.equal(C.settle({...row,maps:[1],bp:{...row.bp,playerId:99}},f.g,{now:NOW}).reason,"player_not_on_every_listed_map");
 assert.equal(S.finals(state(),{...row,bp:{...row.bp,opponentId:5}}).reason,"final_record_rejected");
});
test("nothing is bound without one proven series, current rosters and a unique history name",async()=>{
 const st=async(o,rows,x)=>(await frozen(o,rows,x)).r;
 assert.equal((await st({list:[series(900,"2026-04-01T21:00:00Z")]})).binding.no_event_within_90_minutes,1);
 assert.equal((await st({list:[series(900,START),series(901,"2026-04-01T18:30:00Z")]})).binding.ambiguous_event,1);
 assert.equal((await st({rosters:{1:five(5)}})).binding.no_roster_match,1);
 assert.equal((await st({},[offer(11,"A"),offer(12,"A"),offer(13,"B"),offer(21,"B")])).binding.team_side_conflict,1);
 const names=[1,2].flatMap(five).filter(p=>p!==12).map(p=>[p,tag(p)]),dup=await st({names:[...names,[77,tag(11)]]});assert.equal(dup.history.names.ambiguous,1);assert.equal(dup.history.names.missing,1);assert.equal(dup.forecasts.forecast,2);
 assert.equal((await st({grid:403})).status,"grid_series_unavailable");assert.equal((await st({gg:429})).status,"golgg_index_unavailable");
 const off=await st({},board,{env:{GRID_API_KEY:"k"}});assert.equal(off.grid.status,"not_authorized");assert.equal(off.grid.requests,0);
 assert.equal((await st({},board,{now:()=>new Date("2026-04-01T17:50:00Z")})).status,"nothing_upcoming");
});
test("the player list marks a name shared by two players",()=>{
 const h=ids=>"<table><tr><th>Player</th><th>Games</th><th>Avg kills</th></tr>"+ids.map(i=>`<tr><td><a href="./player-stats/${i}/">Same</a></td><td>3</td><td>1</td></tr>`).join("")+"</table>";
 assert.equal(G.playerIndex(h([1,2])).get("same").ambiguous,true);assert.equal(G.playerIndex(h([1,1])).get("same").ambiguous,undefined);
 assert.deepEqual(S.seasonsNow(Date.parse("2027-01-20T00:00:00Z")),["S17","S16"]);
});
test("a gol.gg timeout or server error is retried once and a refusal is not",async()=>{
 const run=async statuses=>{const a=mem(),w=web();a.s.set(KEY,capture(board));let n=0;const client=async(u,o)=>{if(u.includes("gol.gg")&&n<statuses.length){const s=statuses[n++];if(s==="timeout")throw Object.assign(Error("x"),{name:"TimeoutError"});if(s!==200)return new Response("",{status:s});}return w.client(u,o);};
  return S.freeze(a,KEY,{env,client,pause:async()=>{},now:()=>NOW,history});};
 const ok=await run(["timeout",200,503]);assert.equal(ok.status,"frozen_immutable_readback_verified");assert.equal(ok.golgg.failed_timeout,1);assert.equal(ok.golgg.http_503,1);assert.equal(ok.golgg.failed,undefined);
 const down=await run(["timeout","timeout"]);assert.equal(down.status,"golgg_index_unavailable");assert.equal(down.golgg.failed,1);
 const refused=await run([403]);assert.equal(refused.golgg.requests,1);assert.equal(refused.golgg.stopped,"http_403");
});
