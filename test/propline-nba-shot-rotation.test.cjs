"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {reconcile,scoreMatch,historicalRoles,F}=require("../scripts/propline-nba-shot-rotation.cjs");
const P=require("../scripts/nba-shot-zone-paper.cjs");
const at="2026-12-20T23:00:00.000Z",startAt="2026-12-18T01:00:00.000Z",raw=x=>Buffer.from(JSON.stringify(x));
function data(){
 const rows=[],players=[],stats=[],plays=[],starters={home:[],away:[]};
 const score={id:"123",sport_key:"basketball_nba",status:"final",completed:true,commence_time:startAt,home_team:"Test Home",away_team:"Test Away",home_score:20,away_score:20};
 let action=0;
 for(const [side,tm,opp] of [["home","AAA","BBB"],["away","BBB","AAA"]])for(let i=0;i<5;i++){
  const id=String(rows.length+1),pid="nba:"+id;
  rows.push({playerId:Number(id),team:tm,opponent:opp,home:side==="home",appeared:true,identityVerified:true,officialGameFinalVerified:true,minutes:48,points:4,threePointersMade:0,fieldGoalsAttempted:3,fieldGoalsMade:2,threePointersAttempted:0,freeThrowsMade:0});
  players.push({player_id:pid,nba_person_id:Number(id),team:side,team_tricode:tm,played:true,starter:true});starters[side].push(pid);
  for(const result of ["made","made","missed"])plays.push({id:++action,type:"2pt",team:side,team_tricode:tm,player_id:pid,shot_result:result});
  for(const [stat_type,stat_value] of Object.entries({points:4,threes:0,minutes:48,shot_rim_fga:3,shot_rim_fgm:2}))stats.push({player_id:pid,team_abbr:tm,stat_type,stat_value});
 }
 while(plays.length<60)plays.push({id:++action,type:"timeout"});
 const doc={startAt,capturedAt:"2026-12-18T04:00:00Z",rows},target={id:"0022600123",doc,raw:raw(doc),home:"AAA",away:"BBB"};
 return {target,score,play:{...score,event_id:"123",nba_game_id:target.id,final:true,players,plays,starters},stats:{...score,stats}};
}
test("reconciles native game/player, complete starters, official tracking zones, play totals and retained final",()=>{
 const d=data(),g=reconcile(d.target,d.score,raw(d.play),raw(d.stats),at);
 a.equal(g.coordinateFrame,F);a.equal(g.rows.length,10);a.deepEqual(g.rows[0].zones,[[3,2],[0,0],[0,0],[0,0],[0,0]]);a.equal(g.starters.AAA.length,5);
 a.equal(scoreMatch([d.score,{...d.score,id:"124"}],d.target),null);
 const role=historicalRoles([{readbackAt:at,sha256:"a".repeat(64),games:[g]}],at);
 a.equal(role[0].eventId,"22600123");a.equal(role[0].startAt,startAt);a.equal(role.length,2);
 a.equal(historicalRoles([{readbackAt:"2026-12-21T00:00:00Z",games:[g]}],at).length,0);
});
test("rejects missing/mismatched native identity, unverified totals, partial tracking and nonfinal rows",()=>{
 for(const mutate of [
  d=>d.play.nba_game_id="0022609999",
  d=>d.play.final=false,
  d=>d.play.starters.home.pop(),
  d=>d.play.players[0].played=false,
  d=>d.stats.stats.find(x=>x.stat_type==="shot_rim_fga").stat_value=4,
  d=>d.stats.stats=d.stats.stats.filter(x=>x.stat_type!=="shot_rim_fga"),
  d=>d.stats.stats=d.stats.stats.filter(x=>!x.stat_type.startsWith("shot_")),
  d=>d.play.plays[0].shot_result="missed",
  d=>d.target.doc.rows[0].identityVerified=false,
  d=>d.score.home_score=19
 ]){const d=data();mutate(d);a.throws(()=>reconcile(d.target,d.score,raw(d.play),raw(d.stats),at));}
});
test("shot-zone packet enforces complete starter IDs for the distinct tracking frame",()=>{
 const d=data(),g=reconcile(d.target,d.score,raw(d.play),raw(d.stats),at);
 a.throws(()=>P.validate({kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:at,games:[{...g,starters:{...g.starters,AAA:["6","1","2","3","4"]}}]}),/starters/);
});
test("tracking shot-zone opponent adjustment is compared to the same neutral estimator and never mixes geometric zones",()=>{
 const games=Array.from({length:35},(_,i)=>{
  const home=i<8?"ORL":"LAL",away=i>=8&&i<13?"WAS":"CHI";
  const rows=[[home,away],[away,home]].flatMap(([team,opponent],j)=>Array.from({length:5},(_,l)=>{
   const m=opponent==="WAS"?4:2,t=opponent==="WAS"?3:1;
   return {playerId:String(i<8&&j===0&&l===0?111:200+i*10+j*5+l),team,opponent,zones:[[5,m],[2,1],[2,1],[4,t],[2,1]],ft:2,points:2+(m+2)*2+(t+1)*3,threes:t+1};
  }));
  return {eventId:"00226"+String(i+1).padStart(5,"0"),startAt:new Date(Date.UTC(2026,10,i%28+2,18)).toISOString(),home,away,officialDigest:"a".repeat(64),independentDigest:"b".repeat(64),coordinateFrame:F,starters:Object.fromEntries([home,away].map(t=>[t,rows.filter(r=>r.team===t).map(r=>r.playerId)])),rows};
 });
 const p={kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:at,readbackAt:at,sha256:"a".repeat(64),games};P.validate(p);
 const offer={sport:"NBA",period:"full_game",market:"points",team:"ORL",opponent:"WAS",playerId:"111",eventId:"22600999",startAt:"2026-12-21T03:00:00Z",line:16.5};
 const x=P.prepareTracking([p],at)(offer);a.ok(x);a.equal(x.revision,"nba_tracking_zone_reconciled_shadow_v1");a.notDeepEqual(x.probability,x.neutralProbability);a.equal(x.approved,false);
 const {adjustment}=require("../scripts/v5-role-workload-pregame.cjs"),y=adjustment(.5,null,null,null,x);
 a.equal(y.status,"scored");a.notEqual(y.result,.5);a.equal(y.ingredients[0].kind,"nba_tracking_zone_defense_delta");
 a.equal(adjustment(.5,{status:"withheld_player_availability"},null,null,x).status,"availability_hold");
 const {evaluate}=require("../src/morning-paper-calibration.cjs");
 const graded={...offer,asOf:at,eventId:"22600999",outcome:"higher",officialFinalAt:"2026-12-21T06:00:00Z",platform:"PrizePicks",tier:"standard",probability:{higher:.5,lower:.5},baseline:{higher:.5,lower:.5},trackingShotZoneShadow:x};
 const result=evaluate([graded],null).defensiveMatchupValidation.shotZoneTracking;
 a.equal(result.length,1);a.equal(result[0].paired.decisionCount,1);a.equal(result[0].status,"insufficient_independent_sample");a.equal(result[0].approved,false);
 a.equal(evaluate([{...graded,trackingShotZoneShadow:{...x,knownThrough:"2026-12-21T04:00:00Z"}}],null).defensiveMatchupValidation.shotZoneTracking.length,0);

 // Per-tier counts say why a row has no tracking forecast, and leave the forecast itself unchanged.
 const rows=[{...offer,tier:"standard"},{...offer,tier:"goblin",playerId:"999"},{...offer,tier:"goblin",opponent:"XXX"},{...offer,tier:"demon",market:"assists"},{...offer,tier:"demon",startAt:at}];
 const seen=P.attachTracking(rows,[p],at);
 a.deepEqual(rows[0].trackingShotZoneShadow,x);a.ok(rows.slice(1).every(r=>!r.trackingShotZoneShadow));
 a.deepEqual(seen,{verifiedGames:35,conflictingGames:0,mostPlayerGames:8,playersWithEnoughGames:1,mostTeamGames:30,teamsWithEnoughGames:4,byTier:{standard:{offers:1,attached:1,rejected:{}},
  goblin:{offers:2,attached:0,rejected:{insufficient_player_games:1,insufficient_opponent_games:1}},demon:{offers:1,attached:0,rejected:{offer_contract_unsupported:1}}}});
 const few=P.attachTracking([{...offer,tier:"standard"}],[{...p,games:games.slice(0,15)}],at);
 a.deepEqual(few.byTier.standard.rejected,{insufficient_reference_games:1});
 const thin={...p,games:games.map(g=>({...g,rows:g.rows.map(r=>({...r,zones:r.playerId==="111"?r.zones.map(()=>[1,0]):r.zones}))}))};
 a.deepEqual(P.attachTracking([{...offer,tier:"standard"}],[thin],at).byTier.standard.rejected,{insufficient_zone_attempts:1});
 a.deepEqual(P.attachTracking([{...offer,tier:"standard"}],[],at),{verifiedGames:0,conflictingGames:0,mostPlayerGames:0,playersWithEnoughGames:0,mostTeamGames:0,teamsWithEnoughGames:0,byTier:{standard:{offers:1,attached:0,rejected:{insufficient_player_games:1}}}});

 const legacy={...p,games:p.games.slice(8).map(g=>({...g,coordinateFrame:"geometric"}))};
 a.equal(P.prepare([{...p,games:p.games.slice(0,8)},legacy],at)(offer),null);
});
test("existing source collector writes documented tracking only after full game reconciliation",()=>{
 const d=data();d.stats.stats.push({player_id:"nba:1",team_abbr:"AAA",stat_type:"touches",stat_value:42},{player_id:"nba:1",team_abbr:"AAA",stat_type:"potential_assists",stat_value:9});
 const result=reconcile(d.target,d.score,raw(d.play),raw(d.stats),at);a.equal(result.tracking.rows.length,1);a.equal(result.tracking.rows[0].metrics.touches,42);a.equal(result.tracking.rows[0].metrics.potential_assists,9);a.equal(result.tracking.roster.length,10);
 a.match(result.tracking.statsDigest,/^[a-f0-9]{64}$/);
 d.play.plays[0].shot_result="missed";a.throws(()=>reconcile(d.target,d.score,raw(d.play),raw(d.stats),at));
});

test("documented queryless NBA plays route passes the existing quota allowlist and retains tracking receipt",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto");
 const {collect}=require("../scripts/propline-nba-shot-rotation.cjs"),{immutable}=require("../scripts/morning-board-identity-join.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nba-tracking-route-"));
 try{
  const d=data(),dir=path.join(root,"research/pickfinder-public-validation-v1/nba-final-history");
  delete d.score.completed;delete d.play.completed;delete d.stats.completed;
  fs.mkdirSync(dir,{recursive:true});
  const final=raw({...d.target.doc,kind:"nba_official_web_final_history_v1",gameId:Number(d.target.id),officialFinalClockVerified:true,sourceUrl:"https://www.nba.com/game/bbb-vs-aaa-"+d.target.id+"/box-score",scheduleEvidence:{independentResponseSha256:"a".repeat(64)}});
  fs.writeFileSync(path.join(dir,createHash("sha256").update(final).digest("hex")+".json"),final);
  d.stats.stats.push({player_id:"nba:1",team_abbr:"AAA",stat_type:"touches",stat_value:42});
  const saved=new Map(),archive={read:async key=>saved.get(key)??null,putIfAbsent:async(key,b)=>{if(saved.has(key))return false;saved.set(key,b);return true;}};
  const calls=[],base="https://api.prop-line.com/v1/sports/basketball_nba";
  const s=await collect(archive,{root,clock:()=>at,store:immutable,request:async url=>{
   calls.push(url);
   // Exact existing shared quota allowlist, no extra query or endpoint.
   if(!/^https:\/\/api\.prop-line\.com\/v1\/sports\/basketball_nba\/(scores\?date_from=\d{4}-\d{2}-\d{2}&date_to=\d{4}-\d{2}-\d{2}|events\/\d+\/(plays|stats))$/.test(url))throw Error("historical_endpoint_denied");
   return raw(url.includes("/scores?")?[d.score]:url.endsWith("/plays")?d.play:d.stats);
  }});
  a.equal(s.status,"restricted_shot_packet_readback_verified");
  a.equal(s.games,1);a.equal(s.paidRequests,0);
  a.equal(s.retainedFinals,1);a.equal(s.retainedInside30d,1);a.equal(s.sourceScores,1);a.equal(s.matchedFinals,1);a.equal(s.eligibleUnretained,1);a.deepEqual(s.scoreMatchDiagnostics,{});
  a.deepEqual(calls,[base+"/scores?date_from=2026-11-20&date_to=2026-12-20",base+"/events/123/plays",base+"/events/123/stats"]);
  const packets=await P.readPackets(archive,at);
  a.equal(packets.length,1);a.equal(packets[0].games[0].tracking.rows[0].metrics.touches,42);
  const repeat=await collect(archive,{root,clock:()=>at,store:immutable,request:async()=>{throw Error("duplicate request");}});
  a.equal(repeat.status,"existing_shot_packet_no_refetch");
  a.equal(repeat.games,0);a.equal(repeat.existingGames,1);a.equal(repeat.existingPlayerCharts,10);a.equal(repeat.existingAttempts,30);a.equal(repeat.packetSha256,s.packetSha256);a.equal(repeat.readbackAt,s.readbackAt);a.equal(calls.length,3);
  const packetKey=[...saved.keys()].find(k=>k.endsWith("/"+s.packetSha256+".json"));const original=saved.get(packetKey);
  saved.set(packetKey,Buffer.from("tampered"));
  const held=await collect(archive,{root,clock:()=>at,store:immutable,request:async()=>{throw Error("duplicate request");}});
  a.equal(held.status,"existing_shot_packet_invalid_no_refetch");a.equal(held.existingGames,undefined);a.equal(calls.length,3);
  saved.set(packetKey,original);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("score target diagnostics distinguish rejection stages without accepting unverified scores",()=>{
 const {target,score}=data();
 const cases=[
  [[], "no_exact_clock_candidate"],
  [[{...score,sport_key:undefined}], "sport_field_unverified"],
  [[{...score,status:undefined}], "final_status_unverified"],
  [[{...score,id:"unknown"}], "source_id_unverified"],
  [[{...score,away_score:1}], "exact_score_unmatched"],
  [[score,{...score,id:"124"}], "ambiguous_score_event"]
 ];
 for(const [rows,expected] of cases){const reasons=[];a.equal(scoreMatch(rows,target,x=>reasons.push(x)),null);a.deepEqual(reasons,[expected]);}
 const reasons=[];a.equal(scoreMatch([score],target,x=>reasons.push(x)),score);a.deepEqual(reasons,[]);
});

test("exact provider integer event IDs are reconciled when JSON endpoints use different scalar types",()=>{
 const d=data();d.score.id=123;d.play.event_id="123";d.stats.id=123;
 a.equal(scoreMatch([d.score],d.target),d.score);
 const g=reconcile(d.target,d.score,raw(d.play),raw(d.stats),at);a.equal(g.eventId,d.target.id);
 for(const invalid of [0,-1,1.1,Number.MAX_SAFE_INTEGER+1,["123"],true,"123.0"]){
  a.equal(scoreMatch([{...d.score,id:invalid}],d.target),null);
 }
 d.stats.id="124";a.throws(()=>reconcile(d.target,d.score,raw(d.play),raw(d.stats),at));
 d.stats.id="00123";a.throws(()=>reconcile(d.target,d.score,raw(d.play),raw(d.stats),at));
});

test("missing eligible official finals must not consume the daily tracking claim or provider quota",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto");
 const {collect}=require("../scripts/propline-nba-shot-rotation.cjs"),{immutable}=require("../scripts/morning-board-identity-join.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nba-tracking-preflight-")),saved=new Map();
 const archive={read:async key=>saved.get(key)??null,putIfAbsent:async(key,b)=>{if(saved.has(key))return false;saved.set(key,b);return true;}};
 const dir=path.join(root,"research/pickfinder-public-validation-v1/nba-final-history");
 const d=data(),calls=[],request=async url=>{calls.push(url);return raw(url.includes("/scores?")?[d.score]:url.endsWith("/plays")?d.play:d.stats)};
 try{
  // Repository/runner might not have the official-final directory yet.
  const absent=await collect(archive,{root,clock:()=>at,store:immutable,request});
  a.equal(absent.status,"no_verified_retained_final_targets");a.equal(absent.retainedFinals,0);a.equal(calls.length,0);a.equal(saved.size,0);
  fs.mkdirSync(dir,{recursive:true});
  const empty=await collect(archive,{root,clock:()=>at,store:immutable,request});
  a.equal(empty.status,"no_verified_retained_final_targets");a.equal(calls.length,0);a.equal(saved.size,0);
  const final=raw({...d.target.doc,kind:"nba_official_web_final_history_v1",gameId:Number(d.target.id),officialFinalClockVerified:true,sourceUrl:"https://www.nba.com/game/bbb-vs-aaa-"+d.target.id+"/box-score",scheduleEvidence:{independentResponseSha256:"a".repeat(64)}});
  fs.writeFileSync(path.join(dir,createHash("sha256").update(final).digest("hex")+".json"),final);
  const recovered=await collect(archive,{root,clock:()=>at,store:immutable,request});
  a.equal(recovered.status,"restricted_shot_packet_readback_verified");a.equal(recovered.games,1);a.equal(calls.length,3);
  const repeat=await collect(archive,{root,clock:()=>at,store:immutable,request});a.equal(repeat.status,"existing_shot_packet_no_refetch");a.equal(calls.length,3);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("documented PropLine final scores do not require an undocumented completed field; conflicting flags remain held",()=>{
 const d=data();
 delete d.score.completed;delete d.play.completed;delete d.stats.completed;
 const reasons=[];
 a.equal(scoreMatch([d.score],d.target,k=>reasons.push(k)),d.score);
 a.deepEqual(reasons,[]);
 const g=reconcile(d.target,d.score,raw(d.play),raw(d.stats),at);a.equal(g.eventId,d.target.id);
 for(const status of ["upcoming","in_progress","postponed","cancelled","expired",null,undefined]){
  a.equal(scoreMatch([{...d.score,status}],d.target),null);
 }
 for(const completed of [false,null,0,"true"]){
  const score={...d.score,completed},diagnostics=[];
  a.equal(scoreMatch([score],d.target,k=>diagnostics.push(k)),null);
  a.deepEqual(diagnostics,["final_completion_conflict"]);
 }
 a.equal(scoreMatch([{...d.score,home_score:19}],d.target),null);
 a.equal(scoreMatch([d.score,{...d.score,id:"124"}],d.target),null);
 d.play.final=false;a.throws(()=>reconcile(d.target,d.score,raw(d.play),raw(d.stats),at));
 d.play.final=true;d.stats.status="in_progress";a.throws(()=>reconcile(d.target,d.score,raw(d.play),raw(d.stats),at));
});

test("native NBA game/person/action IDs must be exact scalars; explicit final conflicts fail closed",()=>{
 const d=data();d.play.nba_game_id=Number(d.target.id);d.play.players[0].nba_person_id="1";
 a.equal(reconcile(d.target,d.score,raw(d.play),raw(d.stats),at).eventId,d.target.id);
 for(const mutate of [
  q=>q.play.nba_game_id=[q.target.id],
  q=>q.play.players[0].nba_person_id=[1],
  q=>q.target.doc.rows[0].playerId=[1],
  q=>q.play.plays[0].id=[1],
  q=>q.play.plays[0].player_id=["nba:1"],
  q=>q.play.completed=false,
  q=>q.stats.completed=false
 ]){const q=data();mutate(q);a.throws(()=>reconcile(q.target,q.score,raw(q.play),raw(q.stats),at));}
});

test("tracking play-box disagreements expose only fixed component reason codes",()=>{
 for(const [mutate,expected] of [
  [d=>{d.stats.stats.find(x=>x.stat_type==="shot_rim_fga").stat_value=4},["zone_fga"]],
  [d=>{d.target.doc.rows[0].fieldGoalsAttempted=4},["box_fga"]],
  [d=>{d.play.plays[0].shot_result="missed"},["zone_fgm","play_points","box_fgm"]],
  [d=>{d.stats.stats.find(x=>x.stat_type==="shot_rim_fgm").stat_value=1},["zone_fgm"]],
  [d=>{d.stats.stats.find(x=>x.stat_type==="shot_rim_fga").stat_value=2;d.stats.stats.push({player_id:"nba:1",team_abbr:"AAA",stat_type:"shot_corner3_fga",stat_value:1},{player_id:"nba:1",team_abbr:"AAA",stat_type:"shot_corner3_fgm",stat_value:0})},["zone_three_attempts"]]
 ]){
  const d=data();mutate(d);
  a.throws(()=>reconcile(d.target,d.score,raw(d.play),raw(d.stats),at),e=>{
   a.equal(e.message,"tracking_play_box_disagreement");a.deepEqual(e.details,expected);return true;
  });
 }
});

test("failed exact tracking reconciliation reports counts without publishing a packet or replaying the claim",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto");
 const {collect}=require("../scripts/propline-nba-shot-rotation.cjs"),{immutable}=require("../scripts/morning-board-identity-join.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nba-tracking-disagreement-")),saved=new Map(),calls=[];
 const archive={read:async key=>saved.get(key)??null,putIfAbsent:async(key,b)=>{if(saved.has(key))return false;saved.set(key,b);return true;}};
 try{
  const dir=path.join(root,"research/pickfinder-public-validation-v1/nba-final-history"),d=data();
  fs.mkdirSync(dir,{recursive:true});
  const final=raw({...d.target.doc,kind:"nba_official_web_final_history_v1",gameId:Number(d.target.id),officialFinalClockVerified:true,sourceUrl:"https://www.nba.com/game/bbb-vs-aaa-"+d.target.id+"/box-score",scheduleEvidence:{independentResponseSha256:"a".repeat(64)}});
  fs.writeFileSync(path.join(dir,createHash("sha256").update(final).digest("hex")+".json"),final);
  d.play.plays[0].shot_result="missed";
  const request=async url=>{calls.push(url);return raw(url.includes("/scores?")?[d.score]:url.endsWith("/plays")?d.play:d.stats)};
  const report=await collect(archive,{root,clock:()=>at,store:immutable,request});
  a.equal(report.status,"no_verified_tracking_games");a.deepEqual(report.rejected,{tracking_play_box_disagreement:1});
  a.deepEqual(report.rejectionDetails,{zone_fgm:1,play_points:1,box_fgm:1});
  a.equal(report.games,0);a.equal((await P.readPackets(archive,at)).length,0);a.equal(calls.length,3);
  const repeat=await collect(archive,{root,clock:()=>at,store:immutable,request});
  a.equal(repeat.status,"already_claimed");a.equal(calls.length,3);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("retained tracking receipt is exact, timely and frame-specific; every invalid state remains closed to refetch",async()=>{
 const {collect}=require("../scripts/propline-nba-shot-rotation.cjs"),{createHash}=require("node:crypto");
 const d=data(),g=reconcile(d.target,d.score,raw(d.play),raw(d.stats),at),packet={kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:at,games:[g]};
 const k="morning/nba-shot-zone-paper-v1/"+at.slice(0,10)+"/propline",key=k+"/receipt.json";
 for(const [mutate,reason] of [
  [(p,r)=>{r.sha256="not-a-hash"},"receipt_schema"],
  [(p,r)=>{r.readbackAt="2026-12-21T01:00:00Z"},"receipt_future_clock"],
  [(p,r)=>{p.observedAt="2026-12-19T19:00:00Z"},"packet_receipt_clock"],
  [(p,r)=>{p.games[0].coordinateFrame="geometric"},"packet_frame"],
  [(p,r)=>{p.games[0].starters.AAA.pop()},"packet_contract"],
  [(p,r)=>{},"packet_missing"]
 ]){
  const p=structuredClone(packet),r={kind:"nba_shot_zone_paper_receipt_v1",readbackAt:at};mutate(p,r);
  const b=raw(p);r.sha256??=createHash("sha256").update(b).digest("hex");
  const saved=new Map([[key,raw(r)]]);if(reason!=="packet_missing")saved.set(k+"/"+r.sha256+".json",b);
  const archive={read:async k=>saved.get(k)??null,putIfAbsent:async()=>{throw Error("write forbidden")}};
  const result=await collect(archive,{root:"unused",clock:()=>at,request:async()=>{throw Error("unexpected provider request")}});
  a.equal(result.status,"existing_shot_packet_invalid_no_refetch");a.equal(result.existingPacketHold,reason);a.equal(result.games,0);a.equal(result.existingGames,undefined);a.equal(result.paidRequests,0);
 }
});
