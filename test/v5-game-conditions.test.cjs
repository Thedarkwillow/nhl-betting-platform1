"use strict";
const test=require("node:test"),a=require("node:assert/strict"),G=require("../src/v5-game-conditions.cjs"),V=require("../src/v5-multisport-context.cjs"),{build}=require("../src/v5-player-positions.cjs");
const H=3600000,D=24*H,T0=Date.UTC(2026,9,20),iso=t=>new Date(t).toISOString();
// Boston plays every other day; every fifth game follows one night later. Twelve players a side, 20% better the second night.
function league(){
 const rows=[],starts=[];let t=T0;for(let i=0;i<60;i++){starts.push(t);t+=(i%5===4?1:2)*D;}
 for(const [i,s] of starts.entries()){const b2b=i>0&&s-starts[i-1]===D,home=i%2===0;
  for(const [team,opp,h] of [["BOS","NYK",home],["NYK","BOS",!home]])for(let p=0;p<12;p++)
   rows.push({sport:"NBA",market:"points",playerId:team+p,eventId:"g"+i,startAt:iso(s),availableAt:iso(s+5*H),value:b2b?24:20,officialFinal:true,team,opponent:opp,venueV2:h?"home":"away",workload:{unit:"minutes",value:30}});}
 return {rows,starts,next:t};
}
const offer=(start,o={})=>({sport:"NBA",market:"points",playerId:"BOS1",eventId:"next",team:"BOS",opponent:"NYK",line:20.5,startAt:iso(start),asOf:iso(start-6*H),...o});
test("a back-to-back effect is measured over all players and only from finals known by the offer",()=>{
 const {rows,starts}=league(),idx=V.historyIndex(rows),c=G.build(idx),last=starts.at(-1),x=c.forOffer(offer(last+D),[]);
 a.equal(x.buckets.restSchedule,"back_to_back_vs_tired");a.ok(x.ratios.restSchedule>1.05);
 a.equal(c.forOffer(offer(starts[3]+D),[]).ratios.restSchedule,undefined);
 a.equal(c.forOffer(offer(last+9*D),[]).buckets.restSchedule,undefined,"a long gap may be a game we have not archived");
 const event={sport:"NBA",eventId:"e",startAt:iso(last+2*D),observedAt:iso(last),teams:[{code:"BOS",homeAway:"home"},{code:"MIA",homeAway:"away"}]};
 a.match(G.build(idx,{events:[event]}).forOffer(offer(last+3*D),[]).buckets.restSchedule,/^back_to_back/);
});
test("rest, travel, spread and total buckets",()=>{
 const g=h=>({start:-h*H,home:"BOS"});
 a.equal(G.rest("NBA",[g(24)],0),"back_to_back");a.equal(G.rest("NBA",[g(48),g(72),g(120)],0),"third_plus_in_six");a.equal(G.rest("NBA",[g(72)],0),"normal");a.equal(G.rest("NBA",[],0),null);
 a.equal(G.rest("NFL",[g(4*24)],0),"short");a.equal(G.rest("NFL",[g(14*24)],0),"long");
 a.equal(G.travel("NBA",[g(48)],"BOS"),"stayed");a.equal(G.travel("NBA",[g(48)],"NYK"),"trip");a.equal(G.travel("NBA",[g(48)],"LAL"),"long_trip");a.equal(G.travel("NBA",[g(48)],null),null);
 const f={home:"BOS",homeSpread:-10,total:240};a.deepEqual(G.script("NBA",f,"BOS"),{spread:"big_favorite",total:"high"});a.deepEqual(G.script("NBA",f,"NYK"),{spread:"big_underdog",total:"high"});a.deepEqual(G.script("NBA",null,"BOS"),{});
 a.equal(G.weather({indoor:true}),"indoor");a.equal(G.weather({wind:20}),"windy");a.equal(G.weather({temperature:20}),null);
});
test("every team in the registry has a city",()=>{
 const {registry}=require("../src/team-identity-registry.cjs");for(const s of ["NBA","NHL","NFL"])for(const t of registry.sports[s].canonical)a.equal(G.CITY[s][t]?.length,2,s+" "+t);
});
test("teammates out come from the pregame report and a short last game is flagged without calling it an injury",()=>{
 const {rows,starts}=league(),idx=V.historyIndex(rows),c=G.build(idx),g=offer(starts.at(-1)+2*D);
 a.equal(c.forOffer(g,[],null).buckets.teammatesOut,undefined);a.equal(c.forOffer(g,[],[]).buckets.teammatesOut,"none");
 a.equal(c.forOffer(g,[],["BOS2"]).buckets.teammatesOut,"one_regular");a.equal(c.forOffer(g,[],["BOS2","BOS3"]).buckets.teammatesOut,"several_regulars");
 a.equal(G.shortLast("NBA",[30,31,30,32,30,9]),true);a.equal(G.shortLast("NBA",[30,31,30,32,30,28]),false);a.equal(G.shortLast("NBA",[8,8,8,8,8,1]),false);a.equal(G.shortLast("NFL",[30,30,30,30,30,1]),false);
});
test("packets count only from their own clock, for the offer and for past games",()=>{
 const {rows,starts}=league(),idx=V.historyIndex(rows),start=starts.at(-1)+2*D,home="BOS",fact=(s,k)=>({sport:"NBA",home,away:"NYK",start:s,knownAt:k,homeSpread:-10,total:240,officials:["A B"]});
 const c=k=>G.build(idx,{events:[{sport:"NBA",eventId:"next",startAt:iso(start),observedAt:iso(start-D),teams:[{code:"BOS",homeAway:"home"},{code:"NYK",homeAway:"away"}]}],facts:[...starts.map(s=>fact(s,k)),fact(start,k)]}).forOffer(offer(start),[]);
 const early=c(start-10*H),late=c(start-H);
 a.equal(early.buckets.gameSpread,"big_favorite");a.ok(Number.isFinite(early.ratios.gameSpread));a.equal(early.buckets.officials,"assigned");
 a.equal(late.buckets.gameSpread,undefined);a.equal(late.ratios.officials,undefined);
});
test("game facts must match both teams and the exact scheduled clock",()=>{
 const {rows,starts}=league(),idx=V.historyIndex(rows),start=starts.at(-1)+2*D,g=offer(start,{venue:"home"});
 const f={sport:"NBA",home:"BOS",away:"NYK",start,knownAt:start-10*H,homeSpread:-10,total:240};
 for(const bad of [{...f,away:"MIA"},{...f,start:start-2*H},{...f,away:null}])a.equal(G.build(idx,{facts:[bad]}).forOffer(g,[]).buckets.gameSpread,undefined);
 a.equal(G.build(idx,{facts:[f]}).forOffer(g,[]).buckets.gameSpread,"big_favorite");
});
test("V5 receives the conditions and half of a line move as separate inputs",()=>{
 const {rows,starts}=league(),g=offer(starts.at(-1)+D),make=(o={})=>V.historyIndex(rows,{positions:build([],{gameEvidence:{events:[],facts:[]},...o})});
 const plain=V.inputs(g,{},V.historyIndex(rows),{}),x=V.inputs(g,{},make(),{availability:()=>({availabilityIds:{teammatesOut:["BOS2"]}})});
 a.equal(plain.gameRestSchedule,undefined);a.ok(x.gameRestSchedule>0);a.equal(plain.lineMovement,undefined);
 a.equal(V.conditionsOf(g,make(),{availability:()=>({availabilityIds:{teammatesOut:["BOS2"]}})}).buckets.teammatesOut,"one_regular");
 const up=V.inputs(g,{},make({lineMovement:()=>({open:18,moved:2.5})}),{}).lineMovement,down=V.inputs(g,{},make({lineMovement:()=>({open:23,moved:-2.5})}),{}).lineMovement;
 a.ok(up>down);a.equal(V.inputs(g,{},make({lineMovement:()=>({open:20.5,moved:0})}),{}).lineMovement,undefined);
});

