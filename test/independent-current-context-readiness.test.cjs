"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {scopes}=require("../scripts/independent-current-context-readiness.cjs");
test("readiness uses only pregame identity and already known historical observations",()=>{
 const at="2026-12-01T23:00:00Z",e={sport:"NBA",eventId:"g",startAt:"2026-12-02T02:00:00Z",observedAt:"2026-12-01T22:00:00Z",teams:[{code:"AAA"},{code:"BBB"}],roster:[{playerId:"p",team:"AAA",position:"PG"}]};
 const h=Array.from({length:7},(_,i)=>({sport:"NBA",market:"points",playerId:"p",eventId:"old"+i,officialFinal:true,value:20,startAt:new Date(Date.parse(at)-(i+4)*86400000).toISOString(),availableAt:"2026-12-01T20:00:00Z"}));
 a.equal(scopes([e],h,at,"NBA").length,1);a.equal(scopes([e],h,at,"NBA")[0].line,20.5);
 a.equal(scopes([{...e,observedAt:"2026-12-02T00:00:00Z"}],h,at,"NBA").length,0);
 a.equal(scopes([e],h.map(r=>({...r,availableAt:"2026-12-02T00:00:00Z"})),at,"NBA").length,0);
 a.equal(scopes([e,{...e,startAt:"2026-12-02T03:00:00Z"}],h,at,"NBA").length,0);
});

test("readiness samples both full-game and quarter markets with actual historical context",()=>{
 const at="2026-12-01T23:00:00Z",e={sport:"NBA",eventId:"g",startAt:"2026-12-02T02:00:00Z",observedAt:"2026-12-01T22:00:00Z",teams:[{code:"AAA"},{code:"BBB"}],roster:Array.from({length:180},(_,i)=>({playerId:String(i),team:"AAA"}))};
 const h=e.roster.flatMap(p=>["points","points_q1"].flatMap(m=>Array.from({length:7},(_,i)=>({sport:"NBA",market:m,playerId:p.playerId,eventId:"old"+i,officialFinal:true,value:20,opponent:"BBB",season:2026,workload:{unit:m.endsWith("q1")?"quarter_minutes":"minutes",value:8},startAt:new Date(Date.parse(at)-(i+4)*86400000).toISOString(),availableAt:"2026-12-01T20:00:00Z"}))));
 const rows=scopes([e],h,at,"NBA");a.equal(rows.length,150);a.equal(rows.filter(r=>r.market==="points_q1").length,75);a.equal(rows.find(r=>r.market==="points_q1").period,"q1");a.equal(rows[0].historyContext.headToHead.n,7);a.equal(rows[0].historyContext.recentRecordedWorkload.average,8);a.equal(rows[0].historyContext.confirmedPregameWorkload,false);
});

test("BDL archive crosswalk counts exact NBA home/away and clocks only, not official player IDs",()=>{
 const {nbaCrosswalk}=require("../scripts/archived-source-evidence-readiness.cjs");
 const at="2026-12-03T22:00:00Z",start="2026-12-04T03:00:00Z",game={id:1,season:2026,datetime:start,postponed:false,status_state:"scheduled",home_team:{abbreviation:"POR"},visitor_team:{abbreviation:"UTA"}};
 const e={sport:"NBA",eventId:"official",observedAt:at,startAt:start,teams:[{code:"POR",homeAway:"home"},{code:"UTA",homeAway:"away"}]};
 const x=nbaCrosswalk([{game,knownAt:at},{game:{...game,id:2,datetime:"2026-12-04T03:10:00Z"},knownAt:at},{game:{...game,id:3},knownAt:"2026-12-04T01:00:00Z"}],[e],at);
 a.equal(x.futureProviderGames,2);a.equal(x.exactScheduleMatches,1);a.equal(x.unmatched,1);
});
test("archive readiness refuses to imply independent esports bindings from a provider archive",async()=>{
 const {audit}=require("../scripts/archived-source-evidence-readiness.cjs");
 const x=await audit({},[],"2026-12-03T22:00:00Z",{scan:async()=>({complete:false,rows:0})});
 a.equal(x.bindingsProduced,0);a.equal(x.paidRequests,0);a.equal(x.esports.CS2.independentReviewVerified,false);a.equal(x.esports.COD.status,"not_in_bdl_archive_contract");
});
