"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),V=require("../scripts/v5-role-workload-pregame.cjs");
const now="2026-12-20T22:00:00Z",start="2026-12-21T00:00:00Z",row={platform:"PrizePicks",offerId:"fixture",asOf:"2026-12-20T14:00:00Z",sport:"NBA",market:"points",tier:"standard",line:10.5,startAt:start,pHigher:{v5_pregame:.6}};
const doc={kind:"restricted_v5_pregame_rescore_v1",clock:"2026-12-20T21:30:00Z",completedAt:"2026-12-20T21:35:00Z",readbackAt:"2026-12-20T21:36:00Z",revisions:{v5_pregame:"a".repeat(16)},rows:[row]};
test("select only genuine prior immutable V5 parent probabilities in horizon",()=>{
 a.equal(V.latestParents([doc],now).length,1);
 for(const d of [{...doc,readbackAt:"2026-12-20T22:05:00Z"},{...doc,kind:"wrong"},{...doc,revisions:{}},{...doc,rows:[{...row,pHigher:{v5:.6}}]}])a.equal(V.latestParents([d],now).length,0);
 a.equal(V.latestParents([doc,{...doc,rows:[{...row,pHigher:{v5_pregame:.4}}]}],now).length,0);
});
test("exact freeze identity rejects conflicting player or event",()=>{
 const good={...row,playerId:"one",eventId:"event",team:"A",opponent:"B"};
 a.equal([...V.uniqueOffers([good,{...good}]).values()][0].playerId,"one");
 a.equal([...V.uniqueOffers([good,{...good,playerId:"two"}]).values()][0],null);
});
test("conditional higher probability changes ONLY when source-verified contrast actually changes the neutral estimate",()=>{
 const mass=p=>({higher:p,lower:1-p,tie:0}),ctx={status:"scored",neutralWorkloadDistribution:mass(.4),components:[{kind:"injury",probability:mass(.6)}]};
 const result=V.adjustment(.55,ctx,null);a.ok(Math.abs(result.result-.65)<1e-12);
 a.equal(V.adjustment(.55,null,null).status,"no_supported_context");
 a.equal(V.adjustment(.55,{...ctx,components:[{kind:"injury",probability:mass(.4)}]},null).result,.55);
 a.equal(V.adjustment(.55,{status:"withheld_player_availability"},null).status,"availability_hold");
});
test("listed rank alone is not a multiplier, and explicit adverse status holds",()=>{
 const mass=p=>({higher:p,lower:1-p,tie:0}),d={depth:{status:"verified_listed_role",rank:2},candidate:{status:"depth_and_workload_research_only",baseline:mass(.5),context:mass(.4)},availability:{status:null,availabilityRisk:true}};
 a.equal(V.adjustment(.6,null,d).status,"scored");a.ok(Math.abs(V.adjustment(.6,null,d).result-.55)<1e-12);
 a.equal(V.adjustment(.6,null,{...d,availability:{status:"out"}}).status,"availability_hold");
 a.equal(V.adjustment(.6,null,{depth:{status:"verified_listed_role",rank:2}}).status,"no_supported_context");
});

test("role parent offer observation must precede the parent forecast and conflicting tied revisions never select one arbitrarily",()=>{
 for(const asOf of ["2026-12-20T21:31:00Z",undefined,"not-a-clock"]){a.equal(V.latestParents([{...doc,rows:[{...row,asOf}]}],now).length,0);}
 a.equal(V.latestParents([{...doc,rows:[{...row,asOf:doc.clock}]}],now).length,1);
 a.equal(V.latestParents([doc,{...doc,revisions:{v5_pregame:"b".repeat(16)}}],now).length,0);
 a.equal(V.latestParents([doc,{...doc,clock:"2026-12-20T21:31:00Z"}],now).length,0);
 a.equal(V.latestParents([{...doc,key:"source-a"},{...doc,key:"source-b"}],now).length,0);
 a.equal(V.latestParents([doc,{...doc},doc],now).length,1);
 a.equal(V.latestParents([doc,{...doc,revisions:{v5_pregame:"b".repeat(16)}},doc],now).length,0);
 const newer={...doc,readbackAt:"2026-12-20T21:37:00Z",revisions:{v5_pregame:"b".repeat(16)}};
 a.equal(V.latestParents([doc,newer],now)[0].doc.revisions.v5_pregame,"b".repeat(16));
});

test("each exact depth row verifies its own source readback clock even with a shared immutable source",async()=>{
 const {createHash}=require("node:crypto"),sha=b=>createHash("sha256").update(b).digest("hex"),bytes=o=>Buffer.from(JSON.stringify(o)+"\n"),date="2026-12-20",prefix="morning/nfl-depth-chart-research-v1/"+date;
 const make=(reverse=false,corrupt=false)=>{
  const map=new Map(),source=bytes({kind:"team_published_unconfirmed_depth_chart",team:"KC",sha256:"a".repeat(64),readAt:"2026-12-20T21:30:00Z"}),digest=sha(source),key=prefix+"/sources/KC/"+digest+".json";
  map.set(key,corrupt?Buffer.from("tampered"):source);
  const good={...row,sport:"NFL",team:"KC",market:"passing_yards",offerId:"good",source:{key,digest,readbackAt:"2026-12-20T21:31:00Z"}};
  const bad={...good,offerId:"bad",source:{key,digest,readbackAt:"2026-12-20T21:29:00Z"}};
  const missing={...good,offerId:"missing",source:{key,digest}};
  const d=bytes({kind:"restricted_nfl_depth_chart_research_v1",date,startedAt:"2026-12-20T21:20:00Z",completedAt:"2026-12-20T21:35:00Z",rows:reverse?[bad,good,missing]:[good,bad,missing]});
  const pd=sha(d),pk=prefix+"/predictions/"+pd+".json",rk=prefix+"/receipts/"+pd+".json",rb=bytes({kind:"restricted_nfl_depth_chart_research_receipt_v1",digest:pd,key:pk,readbackAt:"2026-12-20T21:36:00Z"});
  map.set(pk,d);map.set(rk,rb);map.set(prefix+"/index/0.json",bytes({digest:pd,receiptDigest:sha(rb),receiptKey:rk}));
  let reads=0;
  return {archive:{read:async k=>{if(k===key)reads++;return map.get(k)??null;}},reads:()=>reads};
 };
 for(const reverse of [false,true]){
  const f=make(reverse),r=await V.readDepth(f.archive,date,now);
  a.deepEqual([...r.values()].map(x=>x.row?.offerId),["good"]);
  a.equal(f.reads(),1);
 }
 const f=make(false,true);a.equal((await V.readDepth(f.archive,date,now)).size,0);
});

test("empty parent selection exposes exclusive document and row reasons, plus sport-specific counts",()=>{
 const diag={},badDoc={...doc,clock:"not-a-clock"},lateDoc={...doc,readbackAt:"2026-12-20T22:05:00Z"};
 const rows=[row,{...row,offerId:"past",startAt:"2026-12-20T22:14:00Z"},{...row,offerId:"future",startAt:"2026-12-21T01:01:00Z"},{...row,offerId:"badclock",startAt:"invalid"},{...row,offerId:"asof",asOf:"2026-12-20T21:31:00Z"},{...row,offerId:"prob",pHigher:{}},{...row,offerId:"sport",sport:"MLB"},{...row,offerId:"unknown",sport:"__proto__"}];
 const result=V.latestParents([{...doc,kind:"other"}, {...doc,revisions:{}},badDoc,lateDoc,{...doc,rows}],now,diag);
 a.equal(result.length,1);
 a.equal(diag.documents,5);a.equal(diag.validDocuments,1);
 a.deepEqual(diag.documentRejected,{otherKind:1,revision:1,clock:1,afterCutoff:1});
 a.deepEqual(diag.rowRejected,{atOrInsideCutoff:1,beyondHorizon:1,startClock:1,offerClock:1,probability:1,sport:2});
 a.equal(diag.rows,8);a.equal(diag.selected,1);a.equal(diag.bySport.NBA.rows,6);a.equal(diag.bySport.NBA.selected,1);
 const empty={};a.deepEqual(V.latestParents([],now,empty),[]);a.equal(empty.documents,0);a.equal(empty.selected,0);
 const tied={};a.equal(V.latestParents([doc,{...doc,rows:[{...row,pHigher:{v5_pregame:.4}}]}],now,tied).length,0);a.equal(tied.conflictingKeys,1);
});
test("role parent exact source join quarantines explicit identity conflicts and reports legacy rows separately",()=>{
 const offer={...row,playerId:"one",eventId:"game",team:"A",opponent:"B"},diag={};
 const parents=[{row:{...row,playerId:"two"},doc},{row:{...row,eventId:"wrong"},doc},{row:{...row,team:"B"},doc},{row:{...row,offerId:"missing"},doc},{row:{...row,opponent:"C"},doc},{row,doc},{row:{...row,playerId:"one",eventId:"game",team:"A",opponent:"B"},doc}];
 const bound=V.bindParentOffers(parents,V.uniqueOffers([offer]),diag);
 a.equal(bound.length,2);a.equal(diag.bound,2);a.equal(diag.legacyIdentityNotRetained,1);a.deepEqual(diag.rejected,{identityConflict:4,offerMissing:1});
 const conflict={};a.equal(V.bindParentOffers([{row,doc}],V.uniqueOffers([offer,{...offer,eventId:"other"}]),conflict).length,0);a.equal(conflict.rejected.offerConflict,1);
});

const projectionAt="2026-12-23T20:00:00Z",startAt="2026-12-24T01:00:00Z",obs="2026-12-23T19:49:00Z",retainedAt="2026-12-23T19:50:00Z",h="a".repeat(64),h2="b".repeat(64),eventId="22600123",ids=["1","2","3","4","5"];
function projectedRoleFixture(){
 const event={sport:"NBA",eventId,startAt,observedAt:obs,identityProofs:[h,h2],teams:[{code:"AAA"},{code:"BBB"}],roster:ids.map(playerId=>({playerId,team:"AAA"}))};
 const projectedRows=ids.map(playerId=>({sport:"NBA",eventId,playerId,team:"AAA",startAt,providerStatus:"expected",providerRole:"starter",positivePregameRosterVerified:false,positiveParticipationVerified:false,reportedAt:obs,observedAt:obs,retainedAt,digest:h,identityDigests:[h,h2]}));
 const offer={sport:"NBA",platform:"PrizePicks",tier:"goblin",market:"points",period:"full_game",eventId,playerId:"1",team:"AAA",opponent:"BBB",startAt};
 const history=[],historyRoles=[];
 for(let i=0;i<12;i++){
  const gameAt=new Date(Date.parse(projectionAt)-(i+1)*86400000).toISOString(),availableAt=new Date(Date.parse(gameAt)+4*3600000).toISOString(),id=String(22600100-i);
  history.push({sport:"NBA",market:"points",eventId:id,playerId:"1",team:"AAA",opponent:"BBB",startAt:gameAt,availableAt,officialFinal:true,value:10,workload:{unit:"minutes",value:i%2===0?32:20}});
  historyRoles.push({eventId:id,team:"AAA",startAt:gameAt,retainedAt:availableAt,digest:h,starterIds:i%2===0?ids:["2","3","4","5","6"]});
 }
 return {board:{sport:"NBA",platform:"PrizePicks",observedAt:projectionAt},offers:[offer,{...offer,tier:"standard",market:"assists"},{...offer,playerId:"6"}],events:[event],history,historyRoles,projectedRows};
}

test("role workload audit uses only exact unexpired parent offers and retains separate expected-starter sample counts",()=>{
 const f=projectedRoleFixture(),parents=f.offers.map((offer,i)=>({row:{...offer,offerId:"fixture"+i,asOf:projectionAt,line:10.5},offer}));
 const claimsFor=()=>[];
 const packet=V.expectedStarterCoverage({board:f.board,parents,events:f.events,history:f.history,inputs:{nbaProjectedRows:f.projectedRows,nbaHistoryRoles:f.historyRoles},claimsFor,now:Date.parse(projectionAt)});
 a.equal(packet.totals.offers,3);a.equal(packet.totals.projectedMinutesOffers,2);a.equal(packet.currentLineupVerified,false);a.equal(packet.positiveParticipationVerified,false);a.equal(packet.approved,false);
 const held=V.expectedStarterCoverage({board:f.board,parents,events:f.events,history:f.history,inputs:{nbaProjectedRows:f.projectedRows,nbaHistoryRoles:f.historyRoles},claimsFor:()=>[{team:"AAA",playerId:"2",kind:"out"}],now:Date.parse(projectionAt)});
 a.equal(held.totals.adverseOrConflictingOffers,2);a.equal(held.totals.projectedMinutesOffers,0);
 const expired=V.expectedStarterCoverage({board:f.board,parents,events:f.events,history:f.history,inputs:{nbaProjectedRows:f.projectedRows,nbaHistoryRoles:f.historyRoles},claimsFor,now:Date.parse(f.offers[0].startAt)-15*60000});
 a.equal(expired.totals.offers,0);
});
test("role terminal diagnostics distinguish elapsed cutoff, insufficient evidence and real scored output without raw labels",()=>{
 const d={};
 for(const [status,result] of [["insufficient_workload_history","no_supported_context"],["no_supported_current_condition","no_supported_context"],["withheld_player_availability","availability_hold"],["scored","scored"],["private_name","no_supported_context"]])V.roleDisposition(d,{status},{status:result});
 V.roleDisposition(d,null,null);
 a.deepEqual(d,{insufficient_workload_history:1,no_supported_current_condition:1,availability_hold:1,scored:1,other_unsupported_context:1,elapsed_cutoff:1});
});



function listedRoleFixture(){
 const f=projectedRoleFixture(),startAt=new Date(Date.parse(projectionAt)+20*60000).toISOString();
 f.events[0].startAt=startAt;
 f.events[0].roster.push({playerId:"6",team:"AAA"});
 f.offers=f.offers.map(o=>({...o,startAt}));
 f.parents=f.offers.map((offer,i)=>({row:{...offer,offerId:"fixture"+i,asOf:projectionAt,line:10.5},offer}));
 f.listed=f.projectedRows.map(q=>({sport:"NBA",eventId:q.eventId,startAt,team:q.team,opponent:"BBB",playerId:q.playerId,kind:"espn_listed_starter",role:"starter",source:"ESPN",sourceDigest:h2,digest:h,observedAt:obs,retainedAt,researchOnly:true,officialParticipationVerified:false}));
 return f;
}
test("listed ESPN rows join exact parent workload history separately; no omission is a bench or active claim",()=>{
 const f=listedRoleFixture(),args={board:f.board,parents:f.parents,events:f.events,history:f.history,inputs:{nbaHistoryRoles:f.historyRoles},evidence:{status:"listed_source_readback",claims:f.listed,officialReceipts:1,officialAdverseReports:0},claimsFor:()=>[],now:Date.parse(projectionAt)};
 const r=V.listedStarterCoverage(args);
 a.equal(r.status,"espn_listed_starter_minutes_research");a.equal(r.verifiedListedTeams,1);a.equal(r.totals.listedStarterOffers,2);a.equal(r.totals.projectedMinutesOffers,2);a.equal(r.totals.projectionPlayerNotListedStarter,1);
 a.equal(r.currentLineupVerified,false);a.equal(r.positiveParticipationVerified,false);a.equal(r.approved,false);
 a.ok(!JSON.stringify(r).includes(h));a.ok(!("verifiedExpectedTeams" in r));
 for(const patch of [{sourceDigest:"bad"},{source:"PropLine"},{officialParticipationVerified:true},{opponent:"CCC"},{startAt:"2026-12-23T20:21:00Z"},{retainedAt:"2026-12-23T20:01:00Z"}]){
  const q=V.listedStarterCoverage({...args,evidence:{...args.evidence,claims:[{...f.listed[0],...patch},...f.listed.slice(1)]}});
  a.equal(q.verifiedListedTeams,0);a.equal(q.totals.projectedMinutesOffers,0);
 }
 const adverse=V.listedStarterCoverage({...args,claimsFor:()=>[{team:"AAA",playerId:"2",kind:"questionable"}]});
 a.equal(adverse.totals.projectedMinutesOffers,0);a.equal(adverse.totals.adverseOrConflictingOffers,2);
 const conflict=V.listedStarterCoverage({...args,claimsFor:()=>[{team:"AAA",playerId:"6",kind:"nba_published_starter"}]});
 a.equal(conflict.totals.projectedMinutesOffers,0);
 const expired=V.listedStarterCoverage({...args,now:Date.parse(f.offers[0].startAt)-15*60000});
 a.equal(expired.totals.offers,0);
});
test("listed archive reader receives adverse official reports including earlier conflicting receipts and provider rows; no added requests or inferred claims",async()=>{
 const f=listedRoleFixture(),provider={sport:"NBA",eventId,team:"AAA",playerId:"3",kind:"out",startAt:f.events[0].startAt,retainedAt};
 const statusLookup=(board,[receipt])=>o=>o.playerId==="2"?{status:receipt.status,receiptDigest:h,reportPublishedAt:obs,availableAt:retainedAt}:null;
 let calls=0,seen=[];
 const readListed=async(_archive,at,reports)=>{calls++;a.equal(at,projectionAt);seen=reports;return {claims:f.listed,holds:{conflicting_report:1,private_name:999}};};
 const args={board:f.board,parents:f.parents,events:f.events,providerClaims:[provider],statuses:[{status:"questionable"},{status:"available"}],statusLookup,readListed};
 const result=await V.readListedEvidence({},args);
 a.equal(calls,1);a.equal(seen.length,2);a.deepEqual(seen[0],provider);a.equal(seen[1].playerId,"2");a.equal(seen[1].kind,"questionable");a.equal(result.officialAdverseReports,1);a.deepEqual(result.holds,{conflicting_report:1});
 const held=await V.readListedEvidence({}, {...args,providerReadHeld:true});a.equal(held.claims.length,0);a.equal(calls,1);
 const distant=await V.readListedEvidence({}, {...args,parents:f.parents.map(p=>({...p,offer:{...p.offer,startAt:"2026-12-24T01:00:00Z"}}))});a.equal(distant.claims.length,0);a.equal(calls,1);
});
