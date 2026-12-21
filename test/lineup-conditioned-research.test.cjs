"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const M=require("../src/lineup-conditioned-research.cjs"),A=require("../scripts/lineup-conditioned-receipts.cjs");
const at="2026-12-20T14:00:00.000Z",startAt="2026-12-20T21:00:00.000Z",h="a".repeat(64),clock=i=>new Date(Date.parse(at)-(30-i)*86400000).toISOString(),available=i=>new Date(Date.parse(clock(i))+4*3600000).toISOString();
const baseline={higher:.45,lower:.55,tie:0},o=(sport,market)=>({sport,market,playerId:"p",team:"AAA",opponent:"BBB",eventId:"game",startAt,line:10.5,tier:"standard",archivedContextShadow:{status:"paper_challenger",knownThrough:at,probability:baseline}});
const observation=(sport,market,playerId,i,value,workload,team="AAA",opponent="BBB",eventId="e"+i)=>({sport,market,playerId,eventId,startAt:clock(i),availableAt:available(i),officialFinal:true,team,opponent,value,workload:{unit:sport==="NBA"?"minutes":sport==="NHL"?"ice_minutes":"targets",value:workload}});
const claim=(playerId,kind="out",team="AAA")=>({eventId:"game",startAt,playerId,team,kind,reportedAt:"2026-12-20T12:00:00Z",retainedAt:"2026-12-20T13:00:00Z",digest:h});
function court(sport,market){
 const rows=[];
 for(let i=0;i<24;i++){
  const absent=i>=5&&i<12;
  rows.push(observation(sport,market,"p",i,absent?20:8,absent?30:15));
  for(let j=0;j<18;j++)rows.push(observation(sport,market,"mate"+j,i,1,12));
  if(!absent)for(const p of ["a","b"])rows.push(observation(sport,market,p,i,5,15));
 }
 return rows;
}
for(const [sport,market] of [["NBA","points"],["NHL","sog"]]){
 test(sport+" joint injury source really modifies forecast and workload",()=>{
  const offer=o(sport,market),rows=court(sport,market),ix=M.index(rows,at,sport);
  const no=M.evaluate(ix,offer,[],at);assert.equal(no.status,"no_supported_current_condition");
  const yes=M.evaluate(ix,offer,[claim("a"),claim("b")],at);
  assert.equal(yes.status,"scored");assert.equal(yes.changed,true);
  assert.equal(yes.injury.joint,true);assert.ok(yes.injury.withoutGames>=3);assert.ok(yes.expectedWorkload>yes.baselineWorkload);
  assert.ok(yes.probability.higher>baseline.higher);assert.deepEqual(offer.archivedContextShadow.probability,baseline);
  assert.equal(yes.approved,false);assert.equal(yes.completeInjuryContextVerified,false);
 });
 test(sport+" no inferred absence from sparse/unbracketed box rows",()=>{
  const offer=o(sport,market),rows=court(sport,market).filter(r=>!r.playerId.startsWith("mate"));
  assert.notEqual(M.evaluate(M.index(rows,at,sport),offer,[claim("a")],at).status,"scored");
 });
}
test("clock, event, self-out and conflicting statuses remain conservative",()=>{
 const offer=o("NBA","points"),ix=M.index(court("NBA","points"),at,"NBA");
 for(const c of [{...claim("a"),retainedAt:startAt},{...claim("a"),eventId:"wrong"},{...claim("a"),digest:"invalid"},{...claim("a"),team:"OTHER"}])
  assert.equal(M.evaluate(ix,offer,[c],at).status,"no_supported_current_condition");
 assert.equal(M.evaluate(ix,offer,[claim("p")],at).status,"withheld_player_availability");
 assert.equal(M.evaluate(ix,offer,[claim("a"),claim("a","available")],at).status,"no_supported_current_condition");
});
test("NFL actual starting-QB join and measured targets alter the receiver forecast",()=>{
 const rows=[],games=[],rosters=[],playerRows=[],qbRows=[];
 const current="00-0000001",old="00-0000002",p="00-0000003";
 const offer={...o("NFL","receiving_yards"),playerId:p,team:"BUF",opponent:"MIA",eventId:"2026_16_MIA_BUF",line:15.5};
 const et=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
 for(let i=0;i<18;i++){
  const id="2026_"+(i+1)+"_MIA_BUF",qb=i>=12?current:old,targets=qb===current?12:4;
  const st=clock(i),parts=Object.fromEntries(et.formatToParts(new Date(st)).map(x=>[x.type,x.value]));
  rows.push(observation("NFL","receiving_yards",p,i,targets*2,targets,"BUF","MIA",id));
  games.push({gameId:id,season:2026,week:i+1,home:"BUF",away:"MIA",startAt:st,completedScoreObserved:true});
  for(const id of [p,qb])rosters.push({week:i+1,gsisId:id,team:"BUF"});
  playerRows.push({gameId:id,playerId:p,team:"BUF",opponent:"MIA",gameStartAt:st,stats:{attempts:0,carries:0,targets}});
  playerRows.push({gameId:id,playerId:qb,team:"BUF",opponent:"MIA",gameStartAt:st,stats:{attempts:qb===current?40:24,carries:0,targets:0}});
  qbRows.push({eventId:id,season:2026,week:i+1,home:"BUF",away:"MIA",day:parts.year+"-"+parts.month+"-"+parts.day,time:parts.hour+":"+parts.minute,homeQB:qb,awayQB:"00-0000004"});
 }
 const ix=M.index(rows,at,"NFL",{qbRows,nflDocs:[{digest:h,doc:{season:2026,observedAt:"2026-12-20T12:00:00Z",games,rosters,playerRows}}]});
 assert.equal(ix.qb.size,18);
 const c={...claim(current,"announced_qb","BUF"),eventId:offer.eventId};
 const result=M.evaluate(ix,offer,[c],at);
 assert.equal(result.status,"scored");assert.equal(result.changed,true);assert.equal(result.qb.kind,"same_team_announced_qb_cohort");
 assert.ok(result.expectedWorkload>result.baselineWorkload);
 assert.equal(M.evaluate(ix,offer,[{...c,playerId:old}],at).status,"scored");
 assert.notEqual(M.evaluate(ix,offer,[{...c,playerId:old}],at).probability.higher,result.probability.higher);
 assert.equal(M.evaluate(ix,offer,[c,{...c,playerId:old}],at).status,"no_supported_current_condition");
});
test("receipt adapter uses actual exact roster lookup and produces scored rows for both sides",()=>{
 const offer=o("NBA","points"),board={sport:"NBA",observedAt:at},events=[{sport:"NBA",eventId:"game",startAt,observedAt:"2026-12-20T10:00:00Z",teams:[{code:"AAA"},{code:"BBB"}],roster:[{team:"AAA",playerId:"p"},{team:"AAA",playerId:"a"}]}];
 const lineupClaims=A.bind({board,events,statusFn:o=>o.playerId==="a"?{status:"out",reportedAt:"2026-12-20T12:00:00Z",availableAt:"2026-12-20T13:00:00Z",receiptDigest:h}:null});
 const a=[{...offer,side:"Higher"},{...offer,side:"Lower",tier:"goblin"}];
 const sum=A.attach(board,a,court("NBA","points"),{lineupClaims});
 assert.equal(sum.scored,2);assert.equal(sum.changed,2);assert.equal(sum.byTier.goblin.scored,1);
 assert.equal(a[0].lineupConditionedShadow.probability.higher,a[1].lineupConditionedShadow.probability.higher);
});
test("NFL injury redistribution requires explicit measured zero opportunities and week roster membership",()=>{
 const team="BUF",opp="MIA",p="00-0000001",mate="00-0000002",rows=[],games=[],rosters=[],playerRows=[];
 for(let i=0;i<18;i++){
  const id="2026_"+(i+1)+"_MIA_BUF",st=clock(i),out=i>=5&&i<12,carries=out?18:8;
  rows.push({...observation("NFL","rushing_yards",p,i,carries*4,carries,team,opp,id),workload:{unit:"carries",value:carries}});
  games.push({gameId:id,season:2026,week:i+1,home:team,away:opp,startAt:st,completedScoreObserved:true});
  rosters.push({week:i+1,gsisId:mate,team});
  playerRows.push({gameId:id,playerId:mate,team,opponent:opp,gameStartAt:st,stats:{attempts:0,targets:0,carries:out?0:14}});
 }
 const offer={...o("NFL","rushing_yards"),playerId:p,team,opponent:opp,eventId:"2026_16_MIA_BUF",line:50.5};
 const c={...claim(mate,"out",team),eventId:offer.eventId,position:"RB"};
 const make=(rosters,playerRows)=>M.index(rows,at,"NFL",{nflDocs:[{digest:h,doc:{season:2026,observedAt:"2026-12-20T12:00:00Z",games,rosters,playerRows}}]});
 const x=M.evaluate(make(rosters,playerRows),offer,[c],at);
 assert.equal(x.status,"scored");assert.equal(x.changed,true);assert.equal(x.injury.withoutGames,7);
 assert.equal(M.evaluate(make([],playerRows),offer,[c],at).status,"no_supported_current_condition");
 assert.equal(M.evaluate(make(rosters,playerRows.filter(x=>x.stats.carries>0)),offer,[c],at).status,"no_supported_current_condition");
});
test("new-clock rescore explicitly permits earlier archived baseline without changing it",()=>{
 const offer=o("NBA","points"),older="2026-12-20T11:00:00Z";
 offer.archivedContextShadow={...offer.archivedContextShadow,knownThrough:older};
 const ix=M.index(court("NBA","points"),at,"NBA");
 assert.equal(M.evaluate(ix,offer,[claim("a")],at).status,"no_archived_baseline");
 const r=M.evaluate(ix,offer,[claim("a")],at,{allowEarlierBaseline:true});
 assert.equal(r.status,"scored");assert.equal(r.baselineAsOf,older);assert.equal(r.knownThrough,at);assert.deepEqual(offer.archivedContextShadow.probability,baseline);
});


test("NBA nearly matching confirmed rotation supports minutes without an exact five repeat",()=>{
 const offer={...o("NBA","points"),line:15.5},rows=[],nbaHistoryRoles=[];
 for(let i=0;i<18;i++){
  const similar=i%2===0;
  rows.push(observation("NBA","points","p",i,similar?24:7,similar?35:15));
  nbaHistoryRoles.push({eventId:"e"+i,team:"AAA",startAt:clock(i),retainedAt:available(i),digest:h,starterIds:similar?["p","a","b","c","x"+i]:["p","y"+i,"z"+i,"u"+i,"v"+i]});
 }
 const claims=["p","a","b","c","d"].map(id=>({...claim(id,"nba_published_starter"),role:"starter"}));
 const ix=M.index(rows,at,"NBA",{nbaHistoryRoles}),x=M.evaluate(ix,offer,claims,at);
 assert.equal(x.lineUnitRole?.kind,"nba_confirmed_rotation_overlap_cohort");
 assert.equal(x.lineUnitRole.matchedGames,9);assert.equal(x.lineUnitRole.comparisonGames,9);
 assert.ok(x.lineUnitRole.expected>x.baselineWorkload);assert.equal(x.changed,true);
 const incomplete=M.evaluate(ix,offer,claims.slice(0,4),at);
 assert.equal(incomplete.lineUnitRole??null,null);
});
test("NFL independent position cohorts survive unsupported announced players without claiming complete coverage",()=>{
 const offer={...o("NFL","rushing_yards"),playerId:"00-0000001",team:"BUF",opponent:"MIA",eventId:"2026_18_MIA_BUF",line:15.5};
 const mate="00-0000002",unsupported="00-0000003",rows=[],games=[],rosters=[],snaps=[];
 for(let i=0;i<16;i++){
  const eventId="2026_"+String(i+1).padStart(2,"0")+"_MIA_BUF",low=i%2===0;
  rows.push({...observation("NFL","rushing_yards",offer.playerId,i,low?25:7,low?20:6,"BUF","MIA",eventId),workload:{unit:"carries",value:low?20:6}});
  games.push({gameId:eventId,week:i+1,home:"BUF",away:"MIA",startAt:clock(i),completedScoreObserved:true});
  rosters.push({week:i+1,team:"BUF",gsisId:mate},{week:i+1,team:"BUF",gsisId:unsupported});
  snaps.push([eventId,"BUF","MIA",mate,"G",low?5:55,0,5]);
  if(i<2)snaps.push([eventId,"BUF","MIA",unsupported,"K",0,0,4]);
 }
 const nflDocs=[{digest:h,doc:{season:2026,observedAt:"2026-12-20T12:00:00Z",games,rosters,playerRows:[]}}];
 const nflSnapPacket={kind:"restricted_nfl_position_snap_evidence_v1",observedAt:"2026-12-20T12:00:00Z",readbackAt:"2026-12-20T13:00:00Z",packetDigest:h,rows:snaps};
 const claims=[{...claim(mate,"out","BUF"),eventId:offer.eventId,position:"G"},{...claim(unsupported,"out","BUF"),eventId:offer.eventId,position:"K"}];
 const x=M.evaluate(M.index(rows,at,"NFL",{nflDocs,nflSnapPacket}),offer,claims,at);
 assert.equal(x.status,"scored");assert.equal(x.changed,true);
 assert.equal(x.snapOwn.kind,"nfl_position_group_snap_analogue");
 assert.equal(x.snapOwn.supportedPlayers,1);assert.equal(x.snapOwn.reportedPlayers,2);
 assert.equal(x.snapOwn.completeGroupCoverage,false);assert.equal(x.snapOwn.historicalAbsenceVerified,false);
 assert.equal(x.completeInjuryContextVerified,false);
});
