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

test("supplemental shot receipts are immutable and as-of guarded",async()=>{
 const p=packet(),m=new Map(),mem={putIfAbsent:async(k,b)=>!m.has(k)&&!!m.set(k,b),read:async k=>m.get(k)??null};
 await persist(mem,{...p,games:p.games.slice(0,8)},()=>seen);
 await persist(mem,{...p,games:p.games.slice(8)},()=>seen,"midday");
 a.equal((await readPackets(mem,at)).length,2);a.equal((await persist(mem,p,()=>seen,"midday")).status,"existing_shot_packet_no_overwrite");a.equal((await readPackets(mem,"2026-11-29T15:00:00Z")).length,0);
});

test("shot recovery prioritizes current team gaps, reserves league reference and retains older receipts",async()=>{
 const {prioritize}=require("../scripts/nba-shot-zone-paper.cjs");
 const t="2026-12-02T01:00:00Z",make=(i,home,away)=>({id:"00226"+String(i).padStart(5,"0"),home,away,doc:{startAt:"2026-11-28T20:00:00Z"}});
 const current=[{sport:"NBA",observedAt:t,startAt:"2026-12-02T03:00:00Z",teams:[{code:"ORL"},{code:"WAS"}]}];
 const targets=[...Array.from({length:10},(_,i)=>make(i+50,"LAL","CHI")),...Array.from({length:10},(_,i)=>make(i+100,"ORL","WAS"))];
 const out=prioritize(targets,[],current,t);
 a.equal(out.length,8);a.equal(out.slice(0,7).every(x=>x.home==="ORL"),true);a.equal(out[7].home,"LAL");
 const p=packet(),m=new Map(),mem={read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>!m.has(k)&&!!m.set(k,v)};
 await persist(mem,p,()=>seen);
 a.equal((await readPackets(mem,"2026-12-10T00:00:00Z")).length,1);
 const d={},fn=prepare([],at,d);a.equal(fn({sport:"NBA",period:"full_game",market:"points",team:"ORL",opponent:"WAS",eventId:"1",playerId:"111",startAt:tip,line:20.5}),null);
 a.equal(d.insufficient_player_games,1);
});

test("production shot intake uses the retained reconciled history and requests no source",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{sha}=require("../scripts/morning-board-identity-join.cjs"),{collect}=require("../scripts/nba-shot-zone-paper.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"shots-")),dir=path.join(root,"research/pickfinder-public-validation-v1/nba-final-history"),now="2026-12-20T21:00:00.000Z",startAt="2026-12-18T00:00:00Z";fs.mkdirSync(dir,{recursive:true});
 const m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>!m.has(k)&&!!m.set(k,v)},H="morning/nba-espn-history-v1/";
 const add=(gameId,change=x=>x,officialRows=x=>x)=>{
  const players=["ORL","WAS"].flatMap((team,j)=>Array.from({length:5},(_,i)=>({playerId:String(gameId%100*100+j*10+i),team,zones:i?[[2,1],[0,0],[0,0],[1,1],[0,0]]:null,fga:i?3:0,fgm:i?2:0,tpa:i?1:0,ftm:1,pts:i?6:1,tpm:i?1:0})));
  const rows=officialRows(players.map(p=>({playerId:Number(p.playerId),team:p.team,appeared:true,points:p.pts,threePointersMade:p.tpm,fieldGoalsAttempted:p.fga,fieldGoalsMade:p.fgm,threePointersAttempted:p.tpa,freeThrowsMade:p.ftm})));
  const official=Buffer.from(JSON.stringify({kind:"nba_official_web_final_history_v1",gameId,startAt,capturedAt:"2026-12-18T06:00:00Z",officialFinalClockVerified:true,scheduleEvidence:{independentResponseSha256:digest},sourceUrl:"https://www.nba.com/game/was-vs-orl-00"+gameId+"/box-score",rows}));
  fs.writeFileSync(path.join(dir,sha(official)+".json"),official);
  const b=Buffer.from(JSON.stringify(change({kind:"nba_espn_reconciled_game_v1",gameId:String(gameId),startAt,home:"ORL",away:"WAS",observedAt:"2026-12-18T10:00:00Z",responseSha256:digest,shotFrame:{status:"verified"},players})));
  const k=H+"games/2026-12/"+gameId+"-"+sha(b).slice(0,16)+".json";m.set(k,b);m.set(H+"done/"+gameId+".json",Buffer.from(JSON.stringify({key:k})));
 };
 add(22600401);add(22600402,d=>({...d,shotFrame:{status:"unverified_zones_withheld"}}));add(22600403,d=>{d.players[1].pts=9;return d;});
 // A chart one attempt over or short of the box, or a box that disagrees with the official one, loses that row only.
 const six=d=>{d.players.push({...structuredClone(d.players[1]),playerId:"9001",team:"ORL"});return d;},sixOfficial=r=>[...r,{...r[1],playerId:9001}];
 add(22600404,d=>{six(d).players[1].zones[4][0]=1;return d;},sixOfficial);
 add(22600405,d=>{six(d).players[1].zones[0][0]=1;d.players[1].zones[0][1]=1;return d;},sixOfficial);
 add(22600406,six,r=>sixOfficial(r).map((x,i)=>i===1?{...x,fieldGoalsAttempted:4}:x));
 // Roster disagreements and unreadable records reject their own game and nothing else.
 add(22600407,x=>x,r=>r.slice(1));add(22600408,d=>{d.players[2].playerId=d.players[1].playerId;return d;});
 add(22600409);m.set(H+"done/22600409.json",Buffer.from("{"));
 add(22600410);{const b=Buffer.from("{"),k=H+"games/2026-12/22600410-"+sha(b).slice(0,16)+".json";m.set(k,b);m.set(H+"done/22600410.json",Buffer.from(JSON.stringify({key:k})));}
 // A box with attempts but no chart is missing evidence, not a zero.
 add(22600411,d=>{six(d).players[1].zones=null;return d;},sixOfficial);
 try{
  const r=await collect(archive,{now:()=>now,root});a.equal(r.status,"restricted_shot_packet_readback_verified");a.equal(r.games,5);a.equal(r.sourceRequests,0);
  a.deepEqual(r.rejected,{history_scope_or_frame:1,history_box:1,history_roster:2,history_marker:1,history_document:1});a.deepEqual(r.withheld,{games:4,playerRows:4});
  const got=await readPackets(archive,"2026-12-20T22:00:00Z");a.equal(got[0].games[0].eventId,"0022600401");a.equal(got[0].games[0].rows.length,10);
  for(const g of got[0].games.slice(1)){a.equal(g.rows.length,10);a.equal(g.withheldRows,1);a.ok(!g.rows.some(x=>x.playerId===String(Number(g.eventId)%100*100+1)));}
  a.equal((await collect(archive,{now:()=>now,root})).status,"existing_shot_packet_no_refetch");
  a.equal((await collect(archive,{now:()=>now,root,slot:"midday"})).status,"no_new_verified_games");
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("legacy retained charts count only with a proof archived before the forecast",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{sha}=require("../scripts/morning-board-identity-join.cjs"),{proveLegacy,LEGACY_PROOF_FROM}=require("../scripts/nba-shot-zone-paper.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"legacy-")),dir=path.join(root,"research/pickfinder-public-validation-v1/nba-final-history"),startAt="2026-12-18T00:00:00.000Z";fs.mkdirSync(dir,{recursive:true});
 const m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>!m.has(k)&&!!m.set(k,v)},H="morning/nba-espn-history-v1/",games=[];
 const add=(gameId,{doc=x=>x,game=x=>x,history=true}={})=>{
  const players=["ORL","WAS"].flatMap((team,j)=>Array.from({length:6},(_,i)=>({playerId:String(gameId%100*100+j*10+i),team,zones:[[2,1],[0,0],[0,0],[1,1],[0,0]],fga:3,fgm:2,tpa:1,ftm:1,pts:6,tpm:1})));
  const official=Buffer.from(JSON.stringify({kind:"nba_official_web_final_history_v1",gameId,startAt,capturedAt:"2026-12-18T06:00:00Z",officialFinalClockVerified:true,scheduleEvidence:{independentResponseSha256:digest},sourceUrl:"https://www.nba.com/game/was-vs-orl-00"+gameId+"/box-score",
   rows:players.map(p=>({playerId:Number(p.playerId),team:p.team,appeared:true,points:p.pts,threePointersMade:p.tpm,fieldGoalsAttempted:p.fga,fieldGoalsMade:p.fgm,threePointersAttempted:p.tpa,freeThrowsMade:p.ftm}))}));
  fs.writeFileSync(path.join(dir,sha(official)+".json"),official);
  const d=doc({kind:"nba_espn_reconciled_game_v1",gameId:String(gameId),startAt,home:"ORL",away:"WAS",observedAt:"2026-12-18T10:00:00Z",responseSha256:digest,shotFrame:{status:"verified"},players}),b=Buffer.from(JSON.stringify(d)),k=H+"games/2026-12/"+gameId+"-"+sha(b).slice(0,16)+".json";
  if(history){m.set(k,b);m.set(H+"done/"+gameId+".json",Buffer.from(JSON.stringify({key:k})));}
  games.push(game({eventId:"00"+gameId,startAt,home:"ORL",away:"WAS",officialDigest:sha(official),independentDigest:digest,source:"ESPN reconciled history archive",coordinateFrame:"espn_halfcourt_checked_shot_distances_v1",
   rows:d.players.map(p=>({playerId:p.playerId,team:p.team,opponent:p.team==="ORL"?"WAS":"ORL",zones:p.zones,ft:p.ftm,points:p.pts,threes:p.tpm}))}));
 };
 add(22600401);
 add(22600402,{doc:d=>{d.players[1].zones=[[3,1],[0,0],[0,0],[1,1],[0,0]];return d;}});           // one attempt over the box
 add(22600403,{game:g=>({...g,rows:g.rows.map((r,i)=>i===2?{...r,zones:[[1,1],[1,0],[0,0],[1,1],[0,0]]}:r)})}); // stored row differs from its source
 add(22600404,{game:g=>({...g,independentDigest:"b".repeat(64)})});add(22600405,{history:false});add(22600406,{game:g=>({...g,officialDigest:"c".repeat(64)})});
 add(22600407,{doc:d=>{for(const i of [0,1])d.players[i].zones=[[3,1],[0,0],[0,0],[1,1],[0,0]];return d;}});
 add(22600408,{game:g=>({...g,withheldRows:0})});                                                     // written under the exact-row rule
 try{
  await persist(archive,{kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:"2026-12-20T21:00:00.000Z",games},()=>"2026-12-20T21:00:01.000Z");
  const before="2026-12-31T12:59:59Z",late="2026-12-31T15:00:00Z",ids=async at=>(await readPackets(archive,at))[0].games.map(g=>g.eventId.slice(-1)+":"+g.rows.length).join();
  a.equal(await ids(LEGACY_PROOF_FROM),"8:12");                                                       // no proof: no legacy evidence
  const dry=await proveLegacy(archive,{root,write:false,now:()=>"2026-12-31T14:00:00.000Z"});a.equal(dry.written,0);a.equal(await ids(late),"8:12");
  const r=await proveLegacy(archive,{root,now:()=>"2026-12-31T14:00:00.000Z"});
  a.equal(r.written,1);a.equal(r.games,7);a.equal(r.proved,3);a.equal(r.exactRows,34);a.equal(r.excludedRows,2);
  a.deepEqual(r.unproved,{source_response_differs:1,not_in_history_archive:1,official_final_missing:1,too_few_exact_rows:1});
  a.equal(await ids(late),"1:12,2:11,3:11,8:12");
  a.equal(await ids("2026-12-31T13:30:00Z"),"8:12");                                                  // proof not yet known
  a.equal((await ids(before)).split(",").length,8);                                                   // earlier forecasts replay unchanged
  const again=await proveLegacy(archive,{root,now:()=>late});a.equal(again.written,0);a.equal(again.alreadyProved,1);a.equal(again.excludedRows,2);
  const k=[...m.keys()].find(k=>k.includes("legacy-proof")&&!k.endsWith("receipt.json"));m.set(k,Buffer.from("{}"));await a.rejects(readPackets(archive,late),/shot_proof_digest_mismatch/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
