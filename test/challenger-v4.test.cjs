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
 a.equal(JSON.parse(require("node:fs").readFileSync("config/challenger-v4-reserve.json","utf8")).frozenRevision,"62d35e5e7dc4b7cc");
});
test("NHL context: opponent save percentage and power-play exposure from earlier games only",()=>{
 const {buildNhlContext}=require("../src/nhl-context-v4.cjs");const f=[];
 for(let i=0;i<30;i++){const day=new Date(Date.UTC(2026,9,1+i,0)).toISOString();
  for(const [tm,op,g] of [["BOS","TOR",i%2?1:4],["TOR","BOS",2],["MTL","OTT",2],["OTT","MTL",2]]){
   const base={sport:"NHL",officialFinal:true,eventId:"e"+i+(tm<op?tm:op),startAt:day,availableAt:day,team:tm,opponent:op,playerId:tm+"1",workload:{unit:"ice_minutes",value:20}};
   f.push({...base,market:"goals",value:g},{...base,market:"sog",value:30,special:{ev:16,pp:tm==="BOS"?4:2,pk:0,availableAt:day}});}}
 const c=buildNhlContext(f),t=Date.parse("2026-11-15T00:00:00Z"),x=c.features("BOS1","TOR",t);
 a.ok(x.goalie>1,"TOR concedes more than the league");a.ok(x.ppShare>0.15);
 a.equal(c.features("BOS1","TOR",Date.parse("2026-10-02T00:00:00Z")).goalie,null);
});
test("NFL snap trend uses earlier games only and waits 36 hours for live forecasts",()=>{
 const {buildNflContext}=require("../src/nfl-context-v4.cjs");
 const snaps=Array.from({length:10},(_,i)=>({game_id:"g"+i,pfr_player_id:"P",offense_pct:String(i<7?0.4:0.8)}));
 const c=buildNflContext(snaps,[{pfr_id:"P",gsis_id:"00-1"}]),start=id=>Date.UTC(2026,8,1)+Number(id.slice(1))*7*86400000;
 const t=start("g9")+7*86400000,x=c.features("00-1",t,null,start);a.ok(x.snapTrend>1.3);
 const live=c.features("00-1",t,start("g9")+3600000,start);a.ok(live.snapTrend<x.snapTrend,"latest game not yet published");
});
test("challenger v4 source matches its frozen revision",()=>{
 const reg=JSON.parse(require("node:fs").readFileSync("config/challenger-v4-reserve.json","utf8"));
 a.equal(reg.opensFrom,"2026-12-10");
 a.equal(reg.frozenRevision,require("../scripts/evaluate-challenger-v4.cjs").revision(),"v4 source changed: open a new v4 reserve on a later unseen slate");
});
