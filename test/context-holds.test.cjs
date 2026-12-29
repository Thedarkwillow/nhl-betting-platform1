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
test("pregame re-forecast keeps market-implied and model probabilities separate; abstains when out",()=>{
 const P=require("../scripts/pregame-reforecast.cjs");
 const row={sport:"NHL",eventId:"e",playerId:"p",market:"sog",line:2.5,probability:{higher:0.5,lower:0.5}};
 const v={sport:"NHL",eventId:"e",playerId:"p",market:"sog",line:2.5,lineType:"discounted",sides:[{side:"higher",payoutMultiplier:0.8},{side:"lower",payoutMultiplier:1.2}]};
 const r1=P.reforecast(row,[v],null);a.ok(Math.abs(r1.pregameProbability-0.6)<1e-9);a.equal(r1.pregameProbabilitySource,"underdog_multiplier_implied");a.equal(r1.independentModel,false);a.equal(r1.modelProbability,0.5);
 const b={...v,line:3.5,lineType:"balanced",sides:[{side:"higher",payoutMultiplier:1},{side:"lower",payoutMultiplier:1}]};
 const c=P.reforecast(row,[b],null);a.equal(c.action,"carry");a.equal(c.lineMoveSignal,"higher");a.equal(c.pregameProbabilitySource,"frozen_independent_model");a.equal(c.marketImpliedProbability,null);
 a.equal(P.reforecast(row,[v],"Out").action,"abstain");a.equal(P.reforecast(row,[v],"Questionable").action,"reforecast");
});
test("re-forecast only on meaningful change",()=>{
 const P=require("../scripts/pregame-reforecast.cjs");
 const x={availabilityStatus:"not_listed",goalieStatus:null,action:"carry",balancedLine:2.5,marketImpliedProbability:0.55,contextStatus:"fresh"};
 a.equal(P.changed(null,x),"first_pregame_record");a.equal(P.changed(x,{...x}),null);
 a.equal(P.changed(x,{...x,marketImpliedProbability:0.56}),null);a.equal(P.changed(x,{...x,marketImpliedProbability:0.58}),"market_price_changed");
 a.equal(P.changed(x,{...x,availabilityStatus:"Questionable"}),"availability_changed");a.equal(P.changed(x,{...x,contextStatus:"degraded"}),"freshness_changed");
});
test("freshness requires every source for the sport within 30 minutes",()=>{
 const t=Date.parse("2026-12-10T20:00:00Z"),ok={observedAt:"2026-12-10T19:50:00Z"},old={observedAt:"2026-12-10T19:00:00Z"};
 a.equal(C.freshness({NBAOfficial:ok,NBA:ok},"NBA",t).contextStatus,"fresh");
 a.deepEqual(C.freshness({NBAOfficial:old,NBA:ok},"NBA",t).staleOrMissing,["NBAOfficial"]);
 a.equal(C.freshness({NHL:ok},"NHL",t).contextStatus,"degraded");
});
test("graded comparison uses readback 15+ minutes before start and reports AUC and reliability",()=>{
 const rows=[],docs=[{readbackAt:"2026-12-10T22:00:00Z",rows:[]}];
 for(let i=0;i<20;i++){const r={platform:"PrizePicks",offerId:"o"+i,asOf:"2026-12-10T14:00:00Z",startAt:"2026-12-11T00:00:00Z",tier:"standard",outcome:i%2?"higher":"lower"};rows.push(r);
  docs[0].rows.push({platform:"PrizePicks",offerId:"o"+i,asOf:r.asOf,action:"reforecast",modelProbability:0.5,pregameProbability:i%2?0.7:0.3,marketImpliedProbability:i%2?0.7:0.3,contextStatus:"fresh"});}
 const e=R.evaluateReforecast(rows,docs);a.equal(e.allPregameRows.pregame.auc,1);a.equal(e.allPregameRows.morningFrozenModel.auc,0.5);
 a.ok(e.allPregameRows.pregame.brier<e.allPregameRows.morningFrozenModel.brier);
 const late=R.evaluateReforecast(rows,[{...docs[0],readbackAt:"2026-12-10T23:50:00Z"}]);a.equal(late.covered,0);
});
test("official NBA report wins; not-yet-submitted team is unknown, never healthy",()=>{
 const snaps={NBAOfficial:{observedAt:"t",rows:[{team:"HOU",name:"Jabari Smith Jr.",status:"Questionable"}],notSubmitted:["WAS"]},NBA:{observedAt:"t",rows:[{name:"Jabari Smith Jr.",team:"HOU",status:"Out"}]}};
 a.equal(C.statusFor(snaps,"NBA","Jabari Smith Jr.","HOU",["hou"]).status,"Questionable");
 a.equal(C.statusFor(snaps,"NBA","Some Wizard","WAS",["was"]).known,false);
 a.equal(C.statusFor(snaps,"NBA","Healthy Rocket","HOU",["hou"]).status,"not_listed");
});
test("NFL inactives never prove positive participation by omission; news needs the player as subject",()=>{
 const lions=["A One","B Two","C Three","D Four","E Five"].map(name=>({team:"DET",name}));
 const art={rows:6,teams:["CHI","DET"],countsByTeam:{CHI:1,DET:5},publishedAt:"2026-12-13T16:31:00Z",fetchedAt:"2026-12-13T16:35:00Z"};
 const snaps={NFLInactives:{observedAt:"2026-12-13T16:35:00Z",teams:["CHI","DET"],articles:[art],rows:[{team:"CHI",name:"Tyler Scott"},...lions]},NFL:{observedAt:"t",rows:[]},
  NewsNBA:{observedAt:"t",articles:[{published:"2026-12-10T20:00:00Z",headline:"Jalen Smith ruled out vs. Suns",description:"",athletes:["Jalen Smith"],teams:[]},
   {published:"2026-12-10T20:05:00Z",headline:"Star Guard ruled out; Bench Wing set to start",description:"",athletes:["Star Guard","Bench Wing"],teams:[]}]},NBA:{observedAt:"t",rows:[]}};
 const at={opponent:"DET",startAt:"2026-12-13T18:00:00Z"};
 a.equal(C.statusFor(snaps,"NFL","Tyler Scott","CHI",["chi"],at).status,"Inactive");
 const act=C.statusFor(snaps,"NFL","Other Bear","CHI",["chi"],at);a.equal(act.status,"not_listed_on_official_inactives");a.equal(act.known,false);
 a.equal(C.statusFor(snaps,"NFL","Other Bear","CHI",["chi"],{opponent:"GB",startAt:at.startAt}).status,"not_listed","different game: not presumed active");
 a.equal(C.statusFor(snaps,"NFL","Other Bear","CHI",["chi"],{opponent:"DET",startAt:"2026-12-14T01:25:00Z"}).status,"not_listed","published too early for this kickoff");
 a.equal(C.statusFor(snaps,"NFL","Some Lion","DET",["det"],{opponent:"CHI",startAt:at.startAt}).status,"not_listed_on_official_inactives");
 snaps.NFLInactives.articles=[{...art,publishedAt:null}];a.equal(C.statusFor(snaps,"NFL","Other Bear","CHI",["chi"],at).status,"not_listed","no publication time: not complete");
 const n=C.statusFor(snaps,"NBA","Jalen Smith","CHI",["chi"],{since:"2026-12-10T14:00:00Z"});a.equal(n.status,"news_ruled_out");
 a.equal(C.statusFor(snaps,"NBA","Star Guard","CHI",["chi"],{since:"2026-12-10T14:00:00Z"}).status,"news_ruled_out");
 a.equal(C.statusFor(snaps,"NBA","Bench Wing","CHI",["chi"],{since:"2026-12-10T14:00:00Z"}).news.status,"news_cleared","the injury phrase is about the other player; his own sentence says he starts");
});
test("teammate-shift evaluation follows the split direction",()=>{
 const rows=[],docs=[{decidedAt:"2026-12-10T19:00:00Z",readbackAt:"2026-12-10T19:00:05Z",decisions:[]}];
 for(let i=0;i<4;i++){const r={platform:"PrizePicks",offerId:"o"+i,asOf:"2026-12-10T14:00:00Z",startAt:"2026-12-11T00:00:00Z",tier:"standard",outcome:i<3?"higher":"lower",probability:{higher:0.5,lower:0.5}};rows.push(r);
  docs[0].decisions.push({platform:"PrizePicks",offerId:"o"+i,asOf:r.asOf,hold:false,reasons:[],teammateImpact:{shift:"higher",withoutTeammateHigherRate:0.7}});}
 const e=R.evaluate(rows,docs);a.equal(e.lastBeforeStart.teammateShift.n,4);a.equal(e.lastBeforeStart.teammateShift.hitRate,0.75);
});
test("owner-approved NFL Sunday 09:15 PT window exception only",()=>{
 const sun=(hm)=>Date.parse("2026-12-13T"+hm+":00-08:00"),sat=(hm)=>Date.parse("2026-12-12T"+hm+":00-08:00");
 a.equal(C.protectedWindow(sun("09:15")),true);
 a.equal(C.windowException(sun("09:15"),"nfl_sunday_0915"),true);
 a.equal(C.windowException(sun("09:13"),"nfl_sunday_0915"),true);
 a.equal(C.windowException(sun("09:12"),"nfl_sunday_0915"),false);
 a.equal(C.windowException(sun("09:30"),"nfl_sunday_0915"),false);
 a.equal(C.windowException(sun("09:40"),"nfl_sunday_0915","followup"),true);
 a.equal(C.windowException(sun("09:50"),"nfl_sunday_0915","followup"),false);
 a.equal(C.windowException(sat("09:15"),"nfl_sunday_0915"),false);
 a.equal(C.windowException(sun("06:15"),"nfl_sunday_0915"),false);
 for(const n of [undefined,null,"","other","toString","__proto__"])a.equal(C.windowException(sun("09:15"),n),false);
 a.equal(C.windowException(sun("09:15"),"nfl_sunday_0915","bogus"),false);
 // Summer (PDT) Sunday still maps to Pacific wall time.
 a.equal(C.windowException(Date.parse("2026-09-13T09:15:00-07:00"),"nfl_sunday_0915"),true);
});
test("pregame re-forecast honours the Sunday exception only when set",async()=>{
 const {run}=require("../scripts/pregame-reforecast.cjs"),prev=process.env.CONTEXT_WINDOW_EXCEPTION,t=Date.parse("2026-12-13T09:20:00-08:00");
 const empty={read:async()=>null,list:async()=>[]};
 try{
  delete process.env.CONTEXT_WINDOW_EXCEPTION;
  a.equal((await run(empty,{now:()=>t})).status,"protected_window_skip");
  process.env.CONTEXT_WINDOW_EXCEPTION="nfl_sunday_0915";
  a.equal((await run(empty,{now:()=>Date.parse("2026-12-13T09:55:00-08:00")})).status,"protected_window_skip");
  const r=await run(empty,{now:()=>t}).catch(e=>({status:"threw:"+e.message}));
  a.notEqual(r.status,"protected_window_skip");
 }finally{if(prev===undefined)delete process.env.CONTEXT_WINDOW_EXCEPTION;else process.env.CONTEXT_WINDOW_EXCEPTION=prev;}
});
test("an inactive listed for another game of the same team is not evidence for this game",()=>{
 const wk=(opp,name,day)=>({art:{rows:2,teams:["CHI",opp],countsByTeam:{CHI:1,[opp]:1},publishedAt:day+"T16:31:00Z",fetchedAt:"2026-12-20T16:35:00Z"},rows:[{team:"CHI",name},{team:opp,name:"Other "+opp}]});
 const old=wk("GB","Old Bear","2026-12-13"),cur=wk("DET","New Bear","2026-12-20"),at={opponent:"DET",startAt:"2026-12-20T18:00:00Z"};
 const snaps=(xs,o={})=>({NFL:{observedAt:"t",rows:[]},NFLInactives:{observedAt:"2026-12-20T16:35:00Z",articles:xs.map(x=>x.art),rows:xs.flatMap(x=>x.rows),...o}});
 const st=(s,name)=>C.statusFor(s,"NFL",name,"CHI",["chi"],at).status;
 for(const xs of [[old,cur],[cur,old]]){a.equal(st(snaps(xs),"New Bear"),"Inactive");a.equal(st(snaps(xs),"Old Bear"),"not_listed_on_official_inactives");}
 a.equal(st(snaps([old]),"Old Bear"),"not_listed","only another game's article: no evidence");
 a.equal(st(snaps([cur,cur]),"New Bear"),"Inactive","the same list through two links");
 a.equal(st(snaps([cur,wk("DET","Third Bear","2026-12-20")]),"New Bear"),"not_listed","two lists disagree");
 a.equal(st(snaps([cur],{rows:cur.rows.slice(1)}),"New Bear"),"not_listed","row total does not match");
 a.equal(st(snaps([{...cur,art:{...cur.art,countsByTeam:{CHI:2,DET:0}}}]),"New Bear"),"not_listed","team counts do not match");
});
test("weak markets are the same from the reduced grade rows",()=>{
 const now=Date.parse("2026-12-28T15:45:00Z"),mk=(n,o={})=>Array.from({length:n},(_,i)=>({sport:"NBA",market:"points",tier:"standard",outcome:i%4?"lower":"higher",officialFinalAt:"2026-12-27T10:00:00Z",probability:{higher:.9,lower:.1,tie:0},context:{big:[1,2]},...o}));
 const rows=[...mk(90),...mk(59,{sport:"NHL"}),...mk(100,{tier:"goblin"}),...mk(80,{market:"rebounds",officialFinalAt:new Date(now).toISOString()}),...mk(70,{market:"assists",outcome:"push"}),...mk(70,{market:"steals",probability:null}),...mk(70,{market:"blocks",probability:{higher:0,lower:0}}),...mk(70,{market:"threes",officialFinalAt:null})];
 const small=C.marketGradeRows(rows);a.deepEqual(C.weakMarkets(small,now),C.weakMarkets(rows,now));a.deepEqual([...C.weakMarkets(small,now).weak],["NBA|points"]);a.ok(small.every(r=>!("context" in r)));
});
