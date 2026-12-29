"use strict";
const assert=require("node:assert/strict"),test=require("node:test");
const {createHash}=require("node:crypto"),C=require("../src/full-context-consensus-fit.cjs");
const bytes=x=>Buffer.from(JSON.stringify(x)),sha=b=>createHash("sha256").update(b).digest("hex"),h=x=>sha(Buffer.from(x)),rev="a".repeat(40);
const iso=t=>new Date(t).toISOString(),D=86400000,T=60000;
function fixture(i=0,n=1,modify=null){
 const start=Date.parse("2026-10-01T23:00:00Z")+i*D,obs=iso(start-90*T),scoreRevision=h("scorer closure"),m={higher:.35,lower:.55,tie:.1},b={higher:.4,lower:.5,tie:.1};
 const rows=Array.from({length:n},(_,j)=>{
  const row={offerId:"offer-"+i+"-"+j,playerId:"p"+j,eventId:"game-"+i+"-"+j%4,providerPlayerId:"pp"+j,providerEventId:"pg"+i+"-"+j%4,
   sport:"NHL",platform:"PrizePicks",market:"assists",period:"full_game",tier:"goblin",sides:["Lower"],side:"Lower",
   team:"BOS",opponent:"NYR",line:1,startAt:iso(start),archivedContextShadow:{revision:"independent_all_tier_context_archive_v1",
    knownThrough:obs,probability:b,history:{historyDigest:h("history")}},lineupConditionedShadow:{revision:C.KEY,
    status:"scored",knownThrough:obs,baselineAsOf:obs,researchOnly:true,approved:false,calibrated:false,probability:m,baseline:b}};
  row.fullContextSportsbook={kind:"exact_line_two_sided_sportsbook_consensus_v1",sport:row.sport,market:row.market,eventId:row.eventId,playerId:row.playerId,
    line:row.line,startAt:row.startAt,knownThrough:obs,quotes:["A","B"].map(book=>({book,observedAt:obs,digest:h("quote"+book),higherDecimal:1.25,lowerDecimal:5}))};
  return row;
 });
 const p={kind:"restricted_multisport_board_model_v1",sport:"NHL",platform:"PrizePicks",sourceDigest:h("source"+i),
  observedAt:obs,evaluatedAt:iso(start-85*T),revision:rev,retrospectiveOnly:true,prospectiveFreeze:false,calibrated:false,rows};
 let r={kind:"restricted_same_score_pregame_receipt_v1",source:"partner-api.prizepicks.com",sourceRights:"internal_modeling_verified",
  exactOriginalSourceVerified:true,sport:p.sport,platform:p.platform,sourceDigest:p.sourceDigest,
  observedAt:obs,evaluatedAt:p.evaluatedAt,sourceReadbackAt:iso(start-88*T),readbackAt:iso(start-84*T),
  modelRevision:rev,scoreRevision,scoreModelRevision:C.KEY};
 if(modify)modify(p,r);
 const pb=bytes(p);r.packetDigest=sha(pb);const rb=bytes(r),rd=sha(rb);
 const observed=C.observations(pb,rb,rd);
 const grades={kind:"restricted_same_score_independent_grades_v1",graderRevision:rev,gradedAt:iso(start+240*T),rows:observed.rows.map((x,j)=>({...x,
  officialFinal:true,actual:j%10===0?0:2,outcome:j%10===0?"lower":"higher",officialFinalAt:iso(start+180*T),
  finalReadbackAt:iso(start+181*T),finalDigest:h("final"+i+"-"+j)}))};
 let gb=bytes(grades),g={kind:"restricted_same_score_independent_grade_receipt_v1",source:"independent_official_final_archive",gradeDigest:sha(gb),
  gradedAt:grades.gradedAt,readbackAt:iso(start+241*T),graderRevision:rev};let gbr=bytes(g);
 return {p,r,pb,rb,rd,observed,grades,g,gb,gbr,fitAt:iso(start+90*D),final:C.finalRows(gb,gbr,sha(gbr),iso(start+90*D))};
}
test("exact same-score packet accepts only the verified original side and two unique exact books",()=>{
 const a=fixture();assert.equal(a.observed.rows.length,1);assert.equal(a.observed.rows[0].pHigher,.8);
 assert.equal(a.observed.rows[0].side,"Lower");assert.equal(C.mix(a.observed.rows[0],.5).tie,.1);
 assert.equal(fixture(0,1,p=>p.rows[0].sides=["Higher"]).observed.rows.length,0);
 assert.equal(fixture(0,1,p=>p.rows[0].sideTiers={Lower:"demon"}).observed.rows.length,0);
 assert.equal(fixture(0,1,p=>p.rows[0].fullContextSportsbook.quotes[1].book="A").observed.rejected.exact_quotes_missing,1);
 assert.equal(fixture(0,1,p=>p.rows[0].fullContextSportsbook.line=1.5).observed.rejected.exact_quotes_missing,1);
 assert.equal(fixture(0,1,p=>p.rows[0].lineupConditionedShadow.baseline.higher=.8).observed.rejected.same_score_missing,1);
});
test("no retrofit source clock or digest; late archive and rights hold",()=>{
 const a=fixture();assert.throws(()=>C.observations(a.pb,a.rb,h("tampered")),/digest/);
 assert.throws(()=>fixture(0,1,(_,r)=>r.sourceRights="unverified"),/contract/);
 assert.throws(()=>fixture(0,1,(_,r)=>r.readbackAt=r.observedAt),/contract/);
 assert.throws(()=>fixture(0,1,(_,r)=>r.readbackAt=iso(Date.parse(r.observedAt)+40*T)),/contract/);
 assert.equal(fixture(0,1,p=>p.rows[0].startAt=iso(Date.parse(p.evaluatedAt)+10*T)).observed.rejected.source_identity_tier_or_clock,1);
});
test("independently graded exact receipt, conflict, future and missing are distinguished",()=>{
 const a=fixture(),f=a.fitAt,x=a.observed.rows[0],g=a.final[0];
 assert.equal(C.pair([x],[g],f).pairs.length,1);
 assert.equal(C.pair([x],[],f).rejected.missing_grade,1);
 assert.equal(C.pair([x],[{...g,line:1.5}],f).rejected.grade_identity_conflict,1);
 assert.equal(C.pair([x],[g,{...g,actual:2,outcome:"higher"}],f).rejected.conflicted_identity_or_final,1);
 assert.equal(C.pair([x],[{...g,outcome:"void",actual:undefined}],f).rejected.void,1);
 assert.equal(C.pair([x],[{...g,gradeReadbackAt:iso(Date.parse(f)+T)}],f).rejected.grade_clock,1);
 assert.throws(()=>C.finalRows(a.gb,a.gbr,sha(a.gbr),a.r.observedAt),/contract/);
 assert.equal(C.pair([x,x],[g],f).pairs.length,1);
 assert.equal(C.pair([x,{...x,mass:{higher:.4,lower:.5,tie:.1}}],[g],f).pairs.length,0);
});
test("insufficient observed samples abstain; no proxy or weight forced",()=>{
 const a=fixture(),p=C.pair(a.observed.rows,a.final,a.fitAt).pairs;
 const [g]=C.fit(p,a.fitAt);assert.equal(g.status,"insufficient_chronological_sample");assert.equal(g.weight,0);
 assert.equal(g.approved,false);
});
test("synthetic chronological fit separates exact segment; holdout must improve and preserve tie mass",()=>{
 const inputs=Array.from({length:35},(_,i)=>fixture(i,40));
 const f=inputs.at(-1).fitAt,p=C.pair(inputs.flatMap(a=>a.observed.rows),inputs.flatMap(a=>a.final),f).pairs;
 const [g]=C.fit(p,f);assert.equal(g.status,"positive_heldout_research_fit");assert.ok(g.weight>0);
 assert.ok(g.validation.decisions>=300&&g.validation.distinctGames>=30&&g.validation.slates>=10);
 assert.ok(g.heldout.gameClusterCI95[1]<0);assert.equal(g.approved,false);assert.equal(g.calibrated,false);
 const reversed=p.map(x=>Date.parse(x.startAt)>=Date.parse("2026-10-23T23:00:00Z")?{...x,outcome:"lower",actual:0}:x);
 const [bad]=C.fit(reversed,f);assert.equal(bad.status,"no_positive_heldout_fit");assert.equal(bad.weight,0);
 const split=p.map(x=>x.playerId==="p0"?{...x,side:"Higher"}:x);
 assert.equal(C.fit(split,f).length,2);
 assert.equal(C.fit(split,f).find(x=>x.side==="Higher").weight,0);
 const unavailable=p.map(x=>({...x,gradeReadbackAt:iso(Date.parse(f)-T)}));
 assert.equal(C.fit(unavailable,f)[0].status,"insufficient_chronological_sample");
});
const A=require("../scripts/full-context-consensus-fit-archive.cjs");
function adapterFixture(){
 const a=fixture(),obs=Date.parse(a.p.observedAt),slot=Math.floor(obs/(15*T)),day=a.p.observedAt.slice(0,10),s=new Map();
 const p="morning/multisport-board-model-v1/"+day+"/PrizePicks/NHL/"+a.r.packetDigest+".json";
 s.set(p,a.pb);
 const archive={read:async k=>s.get(k)??null,putIfAbsent:async(k,b)=>s.has(k)?false:(s.set(k,b),true)};
 const input={platform:"PrizePicks",sport:"NHL",base:"morning/early-line-v1/watchlist-board-v1/"+slot,
  d:{kind:"restricted_early_line_pregame_partner_board_v1",source:a.r.source,scope:"pregame_single_player_subset",originalAppVerified:false},
  r:{observedAt:a.r.observedAt,readbackAt:a.r.sourceReadbackAt,sha256:a.r.sourceDigest,count:1}};
 const x={status:"manifest_verified",manifestDigest:h("manifest"),inputs:[input]};
 const fresh={status:"fresh_evaluated",manifestDigest:x.manifestDigest,report:{kind:"public_multisport_board_model_research_v1",
  revision:rev,modelApproved:false,calibrated:false,results:[{platform:"PrizePicks",sport:"NHL",source:a.r.source,status:"evaluated",
   sourceDigest:a.r.sourceDigest,observedAt:a.r.observedAt,packetDigest:a.r.packetDigest}]}};
 const deps={load:async()=>x,clock:()=>Date.parse(a.r.readbackAt),protectedWindow:()=>false,scoreRevision:a.r.scoreRevision};
 return {archive,s,x,fresh,deps,slot,a};
}
test("archive-only producer verifies current packet, actual timed readback, dedup and bounded discovery",async()=>{
 const a=adapterFixture();
 let v=await A.retain(a.archive,a.fresh,a.deps);assert.equal(v.verified,1);assert.equal(v.rows,1);assert.equal(v.paidRequests,0);
 v=await A.retain(a.archive,a.fresh,a.deps);assert.equal(v.existing,1);assert.equal(v.verified,0);
 const d=await A.discover(a.archive,[a.slot]);assert.equal(d.verified,1);assert.equal(d.missing,2);assert.equal(d.rows.length,1);
 const keys=[...a.s.keys()].filter(k=>k.includes("receipt-index"));
 assert.equal(keys.length,1);a.s.set(keys[0],bytes({bad:true}));
 assert.equal((await A.discover(a.archive,[a.slot])).rejected,1);
});
test("archive-only producer never backdates late, superseded, protected, or invalid-source packets",async()=>{
 let a=adapterFixture();
 assert.equal((await A.retain(a.archive,a.fresh,{...a.deps,protectedWindow:()=>true})).verified,0);
 assert.equal(a.s.size,1);
 a=adapterFixture();assert.equal((await A.retain(a.archive,a.fresh,{...a.deps,clock:()=>Date.parse(a.r?.observedAt??a.a.r.observedAt)+31*T})).verified,0);
 assert.equal(a.s.size,1);
 a=adapterFixture();let n=0;const v=await A.retain(a.archive,a.fresh,{...a.deps,load:async()=>++n===1?a.x:{...a.x,manifestDigest:h("newer")}});
 assert.equal(v.verified,0);assert.equal(a.s.size,1);
 a=adapterFixture();a.x.inputs[0].d.source="not-original";
 assert.equal((await A.retain(a.archive,a.fresh,a.deps)).verified,0);assert.equal(a.s.size,1);
});
const FF=require("../scripts/full-context-consensus-fit-finals.cjs");
test("independent NHL official full-game assists and power-play points stay distinct; no absent-as-zero",()=>{
 const start="2026-10-01T23:00:00.000Z",at="2026-10-02T03:00:00.000Z",known="2026-10-02T03:10:00.000Z",now="2026-10-03T00:00:00.000Z";
 const base={sport:"NHL",eventId:"2026020001",team:"BOS",opponent:"NYR",playerId:"p",startAt:start,period:"full_game",
   observedAt:"2026-10-01T21:00:00.000Z",readbackAt:"2026-10-01T21:05:00.000Z",line:.5};
 const goals={...base,market:"powerPlayPoints"},assists={...base,market:"assists"},ppAssist={...base,market:"powerPlayAssists"};
 const event={eventId:base.eventId,startAt:start,namespace:"nhl:official",status:"post",completed:true,teams:[{abbr:"BOS"},{abbr:"NYR"}]};
 const game={event,observedAt:at,sourceDigest:h("nhl box"),rows:[{playerId:"p",team:"BOS",appeared:true,stats:{assists:2,points:3}}]};
 const final={sport:"NHL",digest:h("official final doc"),commit:rev,committedAt:known,doc:{kind:"nhl_official_recent_final_stats_v1",observedAt:at,games:[game]}};
 let f=FF.facts([final],[goals,assists,ppAssist],now);assert.deepEqual(f.map(x=>[x.market,x.value]),[["assists",2]]);
 const pp={sport:"PPP",digest:h("reconcile"),commit:rev,committedAt:known,doc:{kind:"nhl_reconciled_power_play_v1",
  eventId:base.eventId,startAt:start,observedAt:at,boxDigest:game.sourceDigest,landingDigest:h("landing"),verifiedBoxDigest:h("box"),
  source:"https://api-web.nhle.com/v1/gamecenter/"+base.eventId+"/landing",values:{p:0},skaters:[{playerId:"p",team:"BOS",toi:"10:00",assists:2}]}};
 f=FF.facts([final,pp],[goals,assists,ppAssist],now);assert.deepEqual(f.map(x=>[x.market,x.value]),[["assists",2],["powerPlayPoints",0]]);
 const g=FF.gradeExact([goals,assists,ppAssist],f,now);assert.deepEqual(g.rows.map(x=>[x.market,x.actual,x.outcome]),[["powerPlayPoints",0,"lower"],["assists",2,"higher"]]);
 assert.equal(g.diagnostics.missing,1);
 assert.equal(FF.gradeExact([goals],f.map(x=>x.market==="powerPlayPoints"?{...x,opponent:"TBL"}:x),now).diagnostics.invalid,1);
 assert.equal(FF.gradeExact([goals],[...f,{...f[1],value:1}],now).diagnostics.conflict,1);
 assert.equal(FF.facts([final,{...pp,committedAt:"2026-10-04T00:00:00.000Z"}],[goals],now).length,0);
});
test("actual unchanged grader uses NFL measured opportunities and NBA official appearance; no guessed zero or identity",()=>{
 const start="2026-10-01T23:00:00.000Z",at="2026-10-02T03:00:00.000Z",known="2026-10-02T03:10:00.000Z",now="2026-10-03T00:00:00.000Z";
 const nf={sport:"NFL",eventId:"2026_04_WAS_NYG",playerId:"00-1234567",team:"WSH",opponent:"NYG",market:"receiving_yards",period:"full_game",
  startAt:start,observedAt:"2026-10-01T21:00:00.000Z",readbackAt:"2026-10-01T21:05:00.000Z",line:25.5};
 const nb={...nf,sport:"NBA",eventId:"0022600011",playerId:"p2",team:"BOS",opponent:"NYK",market:"points",line:10.5};
 const nfl={sport:"NFL",digest:h("nfl doc"),commit:rev,committedAt:known,doc:{kind:"nflverse_public_native_history_v1",
  attribution:{url:"https://github.com/nflverse/nflverse-data",licenseUrl:"https://creativecommons.org/licenses/by/4.0/"},
  observedAt:at,games:[{gameId:nf.eventId,startAt:start,home:"WAS",away:"NYG",completedScoreObserved:true}],
  playerRows:[{gameId:nf.eventId,playerId:nf.playerId,gameStartAt:start,team:"WAS",opponent:"NYG",stats:{targets:3,receptions:1,receiving_yards:12}}]}};
 const nba={sport:"NBA",digest:h("nba doc"),commit:rev,committedAt:known,doc:{kind:"nba_official_web_final_history_v1",source:"nba.com official game box score",
  sourceResponseSha256:h("nba box"),officialFinalClockVerified:true,gameId:nb.eventId,startAt:start,capturedAt:at,
  rows:[{gameId:nb.eventId,playerId:nb.playerId,team:"BOS",opponent:"NYK",appeared:true,identityVerified:true,officialGameFinalVerified:true,points:15}]}};
 const f=FF.facts([nfl,nba],[nf,nb],now),g=FF.gradeExact([nf,nb],f,now);
 assert.deepEqual(g.rows.map(x=>[x.sport,x.actual,x.outcome]),[["NFL",12,"lower"],["NBA",15,"higher"]]);
 nfl.doc.playerRows[0].stats={targets:0,receptions:0,receiving_yards:0};nba.doc.rows[0].appeared=false;
 assert.equal(FF.facts([nfl,nba],[nf,nb],now).length,0);
});
test("local memory archive fit receipt lookup rejects wrong exact side/revision/clock and newer zero weight",async()=>{
 const d=Array.from({length:35},(_,i)=>fixture(i,40)),at=Date.parse(d.at(-1).fitAt),pairs=C.pair(d.flatMap(x=>x.observed.rows),d.flatMap(x=>x.final),iso(at)).pairs;
 const a=adapterFixture(),clock=()=>at;
 const v=await A.publishFit(a.archive,pairs,{clock,protectedWindow:()=>false});
 assert.equal(v.positive,1);assert.equal(v.status,"same_score_fit_readback_verified");
 const x=pairs[0],f=await A.fittedFor(a.archive,x,x.scoreRevision,iso(at+T));
 assert.ok(f.weight>0);assert.equal(f.approved,false);assert.equal(f.calibrated,false);
 assert.equal(await A.fittedFor(a.archive,{...x,side:"Higher"},x.scoreRevision,iso(at+T)),null);
 assert.equal(await A.fittedFor(a.archive,x,h("other"),iso(at+T)),null);
 assert.equal(await A.fittedFor(a.archive,x,x.scoreRevision,iso(at-T)),null);
 assert.equal((await A.publishFit(a.archive,pairs,{clock:()=>at+T,protectedWindow:()=>false})).status,"unchanged_fit");
 assert.equal((await A.publishFit(a.archive,pairs.slice(0,30),{clock:()=>at+2*T,protectedWindow:()=>false})).status,"protected_or_unverified");
 const subset=C.pair(d[0].observed.rows,d[0].final,iso(at)).pairs;
 const z=await A.publishFit(a.archive,subset,{clock:()=>at+2*T,protectedWindow:()=>false});
 assert.equal(z.positive,0);assert.equal(await A.fittedFor(a.archive,x,x.scoreRevision,iso(at+3*T)),null);
 const noPositive=await A.fitLookup(a.archive,x.scoreRevision,iso(at+3*T));
 assert.equal(noPositive.status,"prior_fit_document_verified");assert.equal(noPositive(x),null);
 const changed=fixture(0,1,(_,r)=>r.scoreRevision=h("new checkout"));
 const changedPairs=C.pair(changed.observed.rows,changed.final,iso(at)).pairs;
 assert.equal((await A.publishFit(a.archive,changedPairs,{clock:()=>at+4*T,protectedWindow:()=>false})).positive,0);
 const absent=await A.fitLookup(a.archive,x.scoreRevision,iso(at+5*T));
 assert.equal(absent.status,"fit_exact_score_revision_absent");assert.equal(absent(x),null);
});

test("one batch lookup uses the verified fit only for the exact same unapproved pregame score",async()=>{
 const d=Array.from({length:35},(_,i)=>fixture(i,40)),at=Date.parse(d.at(-1).fitAt),pairs=C.pair(d.flatMap(x=>x.observed.rows),d.flatMap(x=>x.final),iso(at)).pairs;
 const a=adapterFixture();await A.publishFit(a.archive,pairs,{clock:()=>at,protectedWindow:()=>false});
 let reads=0;const arc={...a.archive,read:async(...args)=>{reads++;return a.archive.read(...args);}};
 const current=fixture(0,1).p.rows[0],now=iso(at+T);
 // Simulated fresh row at a new event/clock. The previous fit has only
 // historical results, and the exact offered side and threshold are retained.
 const o={...current,line:.5,startAt:iso(at+120*T),
  archivedContextShadow:{...current.archivedContextShadow,knownThrough:now},
  lineupConditionedShadow:{...current.lineupConditionedShadow,knownThrough:now,baselineAsOf:now}};
 const {BOOKS,forOffer}=require("../src/propline-consensus.cjs");
 const quotes=BOOKS.slice(0,2).map(book=>({sport:o.sport,eventId:o.eventId,playerId:o.playerId,team:o.team,market:o.market,line:o.line,startAt:o.startAt,
  book,sourceUpdatedAt:now,retainedAt:now,digest:h(book),higherDecimal:1.25,lowerDecimal:5}));
 const F=require("../scripts/fresh-watchlist-context.cjs"),other={...o,side:"Higher",sides:["Higher"]},
   missing={...o,lineupConditionedShadow:null},dup={...o},revision=pairs[0].scoreRevision;
 let z=await F.attachSportsbook(arc,o.sport,now,[o,other,missing,dup],{read:async()=>quotes,forOffer,revisionFor:()=>revision,lookup:A.fitLookup});
 assert.equal(z.matched,4);assert.equal(z.sameScoreEligible,3);assert.equal(z.verifiedFit,2);assert.ok(o.fullContextSportsbook.fit.weight>0);
 assert.equal(o.fullContextSportsbook.fit.approved,false);assert.equal(other.fullContextSportsbook.fit,null);assert.equal(missing.fullContextSportsbook.fit,null);
 assert.equal(reads,3); // one index, one digest document, first absent index
 z=await F.attachSportsbook(arc,o.sport,now,[o],{read:async()=>quotes,forOffer,revisionFor:()=>h("wrong score"),lookup:A.fitLookup});
 assert.equal(z.verifiedFit,0);assert.equal(o.fullContextSportsbook.fit,null);
 assert.equal(z.fitReadStatus,"fit_exact_score_revision_absent");
 z=await F.attachSportsbook(arc,o.sport,now,[o],{read:async()=>quotes,forOffer,revisionFor:()=>null,lookup:A.fitLookup});
 assert.equal(z.fitReadStatus,"score_checkout_unverified");assert.equal(o.fullContextSportsbook.fit,null);
});
test("actual empty capture reports the distinct row reason without retaining a false sample",async()=>{
 const a=adapterFixture();
 const p=JSON.parse(a.a.pb);delete p.rows[0].fullContextSportsbook;
 const raw=bytes(p),digest=sha(raw);
 const key=[...a.s.keys()][0];a.s.delete(key);a.s.set(key.replace(a.a.r.packetDigest,digest),raw);
 a.fresh.report.results[0].packetDigest=digest;
 const v=await A.retain(a.archive,a.fresh,a.deps);
 assert.equal(v.verified,0);assert.equal(v.rows,0);assert.equal(v.rowRejected.exact_quotes_missing,1);
 assert.equal(v.bySport.NHL.rowRejected.exact_quotes_missing,1);
 assert.equal(v.receiptRejected.no_eligible_same_score_rows,1);assert.equal(a.s.size,1);
});

test("closed-day independently graded receipt uses exact original packet, official final, actual readback and unchanged replay",async()=>{
 const a=adapterFixture(),p=JSON.parse(a.a.pb),row=p.rows[0];
 row.eventId="2026020001";row.fullContextSportsbook.eventId=row.eventId;
 const b=bytes(p),digest=sha(b),old=[...a.s.keys()][0];a.s.delete(old);a.s.set(old.replace(a.a.r.packetDigest,digest),b);
 a.fresh.report.results[0].packetDigest=digest;
 assert.equal((await A.retain(a.archive,a.fresh,a.deps)).rows,1);
 const x=row,start=Date.parse(x.startAt),at=iso(start+180*T),known=iso(start+195*T),date=p.observedAt.slice(0,10);
 const game={event:{eventId:x.eventId,startAt:x.startAt,namespace:"nhl:official",status:"post",completed:true,teams:[{abbr:x.team},{abbr:x.opponent}]},
   observedAt:at,sourceDigest:h("game box"),rows:[{playerId:x.playerId,team:x.team,appeared:true,stats:{assists:2}}]};
 const entry={sport:"NHL",digest:h("final archive"),commit:rev,committedAt:known,doc:{kind:"nhl_official_recent_final_stats_v1",observedAt:at,games:[game]}};
 let clock=start+240*T,entries=[entry];
 const opts={root:"/fixture",clock:()=>clock,protectedWindow:()=>false,graderRevision:rev,readCommitted:()=>({entries,counts:{files:entries.length,bytes:100}})};
 const before=a.s.size;
 const partial=await A.gradeDay(a.archive,date,{...opts,readCommitted:async()=>({complete:false,entries,counts:{files:10,bytes:20},completedChunks:1,reusedChunks:0,checkpointBytes:50})});
 assert.equal(partial.status,"grade_final_projection_pending");assert.equal(partial.gradedRows,0);assert.equal(a.s.size,before);
 assert.equal(await A.readGradeDay(a.archive,date,iso(clock)),null);
 const g=await A.gradeDay(a.archive,date,opts);
 assert.equal(g.status,"independent_same_score_grade_readback_verified");assert.equal(g.gradedRows,1);
 assert.equal(g.verified,1);assert.equal(g.missing,287);
 assert.equal(g.gradeCoverage.totals.observations,1);assert.equal(g.gradeCoverage.totals.graded,1);
 const d=await A.readGradeDay(a.archive,date,iso(clock));
 assert.equal(d.rows.length,1);assert.equal(d.rows[0].outcome,"higher");
 const obs=(await A.readSlot(a.archive,a.slot,"NHL")).rows;
 assert.equal(C.pair(obs,d.rows,iso(clock)).pairs.length,1);
 const fit=await A.fitArchivedDays(a.archive,{clock:()=>clock,protectedWindow:()=>false,lookbackDays:1});
 assert.equal(fit.pairedRows,1);assert.equal(fit.positive,0);assert.equal(fit.status,"same_score_fit_readback_verified");
 assert.equal(await A.readGradeDay(a.archive,date,iso(clock-1)),null);
 const size=a.s.size;clock+=T;
 assert.equal((await A.gradeDay(a.archive,date,opts)).status,"unchanged_independent_grade_readback");assert.equal(a.s.size,size);
 assert.equal((await A.readGradeDay(a.archive,date,iso(clock))).rows[0].gradeReadbackAt,g.readbackAt);
 // Never interpret absence of a previously observed official final as zero.
 entries=[];assert.equal((await A.gradeDay(a.archive,date,opts)).status,"prior_grade_not_reverified");
 // Actual conflicting official evidence quarantines rather than replaces.
 const other=JSON.parse(JSON.stringify(entry));other.digest=h("conflict");other.doc.games[0].rows[0].stats.assists=1;
 entries=[entry,other];clock+=T;
 const v=await A.gradeDay(a.archive,date,opts);assert.equal(v.gradedRows,0);assert.equal(v.diagnostics.conflict,1);assert.equal(v.gradeCoverage.totals.quarantined,1);
 assert.equal((await A.readGradeDay(a.archive,date,iso(clock))).rows.length,0);
 assert.equal((await A.readGradeDay(a.archive,date,g.readbackAt)).rows.length,1);
 entries=[entry];clock+=T;
 const restored=await A.gradeDay(a.archive,date,opts);assert.equal(restored.gradedRows,1);
 assert.equal((await A.readGradeDay(a.archive,date,iso(clock))).rows[0].gradeReadbackAt,restored.readbackAt);
});
test("closed-day grade discovery rejects missing or corrupt proof and a protected/open day",async()=>{
 const a=adapterFixture(),date=a.a.p.observedAt.slice(0,10),now=Date.parse(date+"T00:00:00Z")+2*D;
 const opts={root:"/fixture",clock:()=>now,protectedWindow:()=>false,graderRevision:rev,readCommitted:()=>{throw Error("must not load finals");}};
 assert.equal((await A.gradeDay(a.archive,date,opts)).status,"no_verified_pregame_receipts");
 assert.equal((await A.gradeDay(a.archive,date,{...opts,protectedWindow:()=>true})).status,"protected_or_invalid_grade_scope");
 assert.equal((await A.gradeDay(a.archive,date,{...opts,clock:()=>Date.parse(date+"T00:00:00Z")+D+T})).status,"protected_or_invalid_grade_scope");
 await A.retain(a.archive,a.fresh,a.deps);
 const k=[...a.s.keys()].find(k=>k.endsWith("receipt-index.json"));a.s.set(k,bytes({bad:true}));
 assert.equal((await A.gradeDay(a.archive,date,opts)).status,"grade_discovery_incomplete");
 assert.equal([...a.s.keys()].filter(k=>k.includes("/grades/")).length,0);
 assert.equal(A.daySlots(date).length,96);assert.equal(A.daySlots("2026-11-01").length,96);
 assert.equal(FF.targetDate(Date.parse("2026-12-22T02:50:00Z")),"2026-12-19");
});

test("actual v3 score label requires its own receipt and fit, and v2 cannot be relabelled",()=>{
 assert.equal(C.KEY,"lineup_conditioned_workload_research_v3");
 let a=fixture(0,1,(p,r)=>{r.scoreModelRevision="lineup_conditioned_workload_research_v2";});
 assert.equal(a.observed.rejected.same_score_missing,1);
 a=fixture(0,1,(p,r)=>{delete r.scoreModelRevision;p.rows[0].lineupConditionedShadow.revision="lineup_conditioned_workload_research_v2";});
 assert.equal(a.observed.rows[0].scoreModelRevision,"lineup_conditioned_workload_research_v2");
 const v=fixture();
 assert.equal(v.observed.rows[0].scoreModelRevision,C.KEY);
 const g=C.pair(v.observed.rows,[{...v.final[0],scoreModelRevision:"lineup_conditioned_workload_research_v2"}],v.fitAt);
 assert.equal(g.rejected.grade_identity_conflict,1);
 const both=C.fit(C.pair([...v.observed.rows,...a.observed.rows],[...v.final,...a.final],v.fitAt).pairs,v.fitAt);
 // Both observations use the same exact offer/clock; they cannot be treated
 // as two independent observations or silently label the older score v3.
 assert.equal(both.length,0);
});


test("same-score archive grader runs as its own bounded job, independent of record cancellation",()=>{
 const workflow=require("node:fs").readFileSync(require("node:path").resolve(__dirname,"../.github/workflows/goblin-watchlist-record.yml"),"utf8");
 const match=/^  same-score-grade:\n([\s\S]*?)(?=^  [a-zA-Z0-9_-]+:\s*$|(?![\s\S]))/m.exec(workflow);
 assert.ok(match,"independent grade job is required");
 const job=match[1],record=workflow.slice(workflow.indexOf("  record:\n"),match.index);
 assert.doesNotMatch(job,/^    needs:/m);
 assert.doesNotMatch(record,/run: node scripts\/full-context-consensus-fit-finals\.cjs/);
 assert.equal((workflow.match(/run: node scripts\/full-context-consensus-fit-finals\.cjs/g)||[]).length,1);
 assert.match(job,/github\.ref == 'refs\/heads\/main'/);
 assert.match(job,/github\.event_name == 'schedule'/);
 assert.match(job,/github\.event_name == 'workflow_dispatch' && !inputs\.preview/);
 assert.match(job,/github\.event\.workflow_run\.conclusion == 'success'/);
 assert.match(job,/github\.event\.workflow_run\.head_branch == 'main'/);
 assert.match(job,/github\.event\.workflow_run\.head_repository\.full_name == github\.repository/);
 assert.match(job,/steps\.window\.outputs\.skip != '1'/);
 assert.match(job,/timeout-minutes: 3/);
 assert.match(job,/fetch-depth: 0/);
 assert.match(workflow,/cancel-in-progress: false/);
});


test("independent archive grading identifies exact failure stage with no restricted error message",async()=>{
 const f=adapterFixture(),date=f.a.p.observedAt.slice(0,10),clock=()=>Date.parse(date+"T00:00:00Z")+2*D;
 const phases=[];await f.archive.putIfAbsent("unrelated",bytes({ok:true}));
 assert.equal((await A.retain(f.archive,f.fresh,f.deps)).verified,1);
 const failure=new Error("consensus_fit_final_budget");
 await assert.rejects(A.gradeDay(f.archive,date,{root:"/fixture",clock,protectedWindow:()=>false,graderRevision:rev,onPhase:x=>phases.push(x),readCommitted:()=>{throw failure;}}),/consensus_fit_final_budget/);
 assert.deepEqual(phases,["grade_discover","grade_prior_readback","grade_official_final_read"]);
 assert.deepEqual(FF.failureReport(phases.at(-1),failure),{status:"independent_same_score_grade_unverified",phase:"grade_official_final_read",reason:"consensus_fit_final_budget",paidRequests:0,rawRowsPublished:0});
 assert.equal([...f.s.keys()].filter(k=>k.includes("/grades/")).length,0);
 const injected=new Error("raw source player /secret abc");
 assert.deepEqual(FF.failureReport("raw event id",injected),{status:"independent_same_score_grade_unverified",phase:"unknown",reason:"archive_or_runtime_unverified",paidRequests:0,rawRowsPublished:0});
 assert.equal(FF.failureReport("fit_grade_readback",new SyntaxError("restricted JSON")).reason,"invalid_json");
});


test("CLI independent grader exports the resumable reader and never overrides the archive default with the legacy reader",async()=>{
 const vm=require("node:vm"),fs=require("node:fs"),path=require("node:path");
 const filename=path.resolve(__dirname,"../scripts/full-context-consensus-fit-finals.cjs");
 const mod={exports:{}},logs=[],errors=[],seen=[];
 let gradeStatus="fixture_grade_readback";
 const p={env:{GITHUB_REPOSITORY:"Thedarkwillow/nhl-betting-platform1",GITHUB_REF:"refs/heads/main",
   GITHUB_EVENT_NAME:"schedule",GITHUB_SHA:rev},exitCode:0};
 class FixedDate extends Date{static now(){return Date.parse("2026-12-23T03:15:17Z");}}
 const req=spec=>{
  if(spec==="node:child_process")return {execFileSync:()=>rev+"\n"};
  if(spec==="./morning-board-identity-join.cjs")return {archiveFrom:()=>({})};
  if(spec==="./full-context-consensus-fit-archive.cjs")return {
   gradeDayClosed:A.gradeDayClosed,gradeTargetDate:A.gradeTargetDate,
   // Production gradeDay uses the archive-backed resumable reader when
   // no explicit test-only readCommitted override is supplied.
   async gradeDay(a,date,options={}){
    assert.equal(date,"2026-12-22");
    seen.push({legacyOverride:Object.hasOwn(options,"readCommitted"),resumable:typeof mod.exports.readCommittedResumable});
    if(typeof mod.exports.readCommittedResumable!=="function"||Object.hasOwn(options,"readCommitted"))throw Error("CLI bypassed resumable default");
    return {status:gradeStatus};
   },
   async fitArchivedDays(){return {status:"fixture_fit_readback"};}
  };
  return require(spec);
 };
 req.main=mod;
 vm.runInNewContext(fs.readFileSync(filename,"utf8"),{require:req,module:mod,__dirname:path.dirname(filename),process:p,Date:FixedDate,
  console:{log:x=>logs.push(JSON.parse(x)),error:x=>errors.push(JSON.parse(x))}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(seen,[{legacyOverride:false,resumable:"function"}]);
 assert.equal(p.exitCode,0);
 assert.deepEqual(logs.map(x=>x.status),["fixture_grade_readback","fixture_fit_readback"]);
 for(const status of ["prior_grade_not_reverified","grade_observations_missing_after_receipt","grade_discovery_incomplete","grade_final_projection_pending"]){
  gradeStatus=status;logs.length=0;
  vm.runInNewContext(fs.readFileSync(filename,"utf8"),{require:req,module:mod,__dirname:path.dirname(filename),process:p,Date:FixedDate,
   console:{log:x=>logs.push(JSON.parse(x)),error:x=>errors.push(JSON.parse(x))}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(logs.map(x=>x.status),[status,"fit_held_grade_membership_unverified"]);
 }
 assert.equal(errors.length,0);
});


test("exact independent official goalie saves require positive documented TOI and safe integer saves",()=>{
 const start="2026-10-01T23:00:00.000Z",at="2026-10-02T03:00:00.000Z",known="2026-10-02T03:10:00.000Z",now="2026-10-03T00:00:00.000Z";
 const base={sport:"NHL",eventId:"2026020001",team:"BOS",opponent:"NYR",playerId:"p",startAt:start,period:"full_game",market:"saves",
   observedAt:"2026-10-01T21:00:00.000Z",readbackAt:"2026-10-01T21:05:00.000Z",line:25.5};
 const event={eventId:base.eventId,startAt:start,namespace:"nhl:official",status:"post",completed:true,teams:[{abbr:"BOS"},{abbr:"NYR"}]};
 const goalie={playerId:"p",team:"BOS",appeared:true,listedGamePosition:"G",toi:"59:46",stats:{saves:27,goalsAgainst:2}};
 const game={event,observedAt:at,sourceDigest:h("nhl box"),rows:[goalie]};
 const final={sport:"NHL",digest:h("official final doc"),commit:rev,committedAt:known,doc:{kind:"nhl_official_recent_final_stats_v1",observedAt:at,games:[game]}};
 const replay=(p,over={})=>FF.facts([{...final,...over,doc:{...final.doc,games:[{...game,rows:[p]}]}}],[base],now);
 let f=replay(goalie);
 assert.deepEqual(f.map(x=>[x.market,x.value]),[["saves",27]]);
 assert.deepEqual(FF.gradeExact([base],f,now).rows.map(x=>[x.actual,x.outcome]),[[27,"higher"]]);
 f=replay({...goalie,toi:"00:15",stats:{saves:0}});
 assert.deepEqual(FF.gradeExact([base],f,now).rows.map(x=>[x.actual,x.outcome]),[[0,"lower"]]);
 for(const bad of [{stats:{}},{stats:{saves:1.5}},{stats:{saves:"27"}},{stats:{saves:-1}},{toi:"00:00"},{toi:"59:60"},{toi:null},
   {listedGamePosition:"C"},{listedGamePosition:undefined},{appeared:false},{team:"COL"},{playerId:"other"}]){
   assert.equal(replay({...goalie,...bad}).length,0);
 }
 assert.equal(replay(goalie,{committedAt:"2026-10-04T00:00:00.000Z"}).length,0);
 assert.equal(FF.gradeExact([{...base,startAt:"2026-10-02T00:00:00.000Z"}],replay(goalie),now).diagnostics.invalid,1);
 assert.equal(FF.gradeExact([{...base,team:"NYR",opponent:"BOS"}],replay(goalie),now).diagnostics.invalid,1);
});


test("unrelated final conflict cannot authorize dropping a different previously verified but missing grade",async()=>{
 const a=adapterFixture(),p=JSON.parse(a.a.pb),first=p.rows[0];
 first.eventId="2026020001";first.fullContextSportsbook.eventId=first.eventId;
 const second=JSON.parse(JSON.stringify(first));
 Object.assign(second,{offerId:"second-offer",playerId:"second-player",providerPlayerId:"second-native-player"});
 second.fullContextSportsbook.playerId=second.playerId;p.rows.push(second);
 const raw=bytes(p),digest=sha(raw),old=[...a.s.keys()][0];a.s.delete(old);a.s.set(old.replace(a.a.r.packetDigest,digest),raw);
 a.fresh.report.results[0].packetDigest=digest;
 assert.equal((await A.retain(a.archive,a.fresh,a.deps)).rows,2);
 const start=Date.parse(first.startAt),at=iso(start+180*T),known=iso(start+195*T),date=p.observedAt.slice(0,10);
 const game={event:{eventId:first.eventId,startAt:first.startAt,namespace:"nhl:official",status:"post",completed:true,teams:[{abbr:first.team},{abbr:first.opponent}]},
  observedAt:at,sourceDigest:h("game box"),rows:[first,second].map(x=>({playerId:x.playerId,team:x.team,appeared:true,stats:{assists:2}}))};
 const entry={sport:"NHL",digest:h("final archive"),commit:rev,committedAt:known,doc:{kind:"nhl_official_recent_final_stats_v1",observedAt:at,games:[game]}};
 let clock=start+240*T,entries=[entry];
 const opts={root:"/fixture",clock:()=>clock,protectedWindow:()=>false,graderRevision:rev,readCommitted:()=>({entries,counts:{files:entries.length,bytes:100}})};
 const initial=await A.gradeDay(a.archive,date,opts);
 assert.equal(initial.gradedRows,2);assert.equal(initial.status,"independent_same_score_grade_readback_verified");
 const missing=JSON.parse(JSON.stringify(entry));missing.doc.games[0].rows.pop();
 const conflict=JSON.parse(JSON.stringify(missing));conflict.digest=h("conflict");conflict.doc.games[0].rows[0].stats.assists=1;
 entries=[missing,conflict];clock+=T;const saved=a.s.size;
 const held=await A.gradeDay(a.archive,date,opts);
 assert.deepEqual(held.diagnostics,{missing:1,conflict:1,invalid:0});
 assert.equal(held.status,"prior_grade_not_reverified");
 assert.equal(held.priorGradeMissing,1);assert.equal(held.priorGradeQuarantined,1);
 assert.equal(a.s.size,saved);
 assert.equal((await A.readGradeDay(a.archive,date,iso(clock))).rows.length,2);
 // The actual conflict may be quarantined when all other prior grades are reverified.
 entries=[entry,conflict];clock+=T;
 const repaired=await A.gradeDay(a.archive,date,opts);
 assert.equal(repaired.status,"independent_same_score_grade_readback_verified");
 assert.equal(repaired.gradedRows,1);
 assert.equal((await A.readGradeDay(a.archive,date,iso(clock))).rows[0].playerId,second.playerId);
});

test("final scan distinguishes cumulative bytes, single file size and elapsed time without restricted paths",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),root=fs.mkdtempSync(path.join(os.tmpdir(),"same-score-budget-"));
 const finish="2026-12-27T15:00:00Z",committedAt="2026-12-27T14:00:00Z",targets=[{sport:"NBA",market:"points",eventId:"22600999",playerId:"123"}];
 const dir="research/pickfinder-public-validation-v1/nba-final-history",files=new Map();
 function retain(raw,size=raw.length){
  const key=dir+"/"+sha(raw)+".json",name=path.join(root,key);
  fs.mkdirSync(path.dirname(name),{recursive:true});fs.writeFileSync(name,raw);if(size!==raw.length)fs.truncateSync(name,size);
  files.set(key,{first:committedAt,commit:rev});return key;
 }
 try{
  const raw=bytes({gameId:22600999,rows:[]}),other=bytes({gameId:22600123,rows:[]});
  retain(raw);retain(other);
  const run=opts=>FF.readCommitted(root,targets,finish,{clock:()=>0,clocks:()=>files,...opts});
  let report;
  assert.throws(()=>run({maxBytes:raw.length+other.length-1}),e=>{report=FF.failureReport("grade_official_final_read",e);return /consensus_fit_final_budget/.test(e.message);});
  assert.equal(report.finalBudget.kind,"cumulative_bytes");assert.equal(report.finalBudget.sport,"NBA");assert.equal(report.finalBudget.files,1);assert.equal(report.finalBudget.bytes,raw.length);assert.equal(report.finalBudget.nextBytes,other.length);
  assert.equal(JSON.stringify(report).includes(root),false);
  assert.equal(run({maxBytes:raw.length+other.length}).counts.bytes,raw.length+other.length);
  const big=bytes({different:true});retain(big,64*1024*1024+1);
  assert.throws(()=>run({maxBytes:2e9}),e=>{report=FF.failureReport("grade_official_final_read",e);return /consensus_fit_final_budget/.test(e.message);});
  assert.equal(report.finalBudget.kind,"file_bytes");assert.equal(report.finalBudget.nextBytes,64*1024*1024+1);
  let tick=0;assert.throws(()=>run({deadlineMs:1,clock:()=>tick++}),e=>{report=FF.failureReport("grade_official_final_read",e);return /consensus_fit_final_budget/.test(e.message);});
  assert.equal(report.finalBudget.kind,"elapsed_time");
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("a final scan that exceeds its deadline on the last read or empty discovery may not publish a partial result",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),root=fs.mkdtempSync(path.join(os.tmpdir(),"same-score-deadline-"));
 const raw=bytes({gameId:22600999,rows:[]}),file="research/pickfinder-public-validation-v1/nba-final-history/"+sha(raw)+".json";
 const targets=[{sport:"NBA",market:"points",eventId:"22600999",playerId:"123"}],at="2026-12-27T15:00:00Z";
 try{
  fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),raw);
  let t=0;
  const map=new Map([[file,{first:"2026-12-27T14:00:00Z",commit:rev}]]);
  assert.throws(()=>FF.readCommitted(root,targets,at,{clocks:()=>map,clock:()=>t++<3?0:5,deadlineMs:5}),/consensus_fit_final_budget/);
  t=0;
  assert.throws(()=>FF.readCommitted(root,targets,at,{clocks:()=>new Map(),clock:()=>t++?5:0,deadlineMs:5}),/consensus_fit_final_budget/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("bounded final projection resumes immutable complete chunks and invalidates changed membership",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),root=fs.mkdtempSync(path.join(os.tmpdir(),"same-score-resume-"));
 const dir="research/pickfinder-public-validation-v1/nba-final-history",map=new Map(),store=new Map(),targets=[{sport:"NBA",market:"points",eventId:"22600999",playerId:"123"}],at="2026-12-27T15:00:00Z";
 const archive={read:async k=>store.get(k)??null,putIfAbsent:async(k,b)=>{if(store.has(k))return false;store.set(k,Buffer.from(b));return true;}};
 function add(n,first){const raw=bytes({gameId:22600999,rows:[{playerId:"123",points:n}],padding:"x".repeat(12000)}),file=dir+"/"+sha(raw)+".json";fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),raw);map.set(file,{first,commit:rev});return raw.length;}
 try{
  const n=add(1,"2026-12-27T13:00:00Z");add(2,"2026-12-27T14:00:00Z");
  const opts={clock:()=>0,clocks:()=>map,chunkBytes:n+1,maxBytes:n*2-1,protectedWindow:()=>false};
  const first=await FF.readCommittedResumable(archive,root,targets,at,opts);
  assert.equal(first.complete,false);assert.equal(first.entries.length,0);assert.equal(first.completedChunks,1);
  const next=await FF.readCommittedResumable(archive,root,targets,at,{...opts,maxBytes:n*3});
  assert.equal(next.complete,true);assert.equal(next.reusedChunks,1);assert.equal(next.entries.length,2);
  const reference=FF.readCommitted(root,targets,at,{clock:()=>0,clocks:()=>map,maxBytes:n*3});
  assert.deepEqual(next.entries,reference.entries);
  const different=await FF.readCommittedResumable(archive,root,[{...targets[0],playerId:"other"}],at,{...opts,maxBytes:n*3});
  assert.equal(different.reusedChunks,0);assert.equal(different.complete,true);
  assert.ok(different.entries.every(e=>!e.doc.rows.length));
  const protectedCount=store.size;
  const hold=await FF.readCommittedResumable(archive,root,targets,at,{...opts,protectedWindow:()=>true});
  assert.equal(hold.complete,false);assert.equal(store.size,protectedCount);
  map.delete([...map.keys()][0]);
  const changed=await FF.readCommittedResumable(archive,root,targets,at,{...opts,maxBytes:n*3});
  assert.equal(changed.complete,true);assert.equal(changed.entries.length,1);
  const index=[...store.keys()].find(k=>k.endsWith("/index.json"));store.set(index,bytes({bad:true}));
  map.clear();add(1,"2026-12-27T13:00:00Z");add(2,"2026-12-27T14:00:00Z");
  await assert.rejects(FF.readCommittedResumable(archive,root,targets,at,{...opts,maxBytes:n*3}),e=>{
   const report=FF.failureReport("grade_official_final_read",e);
   assert.equal(report.reason,"consensus_fit_final_projection");
   assert.equal(report.finalProjection.kind,"index_contract");
   assert.equal(JSON.stringify(report).includes(root),false);
   return true;
  });
  const empty={read:async()=>null,putIfAbsent:async()=>true};
  await assert.rejects(FF.readCommittedResumable(empty,root,targets,at,{...opts,maxBytes:n*3,maxCheckpointBytes:1}),e=>{
   const report=FF.failureReport("grade_official_final_read",e);
   assert.equal(report.finalProjection.kind,"checkpoint_bytes");
   assert.ok(report.finalProjection.checkpointBytes>1);
   return true;
  });
  await assert.rejects(FF.readCommittedResumable(empty,root,targets,at,{...opts,maxBytes:n*3}),e=>{
   const report=FF.failureReport("grade_official_final_read",e);
   assert.equal(report.finalProjection.kind,"immutable_readback");
   return true;
  });
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("rotating same-score target uses a closed UTC partition even during the post-midnight fresh receipt grace",async()=>{
 const cases=[
  ["2026-12-28T00:00:00.000Z","2026-12-24"],
  ["2026-12-28T00:04:12.822Z","2026-12-24"],
  ["2026-12-28T00:29:59.999Z","2026-12-24"],
  ["2026-12-28T00:30:00.000Z","2026-12-27"],
  ["2026-12-28T01:00:00.000Z","2026-12-26"],
  ["2026-12-28T02:00:00.000Z","2026-12-25"],
  ["2026-12-28T03:00:00.000Z","2026-12-27"]
 ];
 for(const [clock,expected] of cases){
  const now=Date.parse(clock),target=FF.targetDate(now);
  assert.equal(target,expected);
  const a=adapterFixture();
  const g=await A.gradeDay(a.archive,target,{root:"/fixture",clock:()=>now,protectedWindow:()=>false,graderRevision:rev,readCommitted:()=>{throw Error("unexpected final read");}});
  assert.equal(g.status,"no_verified_pregame_receipts");
  assert.equal(g.missing,288);
 }
 // The original UTC closure floor is not weakened by target selection.
 const a=adapterFixture(),opts={root:"/fixture",clock:()=>Date.parse(cases[2][0]),protectedWindow:()=>false,graderRevision:rev};
 assert.equal((await A.gradeDay(a.archive,"2026-12-27",opts)).status,"protected_or_invalid_grade_scope");
});

test("bounded final projection strips unrelated large metadata only after verifying original hash",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),root=fs.mkdtempSync(path.join(os.tmpdir(),"same-score-compact-"));
 const dir="research/pickfinder-public-validation-v1/nba-final-history",at="2026-12-27T15:00:00Z",first="2026-12-27T14:00:00Z";
 const doc={kind:"nba_official_web_final_history_v1",source:"nba.com official game box score",gameId:22600999,officialFinalClockVerified:true,sourceResponseSha256:"a".repeat(64),startAt:"2026-12-26T23:00:00Z",capturedAt:"2026-12-27T13:00:00Z",rows:[{gameId:22600999,playerId:"123",appeared:true,identityVerified:true,officialGameFinalVerified:true,team:"AAA",opponent:"BBB",points:12}],padding:"x".repeat(20000)};
 const raw=bytes(doc),digest=sha(raw),file=dir+"/"+digest+".json",map=new Map([[file,{first,commit:rev}]]),store=new Map(),targets=[{sport:"NBA",market:"points",eventId:"22600999",playerId:"123"}];
 const archive={read:async k=>store.get(k)??null,putIfAbsent:async(k,b)=>{if(store.has(k))return false;store.set(k,Buffer.from(b));return true;}};
 try{
  fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),raw);
  const projected=await FF.readCommittedResumable(archive,root,targets,at,{clock:()=>0,clocks:()=>map,protectedWindow:()=>false,maxCheckpointBytes:4096});
  assert.equal(projected.complete,true);assert.equal(projected.counts.bytes,raw.length);
  assert.deepEqual(FF.facts(projected.entries,targets,at),FF.facts([{sport:"NBA",doc,digest,commit:rev,committedAt:first}],targets,at));
  assert.equal(FF.facts(projected.entries,targets,at).length,1);
  assert.equal("padding" in projected.entries[0].doc,false);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("compact final checkpoint preserves every actual market fact, clock, match and conflict across NBA NFL NHL and PP",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),root=fs.mkdtempSync(path.join(os.tmpdir(),"same-score-parity-"));
 const dirs={NBA:"research/pickfinder-public-validation-v1/nba-final-history",NFL:"research/pickfinder-public-nfl-v1/season",NHL:"research/pickfinder-public-identity-v1/nhl-final-stat-facts",PPP:"research/independent-traditional-history/day-receipts/nhl-power-play"};
 const start="2026-12-26T23:00:00Z",observed="2026-12-27T03:00:00Z",first="2026-12-27T04:00:00Z",at="2026-12-27T15:00:00Z",pad="x".repeat(24000);
 const targets=[],maps=new Map(Object.values(dirs).map(d=>[d,new Map()])),rawEntries=[],store=new Map();
 const archive={read:async k=>store.get(k)??null,putIfAbsent:async(k,b)=>{if(store.has(k))return false;store.set(k,Buffer.from(b));return true;}};
 const add=(sport,doc)=>{
  const raw=bytes(doc),digest=sha(raw),file=dirs[sport]+"/"+digest+".json";
  fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true});fs.writeFileSync(path.join(root,file),raw);
  maps.get(dirs[sport]).set(file,{first,commit:rev});rawEntries.push({sport,doc,digest,commit:rev,committedAt:first});return {file,raw};
 };
 const offer=(sport,eventId,playerId,team,opponent,markets)=>{
  for(const market of markets)targets.push({sport,eventId,playerId,team,opponent,market,period:"full_game",line:.5,startAt:start,observedAt:"2026-12-26T21:00:00Z",readbackAt:"2026-12-26T21:05:00Z"});
 };
 try {
  const nb="0022600011",nbaRow={gameId:nb,playerId:"nba1",appeared:true,identityVerified:true,officialGameFinalVerified:true,team:"BOS",opponent:"NYK",points:16,rebounds:7,assists:4,threePointersMade:2,blocks:1,steals:0,turnovers:3,padding:pad};
  const nba={kind:"nba_official_web_final_history_v1",source:"nba.com official game box score",sourceResponseSha256:h("nba box"),officialFinalClockVerified:true,gameId:nb,startAt:start,capturedAt:observed,padding:pad,rows:[nbaRow,{...nbaRow,playerId:"nba-dnp",appeared:false},{...nbaRow,playerId:"nba-unverified",identityVerified:false}]};
  const nbaMarkets=["points","rebounds","assists","threePointersMade","blocks","steals","turnovers","pra","pr","pa","ra"];
  for(const p of nba.rows)offer("NBA",nb,p.playerId,p.team,p.opponent,nbaMarkets);
  add("NBA",nba);add("NBA",{...nba,rows:[{...nbaRow,points:17}]}); // preserve conflicting facts, not one arbitrarily selected row
  const nf="2026_16_WAS_NYG",nflGame={gameId:nf,completedScoreObserved:true,startAt:start,home:"WAS",away:"NYG",padding:pad};
  const nflPlayer={gameId:nf,playerId:"00-1234567",gameStartAt:start,team:"WAS",opponent:"NYG",padding:pad,stats:{attempts:19,completions:13,passing_yards:120,passing_tds:1,passing_interceptions:0,carries:2,rushing_yards:-3,rushing_tds:0,targets:6,receptions:4,receiving_yards:12,receiving_tds:0,fg_att:2,fg_made:1,pat_att:2,pat_made:2}};
  const nfl={kind:"nflverse_public_native_history_v1",attribution:{url:"https://github.com/nflverse/nflverse-data",licenseUrl:"https://creativecommons.org/licenses/by/4.0/"},observedAt:observed,padding:pad,games:[nflGame],playerRows:[nflPlayer,{...nflPlayer,playerId:"wrong-clock",gameStartAt:observed},{...nflPlayer,playerId:"no-opportunity",stats:{attempts:0,carries:0,targets:0,receiving_yards:0}}]};
  const nflMarkets=Object.keys(require("../assets/current-prop-research.js").NFL_STATS);
  for(const p of nfl.playerRows)offer("NFL",nf,p.playerId,p.team,p.opponent,nflMarkets);
  add("NFL",nfl);
  const nh="2026020001",event={eventId:nh,startAt:start,namespace:"nhl:official",status:"post",completed:true,teams:[{abbr:"BOS"},{abbr:"NYR"}],padding:pad};
  const game={event,observedAt:observed,sourceDigest:h("nhl box"),padding:pad,rows:[{playerId:"skater",team:"BOS",appeared:true,stats:{sog:3,goals:1,assists:2,points:3,blockedShots:1,hits:2},padding:pad},{playerId:"goalie",team:"NYR",appeared:true,listedGamePosition:"G",toi:"60:00",stats:{saves:29}},{playerId:"goalie-dnp",team:"NYR",appeared:false,listedGamePosition:"G",toi:"00:00",stats:{saves:0}}]};
  const nhl={kind:"nhl_official_recent_final_stats_v1",observedAt:observed,padding:pad,games:[game]};
  for(const p of game.rows)offer("NHL",nh,p.playerId,p.team,p.team==="BOS"?"NYR":"BOS",["sog","goals","assists","points","blockedShots","hits","saves","powerPlayPoints","powerPlayAssists"]);
  offer("NHL",nh,"receipt-only","BOS","NYR",["assists","powerPlayPoints","powerPlayAssists"]);
  add("NHL",nhl);
  add("PPP",{kind:"nhl_reconciled_power_play_v1",eventId:nh,startAt:start,observedAt:observed,boxDigest:game.sourceDigest,landingDigest:h("landing"),verifiedBoxDigest:h("box"),source:"https://api-web.nhle.com/v1/gamecenter/"+nh+"/landing",values:{skater:0,"receipt-only":1},padding:pad,skaters:[{playerId:"skater",team:"BOS",toi:"10:00",assists:2,padding:pad},{playerId:"receipt-only",team:"BOS",toi:"10:00",assists:1}]});
  const opts={clock:()=>0,clocks:(_r,d)=>maps.get(d),protectedWindow:()=>false,maxCheckpointBytes:35000};
  const proj=await FF.readCommittedResumable(archive,root,targets,at,opts);
  assert.equal(proj.complete,true);assert.equal(proj.counts.files,rawEntries.length);assert.ok(proj.checkpointBytes<35000);
  const rawFacts=FF.facts(rawEntries,targets,at),compactFacts=FF.facts(proj.entries,targets,at);
  const sorted=xs=>xs.map(x=>JSON.stringify(x)).sort();
  assert.deepEqual(sorted(compactFacts),sorted(rawFacts));
  assert.deepEqual(FF.gradeExact(targets,compactFacts,at),FF.gradeExact(targets,rawFacts,at));
  assert.ok(FF.gradeExact(targets,compactFacts,at).diagnostics.conflict>=1);
  assert.ok(compactFacts.some(f=>f.market==="kicking_points"&&f.value===5));
  assert.ok(compactFacts.some(f=>f.market==="rushing_yards"&&f.value===-3));
  assert.ok(compactFacts.some(f=>f.market==="saves"&&f.value===29));
  assert.ok(compactFacts.some(f=>f.market==="powerPlayPoints"&&f.value===0));
  assert.ok(compactFacts.some(f=>f.playerId==="receipt-only"&&f.market==="assists"&&f.value===1));
  assert.equal(compactFacts.some(f=>/dnp|unverified|wrong-clock|no-opportunity/.test(f.playerId)||f.market==="powerPlayAssists"),false);
  const replay=await FF.readCommittedResumable(archive,root,targets,at,opts);
  assert.equal(replay.complete,true);assert.equal(replay.reusedChunks,proj.completedChunks);assert.deepEqual(replay.entries,proj.entries);
  // Original raw source still must hash exactly, even when an omitted field changes.
  const file=[...maps.get(dirs.NFL).keys()][0],bad=bytes({...nfl,padding:"y".repeat(pad.length)});
  fs.writeFileSync(path.join(root,file),bad);
  await assert.rejects(FF.readCommittedResumable({read:async()=>null,putIfAbsent:async()=>true},root,targets,at,opts),/consensus_fit_final_digest/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test("same-score missing final coverage separates future, recent, overdue, and quarantined exact sides",()=>{
 const at="2026-12-29T03:00:00Z",base={sport:"NHL",platform:"PrizePicks",tier:"goblin",market:"powerPlayPoints",side:"Lower",packetDigest:"fixture",receiptDigest:"fixture"};
 const row=(offerId,startAt,extra={})=>({...base,offerId,startAt,...extra});
 const obs=[row("a","2026-12-28T20:00:00Z"),row("b","2026-12-29T04:00:00Z"),row("c","2026-12-29T01:00:00Z"),row("d","2026-12-28T21:00:00Z"),row("e","2026-12-28T20:00:00Z"),row("f","2026-12-28T20:00:00Z",{market:"not-public-source-id"}),row("g","invalid")];
 const g={rows:[obs[0]],quarantinedBindings:new Set([JSON.stringify(["fixture","fixture","e","Lower"])])};
 const result=A.gradeCoverage(obs,g,at);
 assert.deepEqual(result.totals,{observations:7,graded:1,quarantined:1,missingFutureStart:1,missingRecentStart:1,missingOlderStart:2,missingClockUnverified:1});
 assert.deepEqual(result.byGroup['["PrizePicks","NHL","goblin","powerPlayPoints","Lower"]'],{observations:6,graded:1,quarantined:1,missingFutureStart:1,missingRecentStart:1,missingOlderStart:1,missingClockUnverified:1});
 assert.equal(result.unclassifiedObservations,1);
 assert.ok(!JSON.stringify(result).includes("not-public-source-id"));
});

test("older missing grade diagnostics distinguish base projected event, exact clock, and exact player candidate without creating grades",()=>{
 const at="2026-12-29T03:00:00Z",base={sport:"NBA",platform:"PrizePicks",tier:"standard",market:"points",side:"Higher",startAt:"2026-12-28T12:00:00Z",packetDigest:"fixture",receiptDigest:"fixture",playerId:"secret-player"};
 const obs=["noEvent","wrongClock","noPlayer","candidate","future","graded","conflict"].map(eventId=>({...base,eventId,offerId:eventId,...(eventId==="future"?{startAt:"2026-12-29T04:00:00Z"}:{})}));
 const doc=(gameId,startAt,rows)=>({sport:"NBA",doc:{gameId,startAt,rows}});
 const entries=[doc("wrongClock","2026-12-28T12:01:00Z",[{playerId:base.playerId}]),doc("noPlayer",base.startAt,[{playerId:"other-private"}]),doc("candidate","2026-12-28T12:00:00+00:00",[{playerId:base.playerId}])];
 const g={rows:[obs[5]],quarantinedBindings:new Set([JSON.stringify(["fixture","fixture","conflict","Higher"])])};
 const x=A.olderFinalCandidates(obs,g,at,entries);
 assert.deepEqual(x.totals,{missingOlderStart:4,noBaseEventCandidate:1,noExactBaseClockCandidate:1,noExactBasePlayerCandidate:1,basePlayerCandidateWithoutGrade:1});
 assert.deepEqual(x.byGroup['["PrizePicks","NBA","standard","points","Higher"]'],x.totals);
 assert.ok(!JSON.stringify(x).includes("secret-player"));assert.ok(!JSON.stringify(x).includes("wrongClock"));
});

test("base candidate counts keep NFL player clocks separate and never use a supplemental PP packet as a base final",()=>{
 const at="2026-12-29T03:00:00Z",startAt="2026-12-28T12:00:00Z",base={platform:"Underdog",tier:"standard",side:"Lower",startAt,packetDigest:"f",receiptDigest:"r",playerId:"p"};
 const obs=[{...base,sport:"NFL",market:"receiving_yards",eventId:"g",offerId:"a"},{...base,sport:"NHL",market:"powerPlayPoints",eventId:"h",offerId:"b"},{...base,sport:"NHL",market:"assists",eventId:"i",offerId:"c"}];
 const entries=[{sport:"NFL",doc:{games:[{gameId:"g",startAt}],playerRows:[{gameId:"g",playerId:"p",gameStartAt:"2026-12-28T12:01:00Z"}]}},{sport:"PPP",doc:{eventId:"h",startAt,skaters:[{playerId:"p"}]}},{sport:"NHL",doc:{games:[{event:{eventId:"i",startAt},rows:[{playerId:"p",appeared:false}]}]}}];
 const x=A.olderFinalCandidates(obs,{rows:[],quarantinedBindings:new Set()},at,entries);
 assert.deepEqual(x.totals,{missingOlderStart:3,noBaseEventCandidate:1,noExactBaseClockCandidate:0,noExactBasePlayerCandidate:1,basePlayerCandidateWithoutGrade:1});
});

test("ordinary grade target rotation revisits four older observation ages without losing recent nominal coverage",()=>{
 const now=Date.parse("2026-12-29T00:33:00.000Z");
 const ages=Array.from({length:24},(_,i)=>{
  const clock=now+i*3600000,date=FF.targetDate(clock);
  assert.equal(A.gradeDayClosed(date,clock),true);
  return Math.floor((clock-Date.parse(date+"T00:00:00Z"))/D);
 });
 for(let i=0;i<24;i+=6)for(const d of [1,2,3])assert.ok(ages.slice(i,i+6).includes(d));
 assert.deepEqual(ages.map((age,hour)=>[hour,age]).filter(([,age])=>age>3),[[4,4],[10,7],[20,14],[22,28]]);
 // Preserve prior UTC midnight grace and actual UTC date arithmetic.
 assert.equal(FF.targetDate(Date.parse("2027-01-01T00:29:59Z")),"2026-12-28");
 assert.equal(FF.targetDate(Date.parse("2027-01-01T00:30:00Z")),"2026-12-31");
 assert.equal(FF.targetDate(Date.parse("2027-01-01T20:45:00Z")),"2026-12-18");
});

test("overdue NFL exact base-player candidates distinguish missing participation, stat and receipt proof without assigning outcomes",()=>{
 const at="2026-12-29T03:00:00Z",startAt="2026-12-28T12:00:00Z",base={sport:"NFL",platform:"PrizePicks",tier:"standard",side:"Higher",market:"receiving_yards",startAt,packetDigest:"f",receiptDigest:"r",playerId:"private-player",team:"AAA",opponent:"BBB"};
 const labels=["no_opportunity","no_stat","clock_format","wrong_team","late","unverified_source","eligible","duplicate_candidate"];
 const obs=labels.map(eventId=>({...base,eventId,offerId:eventId}));
 const entry=(eventId,patch={},docPatch={},entryPatch={})=>({sport:"NFL",digest:"a".repeat(64),commit:"b".repeat(40),committedAt:"2026-12-28T20:00:00Z",doc:{kind:"nflverse_public_native_history_v1",attribution:{url:"https://github.com/nflverse/nflverse-data",licenseUrl:"https://creativecommons.org/licenses/by/4.0/"},observedAt:"2026-12-28T19:00:00Z",games:[{gameId:eventId,startAt,home:"AAA",away:"BBB",completedScoreObserved:true}],playerRows:[{gameId:eventId,gameStartAt:startAt,playerId:base.playerId,team:"AAA",opponent:"BBB",stats:{targets:1,receiving_yards:7},...patch}],...docPatch},...entryPatch});
 const entries=[entry(labels[0],{stats:{targets:0,receptions:0,receiving_yards:0}}),entry(labels[1],{stats:{targets:1}}),entry(labels[2],{gameStartAt:"2026-12-28T12:00:00+00:00"}),entry(labels[3],{team:"CCC"}),entry(labels[4],{},{observedAt:"2026-12-28T21:00:00Z"}),entry(labels[5],{},{attribution:null}),entry(labels[6]),entry(labels[7],{stats:{targets:0}}),entry(labels[7],{stats:{targets:1}})];
 const q=A.olderFinalCandidates(obs,{rows:[],quarantinedBindings:new Set()},at,entries);
 assert.equal(q.totals.basePlayerCandidateWithoutGrade,8);
 assert.deepEqual(q.nflMarketProof.totals,{observations:8,sourceContractUnverified:1,finalClockUnverified:1,teamUnverified:1,sourceBindingRepresentationMismatch:1,positiveOpportunityMissing:1,marketValueUnverified:2,sourceFactEligibleButMissing:1});
 assert.deepEqual(q.nflMarketProof.byGroup['["PrizePicks","NFL","standard","receiving_yards","Higher"]'],q.nflMarketProof.totals);
 assert.ok(!JSON.stringify(q).includes("private-player"));assert.ok(!JSON.stringify(q).includes("duplicate_candidate"));
});
