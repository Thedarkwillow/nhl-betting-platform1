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
test("ESPN goalie probables and checks",()=>{
 const rows=C.parseGoalies({events:[{date:"2026-12-11T00:00:00Z",status:{type:{state:"pre"}},competitions:[{competitors:[{team:{abbreviation:"BOS"},probables:[{athlete:{fullName:"Jeremy Swayman"},status:{name:"Confirmed"}}]},{team:{abbreviation:"TOR"},probables:[{athlete:{fullName:"Joseph Woll"},status:{name:"Probable"}}]}]}]}]},"x");
 a.equal(rows.length,2);a.equal(rows[0].status,"confirmed");a.equal(rows[1].status,"expected");
 const snap={rows},base={sport:"NHL",startAt:"2026-12-11T00:00:00Z"};
 a.equal(C.goalieCheck({...base,market:"saves"},"Linus Ullmark",snap,["bos"],["tor"]).check,false);
 a.equal(C.goalieCheck({...base,market:"saves"},"Jeremy Swayman",snap,["bos"],["tor"]).check,true);
 a.equal(C.goalieCheck({...base,market:"sog"},"Skater",snap,["bos"],["tor"]).check,null);
 a.equal(C.goalieCheck({...base,market:"sog"},"Skater",snap,["tor"],["bos"]).check,true);
 a.equal(C.assess({sport:"NHL"},{injury:{status:"not_listed",known:true},priorAppearances:20,weak:false,goalie:{check:false,status:"x"}}).hold,true);
});
test("pregame re-forecast uses exact-line Underdog price, carries model otherwise, abstains when out",()=>{
 const P=require("../scripts/pregame-reforecast.cjs");
 const row={sport:"NHL",eventId:"e",playerId:"p",market:"sog",line:2.5,probability:{higher:0.5,lower:0.5}};
 const v={sport:"NHL",eventId:"e",playerId:"p",market:"sog",line:2.5,lineType:"discounted",sides:[{side:"higher",payoutMultiplier:0.8},{side:"lower",payoutMultiplier:1.2}]};
 a.ok(Math.abs(P.reforecast(row,[v],null).pregame-0.6)<1e-9);
 const b={...v,line:3.5,lineType:"balanced",sides:[{side:"higher",payoutMultiplier:1},{side:"lower",payoutMultiplier:1}]};
 const c=P.reforecast(row,[b],null);a.equal(c.action,"carry");a.equal(c.lineMoveSignal,"higher");a.equal(c.pregame,0.5);
 a.equal(P.reforecast(row,[v],"Out").action,"abstain");a.equal(P.reforecast(row,[v],"Questionable").action,"reforecast");
});
test("official NBA report wins; not-yet-submitted team is unknown, never healthy",()=>{
 const snaps={NBAOfficial:{observedAt:"t",rows:[{team:"HOU",name:"Jabari Smith Jr.",status:"Questionable"}],notSubmitted:["WAS"]},NBA:{observedAt:"t",rows:[{name:"Jabari Smith Jr.",team:"HOU",status:"Out"}]}};
 a.equal(C.statusFor(snaps,"NBA","Jabari Smith Jr.","HOU",["hou"]).status,"Questionable");
 a.equal(C.statusFor(snaps,"NBA","Some Wizard","WAS",["was"]).known,false);
 a.equal(C.statusFor(snaps,"NBA","Healthy Rocket","HOU",["hou"]).status,"not_listed");
});
