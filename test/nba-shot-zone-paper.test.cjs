"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {zone,validate,prepare,persist,readPackets,REV,reconcile}=require("../scripts/nba-shot-zone-paper.cjs");
const {evaluate}=require("../src/morning-paper-calibration.cjs");
const at="2026-11-29T17:23:43.921Z",digest="a".repeat(64),tip="2026-11-29T18:00:00Z",seen="2026-11-29T16:00:00Z";
function packet(){
 const games=Array.from({length:35},(_,i)=>{
  const home=i<8?"ORL":"LAL",away=i>=8&&i<13?"WAS":"CHI";
  const rows=[[home,away],[away,home]].flatMap(([team,opponent],j)=>Array.from({length:5},(_,l)=>{
   const m=opponent==="WAS"?4:2,t=opponent==="WAS"?3:1;
   return {playerId:String(i<8&&j===0&&l===0?111:200+i*10+j*5+l),team,opponent,
    zones:[[5,m],[2,1],[2,1],[4,t],[2,1]],ft:2,points:2+(m+2)*2+(t+1)*3,threes:t+1};
  }));
  return {eventId:"00226"+String(i+1).padStart(5,"0"),startAt:new Date(Date.UTC(2026,9,i+2,18)).toISOString(),home,away,
   officialDigest:digest,independentDigest:"b".repeat(64),rows};
 });
 return {kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:seen,games};
}
test("zone classification preserves official shot value and rejects non-data",()=>{
 a.equal(zone({xLegacy:220,yLegacy:9,shotDistance:22,shotValue:3}),"corner3");
 a.equal(zone({xLegacy:0,yLegacy:20,shotDistance:2,shotValue:2}),"rim");
 a.equal(zone({xLegacy:0,yLegacy:20,shotDistance:2,shotValue:1}),null);
});
test("exact-line NBA shadow needs read-back, box agreement and enough recent matches",async()=>{
 const p=packet(),m=new Map(),s={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},
  read:async(k)=>m.get(k)??null};
 const rr=await persist(s,p,()=>seen);a.equal(rr.games,35);
 const got=await readPackets(s,at),fn=prepare(got,at);
 const offer={sport:"NBA",period:"full_game",market:"points",team:"ORL",opponent:"WAS",playerId:"111",eventId:"22600052",startAt:tip,line:14.5};
 const r=fn(offer);a.equal(r.revision,REV);a.equal(r.playerGames,8);a.equal(r.opponentGames,5);a.equal(r.approved,false);
 a.equal(fn({...offer,market:"threePointersMade",line:2.5}).zones.length,2);
 a.equal(fn({...offer,market:"rebounds"}),null);
 a.equal(fn({...offer,opponent:"BOS"}),null);
 a.equal(prepare(got.map(x=>({...x,readbackAt:tip})),at)(offer),null);
 a.equal(prepare(got.map(x=>({...x,games:x.games.slice(0,8)})),at)(offer),null);
 const g=p.games[0];a.throws(()=>validate({...p,games:[{...g,rows:[{...g.rows[0],points:1},...g.rows.slice(1)]}]}),/totals/);
 const done={...offer,asOf:at,outcome:"higher",officialFinalAt:"2026-11-29T22:00:00Z",probability:{higher:.50,lower:.50},
  baseline:{higher:.45,lower:.55},shotZoneShadow:r};
 a.equal(evaluate([done],null).shotZoneShadow.againstHitRate.decisionCount,1);
});
test("official NBA CDN fallback preserves exact box, independent result, game and shot-zone gates",()=>{
 const {reconcileCdn}=require("../scripts/nba-shot-zone-paper.cjs");
 const gameId="0022600297",startAt="2026-11-28T22:00:00Z",f=x=>Buffer.from(JSON.stringify(x));
 const team=(teamTricode,personId)=>({teamTricode,score:3,players:[{personId,statistics:{
  minutes:"PT24M00.00S",points:3,fieldGoalsMade:1,fieldGoalsAttempted:1,threePointersMade:1,threePointersAttempted:1,freeThrowsMade:0}}]});
 const g={gameId,gameStatus:3,gameTimeUTC:startAt,homeTeam:team("WAS",11),awayTeam:team("ORL",12)};
 const action=(personId,teamTricode)=>({actionNumber:personId,isFieldGoal:1,actionType:"3pt",shotResult:"Made",
  xLegacy:220,yLegacy:9,shotDistance:22,personId,teamTricode});
 const plays={gameId,actions:[action(11,"WAS"),action(12,"ORL"),...Array.from({length:50},()=>({isFieldGoal:0}))]};
 const m={id:gameId,home:"WAS",away:"ORL",espnId:"fixture"};
 const external=f({header:{id:"fixture",competitions:[{date:startAt,status:{type:{completed:true}},competitors:[
  {homeAway:"home",team:{abbreviation:"WSH"},score:"3"},{homeAway:"away",team:{abbreviation:"ORL"},score:"3"}
 ]}]}});
 const run=(p=plays,box=g,proof=external)=>reconcileCdn(f({game:box}),f({game:p}),m,proof,at);
 a.equal(run().rows[0].zones[3][1],1);
 a.throws(()=>run({...plays,gameId:"0022600298"}),/scope/);
 a.throws(()=>run(plays,{...g,gameStatus:2}),/scope/);
 a.throws(()=>run(plays,g,f({})),/independent_final_disagrees/);
 a.throws(()=>run({...plays,actions:plays.actions.map((x,i)=>i===0?{...x,shotResult:"Missed"}:x)}),/totals/);
});
test("host-wide NBA CDN denial is recorded and does not fan out across the slate",async()=>{
 const {collect}=require("../scripts/nba-shot-zone-paper.cjs");
 const calls=[];
 const r=await collect({read:async()=>null},{now:()=>at,fetcher:async url=>{
  calls.push(new URL(url).hostname);
  if(url.startsWith("https://site.api.espn.com"))return Buffer.from("{}");
  throw Error("source_http_403");
 }});
 a.equal(r.status,"no_independent_box_reconciled_games");
 a.equal(r.cdnUnavailable,true);
 a.equal(calls.filter(h=>h==="cdn.nba.com").length,2);
 a.equal(calls.filter(h=>h==="www.nba.com").length,1);
 a.equal(r.webUnavailable,true);
 a.ok(r.skippedAfterDenial>=0);
 a.ok(r.sourceRequests<=4);
 a.ok(r.failures.source_http_403>=2);
 a.equal(r.paidRequests,0);
});

test("alternate reconciled archive feeds same model with first-readback cutoff",async()=>{
 const m=new Map(),aStore={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)??null};
 const p=packet(),sourceDigests={shots:digest,players:digest,games:digest,boxes:digest};
 p.source="SportsDataverse ESPN shots + NBA box logs";p.sourceDigests=sourceDigests;
 p.games=p.games.map(g=>({...g,source:"SportsDataverse ESPN shots",sourceDigests}));
 await persist(aStore,p,()=>seen,{alternate:true});
 const got=await readPackets(aStore,at);a.equal(got.length,1);
 const offer={sport:"NBA",period:"full_game",market:"points",team:"ORL",opponent:"WAS",playerId:"111",eventId:"22600052",startAt:tip,line:14.5};
 a.ok(prepare(got,at)(offer)?.probability);
 a.equal((await readPackets(aStore,"2026-11-29T15:59:00Z")).length,0);
 await a.rejects(()=>persist(aStore,{...p,source:"unapproved source"},()=>seen,{alternate:true}),/invalid_alternate_source/);
});
