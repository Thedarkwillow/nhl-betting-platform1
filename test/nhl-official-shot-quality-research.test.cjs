"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),S=require("../src/nhl-official-shot-quality-research.cjs");
const t="2026-12-19T00:00:00Z",at="2026-12-19T04:00:00Z",id="2026020567",meta={eventId:id,startAt:t,readbackAt:at,boxDigest:"a".repeat(64),pbpDigest:"b".repeat(64)};
function fixture(){const base={id:Number(id),gameState:"OFF",startTimeUTC:t,homeTeam:{id:1,abbrev:"BOS",score:1},awayTeam:{id:2,abbrev:"NJD",score:0}};
 const box={...base,playerByGameStats:{homeTeam:{forwards:[{playerId:10,goals:1,sog:1}],defense:[]},awayTeam:{forwards:[{playerId:20,goals:0,sog:1}],defense:[]}}};
 const e=(eventId,typeDescKey,details)=>({eventId,typeDescKey,homeTeamDefendingSide:"left",periodDescriptor:{periodType:"REG"},details});
 const pbp={...base,plays:[e(1,"goal",{eventOwnerTeamId:1,scoringPlayerId:10,xCoord:79,yCoord:3,goalieInNetId:21}),e(2,"shot-on-goal",{eventOwnerTeamId:2,shootingPlayerId:20,xCoord:-60,yCoord:20,goalieInNetId:11}),e(3,"missed-shot",{eventOwnerTeamId:1,shootingPlayerId:10,xCoord:40,yCoord:10,goalieInNetId:21}),e(4,"blocked-shot",{eventOwnerTeamId:2,shootingPlayerId:10})]};return {box,pbp};}
test("official shot totals and direction reconcile; blocked shots are attempts not xG",()=>{const {box,pbp}=fixture(),g=S.parse(box,pbp,meta);a.equal(g.shots.length,3);a.equal(g.shots[0].highDangerGeometry,true);a.equal(g.shots[1].highDangerGeometry,false);a.equal(g.roster[0].blocked,1);a.equal(g.roster[0].unblocked,2);a.equal(g.completeAttempts,true);});
test("reject inconsistent scores, wrong identity, duplicate events and missing coordinates without inventing xG",()=>{let {box,pbp}=fixture();pbp.plays[0].details.scoringPlayerId=20;a.throws(()=>S.parse(box,pbp,meta),/shot_player_identity/);({box,pbp}=fixture());pbp.plays[1].details.xCoord=null;a.equal(S.parse(box,pbp,meta).completeCoordinates,false);({box,pbp}=fixture());pbp.plays[1].eventId=1;a.throws(()=>S.parse(box,pbp,meta),/shot_event_identity/);({box,pbp}=fixture());box.playerByGameStats.awayTeam.forwards[0].sog=2;a.throws(()=>S.parse(box,pbp,meta),/shot_player_totals/);});
test("shot-probability fit requires prior, group-level minimum data; no future readbacks or already-trained games",()=>{const {box,pbp}=fixture(),g=S.parse(box,pbp,meta),training=[];for(let i=0;i<30;i++){const date=new Date(Date.UTC(2026,10,1+i)).toISOString(),readbackAt=new Date(Date.parse(date)+14400000).toISOString();training.push({...g,eventId:String(i),startAt:date,readbackAt,shots:Array.from({length:100},(_,j)=>({...g.shots[j%3],goal:j%10===0?1:0}))});}const cut="2026-12-01T00:00:00Z";a.equal(S.fit(training.slice(0,29),cut),null);a.equal(S.fit(training.map((x,i)=>i===0?{...x,readbackAt:"2027-01-01T00:00:00Z"}:x),cut),null);const f=S.fit(training,cut);a.equal(f.n,3000);a.equal(S.score(training[0],f),null);const out=S.score(g,f);a.equal(out.n,3);a.ok(out.players.every(x=>x.xg>=0&&x.xg<=x.qualifiedAttempts));a.equal(out.researchOnly,true);});
test("bounded intake reuses prior PP box receipts, readbacks immutable coordinates, skips duplicate calls",async()=>{
 const C=require("../scripts/collect-nhl-shot-quality-context.cjs"),{createHash}=require("node:crypto"),sha=b=>createHash("sha256").update(b).digest("hex"),b=x=>Buffer.from(JSON.stringify(x)+"\n"),s=new Map(),arc={read:async(k,{missingOk}={})=>s.has(k)?s.get(k):missingOk?null:(()=>{throw Error("missing");})(),putIfAbsent:async(k,v)=>{if(s.has(k))return false;s.set(k,v);return true;}};
 const {box,pbp}=fixture();for(let i=0;i<17;i++){box.playerByGameStats.homeTeam.forwards.push({playerId:100+i,goals:0,sog:0});box.playerByGameStats.awayTeam.forwards.push({playerId:200+i,goals:0,sog:0});}
 const boxRaw=b(box),boxDigest=sha(boxRaw),pp="morning/nhl-pp-workload-v1/games/"+id,rows=[...box.playerByGameStats.homeTeam.forwards.map(r=>({playerId:String(r.playerId),team:"BOS"})),...box.playerByGameStats.awayTeam.forwards.map(r=>({playerId:String(r.playerId),team:"NJD"}))],doc=b({kind:"restricted_nhl_pp_workload_v1",gameId:id,startAt:t,observedAt:at,digests:{box:boxDigest},rows}),digest=sha(doc);
 s.set(pp+"/receipt.json",b({kind:"restricted_nhl_pp_workload_receipt_v1",digest,readbackAt:at}));s.set(pp+"/"+digest+".json",doc);s.set(pp+"/box-"+boxDigest,boxRaw);
 let calls=0;const client=async()=>{calls++;return {ok:true,arrayBuffer:async()=>b(pbp)};},clock=()=> "2026-12-19T08:30:00Z",store=async(a,k,v)=>{await a.putIfAbsent(k,v);if(!v.equals(await a.read(k)))throw Error("readback");},opts={client,clock,store,protectedWindow:()=>false};
 const games=[{eventId:id,startAt:t,teams:["BOS","NJD"]}];let r=await C.collect(arc,games,opts);a.equal(r.readbackGames,1);a.equal(r.unblockedWithCoordinates,3);a.equal(calls,1);r=await C.collect(arc,games,opts);a.equal(r.requests,0);a.equal(calls,1);a.equal((await C.read(arc,games,clock())).length,1);
 // Equivalent official and role archive clocks must not invalidate immutable bytes.
 const alias=[{...games[0],startAt:"2026-12-19T00:00:00.000Z"}];
 const replay=await C.read(arc,alias,clock());a.equal(replay.length,1);a.equal(replay[0].startAt,t);
 a.deepEqual(replay[0].shots.map(x=>x.goalieId),[null,null,null]);
 a.deepEqual(replay[0].goalieProof,{revision:"opponent_box_positive_toi_v1",counts:{goalie_box_unmatched:3}});
 // The actual immutable packet remains byte-for-byte the legacy wire format.
 const storedReceipt=JSON.parse(s.get("morning/nhl-official-shot-quality-v1/games/"+id+"/receipt.json"));
 const stored=JSON.parse(s.get("morning/nhl-official-shot-quality-v1/games/"+id+"/"+storedReceipt.digest+".json"));
 a.deepEqual(stored.shots.map(x=>x.goalieId),[21,11,21]);
 await a.rejects(C.read(arc,[{...games[0],startAt:"2026-12-19T00:00:01Z"}],clock()),/shot_packet_start_instant/);
 await a.rejects(C.read(arc,[{...games[0],teams:["BOS","TOR"]}],clock()),/shot_scope_teams/);
 const prefix="morning/nhl-official-shot-quality-v1/games/"+id;
 const successKey=prefix+"/receipt.json",success=s.get(successKey);s.delete(successKey);
 a.deepEqual(await C.inspectCandidate(arc,games[0],"2026-12-19",clock()),{status:"parser_passed_no_receipt"});
 a.deepEqual(await C.read(arc,games,clock()),[]);
 s.set(successKey,success);
 const receipt=JSON.parse(s.get(prefix+"/receipt.json"));const k=prefix+"/"+receipt.digest+".json",raw=s.get(k);
 s.set(k,b({...JSON.parse(raw),startAt:"2026-12-19T00:00:01Z"}));
 await a.rejects(C.read(arc,games,clock()),/shot_packet_digest/);
 s.set(k,raw);
 // Collection also accepts alternative representations of the identical PP clock.
 for(const k of [...s.keys()])if(k.startsWith(prefix+"/"))s.delete(k);
 const retry=await C.collect(arc,alias,opts);a.equal(retry.readbackGames,1);
 a.equal((await C.read(arc,games,clock())).length,1);
 // Reproduce an exact SOG shortfall using a synthetic fresh intake; the
 // existing collector reports the fixed reason and retains no normalized
 // receipt, and the same daily attempt cannot be requested again.
 for(const k of [...s.keys()])if(k.startsWith(prefix+"/"))s.delete(k);
 pbp.plays[1].typeDescKey="missed-shot";
 const totalsHeld=await C.collect(arc,games,opts);
 a.equal(totalsHeld.readbackGames,0);
 a.deepEqual(totalsHeld.failures,{shot_player_totals_sog_below_box:1});
 a.equal(s.has(prefix+"/receipt.json"),false);
 // An independently replayable candidate is not a verified shot packet.
 const badRaw=b(pbp),badDigest=sha(badRaw);
 a.equal(totalsHeld.rawCandidateReadbacks,1);
 a.deepEqual(s.get(prefix+"/pbp-"+badDigest),badRaw);
 const candidate=JSON.parse(s.get(prefix+"/attempts/2026-12-19-source.json"));
 a.deepEqual(candidate,{kind:"restricted_nhl_shot_source_candidate_v1",eventId:id,startAt:t,claimDay:"2026-12-19",ppDigest:digest,boxDigest,pbpDigest:badDigest,observedAt:clock(),readbackAt:clock(),verifiedShotPacket:false});
 a.deepEqual(await C.read(arc,games,clock()),[]);
 const day="2026-12-19",candidateKey=prefix+"/attempts/"+day+"-source.json",before=new Map(s);
 a.deepEqual(await C.inspectCandidate(arc,games[0],day,clock()),{status:"parser_rejected",reason:"shot_player_totals_sog_below_box"});
 a.deepEqual(s,before);
 a.deepEqual(await C.inspectCandidate(arc,games[0],day,"2026-12-19T08:29:59Z"),{status:"not_yet_available"});
 s.set(candidateKey,b({...candidate,verifiedShotPacket:true}));
 await a.rejects(C.inspectCandidate(arc,games[0],day,clock()),/shot_candidate_contract/);
 s.set(candidateKey,b(candidate));s.set(prefix+"/pbp-"+badDigest,Buffer.from("tampered"));
 await a.rejects(C.inspectCandidate(arc,games[0],day,clock()),/shot_candidate_source_digest/);
 s.set(prefix+"/pbp-"+badDigest,badRaw);
 a.deepEqual(await C.inspectCandidate(arc,games[0],"2026-12-18",clock()),{status:"candidate_missing_pp_not_available_on_probe_day"});
 a.equal((await C.collect(arc,games,opts)).requests,0);
 pbp.plays[1].typeDescKey="shot-on-goal";
 // Same original invalid player gate; its event-specific reason is passed
 // through the existing counts-only collector and no receipt is produced.
 for(const k of [...s.keys()])if(k.startsWith(prefix+"/"))s.delete(k);
 pbp.plays[0].details.scoringPlayerId=9999;
 const held=await C.collect(arc,games,opts);
 a.equal(held.readbackGames,0);a.deepEqual(held.failures,{shot_player_identity_goal_skater_missing:1});
 a.equal(s.has(prefix+"/receipt.json"),false);
 const repeat=await C.collect(arc,games,opts);a.equal(repeat.requests,0);
 // A protected window reached during the existing HTTP request must not
 // write the newly fetched bytes, candidate marker or normalized receipt.
 const reset=()=>{for(const k of [...s.keys()])if(k.startsWith(prefix+"/"))s.delete(k);};
 reset();pbp.plays[0].details.scoringPlayerId=10;
 let now=clock(),requests=0;
 const protectedAt="2026-12-19T08:31:00Z",protect=v=>v>=Date.parse(protectedAt);
 const crossing=await C.collect(arc,games,{...opts,clock:()=>now,protectedWindow:protect,client:async()=>{requests++;return {ok:true,arrayBuffer:async()=>{now=protectedAt;return b(pbp);}};}});
 a.equal(crossing.requests,1);a.equal(crossing.rawCandidateReadbacks,0);a.equal(crossing.readbackGames,0);
 a.equal([...s.keys()].filter(k=>k.startsWith(prefix+"/")).length,1);
 now=clock();
 a.equal((await C.collect(arc,games,{...opts,clock:()=>now,protectedWindow:protect,client:async()=>{requests++;throw Error("duplicate");}})).requests,0);
 a.equal(requests,1);
 // A protection boundary reached by a raw write may leave bounded bytes,
 // but must not leave a candidate marker or verified success receipt.
 reset();now=clock();
 const afterRaw=await C.collect(arc,games,{...opts,clock:()=>now,protectedWindow:protect,store:async(a,k,v)=>{await store(a,k,v);if(k.startsWith(prefix+"/pbp-"))now=protectedAt;}});
 a.equal(afterRaw.rawCandidateReadbacks,0);a.equal(afterRaw.readbackGames,0);
 a.ok(s.has(prefix+"/pbp-"+sha(b(pbp))));a.ok(!s.has(prefix+"/attempts/2026-12-19-source.json"));a.ok(!s.has(prefix+"/receipt.json"));
 a.deepEqual(await C.read(arc,games,clock()),[]);
 // A conflicting byte at the content-addressed source key is never
 // certified by a duplicate claim or accepted as a verified game.
 reset();now=clock();s.set(prefix+"/pbp-"+sha(b(pbp)),Buffer.from("different bytes"));
 const conflict=await C.collect(arc,games,opts);
 a.equal(conflict.rawCandidateReadbacks,0);a.equal(conflict.readbackGames,0);
 a.deepEqual(conflict.failures,{readback:1});a.ok(!s.has(prefix+"/attempts/2026-12-19-source.json"));a.ok(!s.has(prefix+"/receipt.json"));
});

function shootoutFixture(){
 const {box,pbp}=fixture();
 for(const d of [box,pbp]){
  d.periodDescriptor={number:5,periodType:"SO"};d.gameOutcome={lastPeriodType:"SO"};
  d.homeTeam={...d.homeTeam,score:2};d.awayTeam={...d.awayTeam,score:1};
 }
 box.playerByGameStats.awayTeam.forwards[0].goals=1;
 for(const e of pbp.plays)e.periodDescriptor={number:1,periodType:"REG"};
 const e=(eventId,periodType,number,typeDescKey,details={})=>({eventId,typeDescKey,homeTeamDefendingSide:"left",periodDescriptor:{number,periodType},details});
 pbp.plays.push(e(5,"REG",2,"goal",{eventOwnerTeamId:2,scoringPlayerId:20,xCoord:-79,yCoord:3,goalieInNetId:11}));
 // Original away shot was on goal; the new regulation goal adds another.
 box.playerByGameStats.awayTeam.forwards[0].sog=2;
 pbp.plays.push(e(6,"OT",4,"period-end"),e(7,"SO",5,"goal",{eventOwnerTeamId:1,scoringPlayerId:10,xCoord:79,yCoord:0}),e(8,"SO",5,"missed-shot",{eventOwnerTeamId:2,shootingPlayerId:20,xCoord:-79,yCoord:0}));
 return {box,pbp};
}
test("explicit final shootout recovers regulation/OT shot quality without counting the deciding attempt",()=>{
 const {box,pbp}=shootoutFixture(),g=S.parse(box,pbp,meta);
 a.equal(g.shootout,true);a.equal(g.shots.length,4);a.equal(g.roster.find(r=>r.id===10).actualGoals,1);a.equal(g.roster.find(r=>r.id===20).actualGoals,1);a.ok(g.shots.every(x=>x.event<7));a.equal(g.completeCoordinates,true);
});
test("shootout requires both explicit final flags, exact fifth period, tied playing score and winner, no duplicate events or OT game goals",()=>{
 for(const [mutate,re] of [
  [({pbp})=>{pbp.periodDescriptor.periodType="REG";},/shot_game_identity/],
  [({pbp})=>{pbp.plays.at(-1).periodDescriptor.number=4;},/shot_event_identity/],
  [({box,pbp})=>{box.homeTeam.score=3;pbp.homeTeam.score=3;},/shot_goal_totals/],
  [({pbp})=>{pbp.plays.at(-2).details.eventOwnerTeamId=2;},/shot_player_identity/],
  [({pbp})=>{pbp.plays.at(-1).eventId=1;},/shot_event_identity/],
  [({pbp})=>{pbp.plays[0].periodDescriptor={number:4,periodType:"OT"};},/shot_event_identity/],
  [({box,pbp})=>{box.homeTeam.score=1;pbp.homeTeam.score=1;box.awayTeam.score=2;pbp.awayTeam.score=2;},/shot_goal_totals/]
 ]){const f=shootoutFixture();mutate(f);a.throws(()=>S.parse(f.box,f.pbp,meta),re);}
});

test("archive-only retrospective replay evaluates later game days without fabricating historic readback or training on test day",()=>{
 const {box,pbp}=fixture(),g=S.parse(box,pbp,meta),knownAt="2026-12-24T12:00:00Z",cut="2026-12-25T00:00:00Z";
 const prior=Array.from({length:30},(_,i)=>({...g,eventId:String(i),startAt:new Date(Date.UTC(2026,10,1+i)).toISOString(),readbackAt:knownAt,completeAttempts:true,shots:Array.from({length:100},(_,j)=>({...g.shots[j%3],goal:j%10===0?1:0}))}));
 const later={...prior[0],eventId:"test-1",startAt:"2026-12-03T00:00:00Z"},sameDay={...later,eventId:"test-2",startAt:"2026-12-03T14:00:00Z"};
 const replay=S.retrospective([...prior,later,sameDay],cut);a.equal(replay.testGames,2);a.equal(replay.testDays,1);a.equal(replay.testShots,200);a.equal(replay.prospective,false);a.equal(replay.modelApproved,false);a.equal(replay.sourceReadbackCutoff,cut);a.ok(Number.isFinite(replay.brier));a.ok(Number.isFinite(replay.leagueRateBrier));
 a.equal(S.fit(prior,later.startAt),null); // genuine pregame fit still strictly impossible
 a.equal(S.retrospective([...prior.slice(0,29),later,sameDay],cut).testGames,0); // same-day target cannot make minimum
 a.equal(S.retrospective([...prior,later,{...sameDay,readbackAt:"2026-12-26T00:00:00Z"}],cut).testGames,1);
});
test("shot-identity rejections distinguish missing, owner conflict, unknown and goalie IDs without admitting a rejected game",()=>{
 const cases=[
  ["goal_invalid_player_id",f=>{f.pbp.plays[0].details.scoringPlayerId=null}],
  ["goal_owner_team_unverified",f=>{f.pbp.plays[0].details.eventOwnerTeamId=9}],
  ["goal_team_mismatch",f=>{f.pbp.plays[0].details.scoringPlayerId=20}],
  ["goal_skater_missing",f=>{f.pbp.plays[0].details.scoringPlayerId=99}],
  ["goal_same_team_goalie_box",f=>{f.box.playerByGameStats.homeTeam.goalies=[{playerId:99}];f.pbp.plays[0].details.scoringPlayerId=99}],
  ["goal_other_team_goalie_box",f=>{f.box.playerByGameStats.awayTeam.goalies=[{playerId:99}];f.pbp.plays[0].details.scoringPlayerId=99}],
  ["goal_goalie_box_ambiguous",f=>{for(const tm of ["homeTeam","awayTeam"])f.box.playerByGameStats[tm].goalies=[{playerId:99}];f.pbp.plays[0].details.scoringPlayerId=99}],
  ["shot_on_goal_skater_missing",f=>{f.pbp.plays[1].details.shootingPlayerId=99}]
 ];
 for(const [reason,mutate] of cases){const f=fixture();mutate(f);a.throws(()=>S.parse(f.box,f.pbp,meta),{message:"shot_player_identity_"+reason});}
 const f=shootoutFixture();f.pbp.plays.at(-2).details.scoringPlayerId=99;
 a.throws(()=>S.parse(f.box,f.pbp,meta),{message:"shot_player_identity_so_goal_skater_missing"});
 const normal=fixture(),g=S.parse(normal.box,normal.pbp,meta);
 normal.box.playerByGameStats.homeTeam.goalies=[{playerId:99}];a.deepEqual(S.parse(normal.box,normal.pbp,meta),g);
});

test("temporal shot fit and holdout require complete attempt evidence, exact duplicate clocks and real UTC-day count",()=>{
 const f=fixture(),g=S.parse(f.box,f.pbp,meta),cut="2026-12-01T00:00:00Z";
 const training=Array.from({length:30},(_,i)=>{const d=new Date(Date.UTC(2026,10,1+i)).toISOString();return {...g,eventId:"202602"+String(i).padStart(4,"0"),startAt:d,readbackAt:new Date(Date.parse(d)+14400000).toISOString(),shots:Array.from({length:100},(_,j)=>({...g.shots[j%3],goal:j%10===0?1:0}))};});
 const fit=S.fit(training,cut);a.equal(fit.n,3000);
 a.equal(S.fit([{...training[0],completeAttempts:false},...training.slice(1)],cut),null);
 a.equal(S.score({...g,completeAttempts:false},fit),null);
 a.equal(S.fit([...training,{...training[0],startAt:new Date(Date.parse(training[0].startAt)+1000).toISOString()}],cut),null);
 a.equal(S.fit([...training,{...training[0],startAt:training[0].startAt.replace(".000Z","+00:00")}],cut).n,3000);
 // Nine actual UTC days, but the offset spelling adds a tenth nominal day.
 const aliases=training.map((x,i)=>{const d=new Date(Date.UTC(2026,10,1+i%9));return {...x,startAt:i===0?"2026-10-31T19:00:00-05:00":d.toISOString(),readbackAt:new Date(d.getTime()+14400000).toISOString()};});
 a.equal(S.fit(aliases,cut),null);
});

test("counts-only shot total reason distinguishes missing and excess reconciled SOG and goals across the complete roster",()=>{
 const cases=[
  ["sog_below_box",f=>{f.box.playerByGameStats.awayTeam.forwards[0].sog=2}],
  ["sog_above_box",f=>{f.box.playerByGameStats.awayTeam.forwards[0].sog=0}],
  ["goals_below_box",f=>{f.box.playerByGameStats.awayTeam.forwards[0].goals=1}],
  ["goals_above_box",f=>{f.box.playerByGameStats.homeTeam.forwards[0].goals=0}],
  ["sog_below_box_sog_above_box_goals_below_box_goals_above_box",f=>{
    f.box.playerByGameStats.homeTeam.forwards[0].sog=0;
    f.box.playerByGameStats.homeTeam.forwards[0].goals=0;
    f.box.playerByGameStats.awayTeam.forwards[0].sog=2;
    f.box.playerByGameStats.awayTeam.forwards[0].goals=1;
  }]
 ];
 for(const [reason,mutate] of cases){
  const f=fixture();mutate(f);
  a.throws(()=>S.parse(f.box,f.pbp,meta),{message:"shot_player_totals_"+reason});
  const rows=f.box.playerByGameStats;
  f.box.playerByGameStats={awayTeam:rows.awayTeam,homeTeam:rows.homeTeam};
  a.throws(()=>S.parse(f.box,f.pbp,meta),{message:"shot_player_totals_"+reason});
 }
 const f=fixture();a.equal(S.parse(f.box,f.pbp,meta).shots.length,3);
});

test("goalie shot evidence needs exact opposing box identity and positive playing time",()=>{
 const C=require("../scripts/collect-nhl-shot-quality-context.cjs"),{box,pbp}=fixture(),g=S.parse(box,pbp,meta);
 box.playerByGameStats.homeTeam.goalies=[{playerId:11,toi:"59:59"}];
 box.playerByGameStats.awayTeam.goalies=[{playerId:21,toi:"60:00"}];
 let v=C.goalieView(g,box);a.deepEqual(v.shots.map(x=>x.goalieId),[21,11,21]);a.equal(v.goalieProof.counts.verified,3);
 for(const [rows,reason] of [
  [[{playerId:21,toi:"00:00"}],"goalie_box_playing_time_unverified"],
  [[{playerId:21,toi:"00:60"}],"goalie_box_playing_time_unverified"],
  [[{playerId:21,toi:"60:00"},{playerId:21,toi:"01:00"}],"goalie_box_ambiguous"],
  [[],"goalie_box_unmatched"]
 ]){
  box.playerByGameStats.awayTeam.goalies=rows;v=C.goalieView(g,box);
  a.equal(v.shots[0].goalieId,null);a.equal(v.goalieProof.counts[reason],2);a.equal(v.shots[1].goalieId,11);
 }
 box.playerByGameStats.homeTeam.goalies.push({playerId:21,toi:"01:00"});
 v=C.goalieView(g,box);a.equal(v.goalieProof.counts.goalie_box_team_conflict,2);
 box.playerByGameStats.awayTeam.goalies=[{playerId:10,toi:"01:00"}];
 v=C.goalieView({...g,shots:[{...g.shots[0],goalieId:10}]},box);a.equal(v.goalieProof.counts.goalie_box_skater_conflict,1);
 a.deepEqual(g.shots.map(x=>x.goalieId),[21,11,21]);
});

test("missing shot source candidate separates upstream PP marker, day-clock and existing claim without a source",async()=>{
 const C=require("../scripts/collect-nhl-shot-quality-context.cjs"),g={eventId:"2026020001",startAt:"2026-12-16T00:00:00Z"},day="2026-12-19",asOf="2026-12-19T10:00:00Z",digest="a".repeat(64);
 const m=new Map(),calls=[],b=x=>Buffer.from(JSON.stringify(x)),arc={read:async k=>{calls.push(k);return m.get(k)??null;}},base="morning/nhl-official-shot-quality-v1/games/"+g.eventId+"/attempts/"+day,pp="morning/nhl-pp-workload-v1/games/"+g.eventId+"/receipt.json";
 const inspect=()=>C.inspectCandidate(arc,g,day,asOf);
 a.deepEqual(await inspect(),{status:"candidate_missing_pp_receipt_marker"});a.equal(calls.length,3);
 const receipt={kind:"restricted_nhl_pp_workload_receipt_v1",digest,readbackAt:"2026-12-19T01:00:00Z"};
 m.set(pp,b(receipt));a.deepEqual(await inspect(),{status:"candidate_missing_no_shot_claim"});
 m.set(base+".json",b({ppDigest:digest,observedAt:"2026-12-19T02:00:00Z"}));
 const before=new Map(m);a.deepEqual(await inspect(),{status:"candidate_missing_claim_no_source"});
 a.deepEqual(m,before);
 m.set(base+".json",b({ppDigest:"b".repeat(64),observedAt:"2026-12-19T02:00:00Z"}));await a.rejects(inspect(),/shot_candidate_missing_claim_binding/);
 m.delete(base+".json");m.set(pp,b({...receipt,readbackAt:"2026-12-20T00:00:00Z"}));a.deepEqual(await inspect(),{status:"candidate_missing_pp_not_available_on_probe_day"});
 m.set(pp,b({...receipt,readbackAt:"bad"}));await a.rejects(inspect(),/shot_candidate_missing_pp_marker/);
 m.set(pp,b(receipt));m.set(base+".json",b({ppDigest:digest,observedAt:"2026-12-19T11:00:00Z"}));a.deepEqual(await inspect(),{status:"candidate_missing_claim_not_yet_available"});
 m.delete(pp);await a.rejects(inspect(),/shot_candidate_missing_claim_binding/);
});
