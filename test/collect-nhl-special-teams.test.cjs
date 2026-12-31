"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {run,reconstruct,summarize,reconcileOfficial}=require("../scripts/collect-nhl-special-teams.cjs");
const pbp={homeTeam:{id:1},awayTeam:{id:2},plays:[
 {typeDescKey:"period-start",periodDescriptor:{number:1,periodType:"REG"},timeInPeriod:"00:00"},
 {typeDescKey:"penalty",periodDescriptor:{number:1,periodType:"REG"},timeInPeriod:"05:00",details:{eventOwnerTeamId:2,typeCode:"MIN",duration:2}},
 {typeDescKey:"shot-on-goal",periodDescriptor:{number:1,periodType:"REG"},timeInPeriod:"05:30",situationCode:"1451"},
 {typeDescKey:"period-end",periodDescriptor:{number:1,periodType:"REG"},timeInPeriod:"20:00"}]};
const shifts=[{playerId:10,teamId:1,period:1,startTime:"04:50",endTime:"05:50"},{playerId:20,teamId:2,period:1,startTime:"05:10",endTime:"05:40"},{playerId:30,teamId:9,period:1,startTime:"00:00",endTime:"00:10"}];
test("reconstruct attributes PP to the home skater and PK to the away skater, ignoring unknown teams",()=>{
 const r=reconstruct(pbp,shifts);const by=Object.fromEntries(r.players.map(p=>[p.playerId,p]));
 assert.equal(by[10].pp,50);assert.equal(by[10].ev,10);assert.equal(by[20].pk,30);assert.equal(by[30],undefined);assert.equal(r.situation.agree,1);
});
test("collection reports failures by class and never claims official reconciliation",async()=>{
 const client=async()=>({ok:false,status:503});
 const r=await run("/nonexistent",{client,ids:["2024020001"]});
 assert.deepEqual(r.failures,{http_503:1});assert.equal(r.officialTotalsReconciled,false);assert.equal(summarize(r).games,0);
});
test("official reconciliation counts exact, near and missing players",()=>{
 const o=new Map([[1,{pp:60,sh:0}],[2,{pp:0,sh:31}]]);
 const r=reconcileOfficial([{playerId:1,pp:60,pk:0},{playerId:2,pp:0,pk:30},{playerId:3,pp:5,pk:0}],o);
 assert.deepEqual([r.matched,r.exact,r.within2s,r.missingOfficial],[2,1,2,1]);assert.equal(r.meanAbsSeconds,0.5);
});
test("rate limiting stops the collection instead of hammering the official API",async()=>{
 let calls=0;const client=async()=>{calls++;return {ok:false,status:429};};
 const r=await run("/x",{client,ids:["2024020001","2024020002","2024020003"]});
 assert.equal(calls,1);assert.deepEqual(r.failures,{http_429:1});
});
test("goalies are excluded from the skater reconciliation and counted; unknown positions stay visible",()=>{
 const r=reconcileOfficial([{playerId:1,pos:"C",pp:10,pk:0},{playerId:2,pos:"G",pp:0,pk:0},{playerId:3,pos:null,pp:5,pk:0}],new Map([[1,{pp:10,sh:0}]]));
 assert.deepEqual([r.goaliesExcluded,r.unknownPosition,r.matched,r.missingOfficial],[1,1,1,1]);
});
test("incomplete shift pagination reports counts-only diagnostics",async()=>{
 const client=async u=>{const s=String(u);if(s.includes("play-by-play"))return {ok:true,arrayBuffer:async()=>Buffer.from(JSON.stringify(pbp))};
  if(s.includes("shiftcharts"))return {ok:true,arrayBuffer:async()=>Buffer.from(JSON.stringify({total:3,data:s.includes("start=0")?[{id:1,gameId:2024020001,playerId:1,period:1,typeCode:517,startTime:"00:00",endTime:"00:30",duration:"00:30"}]:[]}))};
  return {ok:false,status:404};};
 const r=await run("/x",{client,ids:["2024020001"]});
 assert.equal(r.diagnostics.length,1);assert.deepEqual([r.diagnostics[0].total,r.diagnostics[0].loaded,r.diagnostics[0].pages],[3,1,2]);
});
const {runArchive,gameKey}=require("../scripts/collect-nhl-special-teams.cjs");
function fakeArchive(){const m=new Map();return {m,read:async(k,o)=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}};}
const j=o=>({ok:true,arrayBuffer:async()=>Buffer.from(JSON.stringify(o))});
const fin={...pbp,gameState:"OFF"};
const sh=id=>({total:1,data:[{id:7,gameId:id,playerId:10,teamId:1,period:1,typeCode:517,startTime:"04:50",endTime:"05:50",duration:"01:00"}]});
const toi={total:1,data:[{playerId:10,ppTimeOnIce:50,shTimeOnIce:0}]};
function mkClient(ids){return async u=>{u=String(u);const id=Number((u.match(/(\d{10})/)||[])[1]);
 if(u.includes("play-by-play"))return ids.has(id)?j(fin):j({...pbp,gameState:"FUT"});
 if(u.includes("shiftcharts"))return j(sh(id));if(u.includes("timeonice"))return j(toi);return {ok:false,status:404};};}
test("archive run stores a final game once, never re-requests it, and ends a season frontier after two non-final games",async()=>{
 const archive=fakeArchive(),ids=new Set([2026020001]);
 const r=await runArchive({archive,client:mkClient(ids),seasons:[2026],delayMs:0,maxGames:5});
 assert.equal(r.stored,1);assert.equal(r.notFinal,2);assert.equal(archive.m.size,1);
 const rec=JSON.parse(archive.m.get(gameKey(2026020001)));assert.equal(rec.reconciliation.exact,1);
 const again=await runArchive({archive,client:mkClient(ids),seasons:[2026],delayMs:0,maxGames:5});
 assert.equal(again.stored,0);assert.equal(again.alreadyArchived,1);
});
test("archive run does not store games whose shift chart is not yet published, and stops on 429",async()=>{
 const archive=fakeArchive();
 const empty=async u=>String(u).includes("play-by-play")?j(fin):String(u).includes("shiftcharts")?j({total:0,data:[]}):{ok:false,status:404};
 const r=await runArchive({archive,client:empty,seasons:[2026],delayMs:0,maxGames:2,maxRequests:6});
 assert.equal(r.stored,0);assert.ok(r.shiftsNotPublished>=1);assert.equal([...archive.m.keys()].filter(k=>!k.includes("/noshifts/")).length,0);
 const lim=await runArchive({archive:fakeArchive(),client:async()=>({ok:false,status:429}),seasons:[2026],delayMs:0});
 assert.equal(lim.stoppedBy,"http_429");assert.equal(lim.requests,1);
});

test("unpublished shift charts are rechecked only after 3 days, and a streak of 10 yields the budget to the next season",async()=>{
 const archive=fakeArchive();let calls=0;
 const client=async u=>{u=String(u);calls++;const id=Number((u.match(/(\d{10})/)||[])[1]);
  if(u.includes("play-by-play"))return id<2025020000||id<2026020013?j(fin):j({...pbp,gameState:"FUT"});
  if(u.includes("shiftcharts"))return id>=2026000000?j({total:0,data:[]}):j(sh(id));if(u.includes("timeonice"))return j(toi);return {ok:false,status:404};};
 const t0="2026-12-08T12:00:00Z";
 const r=await runArchive({archive,client,seasons:[2026,2025],delayMs:0,maxGames:2,maxRequests:200,now:()=>t0});
 assert.deepEqual(r.seasonsSkippedForUnpublishedShifts,[2026]);assert.equal(r.shiftsNotPublished,10);assert.equal(r.stored,2);assert.equal(r.perSeason[2025].stored,2);
 // Next day: the 10 markers are honoured without requests and the season is skipped again.
 calls=0;const r2=await runArchive({archive,client,seasons:[2026,2025],delayMs:0,maxGames:1,maxRequests:200,now:()=>"2026-12-09T12:00:00Z"});
 assert.equal(r2.recentlyUnpublishedSkipped,10);assert.equal(r2.shiftsNotPublished,0);assert.deepEqual(r2.seasonsSkippedForUnpublishedShifts,[2026]);
 // After 3 days the games are rechecked.
 const r3=await runArchive({archive,client,seasons:[2026],delayMs:0,maxGames:1,maxRequests:40,now:()=>"2026-12-12T12:00:00Z"});
 assert.equal(r3.recentlyUnpublishedSkipped,0);assert.ok(r3.shiftsNotPublished>=1);
});

test("official archive counts HTTP 400 by exact request stage, bounds failures per season and does not archive failed games",async()=>{
 const archive=fakeArchive(),t="2026-12-22T12:00:00Z",seen=[];
 const client=async u=>{u=String(u);const id=Number((u.match(/(\d{10})/)||[])[1]);seen.push([id,u.includes("play-by-play")?"pbp":u.includes("shiftcharts")?"shifts":"official_toi"]);
  if(id===2026020001&&u.includes("play-by-play")||id===2026020002&&u.includes("shiftcharts")||id===2026020003&&u.includes("timeonice"))return {ok:false,status:400};
  return mkClient(new Set([2026020002,2026020003,2026020004,2025020001]))(u);
 };
 const r=await runArchive({archive,client,seasons:[2026,2025],delayMs:0,maxGames:1,now:()=>t});
 assert.equal(r.failures.http_400,3);assert.deepEqual(r.failuresByStage,{pbp:{http_400:1},shifts:{http_400:1},official_toi:{http_400:1}});
 assert.deepEqual(r.requestsByStage,{pbp:4,shifts:3,official_toi:2});assert.equal(r.requests,9);
 assert.deepEqual(r.seasonsYieldedForBadRequests,[2026]);assert.equal(r.stored,1);assert.equal(r.perSeason[2025].stored,1);
 assert.ok(!seen.some(x=>x[0]===2026020004));for(const id of [2026020001,2026020002,2026020003])assert.equal(archive.m.has(gameKey(id)),false);
 const marks=[...archive.m.entries()].filter(([k])=>k.includes("/http400/")).map(([,b])=>JSON.parse(b));
 assert.equal(marks.length,3);assert.deepEqual(marks.map(m=>m.stage),["pbp","shifts","official_toi"]);assert.ok(marks.every(m=>m.status===400&&m.checkedAt===t&&m.retryAfter==="2026-12-25T12:00:00.000Z"));
});
test("HTTP 400 evidence is a bounded retry hold, not a missing or final game; retry resumes at actual 72-hour clock",async()=>{
 const archive=fakeArchive(),t="2026-12-22T12:00:00Z";
 const r=await runArchive({archive,client:async()=>({ok:false,status:400}),seasons:[2026],delayMs:0,maxGames:1,now:()=>t});
 assert.equal(r.stored,0);assert.equal(r.requests,3);assert.equal(r.http400MarkersVerified,3);
 const seen=[];const client=async u=>{const id=Number((String(u).match(/(\d{10})/)||[])[1]);seen.push(id);return mkClient(new Set([2026020001,2026020004]))(u);};
 const held=await runArchive({archive,client,seasons:[2026],delayMs:0,maxGames:1,now:()=>"2026-12-25T11:59:59Z"});
 assert.equal(held.recentBadRequestSkipped,3);assert.ok(seen.every(id=>id===2026020004));assert.equal(held.stored,1);assert.equal(held.notFinal,0);
 seen.length=0;const retry=await runArchive({archive,client,seasons:[2026],delayMs:0,maxGames:1,now:()=>"2026-12-25T12:00:00Z"});
 assert.equal(retry.recentBadRequestSkipped,0);assert.equal(retry.stored,1);assert.ok(seen.every(id=>id===2026020001));assert.ok(archive.m.has(gameKey(2026020001)));
});
test("HTTP 403 and request cap retain global stop, do not create 400 holds",async()=>{
 const a=fakeArchive(),deny=await runArchive({archive:a,client:async()=>({ok:false,status:403}),seasons:[2026,2025],delayMs:0});
 assert.equal(deny.stoppedBy,"http_403");assert.deepEqual(deny.requestsByStage,{pbp:1});assert.deepEqual(deny.failuresByStage,{pbp:{http_403:1}});assert.equal(a.m.size,0);
 const b=fakeArchive(),cap=await runArchive({archive:b,client:mkClient(new Set([2026020001])),seasons:[2026],delayMs:0,maxRequests:1});
 assert.equal(cap.stoppedBy,"request_cap");assert.equal(cap.requests,1);assert.deepEqual(cap.requestsByStage,{pbp:1});assert.equal(b.m.size,0);
});

test("invalid or future HTTP 400 marker cannot certify a retry hold or trigger a source request",async()=>{
 const archive=fakeArchive(),t="2026-12-22T12:00:00Z";
 archive.m.set(gameKey(2026020001).replace(/2026020001\.json$/,"http400/2026020001-2026-12-22.json"),Buffer.from(JSON.stringify({kind:"nhl_special_teams_http400_hold_v1",gameId:"2026020001",stage:"pbp",status:400,checkedAt:"2026-12-22T13:00:00Z",retryAfter:"2026-12-25T13:00:00.000Z"})));
 const seen=[],client=async u=>{const id=Number((String(u).match(/(\d{10})/)||[])[1]);seen.push(id);return mkClient(new Set([2026020002]))(u);};
 const r=await runArchive({archive,client,seasons:[2026],delayMs:0,maxGames:1,now:()=>t});
 assert.equal(r.badRequestMarkerInvalid,1);assert.equal(r.recentBadRequestSkipped,0);assert.equal(r.stored,1);assert.ok(seen.every(id=>id===2026020002));
});

function fullToiFallbackFixture(id=2026020001){
 const startAt="2026-10-08T00:00:00Z",date="2026-10-07",game={id,startTimeUTC:startAt,gameDate:date,gameState:"OFF",periodDescriptor:{periodType:"REG"},playerByGameStats:{}};
 const landing={...game,summary:{scoring:[{goals:[]}]}},rosterSpots=[],shiftRows=[];
 const pretty=new Date(date+"T12:00:00Z").toLocaleDateString("en-US",{timeZone:"UTC",weekday:"long",month:"long",day:"numeric",year:"numeric"});
 let html="<html>Event Summary<p>Game "+String(id).slice(-4)+"</p><p>Final</p><p>"+pretty+"</p>";
 for(const [i,side] of ["away","home"].entries()){
  const teamId=i+1,abbrev=i===0?"AAA":"BBB",tm={id:teamId,abbrev,score:i===0?1:0,placeName:{default:"Test"},commonName:{default:abbrev}};
  game[side+"Team"]=tm;landing[side+"Team"]=tm;const ps={forwards:[],defense:[]};game.playerByGameStats[side+"Team"]=ps;
  const cls=i===0?"visitorsectionheading":"homesectionheading";
  html+='<tr><td colspan="3" rowspan="2" class="'+cls+'">Test '+abbrev+'</td></tr><tr>'+["TOT","SHF","AVG","PP","SH","EV"].map(x=>"<td>"+x+"</td>").join("")+"</tr>";
  for(let j=1;j<=18;j++){
   const playerId=i*100+j,position=j<=12?"C":"D";
   ps[j<=12?"forwards":"defense"].push({playerId,sweaterNumber:j,name:{default:"P. Test"+j},position,toi:"20:00",powerPlayGoals:0});
   rosterSpots.push({playerId,teamId,positionCode:position});
   shiftRows.push({id:playerId,gameId:id,playerId,teamId,period:1,typeCode:517,startTime:"00:00",endTime:"20:00",duration:"20:00"});
   const row=[j,position,"TEST"+j+", PLAYER",0,"","",0,"","","20:00","20","01:00","00:00","00:00","20:00",...Array(10).fill("")];
   html+="<tr>"+row.map(x=>"<td>"+x+"</td>").join("")+"</tr>";
  }
  html+="<tr><td>TEAM TOTALS</td></tr>";
 }
 landing.summary.scoring[0].goals.push({playerId:1,teamAbbrev:{default:"AAA"},strength:"ev",assists:[]});
 const plays=[];for(let p=1;p<=3;p++){plays.push({typeDescKey:"period-start",periodDescriptor:{number:p,periodType:"REG"},timeInPeriod:"00:00"});
  if(p===1)plays.push({typeDescKey:"goal",periodDescriptor:{number:p,periodType:"REG"},timeInPeriod:"10:00",details:{eventOwnerTeamId:1,scoringPlayerId:1}});
  plays.push({typeDescKey:"period-end",periodDescriptor:{number:p,periodType:"REG"},timeInPeriod:"20:00"});}
 return {game,landing,html,pbp:{...game,rosterSpots,plays},shifts:{total:36,data:shiftRows}};
}
function fallbackClient(f,seen){
 return async u=>{seen.push(String(u));if(u.includes("play-by-play"))return j(f.pbp);if(u.includes("shiftcharts"))return j(f.shifts);
  if(u.includes("timeonice"))return {ok:false,status:400};if(u.endsWith("/boxscore"))return j(f.game);if(u.endsWith("/landing"))return j(f.landing);
  if(u.includes("/scores/htmlreports/"))return new Response(f.html);return {ok:false,status:404};};
}
test("official TOI 400 can recover via independently reconciled exact official Event Summary with existing request cap",async()=>{
 const f=fullToiFallbackFixture(),seen=[],archive=fakeArchive();
 const r=await runArchive({archive,client:fallbackClient(f,seen),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-22T12:00:00Z"});
 assert.equal(r.stored,1);assert.equal(r.requests,6);assert.equal(r.officialToiFallback.verified,1);assert.equal(r.officialToiFallback.liveSources,1);assert.equal(r.http400MarkersVerified,0);
 const rec=JSON.parse(archive.m.get(gameKey(2026020001)));assert.equal(rec.reconciliation.matched,36);assert.equal(rec.reconciliation.exact,36);assert.equal(rec.officialTotalsSource,"nhl_verified_event_summary");
 assert.equal(Object.keys(rec.officialTotalsEvidence.digests).length,3);
 for(const [name,digest] of Object.entries(rec.officialTotalsEvidence.digests))assert.ok(archive.m.has("morning/nhl-special-teams/v1/official-totals/2026020001/"+name+"-"+digest));
});
test("fallback never admits wrong official final or mismatched reconstructed workload, and stops at the cap",async()=>{
 for(const mutation of [
  f=>{f.landing.id+=1;},
  f=>{f.shifts.data[0].endTime="19:00";f.shifts.data[0].duration="19:00";},
  f=>{f.html=f.html.replace("20:00","19:00");}
 ]){
  const f=fullToiFallbackFixture();mutation(f);const archive=fakeArchive(),seen=[];
  const r=await runArchive({archive,client:fallbackClient(f,seen),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-22T12:00:00Z"});
  assert.equal(r.stored,0);assert.equal(archive.m.has(gameKey(2026020001)),false);assert.equal(r.officialToiFallback.verified,0);assert.ok(r.requests<=6);
 }
 const f=fullToiFallbackFixture(),r=await runArchive({archive:fakeArchive(),client:fallbackClient(f,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:4,now:()=>"2026-12-22T12:00:00Z"});
 assert.equal(r.stored,0);assert.equal(r.requests,4);assert.equal(r.stoppedBy,"request_cap");
});

async function retainedToiFixture(archive,f){
 const P=require("../src/nhl-power-play-evidence.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs");
 const id=String(f.game.id),key="morning/nhl-pp-workload-v1/games/"+id,at="2026-12-21T12:00:00Z",expected={eventId:id,startAt:f.game.startTimeUTC,teams:["AAA","BBB"]};
 const raw={event:Buffer.from(f.html),box:Buffer.from(JSON.stringify(f.game)),landing:Buffer.from(JSON.stringify(f.landing))};
 const digests=Object.fromEntries(Object.entries(raw).map(([k,v])=>[k,sha(v)]));for(const [k,v] of Object.entries(raw))archive.m.set(key+"/"+k+"-"+digests[k],v);
 const b=Buffer.from(JSON.stringify({kind:"restricted_nhl_pp_workload_v1",gameId:id,startAt:expected.startAt,teams:expected.teams,observedAt:at,positionDigest:"a".repeat(64),digests,rows:P.parse(f.html,f.game,f.landing,expected)}));
 const digest=sha(b);archive.m.set(key+"/"+digest+".json",b);archive.m.set(key+"/receipt.json",Buffer.from(JSON.stringify({kind:"restricted_nhl_pp_workload_receipt_v1",digest,readbackAt:at})));
 return {key,digest,digests};
}
test("retained verified PP/SH receipt avoids three duplicate live source requests; corrupt evidence stays held",async()=>{
 const f=fullToiFallbackFixture(),archive=fakeArchive(),existing=await retainedToiFixture(archive,f),seen=[];
 const r=await runArchive({archive,client:fallbackClient(f,seen),seasons:[2026],delayMs:0,maxGames:1,maxRequests:3,now:()=>"2026-12-22T12:00:00Z"});
 assert.equal(r.stored,1);assert.equal(r.officialToiFallback.retainedSources,1);assert.equal(r.requests,3);
 assert.equal(JSON.parse(archive.m.get(gameKey(2026020001))).officialTotalsEvidence.receiptDigest,existing.digest);
 const corrupt=fakeArchive(),r2=await retainedToiFixture(corrupt,f);corrupt.m.set(r2.key+"/event-"+r2.digests.event,Buffer.from("wrong"));
 const bad=await runArchive({archive:corrupt,client:fallbackClient(f,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:3,now:()=>"2026-12-22T12:00:00Z"});
 assert.equal(bad.stored,0);assert.equal(bad.requests,3);assert.equal(bad.officialToiFallback.failures.fallback_source_readback,1);
});
test("fallback access denial stops globally and does not try more sources",async()=>{
 const f=fullToiFallbackFixture(),seen=[],base=fallbackClient(f,seen);
 const r=await runArchive({archive:fakeArchive(),client:async u=>u.includes("/scores/htmlreports/")?{ok:false,status:403}:base(u),seasons:[2026,2025],delayMs:0,maxGames:1,maxRequests:20,now:()=>"2026-12-22T12:00:00Z"});
 assert.equal(r.stored,0);assert.equal(r.requests,4);assert.equal(r.stoppedBy,"http_403");assert.equal(r.officialToiFallback.failures.http_403,1);
});

test("one-second official Event Summary workload cannot substitute for a missing boxscore TOI",()=>{
 const P=require("../src/nhl-power-play-evidence.cjs"),f=fullToiFallbackFixture();
 const expected={eventId:String(f.game.id),startAt:f.game.startTimeUTC,teams:["AAA","BBB"]},p=f.game.playerByGameStats.awayTeam.forwards[1];
 f.html=f.html.replace(/<tr><td>2<\/td><td>C<\/td><td>TEST2, PLAYER<\/td>.*?<\/tr>/,r=>r.replace("20:00","00:01").replace("20:00","00:01"));
 p.toi="00:01";assert.equal(P.parse(f.html,f.game,f.landing,expected).find(r=>r.playerId==="2").totalSeconds,1);
 for(const invalid of [undefined,null,"invalid","00:60"]){p.toi=invalid;assert.throws(()=>P.parse(f.html,f.game,f.landing,expected),/nhl_pp_toi_box_clock/);}
});

test("fallback identity and shootout diagnostics identify rejection stage without admitting malformed evidence",()=>{
 const P=require("../src/nhl-power-play-evidence.cjs");
 const checks=[
  [f=>{f.game.playerByGameStats.awayTeam.forwards[0].sweaterNumber=99;},"nhl_pp_sweater_name_identity_sweater"],
  [f=>{f.game.playerByGameStats.awayTeam.forwards[0].position="LW";},"nhl_pp_sweater_name_identity_position"],
  [f=>{f.html=f.html.replace("TEST1, PLAYER","TEST1");},"nhl_pp_sweater_name_identity_format"],
  [f=>{f.html=f.html.replace("TEST1, PLAYER","TEST1, OTHER");},"nhl_pp_sweater_name_identity_name"],
  [f=>{f.html=f.html.replace("Test AAA","Wrong AAA");},"nhl_pp_summary_team_name"],
  [f=>{f.html=f.html.replace("visitorsectionheading","badheading");},"nhl_pp_summary_team_marker"],
  [f=>{f.game.periodDescriptor.periodType="SO";f.landing.periodDescriptor.periodType="SO";},"nhl_pp_shootout_periods_count"]
 ];
 for(const [mutate,reason] of checks){
  const f=fullToiFallbackFixture();mutate(f);
  assert.throws(()=>P.parse(f.html,f.game,f.landing,{eventId:String(f.game.id),startAt:f.game.startTimeUTC,teams:["AAA","BBB"]}),e=>e.message===reason);
 }
});

test("fallback keeps a game when the two official documents only differ on the forward spot",async()=>{
 const f=fullToiFallbackFixture();f.game.playerByGameStats.awayTeam.forwards[0].position="L";const archive=fakeArchive();
 const r=await runArchive({archive,client:fallbackClient(f,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-22T12:00:00Z"});
 assert.deepEqual([r.stored,r.officialToiFallback.failures],[1,{}]);assert.equal(archive.m.has(gameKey(2026020001)),true);
});

test("ordinary fallback records only bounded position, period-count and strength mismatch details",async()=>{
 const cases=[
  [f=>{f.game.playerByGameStats.awayTeam.forwards[0].position="D";},"nhl_pp_sweater_name_identity_position","position_c_vs_d"],
  [f=>{f.game.playerByGameStats.awayTeam.forwards[0].position="unrecognized_raw_value";},"nhl_pp_sweater_name_identity_position","position_c_vs_other"],
  [f=>{f.game.periodDescriptor.periodType="SO";f.landing.periodDescriptor.periodType="SO";},"nhl_pp_shootout_periods_count","shootout_period_count_1"],
  [f=>{f.shifts.data[0].endTime="19:00";f.shifts.data[0].duration="19:00";},"fallback_strength_reconcile","strength_total_mismatch"]
 ];
 for(const [mutate,reason,detail] of cases){
  const f=fullToiFallbackFixture();mutate(f);const archive=fakeArchive();
  const r=await runArchive({archive,client:fallbackClient(f,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-22T12:00:00Z"});
  assert.equal(r.stored,0);assert.equal(r.officialToiFallback.failures[reason],1);assert.deepEqual(r.officialToiFallback.failureDetails,{[detail]:1});assert.deepEqual(r.officialToiFallback.failureProofDetails,{});assert.equal(archive.m.has(gameKey(2026020001)),false);assert.equal(r.requests,6);assert.equal(r.http400MarkersVerified,1);assert.ok(!JSON.stringify(r).includes("unrecognized_raw_value"));
 }
});


test("retained PP receipt reparse preserves original clock spelling while reconciling the same final instant",async()=>{
 const f=fullToiFallbackFixture(),archive=fakeArchive();
 const existing=await retainedToiFixture(archive,f),seen=[];
 f.pbp.startTimeUTC=new Date(f.game.startTimeUTC).toISOString();
 assert.notEqual(f.pbp.startTimeUTC,f.game.startTimeUTC);
 const r=await runArchive({archive,client:fallbackClient(f,seen),seasons:[2026],delayMs:0,maxGames:1,maxRequests:3,now:()=>"2026-12-22T12:00:00Z"});
 assert.equal(r.stored,1);assert.equal(r.officialToiFallback.retainedSources,1);assert.equal(r.requests,3);
 assert.equal(JSON.parse(archive.m.get(gameKey(2026020001))).officialTotalsEvidence.receiptDigest,existing.digest);
});


test("official TOI fallback exposes only the allowlisted goalie proof substage on rejection",async()=>{
 const f=fullToiFallbackFixture(),archive=fakeArchive();
 f.game.playerByGameStats.awayTeam.goalies=[{playerId:99,sweaterNumber:40,name:{default:"G. Keeper"},position:"G",toi:"60:00"}];
 f.landing.summary.scoring[0].goals[0].assists=[{playerId:99}];
 const r=await runArchive({archive,client:fallbackClient(f,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-22T12:00:00Z"});
 assert.equal(r.stored,0);assert.equal(r.requests,6);assert.equal(r.http400MarkersVerified,1);assert.equal(archive.m.has(gameKey(2026020001)),false);
 assert.deepEqual(r.officialToiFallback.failureDetails,{goal_assist_same_team_goalie_box:1});
 assert.deepEqual(r.officialToiFallback.failureProofDetails,{goalie_summary_scoring_columns:1});
 assert.ok(!JSON.stringify(r).includes("G. Keeper"));
});

test("credited goalie shift proof distinguishes an exact contemporaneous PP goal from wrong team, clock and overlapping intervals",()=>{
 const {goalieShiftCandidates}=require("../scripts/collect-nhl-special-teams.cjs");
 const f=fullToiFallbackFixture(),id=f.game.id,gid=99,team=1,goal=f.pbp.plays.find(p=>p.typeDescKey==="goal");
 f.game.playerByGameStats.awayTeam.goalies=[{playerId:gid,position:"G",toi:"20:00"}];
 f.pbp.rosterSpots.push({playerId:gid,teamId:team,positionCode:"G"});
 Object.assign(goal,{situationCode:"1541",details:{...goal.details,assist1PlayerId:gid}});
 Object.assign(f.landing.summary.scoring[0],{periodDescriptor:{number:1,periodType:"REG"}});
 Object.assign(f.landing.summary.scoring[0].goals[0],{timeInPeriod:"10:00",strength:"pp",assists:[{playerId:gid}]});
 const row={id:gid,gameId:id,playerId:gid,teamId:team,period:1,typeCode:517,startTime:"00:00",endTime:"20:00",duration:"20:00"};
 const read=(p=f.pbp,b=f.game,l=f.landing,sh=[row])=>goalieShiftCandidates(p,b,l,sh);
 assert.deepEqual(read(),{exact_goalie_shift_and_goal_pp:1});
 assert.deepEqual(read(f.pbp,f.game,f.landing,[{...row,teamId:2}]),{goalie_shift_invalid:1});
 assert.deepEqual(read(f.pbp,f.game,f.landing,[row,{...row,id:100}]),{goalie_shift_invalid:1});
 const late=structuredClone(f.landing);late.summary.scoring[0].goals[0].timeInPeriod="10:01";
 assert.deepEqual(read(f.pbp,f.game,late),{goal_event_unmatched:1});
 const bad=structuredClone(f.pbp);bad.plays.find(p=>p.typeDescKey==="goal").situationCode="1441";
 assert.deepEqual(read(bad),{goal_strength_unverified:1});
 const noIce=structuredClone(f.game);noIce.playerByGameStats.awayTeam.goalies[0].toi="19:59";
 assert.deepEqual(read(f.pbp,noIce),{goalie_box_total_unmatched:1});
});

test("ordinary fallback audits the blank goalie PP clock without accepting a held game or adding requests",async()=>{
 const f=fullToiFallbackFixture(),archive=fakeArchive(),seen=[],gid=501;
 f.game.playerByGameStats.awayTeam.goalies=[{playerId:gid,sweaterNumber:30,name:{default:"G. Keeper"},position:"G",toi:"20:00"}];
 f.pbp.rosterSpots.push({playerId:gid,teamId:1,positionCode:"G"});
 const g=f.pbp.plays.find(p=>p.typeDescKey==="goal");g.situationCode="1541";g.details.assist1PlayerId=gid;
 f.landing.summary.scoring[0].periodDescriptor={number:1,periodType:"REG"};
 Object.assign(f.landing.summary.scoring[0].goals[0],{timeInPeriod:"10:00",strength:"pp",assists:[{playerId:gid}]});
 f.shifts.data.push({id:gid,gameId:f.game.id,playerId:gid,teamId:1,period:1,typeCode:517,startTime:"00:00",endTime:"20:00",duration:"20:00"});f.shifts.total++;
 f.html=f.html.replace('Test AAA</td></tr>','Test AAA</td><td>G</td><td>A</td><td>P</td></tr>');
 const row=[30,"G","KEEPER, GOALIE",0,1,1,0,"","","","1","20:00","","00:00","18:00",...Array(10).fill("")];
 f.html=f.html.replace('<tr><td>TEAM TOTALS</td></tr>',"<tr>"+row.map(x=>"<td>"+x+"</td>").join("")+"</tr><tr><td>TEAM TOTALS</td></tr>");
 const r=await runArchive({archive,client:fallbackClient(f,seen),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-22T12:00:00Z"});
 assert.deepEqual(r.officialToiFallback.failureProofDetails,{goalie_blank_total_pp_blank:1});
 assert.deepEqual(r.officialToiFallback.goalieShiftCandidates,{exact_goalie_shift_and_goal_pp:1});
 assert.equal(r.officialToiFallback.goalieProofRetained,1);
 const key=[...archive.m.keys()].find(k=>k.includes("/goalie-candidates/")&&k.endsWith("/receipt.json"));
 assert.ok(key);const receipt=JSON.parse(archive.m.get(key));assert.equal(receipt.candidateOnly,true);assert.equal(receipt.qualified,false);
 const base=key.slice(0,-"/receipt.json".length);
 const {createHash}=require("node:crypto");
 for(const [name,source] of Object.entries(receipt.sources)){const bytes=archive.m.get(base+"/"+name+"-"+source.sha256);assert.equal(bytes.length,source.bytes);assert.equal(createHash("sha256").update(bytes).digest("hex"),source.sha256);}
 assert.deepEqual(JSON.parse(archive.m.get(base+"/pbp-"+receipt.sources.pbp.sha256)),f.pbp);
 assert.deepEqual(JSON.parse(archive.m.get(base+"/shift0-"+receipt.sources.shift0.sha256)),f.shifts);
 assert.equal(Object.keys(receipt.sources).length,5);
 assert.ok(archive.m.get(base+"/pbp-"+receipt.sources.pbp.sha256).equals(Buffer.from(JSON.stringify(f.pbp))));
 const {readGoalieCandidate}=require("../scripts/collect-nhl-special-teams.cjs");
 assert.deepEqual((await readGoalieCandidate(archive,f.game.id,"2026-12-22T12:01:00Z")).counts,{exact_goalie_shift_and_goal_pp:1});
 await assert.rejects(readGoalieCandidate(archive,f.game.id,"2026-12-22T11:59:59Z"),/goalie_candidate_receipt/);
 const pbpKey=base+"/pbp-"+receipt.sources.pbp.sha256,bytes=archive.m.get(pbpKey);
 archive.m.set(pbpKey,Buffer.from("corrupt"));await assert.rejects(readGoalieCandidate(archive,f.game.id,"2026-12-22T12:01:00Z"),/goalie_candidate_digest/);archive.m.set(pbpKey,bytes);
 // A valid HTTP400 hold is the existing archive-only opportunity to
 // rehash a retained candidate without waiting for a repeat source request.
 const heldAt="2026-12-22T12:01:00Z",beforeHold=archive.m.size;
 const heldReplay=await runArchive({archive,client:async()=>{throw Error("provider called");},seasons:[2026],delayMs:0,maxGames:1,maxRequests:0,now:()=>heldAt});
 assert.equal(heldReplay.requests,0);assert.equal(heldReplay.stored,0);
 assert.equal(heldReplay.recentBadRequestSkipped,1);assert.equal(archive.m.size,beforeHold);
 assert.deepEqual(heldReplay.heldGoalieReplay,{probes:1,missing:0,verifiedCandidate:1,verifiedDiagnostic:0,invalid:0,capSkipped:0});
 archive.m.set(pbpKey,Buffer.from("tampered"));
 const heldInvalid=await runArchive({archive,client:async()=>{throw Error("provider called");},seasons:[2026],delayMs:0,maxGames:1,maxRequests:0,now:()=>heldAt});
 assert.equal(heldInvalid.heldGoalieReplay.invalid,1);assert.equal(heldInvalid.stored,0);
 assert.equal(heldInvalid.recentBadRequestSkipped,1);assert.equal(heldInvalid.requests,0);archive.m.set(pbpKey,bytes);
 const before=archive.m.size,receiptBytes=archive.m.get(key);
 const replay=await runArchive({archive,client:fallbackClient(f,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-26T12:00:00Z"});
 assert.equal(replay.officialToiFallback.goalieProofReused,1);assert.equal(replay.officialToiFallback.goalieProofRetained,0);assert.equal(replay.stored,0);assert.equal(replay.requests,6);
 assert.equal(archive.m.get(key),receiptBytes);assert.equal(archive.m.size,before+1);
 const changed=structuredClone(f);changed.pbp.extraSourceMetadata="new bytes";
 const beforeConflict=archive.m.size;
 const conflict=await runArchive({archive,client:fallbackClient(changed,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-30T12:00:00Z"});
 assert.equal(conflict.officialToiFallback.goalieProofRetentionFailed,1);assert.equal(conflict.officialToiFallback.goalieProofReused,0);assert.equal(conflict.stored,0);assert.equal(conflict.requests,6);
 assert.equal(archive.m.get(key),receiptBytes);assert.equal(archive.m.size,beforeConflict+1);
 const wrong=JSON.parse(receiptBytes);wrong.qualified=true;archive.m.set(key,Buffer.from(JSON.stringify(wrong)));
 await assert.rejects(readGoalieCandidate(archive,f.game.id,"2026-12-30T12:01:00Z"),/goalie_candidate_receipt/);archive.m.set(key,receiptBytes);


 // The newly observed ordinary goal-strength rejection retains only a
 // diagnostic bundle, not the separately verified PP candidate.
 const held=structuredClone(f),heldArchive=fakeArchive(),heldCalls=[];
 held.pbp.plays.find(p=>p.typeDescKey==="goal").situationCode="1441";
 const heldRun=await runArchive({archive:heldArchive,client:fallbackClient(held,heldCalls),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-22T12:00:00Z"});
 assert.deepEqual(heldRun.officialToiFallback.goalieShiftCandidates,{goal_strength_unverified:1});
 assert.equal(heldRun.officialToiFallback.goalieStrengthDiagnosticRetained,1);
 assert.equal(heldRun.officialToiFallback.goalieProofRetained,0);
 assert.equal(heldRun.stored,0);assert.equal(heldRun.requests,6);assert.equal(heldCalls.length,6);
 assert.equal(heldRun.http400MarkersVerified,1);assert.equal(heldArchive.m.has(gameKey(f.game.id)),false);
 assert.equal(await readGoalieCandidate(heldArchive,f.game.id,"2026-12-22T12:01:00Z"),null);
 const {readGoalieStrengthDiagnostic}=require("../scripts/collect-nhl-special-teams.cjs");
 const diagnosticReplay=await runArchive({archive:heldArchive,client:async()=>{throw Error("provider called");},seasons:[2026],delayMs:0,maxGames:1,maxRequests:0,now:()=>heldAt});
 assert.deepEqual(diagnosticReplay.heldGoalieReplay,{probes:1,missing:0,verifiedCandidate:0,verifiedDiagnostic:1,invalid:0,capSkipped:0});
 assert.equal(diagnosticReplay.stored,0);assert.equal(diagnosticReplay.requests,0);
 const hd=await readGoalieStrengthDiagnostic(heldArchive,f.game.id,"2026-12-22T12:01:00Z");
 assert.deepEqual(hd.counts,{goal_strength_unverified:1});assert.equal(hd.diagnosticOnly,true);assert.equal(hd.qualified,false);
 const hkey=[...heldArchive.m.keys()].find(k=>k.includes("/goalie-strength-diagnostics/")&&k.endsWith("/receipt.json"));
 assert.ok(hkey);const hb=heldArchive.m.get(hkey),hdoc=JSON.parse(hb);
 assert.equal(hdoc.diagnosticOnly,true);assert.equal(hdoc.kind,"nhl_goalie_strength_diagnostic_v1");
 const hp=hkey.slice(0,-"/receipt.json".length)+"/landing-"+hdoc.sources.landing.sha256;
 const valid=heldArchive.m.get(hp);heldArchive.m.set(hp,Buffer.from("tampered"));
 await assert.rejects(readGoalieStrengthDiagnostic(heldArchive,f.game.id,"2026-12-22T12:01:00Z"),/goalie_candidate_digest/);
 heldArchive.m.set(hp,valid);
 const heldRepeat=await runArchive({archive:heldArchive,client:fallbackClient(held,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-26T12:00:00Z"});
 assert.equal(heldRepeat.stored,0);assert.equal(heldRepeat.officialToiFallback.goalieStrengthDiagnosticReused,1);assert.equal(heldArchive.m.get(hkey),hb);
 await assert.rejects(readGoalieStrengthDiagnostic(heldArchive,f.game.id,"2026-12-21T12:01:00Z"),/goalie_candidate_receipt/);

 const damaged=fakeArchive(),priorRead=damaged.read;
 damaged.read=async(k,o)=>k.includes("/goalie-candidates/")&&k.includes("/pbp-")&&damaged.m.has(k)?Buffer.from("corruption"):priorRead(k,o);
 const rejected=await runArchive({archive:damaged,client:fallbackClient(f,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-22T12:00:00Z"});
 assert.equal(rejected.officialToiFallback.goalieProofRetained,0);assert.equal(rejected.officialToiFallback.goalieProofRetentionFailed,1);
 assert.equal(rejected.stored,0);assert.equal(rejected.http400MarkersVerified,1);assert.equal(rejected.requests,6);
 assert.ok(![...damaged.m.keys()].some(k=>k.includes("/goalie-candidates/")&&k.endsWith("/receipt.json")));
 assert.equal(r.stored,0);assert.equal(r.requests,6);assert.equal(seen.length,6);
 assert.equal(r.http400MarkersVerified,1);assert.equal(archive.m.has(gameKey(f.game.id)),false);
 assert.ok(!JSON.stringify(r).includes("G. Keeper"));
});

test("ordinary held workload mismatch reports only bounded field, direction and magnitude without admitting the game",async()=>{
 for(const [end,bucket] of [["19:58","two"],["19:56","three_to_five"],["19:40","six_to_thirty"],["19:00","over_thirty"]]){
  const f=fullToiFallbackFixture(),archive=fakeArchive();
  f.shifts.data[0].endTime=end;f.shifts.data[0].duration=end;
  const r=await runArchive({archive,client:fallbackClient(f,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-22T12:00:00Z"});
  assert.equal(r.stored,0);assert.equal(r.http400MarkersVerified,1);assert.equal(r.requests,6);
  assert.deepEqual(r.officialToiFallback.failureDetails,{strength_total_mismatch:1});
  assert.deepEqual(r.officialToiFallback.strengthMismatchMagnitude,{["total_reconstructed_short_"+bucket]:1});
  assert.equal(archive.m.has(gameKey(2026020001)),false);
 }
});

test("strength magnitude is directional and preserves the one-second acceptance boundary",async()=>{
 for(const [official,stored] of [["19:59",1],["19:58",0]]){
  const f=fullToiFallbackFixture(),archive=fakeArchive();
  f.game.playerByGameStats.awayTeam.forwards[0].toi=official;
  f.html=f.html.replace(/<tr><td>1<\/td><td>C<\/td><td>TEST1, PLAYER<\/td>.*?<\/tr>/,r=>r.replaceAll("20:00",official));
  const r=await runArchive({archive,client:fallbackClient(f,[]),seasons:[2026],delayMs:0,maxGames:1,maxRequests:6,now:()=>"2026-12-22T12:00:00Z"});
  assert.equal(r.stored,stored);assert.equal(r.requests,6);
  assert.deepEqual(r.officialToiFallback.strengthMismatchMagnitude,stored?{}:{total_reconstructed_long_two:1});
 }
});

test("held goalie replay probes only valid official TOI markers and stops at its per-season header cap",async()=>{
 const archive=fakeArchive(),at="2026-12-22T12:00:00Z",checkedAt="2026-12-22T11:00:00Z",retryAfter="2026-12-25T11:00:00Z";
 for(let i=1;i<=15;i++){
  const id=String(2026020000+i),stage=i===1?"pbp":"official_toi";
  archive.m.set("morning/nhl-special-teams/v1/http400/"+id+"-2026-12-22.json",Buffer.from(JSON.stringify({kind:"nhl_special_teams_http400_hold_v1",gameId:id,stage,status:400,checkedAt,retryAfter})));
 }
 const r=await runArchive({archive,client:async()=>{throw Error("provider called");},seasons:[2026],delayMs:0,maxGames:1,maxRequests:0,now:()=>at});
 assert.equal(r.recentBadRequestSkipped,15);assert.equal(r.stored,0);assert.equal(r.requests,0);
 assert.deepEqual(r.heldGoalieReplay,{probes:12,missing:12,verifiedCandidate:0,verifiedDiagnostic:0,invalid:0,capSkipped:2});
 assert.equal(archive.m.size,15);
});
