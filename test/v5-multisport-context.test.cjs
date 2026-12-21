"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),A=require("../src/v5-multisport-context.cjs");
const date=(n,h=12)=>new Date(Date.UTC(2026,0,n,h)).toISOString();
const offer={sport:"NBA",platform:"PrizePicks",tier:"standard",market:"points",eventId:"target",playerId:"p",line:10.5,asOf:date(30),startAt:date(30,20),opponent:"B",venue:"home"};
const hist=Array.from({length:22},(_,i)=>({sport:"NBA",market:"points",playerId:"p",eventId:"g"+i,team:"A",opponent:i%2?"B":"C",value:i%2?20:2,venue:i%2?"home":"away",officialFinal:true,startAt:date(i+1),availableAt:date(i+1,22)}));
test("real-record contract excludes future, conflicting, void and target finals from L5/L10/L20",()=>{
 const g={...offer},rows=[...hist,{...hist[0],eventId:"future",startAt:date(29),availableAt:date(31),value:200},{...hist[0],eventId:"target",startAt:date(28),availableAt:date(29),value:200},{...hist[0],eventId:"void",disposition:"verified_void",value:200},{...hist[0],value:200}];
 const x=A.inputs(g,{},A.historyIndex(rows));
 assert.equal(x.last5,4/7);assert.equal(x.last10,.5);assert.equal(x.last20,.5);assert.ok(x.headToHead>.8);assert.ok(x.homeAway>.8);
});
test("all three sports use exact historical candidate fields only if source coverage exists",()=>{
 for(const sport of ["NBA","NHL","NFL"]){
  const x=A.inputs({...offer,sport},{workloadRows:5,workloadAdjusted:.7,shareGames:5,workloadShare:.6,workloadShareOpponent:.8,opponentJoin:{canonical:"matched"},opponentRows:12,matchupAdjusted:.65,snapGames:5,snapShareFTN:.74,specialTeamsGames:5,specialTeamsExposure:.67},new Map());
  assert.equal(x.measuredWorkload,.7);assert.equal(x.opponentDefense,.65);assert.equal(x.workloadOpponent,.8);
  assert.equal(x.nflSnapShare,sport==="NFL"?.74:undefined);assert.equal(x.nhlStrengthExposure,sport==="NHL"?.67:undefined);
  assert.deepEqual(A.inputs({...offer,sport},{workloadAdjusted:.9,opponentRows:0,matchupAdjusted:.9},new Map()),{});
 }
});
test("archive shadows require exact revision, digest, pregame clock, complete mass and confirmed NHL goalie",()=>{
 const x={revision:"nba_tracking_zone_reconciled_shadow_v1",researchOnly:true,approved:false,knownThrough:date(29),packets:["a".repeat(64)],probability:{higher:.6,lower:.4,tie:0}};
 assert.equal(A.fromShadow({...offer,trackingShotZoneShadow:x},"trackingShotZoneShadow"),.6);
 assert.equal(A.fromShadow({...offer,trackingShotZoneShadow:{...x,knownThrough:date(31)}},"trackingShotZoneShadow"),null);
 assert.equal(A.fromShadow({...offer,trackingShotZoneShadow:{...x,packets:["invalid"]}},"trackingShotZoneShadow"),null);
 assert.equal(A.fromShadow({...offer,trackingShotZoneShadow:{...x,probability:{higher:.7,lower:.4,tie:0}}},"trackingShotZoneShadow"),null);
 const goalie={...offer,sport:"NHL",market:"saves",positionShadow:{...x,revision:"nhl_confirmed_starter_saves_shadow_v1",starterSourceSha256:"b".repeat(64)}};
 assert.equal(A.fromShadow(goalie,"positionShadow"),null);goalie.positionShadow.confirmedStarter=true;assert.equal(A.fromShadow(goalie,"positionShadow"),.6);
});
const key=g=>JSON.stringify([g.sport,g.platform,g.tier,g.market]);
function dataset({bad=false,known=true,sport="NBA",tier="standard"}={}){
 return Array.from({length:24},(_,i)=>Array.from({length:30},(_,j)=>{
  const y=j%2,g={...offer,sport,tier,playerId:String(j),eventId:"event"+i+"-"+Math.floor(j/5),asOf:date(i+1,10),startAt:date(i+1,13),officialFinalAt:known?date(i+1,21):date(60)};
  return {g,c:{v4:.5},y,slate:g.asOf.slice(0,10),advanced:{last5:bad&&i>=12?(y?.1:.9):(y?.9:.1)}};
 })).flat();
}
test("sample gates, chronological validation, exact tier and sport isolation, genuine numeric prediction movement",()=>{
 const rows=dataset(),w=A.fit(rows,"v4",Date.parse(date(40))),factor=w.groups[key(offer)].factors.last5;
 assert.ok(factor.w>0);assert.equal(factor.status,"validated_development_weight");
 assert.ok(A.apply(.5,offer,{last5:.9},w)>.5);
 assert.equal(A.apply(.5,{...offer,sport:"NHL"},{last5:.9},w),.5);assert.equal(A.apply(.5,{...offer,tier:"goblin"},{last5:.9},w),.5);
 const bad=A.fit(dataset({bad:true}),"v4",Date.parse(date(40)));assert.equal(bad.groups[key(offer)].factors.last5.w,0);
 const small=A.fit(rows.slice(0,50),"v4",Date.parse(date(40)));assert.equal(small.groups[key(offer)].factors.last5.w,0);
 const unavailable=A.fit(dataset({known:false}),"v4",Date.parse(date(40)));assert.deepEqual(unavailable.groups,{});
});
test("alternate report cannot leak weights to another tier or a future report",()=>{
 const g={...offer,tier:"goblin"},w=A.fit(dataset({tier:"goblin"}),"v4",Date.parse(date(40)));
 const tier={kind:"public_tier_challenger_research_v1",researchOnly:true,modelApproved:false,generatedAt:date(29),tiers:{goblin:{development:{advancedWeights:w}}}};
 const merged=A.mergeReports({},tier,Date.parse(date(30)));assert.ok(A.apply(.5,g,{last5:.9},merged.advancedContext)>.5);
 assert.equal(A.apply(.5,offer,{last5:.9},merged.advancedContext),.5);
 const future=A.mergeReports({},tier,Date.parse(date(28)));assert.equal(A.apply(.5,g,{last5:.9},future.advancedContext),.5);
});
test("V5 actual blend applies exact fitted layers and retains availability abstention",()=>{
 const V5=require("../src/challenger-v5-evaluation.cjs");
 const rows=dataset(),w=A.fit(rows,"v4",Date.parse(date(40)));
 const c={offer,advanced:{last5:.9}};
 assert.ok(V5.combineV5(.5,c,{advancedContext:w},false)>.5);
 assert.equal(V5.combineV5(.5,c,{advancedContext:w},true),null);
 assert.equal(V5.combineV5(.5,{...c,offer:{...offer,tier:"goblin"}},{advancedContext:w},false),.5);
 const report=A.report(rows,"v4",w)[key(offer)];
 assert.equal(report.pairedFactors.last5.rows,720);assert.ok(report.pairedFactors.last5.rawDifference.brierDelta<0);assert.ok(report.pairedFactors.last5.leaveOneOutDifference.brierDelta>0);assert.equal(report.pairedFactors.last5.rawDifference.brierClusterCI95.length,2);
});

