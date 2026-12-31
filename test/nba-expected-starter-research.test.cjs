"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),P=require("../src/nba-expected-starter-research.cjs");
const at="2026-12-23T20:00:00Z",startAt="2026-12-24T01:00:00Z",obs="2026-12-23T19:49:00Z",retainedAt="2026-12-23T19:50:00Z",h="a".repeat(64),h2="b".repeat(64),eventId="22600123",ids=["1","2","3","4","5"];
function fixture(){
 const event={sport:"NBA",eventId,startAt,observedAt:obs,identityProofs:[h,h2],teams:[{code:"AAA"},{code:"BBB"}],roster:ids.map(playerId=>({playerId,team:"AAA"}))};
 const projectedRows=ids.map(playerId=>({sport:"NBA",eventId,playerId,team:"AAA",startAt,providerStatus:"expected",providerRole:"starter",positivePregameRosterVerified:false,positiveParticipationVerified:false,reportedAt:obs,observedAt:obs,retainedAt,digest:h,identityDigests:[h,h2]}));
 const offer={sport:"NBA",platform:"PrizePicks",tier:"goblin",market:"points",period:"full_game",eventId,playerId:"1",team:"AAA",opponent:"BBB",startAt};
 const history=[],historyRoles=[];
 for(let i=0;i<12;i++){
  const gameAt=new Date(Date.parse(at)-(i+1)*86400000).toISOString(),availableAt=new Date(Date.parse(gameAt)+4*3600000).toISOString(),id=String(22600100-i);
  history.push({sport:"NBA",market:"points",eventId:id,playerId:"1",team:"AAA",opponent:"BBB",startAt:gameAt,availableAt,officialFinal:true,value:10,workload:{unit:"minutes",value:i%2===0?32:20}});
  historyRoles.push({eventId:id,team:"AAA",startAt:gameAt,retainedAt:availableAt,digest:h,starterIds:i%2===0?ids:["2","3","4","5","6"]});
 }
 return {board:{sport:"NBA",platform:"PrizePicks",observedAt:at},offers:[offer,{...offer,tier:"standard",market:"assists"},{...offer,playerId:"6"}],events:[event],history,historyRoles,projectedRows};
}
test("complete exact expected five joins offers to positive-minute starter/bench cohorts without promoting participation",()=>{
 const f=fixture(),before=JSON.stringify(f),r=P.audit(f);
 a.equal(r.verifiedExpectedTeams,1);a.equal(r.verifiedExpectedPlayers,5);a.equal(r.totals.offers,3);a.equal(r.totals.projectedStarterOffers,2);a.equal(r.totals.projectedMinutesOffers,2);a.equal(r.totals.projectedMinutesChangedOffers,2);
 a.equal(r.byGroup['["PrizePicks","NBA","goblin","points"]'].starterSamples,6);
 a.equal(r.byGroup['["PrizePicks","NBA","standard","assists"]'].benchSamples,6);
 a.equal(r.positiveParticipationVerified,false);a.equal(r.currentLineupVerified,false);a.equal(r.approved,false);a.equal(JSON.stringify(f),before);
});
test("missing, late, duplicate or conflicting exact projection and roster proofs remain unadmitted",()=>{
 for(const mutate of [f=>f.projectedRows.pop(),f=>f.projectedRows.push(f.projectedRows[0]),f=>{f.projectedRows[0].retainedAt="2026-12-23T20:01:00Z"},f=>{f.projectedRows[0].startAt="2026-12-24T01:01:00Z"},f=>{f.events[0].roster[0].team="BBB"},f=>{f.events[0].identityProofs=[h]},f=>{f.projectedRows[0].providerStatus="confirmed"},f=>{f.projectedRows[0].positiveParticipationVerified=true}]){
  const f=fixture();mutate(f);a.equal(P.audit(f).totals.projectedMinutesOffers,0);
 }
});
test("actual adverse starter claims, insufficient historical roles and conflicting final rows cannot generate a projection",()=>{
 let f=fixture();f.claimsFor=()=>[{team:"AAA",playerId:"2",kind:"questionable"}];let r=P.audit(f);a.equal(r.totals.projectedStarterOffers,2);a.equal(r.totals.adverseOrConflictingOffers,2);a.equal(r.totals.projectedMinutesOffers,0);
 f=fixture();f.historyRoles=f.historyRoles.slice(0,5);a.equal(P.audit(f).totals.projectedMinutesOffers,0);
 f=fixture();for(const h of f.history.slice(0,4))f.history.push({...h,value:99});a.equal(P.audit(f).totals.projectedMinutesOffers,0);
 f=fixture();for(const h of f.history.slice(0,4))f.history.push({...h,team:"CCC"});a.equal(P.audit(f).totals.projectedMinutesOffers,0);
 f=fixture();f.historyRoles=f.historyRoles.map(r=>({...r,retainedAt:"2026-12-23T21:00:00Z"}));a.equal(P.audit(f).totals.projectedMinutesOffers,0);
});

test("projection reporting is counts-only and cannot certify participation or expose unexpected fields",()=>{
 const r=P.audit(fixture());r.approved=true;r.positiveParticipationVerified=true;r.raw="private";r.totals.playerName="private";
 r.byGroup["private"]={offers:1};r.byGroup['["PrizePicks","NBA","standard","assists"]'].playerName="private";
 const o=P.diagnostics(r);a.equal(o.approved,false);a.equal(o.positiveParticipationVerified,false);a.equal(o.totals.projectedMinutesOffers,2);a.ok(!JSON.stringify(o).includes("private"));
});

test("historical evidence denominators survive missing current expected lineups without implying any projection",()=>{
 const f=fixture();f.projectedRows=[];
 const x=P.diagnostics(P.audit(f));
 a.equal(x.totals.offers,3);
 a.equal(x.totals.exactIdentityOffers,2);
 a.equal(x.totals.historicalMinutesOffers,2);
 a.equal(x.totals.historicalRoleMatchedOffers,2);
 a.equal(x.totals.historicalStarterBenchSupportedOffers,2);
 a.equal(x.totals.historicalStarterSamples,12);
 a.equal(x.totals.historicalBenchSamples,12);
 a.equal(x.totals.measuredHistoryOffers,0);
 a.equal(x.totals.projectedMinutesOffers,0);
 a.equal(x.positiveParticipationVerified,false);
 a.equal(x.byGroup['["PrizePicks","NBA","standard","assists"]'].historicalRoleMatchedOffers,1);
});
test("historical denominators still fail closed on wrong current roster, future or conflicting history",()=>{
 let f=fixture();f.projectedRows=[];f.events[0].roster.push({...f.events[0].roster[0]});
 a.equal(P.audit(f).totals.exactIdentityOffers,0);
 f=fixture();f.projectedRows=[];f.historyRoles=f.historyRoles.map(r=>({...r,retainedAt:"2026-12-23T21:00:00Z"}));
 let r=P.audit(f);a.equal(r.totals.historicalMinutesOffers,2);a.equal(r.totals.historicalRoleMatchedOffers,0);
 f=fixture();f.projectedRows=[];f.historyRoles.push({...f.historyRoles[0],starterIds:["2","3","4","5","6"]});
 r=P.audit(f);a.equal(r.totals.historicalStarterSamples,10);a.equal(r.totals.historicalBenchSamples,12);
 f=fixture();f.projectedRows=[];f.history.push(...f.history.slice(0,4).map(h=>({...h,value:99})));
 a.equal(P.audit(f).totals.historicalMinutesOffers,0);
});

test("every exact eligible offer and every historical-contrast offer has one projection disposition",()=>{
 const reasons=["NoVerifiedExpectedFive","PlayerNotExpectedStarter","Adverse","InsufficientMinutes","InsufficientStarterSamples","InsufficientBenchSamples","EstimateUnverified","Projected"];
 const check=(f,expected,supported)=>{
  const x=P.diagnostics(P.audit(f)),tot=x.totals;
  for(const g of [tot,...Object.values(x.byGroup)]){
   a.equal(reasons.reduce((s,k)=>s+g["projection"+k],0),g.exactIdentityOffers);
   a.equal(reasons.reduce((s,k)=>s+g["historicalContrast"+k],0),g.historicalStarterBenchSupportedOffers);
  }
  a.equal(tot["projection"+expected],2);a.equal(tot["historicalContrast"+expected],supported?2:0);
  a.equal(tot.projectedMinutesOffers,expected==="Projected"?2:0);
  a.equal(x.positiveParticipationVerified,false);a.equal(x.currentLineupVerified,false);a.equal(x.approved,false);
 };
 check(fixture(),"Projected",true);
 let f=fixture();f.projectedRows=[];check(f,"NoVerifiedExpectedFive",true);
 f=fixture();f.events[0].roster.push({playerId:"7",team:"AAA"});f.projectedRows[0].playerId="7";check(f,"PlayerNotExpectedStarter",true);
 f=fixture();f.claimsFor=()=>[{team:"AAA",playerId:"2",kind:"out"}];check(f,"Adverse",true);
 f=fixture();f.history=f.history.slice(0,6);check(f,"InsufficientMinutes",true);
 f=fixture();f.historyRoles=f.historyRoles.filter((r,i)=>i%2===1||i===0);check(f,"InsufficientStarterSamples",false);
 f=fixture();f.historyRoles=f.historyRoles.filter((r,i)=>i%2===0||i===1);check(f,"InsufficientBenchSamples",false);
});
