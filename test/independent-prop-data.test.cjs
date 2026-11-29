"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {report}=require("../src/independent-prop-data.cjs");
const when=(day,hh=12)=>"2026-11-"+String(day).padStart(2,"0")+"T"+String(hh).padStart(2,"0")+":00:00Z";
const evidence={receipt:"a".repeat(64),identityVerified:true,scopeVerified:true};
const offer=(over={})=>({...evidence,sourceClass:"operator_native",source:"PrizePicks source",platform:"PrizePicks",
  sport:"NFL",eventId:"e",playerId:"p",teamId:"t",opponentId:"u",startAt:when(29),observedAt:"2026-11-29T10:55:00Z",
  market:"receiving_yards",period:"first_quarter",rulesId:"nfl_yards_q1",offerId:"pp",variant:"standard",side:"higher",
  available:true,line:.5,...over});
const final=(offerFields=offer(),over={})=>({...offerFields,...evidence,sourceClass:"independent_result",source:"league results",
  observedAt:when(29,17),finishedAt:when(29,16),final:true,played:true,value:1,...over});
const ud=(x={})=>offer({platform:"Underdog",source:"Underdog source",offerId:"ud",line:2.5,...x});
const run=(x={})=>report({asOf:when(29,11),profileOfferIds:["pp"],...x});
test("cross-book gap requires exact period, rules, variant, segment and current original availability",()=>{
  const pp=offer();
  a.equal(run({offers:[pp,ud()]}).gaps[0].absoluteGap,2);
  for(const change of [{period:"full_game"},{rulesId:"different"},{variant:"alternate"},{teamId:"other"},
    {startAt:when(29,13)},{available:false},{observedAt:when(29,10)},{sourceClass:"operator_partner"},
    {sourceClass:"third_party_sample"},{identityVerified:false}]) a.equal(run({offers:[pp,ud(change)]}).gaps.length,0);
  a.equal(run({offers:[pp,ud(),ud({offerId:"ud2"})]}).diagnostics.ambiguousGapGroups,1);
});
test("grading preserves higher, lower, exact-line ties, and DNP separately without settlement claims",()=>{
  const p=offer({line:3});
  const x=(results)=>run({offers:[p],results,asOf:when(29,19)}).rows[0];
  a.equal(x([final(p,{value:3})]).statisticalResult,"equal");
  a.equal(x([final(p,{value:4})]).statisticalResult,"higher");
  a.equal(x([final(p,{value:2})]).statisticalResult,"lower");
  a.equal(x([final(p,{played:false,value:0})]).statisticalResult,"dnp");
  a.equal(x([final(p)]).settlementVerified,false);
  for(const bad of [{period:"full_game"},{source:p.source},{final:false},{observedAt:when(29,20)},{scopeVerified:false}])
    a.equal(x([final(p,bad)]).statisticalResult,"missing_exact_independent_final");
  a.equal(x([final(p),final(p,{value:2})]).statisticalResult,"missing_exact_independent_final");
});
test("all five titles retain separate exact scopes; esports require identical operator map identity",()=>{
  const sports=["NBA","NHL","NFL","CS2","DOTA2"];
  const offers=sports.map(sport=>offer({sport,offerId:sport,...(["CS2","DOTA2"].includes(sport)?{segment:{kind:"map",ordinalScope:"map_1",id:"series:e:map-1"}}:{})}));
  const results=offers.map(o=>final(o));
  const r=run({offers,results,asOf:when(29,19)});
  for(const sport of sports) a.equal(r.counts[sport].exactFinal,1);
  const cs=offers[3];
  a.equal(run({offers:[cs],results:[final(cs,{segment:{...cs.segment,id:"series:e:map-2"}})],asOf:when(29,19)}).counts.CS2.missingFinal,1);
});
test("movement reports first observed, not opening or closing, and quarantines conflicting snapshots",()=>{
  const p=offer(), earlier=offer({observedAt:when(29,9),line:1.5});
  const result=run({offers:[p,earlier,p]}).rows[0];
  a.equal(result.firstLine,1.5); a.equal(result.observed,2); a.equal(result.thresholdChanges,1);
  a.equal(run({offers:[p,offer({line:3})]}).diagnostics.offerConflicts,1);
});
const price=(o=offer(),x={})=>({...evidence,sourceClass:"sportsbook_quote",source:"licensed archive",book:"B",sport:o.sport,
  eventId:o.eventId,startAt:o.startAt,period:"full_game",market:"moneyline_two_way",quotedAt:when(29,10),
  observedAt:when(29,10),teams:[{teamId:o.teamId,odds:110},{teamId:o.opponentId,odds:-130}],...x});
const preferredBook={source:"licensed archive",book:"B"};
test("market odds require same teams and as-of paired timestamps, and are not prop EV",()=>{
  const p=offer(), old=price(p,{quotedAt:when(29,9),observedAt:when(29,9),teams:[{teamId:"u",odds:-110},{teamId:"t",odds:-110}]});
  const r=run({offers:[p],quotes:[old,price(),price(p,{period:"series"})],preferredBook}).rows[0].matchupOdds;
  a.equal(r.firstObservedOdds,-110);a.equal(r.latestOdds,110);a.equal(r.marketScope,"full_game");
  a.ok(r.teamImpliedNoVig>.45 && r.teamImpliedNoVig<.46);
  a.equal(r.trueMarketCloseVerified,false);
  for(const different of [{observedAt:when(29,11)},{market:"moneyline_three_way"},{identityVerified:false},
    {teams:[{teamId:"t",odds:110},{teamId:"v",odds:-130}]}])
    a.equal(run({offers:[p],quotes:[price(p,different)],preferredBook}).rows[0].matchupOdds,null);
  a.equal(run({offers:[p],quotes:[price(),price(p,{teams:[{teamId:"t",odds:120},{teamId:"u",odds:-140}]})],preferredBook}).rows[0].matchupOdds,null);
});
test("profiles compute only pre-offer history with explicit sample and role, hero, patch, map and odds provenance",()=>{
  const o=offer({sport:"DOTA2",market:"kills",period:"map_1",rulesId:"kills",line:9,
    segment:{kind:"map",ordinalScope:"map_1",id:"e:1"}});
  const prior=(id,playerId,day,over={})=>final({...o,eventId:id,playerId,startAt:when(day),segment:{...o.segment,id:id+":1"}},
    {finishedAt:when(day,14),observedAt:when(day,15),value:9,role:"carry",roleSource:"official draft",hero:"Kez",patch:"p1",won:true,...over});
  const one=prior("a","p",25), two=prior("b","p",26,{value:11,hero:"Lone Druid",won:false});
  const opp=prior("c","another",28,{value:3});
  const future=prior("d","p",28,{observedAt:when(29,13),value:45});
  const q=price(one,{period:"series",quotedAt:when(25,10),observedAt:when(25,10)});
  const f=run({offers:[o],results:[one,two,opp,future],quotes:[q],preferredBook,asOf:when(29,16)}).rows[0].profile;
  a.deepEqual(f.form[0].summary,{label:"recent",n:2,higher:1,equal:1,lower:0,mean:10});
  a.equal(f.headToHead.n,2);a.equal(f.byHeroPatch.length,2);a.equal(f.byOutcome.length,2);
  a.equal(f.opponentByRole[0].n,1);a.equal(f.byPregameOdds[0].n,1);
  const cs=offer({sport:"CS2",market:"kills",period:"map_1",rulesId:"kills",line:9,segment:o.segment});
  const map=prior("a","p",25,{sport:"CS2",map:"Mirage"});
  a.equal(run({offers:[cs],results:[map]}).rows[0].profile.byMap[0].label,"Mirage");
});
test("independently archived CS2 veto and Dota hero actions are descriptive, chronological and patch-scoped",()=>{
  const p=offer({sport:"DOTA2",market:"kills",period:"map_1",rulesId:"kills",segment:{kind:"map",ordinalScope:"map_1",id:"e:1"}});
  const action=(extra={})=>({...evidence,sourceClass:"independent_draft",source:"independent draft log",
    sport:"DOTA2",teamId:"t",eventId:"old",startAt:when(27,10),observedAt:when(27,11),actionIndex:0,
    item:"Kez",patch:"patch-A",action:"pick",...extra});
  const drafts=[action(),action(),action({actionIndex:1,action:"ban",teamId:"u"}),
    action({eventId:"old2",patch:"patch-B"}),action({eventId:"e"}),
    action({eventId:"future",observedAt:when(29,14)}),
    action({eventId:"conflict"}),action({eventId:"conflict",item:"Tiny"})];
  const r=run({offers:[p],drafts,asOf:when(29,16)});
  a.equal(r.diagnostics.draftConflicts,1);
  const context=r.rows[0].profile.draftHistory;
  a.equal(context.team.length,2);
  a.deepEqual(context.team[0],{patch:"patch-A",sampledEvents:1,items:[{item:"Kez",pick:1,ban:0}]});
  a.equal(context.opponent[0].items[0].ban,1);
  a.equal(context.predictsFuturePicks,false);
  const cs=offer({sport:"CS2",market:"kills",period:"map_1",rulesId:"kills",segment:p.segment});
  a.equal(run({offers:[cs],drafts:[action({sport:"CS2",item:"Nuke",patch:undefined})]}).rows[0].profile.draftHistory.team[0].items[0].item,"Nuke");
});
test("count-only CLI publishes no identifiers, quotes or source rows",()=>{
  const {mkdtempSync,writeFileSync,rmSync}=require("node:fs");
  const {tmpdir}=require("node:os"),{join,resolve}=require("node:path");
  const {spawnSync}=require("node:child_process");
  const dir=mkdtempSync(join(tmpdir(),"independent-prop-"));
  try {
    const p=offer({playerId:"restricted-player",eventId:"restricted-event"});
    const file=join(dir,"fixture.json");
    writeFileSync(file,JSON.stringify({asOf:when(29,11),offers:[p,ud({playerId:p.playerId,eventId:p.eventId})],profileOfferIds:[p.offerId]}));
    const r=spawnSync(process.execPath,[resolve(__dirname,"../scripts/audit-independent-prop-data.cjs"),file],{encoding:"utf8"});
    a.equal(r.status,0,r.stderr);
    const out=JSON.parse(r.stdout);
    a.equal(out.exactCrossBookComparisons,1);a.equal(out.researchProfilesBuilt,1);
    a.equal(out.rawRowsPublished,0);a.doesNotMatch(r.stdout,/restricted-|prizePicksLine|Underdog source|latestOdds/);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
