"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const L=require("../src/early-line-ledger.cjs"),W=require("../scripts/early-line-watch.cjs"),S=require("../scripts/early-line-score.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {frame,hash}=require("../src/morning-paper-calibration.cjs");
const iso=t=>new Date(t).toISOString();
// 2026-12-14 15:00 PT (outside both protected windows).
const T=Date.parse("2026-12-14T23:00:00Z"),start=iso(T+6*3600000);
function memArchive(){const m=new Map();return {m,async putIfAbsent(k,b){if(m.has(k))return false;m.set(k,Buffer.from(b));return true;},
 async read(k,{missingOk=false}={}){if(m.has(k))return m.get(k);if(missingOk)return null;throw Error("missing "+k);}};}
const tuple=(id,{line=2.5,tier="standard",player="p1",market="Shots On Goal",status="pre_game"}={})=>{
 const r={projectionId:id,providerPlayerId:player,player:"Player "+player,team:"BOS",position:"C",providerGameId:"g1",gameExternalId:"x",
  eventStartsAt:start,opponent:"TOR",market,line,tier,offeredWagerTypes:"under_or_over",boardTime:iso(T-60000),lineUpdatedAt:iso(T-60000),
  status,inGame:false,isLive:false,eventType:"team",period:"Full",groupKey:null,combo:false};return COLUMNS.map(k=>r[k]);};
const obs=(id,o={})=>({...L.fromPartnerTuple("NHL",tuple(id,o),COLUMNS,iso(T)),observedAt:iso(T)});

test("diff marks opening lines, alternate rungs, line moves, removals and reposts",()=>{
 const at0=iso(T),at1=iso(T+900000),at2=iso(T+1800000),at3=iso(T+2700000);
 let s=L.seed([obs("a")],at0);
 let r=L.diff(s,[obs("a"),obs("b",{player:"p2"}),obs("c",{tier:"goblin",line:1.5}),obs("d",{tier:"goblin",line:0.5})],["PrizePicks|NHL"],at1);
 const news=r.events.filter(e=>e.type==="new_offer");
 a.deepEqual(news.map(e=>[e.offerId,e.newFamily]),[["b",true],["c",true],["d",false]]);
 a.equal(news[0].observedAt,iso(T));
 r=L.diff(r.state,[obs("a",{line:3.5}),obs("b",{player:"p2"}),obs("c",{tier:"goblin",line:1.5})],["PrizePicks|NHL"],at2);
 a.deepEqual(r.events.map(e=>[e.type,e.offerId]),[["line_change","a"],["removed","d"]]);
 a.equal(r.events[0].previousLine,2.5);a.equal(r.events[0].line,3.5);
 // A failed scope never produces removals; a reappearing ID is a repost, not a new drop.
 a.equal(L.diff(r.state,[],[],at3).events.length,0);
 const back=L.diff(r.state,[obs("a",{line:3.5}),obs("b",{player:"p2"}),obs("c",{tier:"goblin",line:1.5}),obs("d",{tier:"goblin",line:0.5})],["PrizePicks|NHL"],at3);
 a.deepEqual(back.events.map(e=>[e.type,e.offerId]),[["reposted","d"]]);
});

test("replay of event docs rebuilds the diffed state",()=>{
 const base={state:L.seed([obs("a")],iso(T))};
 const r1=L.diff(base.state,[obs("a",{line:3}),obs("b",{player:"p2"})],["PrizePicks|NHL"],iso(T+900000));
 const r2=L.diff(r1.state,[obs("b",{player:"p2"})],["PrizePicks|NHL"],iso(T+1800000));
 const st=L.replay(base,[{events:r1.events},{events:r2.events}]);
 for(const k of Object.keys(r2.state.offers)){const x=r2.state.offers[k],y=st.offers[k];
  a.equal(y.line,x.line);a.equal(y.removedAt,x.removedAt);a.equal(y.firstSeenAt,x.firstSeenAt);a.equal(y.family,x.family);}
 a.deepEqual(Object.keys(st.families).sort(),Object.keys(r2.state.families).sort());
});

test("partner tuples exclude live, started and combo offers",()=>{
 a.equal(L.fromPartnerTuple("NHL",tuple("x",{status:"in_progress"}),COLUMNS,iso(T)),null);
 a.equal(L.fromPartnerTuple("NHL",tuple("x"),COLUMNS,iso(Date.parse(start)+1)),null);
 a.ok(L.fromPartnerTuple("NHL",tuple("x"),COLUMNS,iso(T)));
});

test("watcher seeds, then records only new offers; failed sources are not removals; windows skip",async()=>{
 const arc=memArchive();let board=[tuple("a")],calls=0,fail=false;
 const pullPartner=async l=>{calls++;if(fail||l.sport!=="NHL")throw Error("NHL partner endpoint HTTP 503 after 1 attempts");return {rows:board,receivedAt:iso(T)};};
 const pullUnderdog=async()=>{throw Error("native_source_unavailable");};
 let r=await W.run(arc,{pause:async()=>{},now:()=>T,pullPartner,pullUnderdog});
 a.equal(r.status,"seeded_baseline");a.equal(r.offers,1);a.equal(r.paidRequests,0);
 board=[tuple("a"),tuple("b",{player:"p2"})];
 r=await W.run(arc,{pause:async()=>{},now:()=>T+900000,pullPartner,pullUnderdog});
 a.equal(r.status,"recorded");a.equal(r.newOffers,1);a.equal(r.newFamilies,1);a.equal(r.afterGapMinutes,null);
 fail=true;r=await W.run(arc,{pause:async()=>{},now:()=>T+1800000,pullPartner,pullUnderdog});
 a.equal(r.status,"all_sources_unavailable");
 fail=false;board=[tuple("b",{player:"p2"})];
 r=await W.run(arc,{pause:async()=>{},now:()=>T+2700000,pullPartner,pullUnderdog});
 a.deepEqual(r.summary["PrizePicks|NHL"],{new_offer:0,newFamily:0,line_change:0,removed:1,reposted:0});
 const before=calls;
 r=await W.run(arc,{pause:async()=>{},now:()=>Date.parse("2026-12-15T14:00:00Z"),pullPartner,pullUnderdog});
 a.equal(r.status,"protected_window_skip");a.equal(calls,before);
 // NBA is polled from the partner feed (owner decision Dec 14 2026).
 a.ok(W.PARTNER.some(l=>l.sport==="NBA"&&l.leagueId===7));
});

test("next Pacific day carries yesterday's state, so yesterday's offers are not new",async()=>{
 const arc=memArchive(),pullUnderdog=async()=>{throw Error("x");};
 const T2=Date.parse("2026-12-15T20:00:00Z"),later=iso(T2+6*3600000);
 const rows=[tuple("a"),tuple("z",{player:"p9"}),tuple("old",{player:"p8"})].map((t,i)=>{const x=[...t];if(i<2)x[COLUMNS.indexOf("eventStartsAt")]=later;return x;});
 await W.run(arc,{pause:async()=>{},now:()=>T,pullPartner:async l=>{if(l.sport!=="NHL")throw Error("x");return {rows:[rows[0],rows[2]],receivedAt:iso(T)};},pullUnderdog});
 rows.pop();
 const r=await W.run(arc,{pause:async()=>{},now:()=>T2,pullPartner:async l=>{if(l.sport!=="NHL")throw Error("x");return {rows,receivedAt:iso(T2)};},pullUnderdog});
 a.equal(r.newOffers,1);a.equal(r.afterGapMinutes,1260);
 const ev=JSON.parse(await arc.read(W.eventKey("2026-12-15",0))).events.find(e=>e.type==="new_offer");a.equal(ev.afterGapMinutes,1260);
 const base=JSON.parse(await arc.read(W.baseKey("2026-12-15")));a.equal(base.carriedFrom,"2026-12-14");a.equal(base.seeded,false);
});

test("early rows use the morning freeze rule and probabilities",()=>{
 const clock=iso(T),o={platform:"PrizePicks",sport:"NFL",market:"rushing_yards",offerId:"o1",playerId:"pl",eventId:"ev",team:"BUF",opponent:"NYJ",
  startAt:start,period:"full_game",line:4,tier:"standard",sides:["Higher","Lower"]};
 const h=[0,1,2,3,4,5,6,7,8].map((value,i)=>({...o,eventId:"old-"+i,value,startAt:"2026-11-"+String(i+1).padStart(2,"0")+"T18:00:00Z",availableAt:"2026-11-16T18:00:00Z"}));
 const ref=frame([o],h,{clock,obs:clock,sourceDigest:hash("x"),source:"t",slot:"06",date:"2026-12-14",trigger:"schedule",revision:"0".repeat(40)});
 const got=S.earlyRows([o,{...o,offerId:"g",tier:"goblin",sides:["Higher"]},{...o,offerId:"few",playerId:"new"}],h,clock);
 a.deepEqual(got.rows[0].probability,ref.rows[0].probability);a.deepEqual(got.rows[0].baseline,ref.rows[0].baseline);
 a.equal(got.rows[0].slot,"early");a.equal(got.rows.length,2);a.equal(got.states.insufficient_prior_appearances,1);
});

test("pending skips handled, started and future-clock events; toOffers keeps first-seen provenance",async()=>{
 const arc=memArchive(),e={type:"new_offer",newFamily:true,at:iso(T-60000),observedAt:iso(T-61000),platform:"PrizePicks",sport:"NHL",offerId:"a",startAt:start,source:tuple("a")};
 await arc.putIfAbsent(W.eventKey("2026-12-14",0),Buffer.from(JSON.stringify({events:[e,{...e,offerId:"b"},{...e,offerId:"late",startAt:iso(T+60000)},{...e,offerId:"future",at:iso(T+60000)}]})));
 await arc.putIfAbsent("morning/early-line-v1/2026-12-14/scores/index/0.json",Buffer.from(JSON.stringify({handled:[JSON.stringify(["PrizePicks","NHL","b"])]})));
 const p=await S.pending(arc,T);a.deepEqual(p.map(x=>x.offerId),["a"]);
 const r=S.toOffers(p,{fromPartner:(sport,rows)=>rows.map(()=>({offerId:"a",identity:{sport}})),underdogOffers:()=>[],
  exactOffers:(offers,sport,ids,at,platform)=>offers.map(o=>({offerId:o.offerId,platform,sport})),identities:()=>[],at:iso(T)});
 a.equal(r.offers.length,1);a.equal(r.offers[0].firstSeenAt,e.at);a.equal(r.offers[0].lineObservedAt,e.observedAt);a.equal(r.offers[0].newFamily,true);
});

test("partner league reads are spaced out, not retried",async()=>{
 const waits=[],r=await W.pollBoards({now:()=>T,pause:async ms=>{waits.push(ms);},pullPartner:async(l,o)=>{a.equal(o.maxAttempts,1);throw Error("HTTP 429");},pullUnderdog:async()=>{throw Error("x");}});
 a.deepEqual(waits,[15000,15000]);a.ok(r.scopes.filter(s=>s.scope.startsWith("PrizePicks")).every(s=>s.status==="rate_limited"));
});

test("partner league order rotates every 15-minute slot",async()=>{
 const firsts=[];for(const t of [T,T+900000,T+1800000]){const seen=[];
  await W.pollBoards({now:()=>t,pause:async()=>{},pullPartner:async l=>{seen.push(l.sport);throw Error("HTTP 429");},pullUnderdog:async()=>{throw Error("x");}});firsts.push(seen[0]);}
 a.equal(new Set(firsts).size,3);
});

test("keeper polls on :12/:27/:42/:57, dispatches scoring and its successor, and yields to a live keeper",async()=>{
 const K=require("../scripts/early-line-keeper.cjs");
 a.equal(new Date(K.nextSlot(Date.parse("2026-12-15T01:12:00Z"))).toISOString(),"2026-12-15T01:27:00.000Z");
 a.equal(new Date(K.nextSlot(Date.parse("2026-12-15T01:57:30Z"))).toISOString(),"2026-12-15T02:12:00.000Z");
 a.equal(K.otherKeeper([{id:1,status:"in_progress",event:"workflow_dispatch"}],{self:2,predecessor:1}),false);
 a.equal(K.otherKeeper([{id:3,status:"in_progress",event:"schedule"}],{self:2,predecessor:1}),true);
 let t=Date.parse("2026-12-15T01:05:00Z");const dispatched=[],polls=[];
 const gh={runs:async()=>[],dispatch:async(f,i)=>{dispatched.push([f,i?.predecessor??null]);return true;}};
 const r=await K.keep({}, {gh,self:7,now:()=>t,sleep:async ms=>{t+=ms;},lifetime:60*60000,log:()=>{},
  watch:async()=>{polls.push(new Date(t).toISOString().slice(11,16));return {status:"recorded",newOffers:polls.length===2?3:0};}});
 a.deepEqual(polls,["01:05","01:12","01:27","01:42","01:57"]);
 a.deepEqual(dispatched,[["early-line-score.yml",null],["early-line-score.yml",null],["early-line-watch.yml","7"]]);
 a.equal(r.status,"handed_off");a.equal(r.polls,5);
 a.equal((await K.keep({}, {gh:{runs:async()=>[{id:9,status:"queued",event:"schedule"}]},self:7})).status,"keeper_already_running");
});

test("score batch is bounded: soonest game first, the rest stay pending and are not marked handled",async()=>{
 const ev=(id,startH,atM)=>({type:"new_offer",at:iso(T-atM*60000),observedAt:iso(T-atM*60000),platform:"PrizePicks",sport:"NHL",offerId:id,startAt:iso(T+startH*3600000),source:tuple(id)});
 const todo=[ev("late",9,5),ev("soon-b",2,3),ev("soon-a",2,4),ev("mid",4,1)];
 const b=S.batch(todo,2);a.deepEqual(b.now.map(x=>x.offerId),["soon-a","soon-b"]);a.equal(b.deferred,2);
 a.equal(S.batch(todo,0).now.length,4);a.equal(S.batch(todo).deferred,0);
 // run(): only the batch is written to the handled index; the deferred events are still pending afterwards.
 const arc=memArchive();await arc.putIfAbsent(W.eventKey("2026-12-14",0),Buffer.from(JSON.stringify({events:todo})));
 const seen=[];const r=await S.run(arc,{now:()=>T,maxPending:2,progress:x=>seen.push(x.stage)});
 a.equal(r.status,"early_forecasts_frozen");a.equal(r.pending,4);a.equal(r.batch,2);a.equal(r.deferred,2);a.equal(seen[0],"pending");
 a.deepEqual((await S.pending(arc,T)).map(x=>x.offerId).sort(),["late","mid"]);
});

test("parallel model jobs: same fixed clock, combine merges and only then marks the batch handled",async()=>{
 const ev=(id,startH)=>({type:"new_offer",at:iso(T-60000),observedAt:iso(T-60000),platform:"PrizePicks",sport:"NHL",offerId:id,startAt:iso(T+startH*3600000),source:tuple(id)});
 const arc=memArchive();await arc.putIfAbsent(W.eventKey("2026-12-14",0),Buffer.from(JSON.stringify({events:[ev("x",3),ev("y",5)]})));
 const at=iso(T),later=()=>T+3600000;
 // A missing worker: combine throws and nothing is handled.
 for(const m of ["v1","v2","v3"])a.equal((await S.run(arc,{at,now:later,models:m})).status,"early_line_worker_written");
 await a.rejects(S.run(arc,{at,now:later,combine:"v1;v2;v3;v4"}),/early_line_worker_missing/);
 a.equal((await S.pending(arc,T)).length,2);
 a.equal((await S.run(arc,{at,now:later,models:"v4"})).status,"early_line_worker_written");
 const r=await S.run(arc,{at,now:later,combine:"v1;v2;v3;v4"});
 a.equal(r.status,"early_forecasts_frozen");a.equal(r.batch,2);a.equal((await S.pending(arc,T)).length,0);
 await a.rejects(S.run(arc,{at:"bad",models:"v1"}),/early_line_at_invalid/);
 a.throws(()=>S.modelList("v5"),/early_line_models_invalid/);a.throws(()=>S.groupList("v1;v2;v3"),/early_line_combine_groups_invalid/);
});

test("mergeWorkers takes each model from its own job and rejects workers that saw different rows",()=>{
 const row=(p,ab=null)=>({platform:"PrizePicks",sport:"NHL",offerId:"o",line:1.5,frozenModel:0.5,pHigher:p,v5Abstain:ab});
 const w=(models,p,ab)=>({kind:"early_line_score_work_v1",models,todo:["k"],rows:[row(p,ab)],modelStatus:Object.fromEntries(models.map(m=>[m,"scored"])),stages:{},v5WeightsFrom:models.includes("v4")?"t":null});
 const g=[["v1"],["v2"],["v3"],["v4"]];
 const m=S.mergeWorkers([w(["v1"],{v1:0.1}),w(["v2"],{v2:0.2}),w(["v3"],{v3:0.3}),w(["v4"],{v4:0.4,v5:0.45},false)],g,["k"]);
 a.deepEqual(m.rows[0].pHigher,{v1:0.1,v2:0.2,v3:0.3,v4:0.4,v5:0.45});a.equal(m.rows[0].v5Abstain,false);a.equal(m.weightsFrom,"t");
 a.deepEqual(m.status,{v1:"scored",v2:"scored",v3:"scored",v4:"scored"});
 const bad=w(["v2"],{v2:0.2});bad.rows[0].line=2.5;
 a.throws(()=>S.mergeWorkers([w(["v1"],{v1:0.1}),bad,w(["v3"],{}),w(["v4"],{})],g,["k"]),/early_line_worker_mismatch/);
 a.throws(()=>S.mergeWorkers([w(["v1"],{v1:0.1}),w(["v2"],{}),w(["v3"],{}),w(["v4"],{})],g,["other"]),/early_line_worker_mismatch/);
});
test("an offer first seen before the latest roster refresh still matches at the forecast clock",()=>{
 const {exactOffers}=require("../scripts/morning-paper-research.cjs"),at="2026-12-23T07:51:53.000Z",startAt="2026-12-24T00:00:00.000Z";
 const packet=observedAt=>[{sport:"NBA",source:"Independent event roster test",eventId:"e1",startAt,observedAt,teams:[{code:"BOS"},{code:"NYK"}],roster:[{playerId:"1",name:"Alpha One",team:"BOS",position:"G"}]}];
 const e={type:"new_offer",platform:"PrizePicks",sport:"NBA",offerId:"a",at:"2026-12-23T03:00:00.000Z",observedAt:"2026-12-23T03:00:00.000Z",startAt,source:[]};
 const go=events=>S.toOffers([e],{fromPartner:(sport,rows,observedAt)=>[{offerId:"a",providerPlayerId:"p",providerEventId:"g",identity:{sport,player:"Alpha One",team:"BOS",opponent:"NYK",startAt,observedAt},market:"rebounds",period:"full_game",line:4.5,tier:"standard",sides:["Higher","Lower"]}],
  underdogOffers:()=>[],exactOffers,identities:()=>events,at});
 const r=go(packet("2026-12-23T06:00:00.000Z"));
 a.equal(r.offers.length,1);a.equal(r.offers[0].lineObservedAt,e.observedAt);a.equal(r.offers[0].firstSeenAt,e.at);
 // A packet read back after the forecast clock is still never used.
 a.deepEqual(go(packet("2026-12-23T07:52:00.000Z")).states,{identity_not_resolved:1});
});
