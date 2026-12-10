"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const C=require("../scripts/context-holds.cjs"),R=require("../scripts/report-context-holds.cjs");
test("ESPN injury parsing, exact unique name, team agreement",()=>{
 const rows=C.parseInjuries({injuries:[{injuries:[{athlete:{displayName:"Jalen Smith",team:{abbreviation:"CHI"}},status:"Questionable",date:"2026-12-09T20:00:00Z"},
  {athlete:{displayName:"Late Entry",team:{abbreviation:"CHI"}},status:"Out",date:"2026-12-11T00:00:00Z"}]}]},"2026-12-10T13:35:00Z");
 a.equal(rows.length,1);const snap={rows,observedAt:"x"};
 a.equal(C.statusOf(snap,"Jalen  Smith","CHI",["chi"]).status,"Questionable");
 a.equal(C.statusOf(snap,"Jalen Smith","CHI",["phx"]).status,"team_mismatch");
 a.equal(C.statusOf(snap,"Other Guy","CHI",["chi"]).status,"not_listed");
 a.equal(C.statusOf(null,"x","y",[]).known,false);
});
test("hold rule",()=>{
 a.equal(C.assess({},{injury:{status:"Questionable",known:true},priorAppearances:20,weak:false}).hold,true);
 a.equal(C.assess({},{injury:{status:"not_listed",known:true},priorAppearances:20,weak:false}).hold,false);
 a.equal(C.assess({},{injury:{status:"Probable",known:true},priorAppearances:20,weak:false}).hold,false);
 a.equal(C.assess({},{injury:{status:"no_report",known:false},priorAppearances:20,weak:false}).hold,false);
 a.equal(C.assess({},{injury:{status:"not_listed",known:true},priorAppearances:8,weak:false}).hold,true);
 a.equal(C.assess({},{injury:{status:"not_listed",known:true},priorAppearances:20,weak:true}).hold,true);
});
test("weak markets need 60 earlier graded rows",()=>{
 const g=Array.from({length:70},(_,i)=>({tier:"standard",sport:"NHL",market:"sog",outcome:i%3?"lower":"higher",officialFinalAt:"2026-12-08T08:00:00Z",probability:{higher:0.7,lower:0.3}}));
 a.ok(C.weakMarkets(g,Date.parse("2026-12-09T00:00:00Z")).weak.has("NHL|sog"));
 a.equal(C.weakMarkets(g,Date.parse("2026-12-07T00:00:00Z")).weak.size,0);
});
test("evaluation uses only decisions made 30+ minutes before start",()=>{
 const r={platform:"PrizePicks",offerId:"o",asOf:"2026-12-10T14:00:00Z",startAt:"2026-12-11T00:00:00Z",tier:"standard",outcome:"higher",probability:{higher:0.6,lower:0.4}};
 const docs=[{decidedAt:"2026-12-10T19:00:00Z",decisions:[{platform:"PrizePicks",offerId:"o",asOf:r.asOf,hold:false,reasons:[]}]},
  {decidedAt:"2026-12-10T23:50:00Z",decisions:[{platform:"PrizePicks",offerId:"o",asOf:r.asOf,hold:true,reasons:["availability_risk"]}]}];
 const e=R.evaluate([r],docs);a.equal(e.firstAfterFreeze.kept.n,1);a.equal(e.lastBeforeStart.kept.n,1);a.equal(e.lastBeforeStart.held.n,0);
});
