"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {gradeRows,secondarySummary}=require("../scripts/grade-odds-threshold-ledger.cjs");
const row=(o={})=>({book:"prizepicks",nativeEventId:"E1",nativePlayerId:"P1",market:"points",period:"full_game",statLine:20,startAt:"2026-12-06T20:00:00Z",asOf:"2026-12-06T16:00:00Z",model:"m",shadowProbability:{higher:0.6,lower:0.4,tie:0},...o});
const fin=(o={})=>({sport:"NBA",market:"points",eventId:"E1",playerId:"P1",startAt:"2026-12-06T20:00:00Z",availableAt:"2026-12-07T06:00:00Z",officialFinal:true,value:25,...o});
const NOW="2026-12-07T12:00:00Z";
test("dedupes slots keeping earliest original, grades Higher, Lower, tie, void and pending",()=>{
 const rows=[row(),row({asOf:"2026-12-06T17:00:00Z",shadowProbability:{higher:0.1,lower:0.9,tie:0}}),
  row({nativePlayerId:"P2"}),row({nativePlayerId:"P3"}),row({nativePlayerId:"P4"}),row({nativePlayerId:"P5"})];
 const finals=[fin(),fin({playerId:"P2",value:20}),fin({playerId:"P3",value:10}),fin({playerId:"P4",value:0,disposition:"verified_void"})];
 const g=gradeRows(rows,finals,NOW);
 a.equal(g.unique,5);a.equal(g.inputRows,6);
 a.deepEqual(g.graded.map(r=>r.outcome),["higher","tie","lower","void","pending"]);
 a.equal(g.graded[0].probability.higher,0.6);
 const s=secondarySummary(g.graded,{},NOW);
 a.equal(s.kind,"public_nba_secondary_threshold_performance_v1");a.equal(s.nativeOffersVerified,false);a.equal(s.platformSettlementVerified,false);
 a.equal(s.overall.correct,1);a.equal(s.overall.incorrect,1);a.equal(s.overall.push,1);a.equal(s.overall.void,1);a.equal(s.overall.pending,1);
 a.ok(Object.keys(s.byPlatform).every(k=>k.startsWith("Odds API threshold")));
});
test("final before pregame prediction or conflicting duplicates stay pending",()=>{
 const g=gradeRows([row()],[fin({availableAt:"2026-12-06T15:00:00Z"})],NOW);a.equal(g.graded[0].outcome,"pending");
 const c=gradeRows([row()],[fin(),fin({value:5,availableAt:"2026-12-07T07:00:00Z"})],NOW);a.equal(c.graded[0].outcome,"pending");
});
test("books stay separate thresholds",()=>{
 const g=gradeRows([row(),row({book:"underdog"})],[fin()],NOW);a.equal(g.unique,2);
});
