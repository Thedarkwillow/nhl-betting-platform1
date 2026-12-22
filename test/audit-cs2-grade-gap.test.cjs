"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const A=require("../scripts/audit-cs2-grade-gap.cjs");
const START="2026-12-14T18:00:00.000Z",H=3600000,at=h=>new Date(Date.parse(START)+h*H).toISOString();
const team=t=>[1,2,3,4,5].map(i=>String(t*10+i));
function match(id,h,t1,t2,{maps=2,score=[2,0],p1=team(t1),p2=team(t2)}={}){
 return Array.from({length:maps},(_,g)=>({matchId:String(id),gameId:String(id*10+g),team1Id:String(t1),team2Id:String(t2),score1:13,score2:7,score1Match:score[0],score2Match:score[1],startAt:at(h),
  players:[...p1.map(p=>({playerId:p,teamId:String(t1),kills:15,deaths:15})),...p2.map(p=>({playerId:p,teamId:String(t2),kills:15,deaths:15}))]}));}
const row=(p,t,o)=>({startAt:START,maps:[1,2],bp:{teamId:String(t),opponentId:String(o),playerId:p}});
const forecast=[{rows:[row("11",1,2),row("12",1,2),row("13",1,2),row("21",2,1),row("22",2,1)]}];
const LATER=match(900,72,8,9);
const raws=rs=>rs.map(r=>({t:Date.parse(r.startAt),matchId:r.matchId,team1Id:r.team1Id,team2Id:r.team2Id,aggregate:false}));
const run=(records,extraRaw=[])=>A.audit(forecast,{records,raw:[...raws(records),...extraRaw],manifest:{datasetVersion:16}});
const only=x=>{const k=Object.keys(x.categories);assert.equal(k.length,1);assert.deepEqual(x.categories[k[0]],{series:1,rows:5});return k[0];};
test("each gap goes to one category",()=>{
 assert.equal(only(run(match(1,-5,8,9))),"dataset_ends_before");
 assert.equal(only(run([...match(1,1,2,1),...LATER])),"match_usable");
 assert.equal(only(run([...match(1,1,2,1),...match(2,5,1,2),...LATER])),"match_ambiguous");
 assert.equal(only(run([...match(1,1,1,2,{score:[2,1]}),...LATER])),"match_dropped_incomplete_series");
 assert.equal(only(run(LATER,[{t:Date.parse(at(1)),matchId:"5",team1Id:"1",team2Id:"2",aggregate:true}])),"pair_rows_rejected");
 assert.equal(only(run([...match(1,1,7,2,{p1:team(1)}),...LATER])),"same_players_other_team");
 assert.equal(only(run([...match(1,1,1,5),...LATER])),"one_team_other_opponent");
 assert.equal(only(run(LATER)),"teams_absent");
});
test("pair at another time reports the nearest hour difference",()=>{
 const x=run([...match(1,24,1,2),...match(2,-100,1,2),...LATER]);assert.equal(only(x),"pair_other_time");assert.deepEqual(x.pairOtherTimeHours,{"24":1});
});
test("later activity and daily coverage are counted without ids",()=>{
 const x=run([...match(1,200,1,5),...LATER]);assert.equal(x.teamsAbsentSeenLater,1);assert.equal(x.byDay["2026-12-14"].forecastSeries,1);assert.equal(x.byDay["2026-12-17"].datasetMatches,1);
 assert.ok(!/playerId|teamId|matchId/.test(JSON.stringify(x)));
});
test("raw rows keep rejected rows and read clocks as UTC",()=>{
 const r=A.rawRows('match_id,team1_id,team2_id,is_total,datetime\n5.0,1.0,2.0,True,2026-12-14 18:00:00\n6,1,2,False,bad\n');
 assert.deepEqual(r,[{t:Date.parse(START),matchId:"5",team1Id:"1",team2Id:"2",aggregate:true}]);
});
test("lineups confirm a match under changed team ids only when both sides agree",()=>{
 const line=rs=>run([...rs,...LATER]).lineups;
 const ok=line(match(1,1,70,71,{p1:team(2),p2:team(1)}));
 assert.deepEqual(ok,{both_sides_one_match:{series:1,rows:5,rowsGradeable:5,changedTeamIds:2,newTeamIds:2,startHours:{"1":1}}});
 assert.equal(line([...match(3,-200,71,8),...match(1,1,70,71,{p1:team(2),p2:team(1)})]).both_sides_one_match.newTeamIds,1);
 assert.equal(line(match(1,1,70,71,{p1:team(1)})).one_side_only.series,1);
 const mixed=["11","12","13","21","99"];assert.equal(line(match(1,1,70,71,{p1:mixed,p2:["22","23","24","25","98"]})).unclear.series,1);
 assert.equal(line([...match(1,1,70,71,{p1:team(1),p2:team(2)}),...match(2,6,70,71,{p1:team(1),p2:team(2)})]).several_matches.series,1);
 const short=line(match(1,1,70,71,{p1:team(1),p2:team(2),score:[2,1]}));assert.equal(short.both_sides_incomplete_match.rowsGradeable,0);
 assert.equal(line(match(1,1,70,71,{p1:team(1),p2:team(2),maps:1,score:[1,0]})).both_sides_one_match.rowsGradeable,0);
});
