"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {strengthSegments,specialTeamsSeconds,situationAgreement,penaltyEntries}=require("../src/nhl-special-teams.cjs");
const H=1,A=2,T={homeId:H,awayId:A};
const pen=(per,t,team,typeCode="MIN",duration=2)=>({typeDescKey:"penalty",periodDescriptor:{number:per,periodType:per>3?"OT":"REG"},timeInPeriod:t,details:{eventOwnerTeamId:team,typeCode,duration}});
const goal=(per,t,team)=>({typeDescKey:"goal",periodDescriptor:{number:per,periodType:per>3?"OT":"REG"},timeInPeriod:t,details:{eventOwnerTeamId:team}});
const mark=(type,per,t="00:00")=>({typeDescKey:type,periodDescriptor:{number:per,periodType:per>3?"OT":"REG"},timeInPeriod:t});
const game=(mid,...tail)=>[mark("period-start",1),...mid,mark("period-end",1,"20:00"),...tail];
const total=(segs,pred)=>segs.reduce((n,s)=>pred(s.diffHome)?n+s.end-s.start:n,0);
test("a full minor penalty gives the opponent exactly 120 seconds of power play",()=>{
 const r=strengthSegments(game([pen(1,"05:00",A)]),T);assert.equal(total(r.segments,d=>d>0),120);assert.equal(total(r.segments,d=>d<0),0);
});
test("a power-play goal by the non-penalized team ends a minor early; a short-handed goal does not",()=>{
 let r=strengthSegments(game([pen(1,"05:00",A),goal(1,"05:40",H)]),T);assert.equal(total(r.segments,d=>d>0),40);
 r=strengthSegments(game([pen(1,"05:00",A),goal(1,"05:40",A)]),T);assert.equal(total(r.segments,d=>d>0),120);
});
test("major penalties are not ended by a goal",()=>{
 const r=strengthSegments(game([pen(1,"05:00",A,"MAJ",5),goal(1,"05:30",H)]),T);assert.equal(total(r.segments,d=>d>0),300);
});
test("double minor: a goal ends only the first half",()=>{
 const r=strengthSegments(game([pen(1,"05:00",A,"MIN",4),goal(1,"05:30",H)]),T);assert.equal(total(r.segments,d=>d>0),30+120);
});
test("coincidental minors create no power play (4v4); offsetting fighting majors likewise",()=>{
 let r=strengthSegments(game([pen(1,"05:00",A),pen(1,"05:00",H)]),T);assert.equal(total(r.segments,d=>d!==0),0);
 r=strengthSegments(game([pen(1,"05:00",A,"MAJ",5),pen(1,"05:00",H,"MAJ",5)]),T);assert.equal(total(r.segments,d=>d!==0),0);
});
test("two overlapping minors on one team produce a 5v3 whose second starts at once (two slots served); a third waits for a slot",()=>{
 const r=strengthSegments(game([pen(1,"05:00",A),pen(1,"05:30",A)]),T);
 assert.equal(total(r.segments,d=>d>0),150);assert.equal(Math.max(...r.segments.map(s=>s.diffHome)),2);
 // three penalties: only two served at once, third waits
 const q=strengthSegments(game([pen(1,"05:00",A),pen(1,"05:00",A),pen(1,"05:00",A)]),T);assert.equal(total(q.segments,d=>d>0),240);
});
test("misconducts and unknown penalty types do not change strength",()=>{
 assert.deepEqual(penaltyEntries({typeCode:"MIS",duration:10}),[]);assert.deepEqual(penaltyEntries({typeCode:"MIN",duration:3}),[]);
 const r=strengthSegments(game([pen(1,"05:00",A,"MIS",10)]),T);assert.equal(total(r.segments,d=>d!==0),0);
});
test("penalties carry across periods and into overtime; overtime goal ends play",()=>{
 const plays=[mark("period-start",1),pen(1,"19:30",A),mark("period-end",1,"20:00"),mark("period-start",2),mark("period-end",2,"20:00"),mark("period-start",3),mark("period-end",3,"20:00"),mark("period-start",4),mark("game-end",4,"05:00")];
 const r=strengthSegments(plays,T);assert.equal(total(r.segments,d=>d>0),120);assert.equal(r.gameEnd,3900);
 const ot=strengthSegments([mark("period-start",4),pen(4,"01:00",A),goal(4,"01:40",H),mark("game-end",4,"01:40")],T);assert.equal(total(ot.segments,d=>d>0),40);
});
test("shootout events are ignored",()=>{
 const so={typeDescKey:"goal",periodDescriptor:{number:5,periodType:"SO"},timeInPeriod:"00:00",details:{eventOwnerTeamId:H}};
 assert.deepEqual(strengthSegments([so],T).segments,[]);
});
test("player power-play, penalty-kill and even-strength seconds are the shift/segment overlap",()=>{
 const r=strengthSegments(game([pen(1,"05:00",A)]),T);
 const shifts=[{startElapsed:290,endElapsed:340},{startElapsed:400,endElapsed:430}];
 assert.deepEqual(specialTeamsSeconds(shifts,r.segments,+1),{pp:40+20,pk:0,ev:20});
 assert.deepEqual(specialTeamsSeconds(shifts,r.segments,-1),{pp:0,pk:60,ev:20});
});
test("situation codes provide an independent agreement rate",()=>{
 const evs=[mark("period-start",1),pen(1,"05:00",A),{typeDescKey:"shot-on-goal",periodDescriptor:{number:1,periodType:"REG"},timeInPeriod:"05:30",situationCode:"1451"},
  {typeDescKey:"shot-on-goal",periodDescriptor:{number:1,periodType:"REG"},timeInPeriod:"10:00",situationCode:"1551"},mark("period-end",1,"20:00")];
 const r=strengthSegments(evs,T),a=situationAgreement(evs,r.segments,T);assert.equal(a.events,2);assert.equal(a.agree,2);
});
