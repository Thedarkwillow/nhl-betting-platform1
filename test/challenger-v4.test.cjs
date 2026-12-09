"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {buildNbaContext}=require("../src/nba-context-v4.cjs");
const v4=require("../src/full-context-v4.cjs"),ev=require("../src/challenger-v4-evaluation.cjs");
// Synthetic reconciled games: team A shoots at the rim, team B allows a high rim percentage.
const T={A:"BOS",B:"NYK",C:"MIA",D:"LAL",E:"DEN"};
function game(i,h,w,{rimMadeVsB=8}={}){const home=T[h],away=T[w],B=T.B;
 const z=(rim,rimMade)=>[[rim,rimMade],[10,4],[10,4],[5,2],[20,7]];
 const day=new Date(Date.UTC(2026,9,1+i,0,0,0)).toISOString();
 const teams={home:{team:home,zones:z(30,away===B?rimMadeVsB+12:18)},away:{team:away,zones:z(30,home===B?rimMadeVsB+12:18)}};
 return {kind:"nba_espn_reconciled_game_v1",gameId:"g"+i+h,startAt:day,observedAt:day,teams,derived:{pace:100},
  players:[{playerId:h==="A"?"p1":"q"+h,team:home,starter:true,minutes:34,zones:[[8,5],[2,1],[2,1],[1,0],[3,1]],derived:{usage:25}}]};
}
test("context uses only earlier games and responds to opponent zone defense",()=>{
 const docs=[];const teams=["A","C","D","E"];for(let i=0;i<60;i++){const opp=i%2?"B":teams[1+(i%3)];docs.push(game(i,"A",opp));docs.push(game(i,"B",teams[1+(i%3)]));}
 const ctx=buildNbaContext(docs),t=Date.parse("2026-11-29T12:00:00Z");
 const vsB=ctx.features("p1","NYK",t),vsC=ctx.features("p1","MIA",t);
 a.ok(vsB&&vsC);a.ok(vsB.zoneEff>vsC.zoneEff,"rim-heavy shooter benefits against the softer rim defense");
 // Nothing before enough history; and a clock before every game sees nothing.
 a.equal(ctx.features("p1","NYK",Date.parse("2026-10-01T00:00:00Z")),null);
 // Live forecasts ignore documents observed after the forecast clock.
 const late=docs.map(d=>({...d,observedAt:"2026-12-31T00:00:00Z"}));a.equal(buildNbaContext(late).features("p1","NYK",t,t),null);
});
test("v4 keeps v3 exclusions, adds context groups, and pins all frozen revisions",()=>{
 a.ok(v4.MODEL_NAMES.includes("zoneEff")&&v4.MODEL_NAMES.includes("rZone")&&v4.MODEL_NAMES.includes("wStarter"));
 a.ok(!v4.MODEL_NAMES.includes("h2h3")&&!v4.MODEL_NAMES.includes("partRate"));
 const ok={kind:ev.KIND,modelApproved:false,promotionEligible:false,paidRequests:0,frozenRevisions:{v1:"bfc753a139e7ba6e",v2:"137b7706d58d6b6d",v3:"15388355475c7ef7"}};
 a.ok(ev.validatePublic(ok));a.throws(()=>ev.validatePublic({...ok,frozenRevisions:{...ok.frozenRevisions,v3:"x"}}));
 a.equal(JSON.parse(require("node:fs").readFileSync("config/challenger-v4-reserve.json","utf8")).frozenRevision,null);
});
