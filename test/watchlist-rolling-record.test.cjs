"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const R=require("../scripts/goblin-watchlist-record.cjs");
const start="2026-12-15T18:00:00.000Z",late="2026-12-16T03:00:00.000Z";
const m=(id,extra={})=>({offerId:id,sport:"NBA",player:"Fixture "+id,team:"AAA",opponent:"BBB",market:"points",line:10.5,side:"Higher",gameStartAt:start,score:0.5,sourceDigest:"a".repeat(64),observedAt:"2026-12-15T14:00:00.000Z",...extra});
const fin=(p,value,startAt=start)=>({sport:"NBA",market:"points",playerId:p,eventId:"e"+startAt,startAt,availableAt:"2026-12-16T06:00:00.000Z",value,officialFinal:true});
const ids=new Map([["1",{playerId:"p1",eventId:"e"+start,startAt:start}],["2",{playerId:"p2",eventId:"e"+start,startAt:start}],["3",{playerId:"p3",eventId:"e"+start,startAt:start}],["4",{playerId:"p4",eventId:"e"+late,startAt:late}]]);
const picks=[m("1"),m("2"),m("3"),m("4",{gameStartAt:late,team:"CCC",opponent:"DDD"}),m("5")];
const memory=()=>{const store=new Map();return {store,putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)??null};};
test("pending picks are classified: not started, awaiting final, final overdue, grading error",()=>{
 const soon="2026-12-16T09:00:00.000Z",six=[...picks,m("6",{gameStartAt:soon})],ids6=new Map([...ids,["6",{playerId:"p6",eventId:"e"+soon,startAt:soon}]]);
 const g=R.gradePicks(six,ids6,[fin("p1",12)],Date.parse("2026-12-16T07:00:00Z"));
 a.deepEqual(g.map(x=>x.pendingKind??x.outcome),["hit","final_overdue","final_overdue","awaiting_final","grading_error","not_started"]);
 const items=R.recordItems("2026-12-15",g,"goblin",{mode:"provisional",fresh:g.filter(x=>x.outcome==="hit")});
 a.match(items[0].content,/Pending: 1 not started · 1 awaiting official final · 2 official final overdue · 1 grading errors/);
 a.doesNotMatch(items[0].content,/stats missing/);
});
test("plan: provisional at 08:00 PT (even all pending), updates only for new settles, immediate final",()=>{
 const open=Date.parse("2026-12-16T16:05:00Z"),empty={reported:new Set(),done:0,final:false};
 const allPending=R.gradePicks(picks,ids,[],open);
 a.equal(R.plan("2026-12-15",allPending,empty,Date.parse("2026-12-16T15:30:00Z")).mode,null);
 const p0=R.plan("2026-12-15",allPending,empty,open);a.equal(p0.mode,"provisional");a.equal(p0.fresh.length,0);
 const it0=R.recordItems("2026-12-15",allPending,"standard",{mode:"provisional",fresh:[]});
 a.equal(it0.length,1);a.match(it0[0].content,/Standard Watchlist provisional record/);a.match(it0[0].content,/⏳ 5 pending/);
 a.equal(R.plan("2026-12-15",allPending,{reported:new Set(),done:1,final:false},open).mode,null);// no-op repeat
 const g=R.gradePicks(picks,ids,[fin("p1",12)],open);
 const u=R.plan("2026-12-15",g,{reported:new Set(),done:1,final:false},open);a.equal(u.mode,"update");a.equal(u.fresh.length,1);
 // A same-day slate that finishes early posts its final at once, before 08:00 the next day.
 const done=R.gradePicks([m("1")],ids,[fin("p1",12)],Date.parse("2026-12-16T07:00:00Z"));
 a.equal(R.plan("2026-12-15",done,empty,Date.parse("2026-12-16T07:00:00Z")).mode,"final");
 a.equal(R.plan("2026-12-15",done,{reported:new Set(),done:2,final:true},open).mode,null);
});
test("revision IDs cover outcomes: a changed grade with the same pick keys gets new IDs; same state reuses IDs",()=>{
 const open=Date.parse("2026-12-16T16:05:00Z");
 const g1=R.gradePicks([m("1")],ids,[fin("p1",12)],open),g2=R.gradePicks([m("1")],ids,[fin("p1",9)],open);
 const i1=R.recordItems("2026-12-15",g1,"goblin",{mode:"update",fresh:g1}),i2=R.recordItems("2026-12-15",g2,"goblin",{mode:"update",fresh:g2});
 a.notDeepEqual(i1.map(x=>x.id),i2.map(x=>x.id));
 a.deepEqual(R.recordItems("2026-12-15",g1,"goblin",{mode:"update",fresh:g1}).map(x=>x.id),i1.map(x=>x.id));
 const orig=R.recordItems("2026-12-15",g1,"goblin"),rev=R.recordItems("2026-12-15",g1,"goblin",{revised:true});
 a.ok(rev.every(x=>!orig.some(y=>y.id===x.id)));a.match(rev[0].content,/final record \(revision\)/);a.match(rev[0].content,/earlier grades are unchanged/);
});
async function runWith(arch,now,idMap,finals,send,extra={}){
 const d={discover:async()=>[],history:()=>finals,root:".",...extra};
 // resolveIdentities is module-internal; give it fixture identities through the deps it calls.
 d.discover=async()=>[{platform:"PrizePicks",sport:"NBA",r:{sha256:"a".repeat(64),observedAt:"2026-12-15T14:00:00.000Z"},d:{rows:[1]}}];
 d.asOfIdentity=async()=>({events:[]});d.convert=()=>[];d.exactOffers=()=>[...idMap].map(([offerId,v])=>({offerId,...v}));
 return R.run(arch,now,d,{send});
}
test("run: provisional, partial send across a new grade resumes the stored plan, then update, final, closed",async()=>{
 const arch=memory();
 await R.recordPosts(arch,"2026-12-15",[m("1"),m("2"),m("3",{tier:"standard"})],Date.parse(start)-3600000);
 const idMap=new Map([["1",ids.get("1")],["2",ids.get("2")],["3",ids.get("3")]]);
 const sent=[];let budget=Infinity;
 const send=async(r,items)=>{const ok=items.slice(0,budget);for(const it of ok)if(!sent.includes(it.id))sent.push(it.id);return ok.length===items.length;};
 const t1=Date.parse("2026-12-16T16:05:00Z");
 // Goblin gets a partial send (budget 1 of 2 parts); Standard is all pending and gets a counts-only provisional.
 budget=1;await runWith(arch,t1,idMap,[fin("p1",12)],send);
 const st1=await R.readState(arch,"2026-12-15","goblin");a.equal(st1.plans,1);a.equal(st1.done,0);a.ok(st1.open);
 const planned=st1.open.items.map(x=>x.id);
 // A new grade arrives before the plan is finished: the run resumes the stored plan exactly, plans nothing new.
 budget=Infinity;const log2=await runWith(arch,t1+3600000,idMap,[fin("p1",12),fin("p2",8)],send);
 a.ok(log2.some(x=>x.status==="record_plan_resumed"&&x.tier==="goblin"));
 a.ok(planned.every(id=>sent.includes(id)));
 const st2=await R.readState(arch,"2026-12-15","goblin");a.equal(st2.plans,1);a.equal(st2.done,1);
 // Next run: update for p2 only.
 await runWith(arch,t1+7200000,idMap,[fin("p1",12),fin("p2",8)],send);
 const st3=await R.readState(arch,"2026-12-15","goblin");a.equal(st3.done,2);a.equal(st3.final,true);// both settled: final
 // Old date stays open past midnight and closes only after the final.
 a.ok(R.openDates(Date.parse("2026-12-17T16:00:00Z")).includes("2026-12-15"));
 const sentBefore=sent.length;
 const log4=await runWith(arch,Date.parse("2026-12-17T17:00:00Z"),idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);
 a.ok(log4.some(x=>x.status==="record_plan_confirmed"&&x.tier==="standard"));
 const stS=await R.readState(arch,"2026-12-15","standard");a.equal(stS.final,true);
 const n=sent.length;await runWith(arch,Date.parse("2026-12-17T18:00:00Z"),idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);
 a.equal(sent.length,n);a.ok(n>sentBefore);// closed: no repeats
});
test("run: unresolved identity stays fail-closed; legacy partial dates only get a labelled final revision",async()=>{
 const arch=memory();
 await R.recordPosts(arch,"2026-12-15",[m("1"),m("9")],Date.parse(start)-3600000);
 const idMap=new Map([["1",ids.get("1")]]),sent=[];
 const send=async(r,items)=>{sent.push(...items);return true;};
 const log=await runWith(arch,Date.parse("2026-12-16T16:05:00Z"),idMap,[fin("p1",12)],send);
 a.ok(log.some(x=>x.status==="record_identity_unresolved_suppressed"));a.equal(sent.length,0);
 const arch2=memory();await R.recordPosts(arch2,"2026-12-15",[m("1"),m("2")],Date.parse(start)-3600000);
 const id2=new Map([["1",ids.get("1")],["2",ids.get("2")]]);
 const legacy={legacyClaimed:async()=>true};
 await runWith(arch2,Date.parse("2026-12-16T16:05:00Z"),id2,[fin("p1",12)],send,legacy);
 a.equal(sent.length,0);// no provisional on top of the old partial record
 await runWith(arch2,Date.parse("2026-12-16T18:05:00Z"),id2,[fin("p1",12),fin("p2",8)],send,legacy);
 a.ok(sent.length>0&&/final record \(revision\)/.test(sent[0].content));
});

test("a confirmed provisional record accepts newly settled picks before the next 08:00 PT gate",()=>{
 const now=Date.parse("2026-12-17T13:45:00Z"); // 05:45 PT, outside protected capture
 const g=R.gradePicks([m("1"),m("2"),m("3")],ids,[fin("p1",12),fin("p2",8)],now);
 const state={reported:new Set([R.pickKey(g[0])]),done:1,final:false};
 const p=R.plan("2026-12-15",g,state,now);
 a.equal(p.mode,"update");a.deepEqual(p.fresh.map(x=>x.offerId),["2"]);
 a.equal(R.plan("2026-12-15",g,{reported:new Set(g.slice(0,2).map(R.pickKey)),done:2,final:false},now).mode,null);
 a.equal(R.plan("2026-12-15",g,{reported:new Set(),done:0,final:false},now).mode,null);
});

test("unresolved posted dates remain eligible after the seven-day boundary and close without duplicate sends",async()=>{
 const arch=memory();
 await R.recordPosts(arch,"2026-12-15",[m("1"),m("2"),m("3",{tier:"standard"})],Date.parse(start)-3600000);
 const idMap=new Map([ ["1",ids.get("1")],["2",ids.get("2")],["3",ids.get("3")] ]);
 const sent=[];const send=async(r,items)=>{sent.push(...items.map(x=>x.id));return true;};
 // First record execution exactly at the old lookback boundary.
 await runWith(arch,Date.parse("2026-12-22T16:05:00Z"),idMap,[fin("p1",12),fin("p3",11)],send);
 a.equal((await R.readState(arch,"2026-12-15","standard")).final,true);
 a.equal((await R.readState(arch,"2026-12-15","goblin")).final,false);
 const n=sent.length;
 // The next day Dec 15 is outside the seven-day window. Its late final still gets a revision.
 const log=await runWith(arch,Date.parse("2026-12-23T13:45:00Z"),idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);
 a.ok(log.some(x=>x.date==="2026-12-15"&&x.tier==="goblin"&&x.status==="record_plan_confirmed"));
 a.equal((await R.readState(arch,"2026-12-15","goblin")).final,true);
 a.ok(sent.length>n);a.equal(new Set(sent).size,sent.length);
 const n2=sent.length;
 await runWith(arch,Date.parse("2026-12-24T16:05:00Z"),idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);
 a.equal(sent.length,n2);
});

test("first migration can find an older posted date after it falls out of the short scan",async()=>{
 const arch=memory();await R.recordPosts(arch,"2026-12-15",[m("1")],Date.parse(start)-3600000);
 const log=await runWith(arch,Date.parse("2026-12-23T16:05:00Z"),new Map([["1",ids.get("1")]]),[fin("p1",12)],async()=>true);
 a.ok(log.some(x=>x.date==="2026-12-15"&&x.status==="record_plan_confirmed"));
 a.equal((await R.readState(arch,"2026-12-15","goblin")).final,true);
});

test("pending date checkpoints are immutable, previews do not write, and corruption fails closed",async()=>{
 const arch=memory(),now=Date.parse("2026-12-20T16:05:00Z"),deps={};
 const failSend=async()=>{throw Error("unexpected_send");};
 await R.run(arch,now,deps,{send:failSend,preview:true});a.equal(arch.store.size,0);
 await R.run(arch,now,deps,{send:failSend});
 const k="morning/goblin-watchlist-reports/pending-dates-v1/2026-12-20.json",first=arch.store.get(k);
 a.deepEqual(JSON.parse(first),{kind:"watchlist_pending_dates_v1",date:"2026-12-20",pendingDates:[]});
 await R.run(arch,now+3600000,deps,{send:failSend});a.equal(arch.store.get(k),first);
 arch.store.set(k,Buffer.from(JSON.stringify({kind:"watchlist_pending_dates_v1",date:"2026-12-20",pendingDates:["2026-12-21"]})));
 await a.rejects(R.run(arch,now,deps,{send:failSend}),/watchlist_pending_index_invalid/);
});

test("a missing checkpoint beyond the bounded migration window is an explicit error",async()=>{
 const arch=memory();
 await a.rejects(R.run(arch,Date.parse("2027-01-20T16:05:00Z"),{},{send:async()=>{throw Error("unexpected_send");}}),/watchlist_pending_index_gap/);
 a.equal(arch.store.size,0);
});

test("a malformed done receipt never closes a date or removes it from follow-up",async()=>{
 const arch=memory(),date="2026-12-15",now=Date.parse("2026-12-16T16:05:00Z");
 const g=R.gradePicks([m("1")],ids,[fin("p1",12)],now),p={mode:"final",fresh:g};
 await R.savePlan(arch,date,"goblin",0,p,R.recordItems(date,g),now);
 arch.store.set(R.REPORTS+date+"/goblin/done/0.json",Buffer.from(JSON.stringify({kind:"watchlist_report_done_v1",date,tier:"standard",n:0,confirmedAt:new Date(now).toISOString()})));
 await a.rejects(R.readState(arch,date,"goblin"),/watchlist_report_done_invalid/);
});

test("delivery labels: a capped or partly confirmed plan is never reported as delivered",()=>{
 const o=(sent,alreadyClaimed,extra={})=>({sent,alreadyClaimed,failed:0,unconfirmedClaims:0,...extra});
 a.equal(R.deliveryStatus(o(4,0),26),"record_delivery_partial");
 a.equal(R.deliveryStatus(o(0,4),26),"record_delivery_partial");
 a.equal(R.deliveryStatus(o(4,22),26),"record_delivered");
 a.equal(R.deliveryStatus(o(0,26),26),"record_already_delivered");
 a.equal(R.deliveryStatus(o(0,4,{protectedWindow:true}),26),"record_delivery_deferred_protected_window");
 a.equal(R.deliveryStatus(o(3,0,{failed:1}),26),"record_delivery_unconfirmed");
 a.equal(R.deliveryStatus(o(2,0,{unconfirmedClaims:1}),26),"record_delivery_unconfirmed");
});
test("priority: the most recent completed day first, older dates newest first, today last",()=>{
 a.deepEqual(R.priorityOrder(["2026-12-13","2026-12-15","2026-12-21","2026-12-22"],"2026-12-22"),["2026-12-21","2026-12-15","2026-12-13","2026-12-22"]);
 a.deepEqual(R.priorityOrder(["2026-12-13","2026-12-14"],"2026-12-22"),["2026-12-14","2026-12-13"]);
});
test("run: yesterday's record is sent before an older update, the checkpoint stays sorted, a time budget keeps unstarted dates",async()=>{
 const arch=memory(),now=Date.parse("2026-12-17T17:00:00Z");
 await R.recordPosts(arch,"2026-12-15",[m("1"),m("2")],Date.parse(start)-3600000);
 const s16="2026-12-16T18:00:00.000Z";
 await R.recordPosts(arch,"2026-12-16",[m("7",{gameStartAt:s16})],Date.parse(s16)-3600000);
 const idMap=new Map([["1",ids.get("1")],["2",ids.get("2")],["7",{playerId:"p7",eventId:"e"+s16,startAt:s16}]]);
 const order=[];const send=async(r,items)=>{order.push(r.date);return true;};
 const log=await runWith(arch,now,idMap,[fin("p1",12),fin("p7",3,s16)],send);
 a.deepEqual(order,["2026-12-16","2026-12-15"]);
 a.ok(log.some(x=>x.date==="2026-12-16"&&x.status==="record_plan_confirmed"));
 const cp=JSON.parse(arch.store.get(R.REPORTS+"pending-dates-v1/2026-12-17.json"));
 // Processed newest first, written sorted; Dec 16 closed during this run and is conservatively retained until tomorrow.
 a.deepEqual(cp.pendingDates,["2026-12-15","2026-12-16"]);
 // A spent budget starts no date and conservatively keeps every scope date in the checkpoint.
 const arch2=memory();await R.recordPosts(arch2,"2026-12-15",[m("1")],Date.parse(start)-3600000);
 const d={discover:async()=>{throw Error("unexpected_build");},history:()=>{throw Error("unexpected_build");},root:"."};
 const log2=await R.run(arch2,now,d,{send:async()=>{throw Error("unexpected_send");},deadline:0,clock:()=>1});
 a.ok(log2.every(x=>x.status==="record_deferred_time_budget"||x.status==="pending_dates_checkpoint_verified"));
 const cp2=JSON.parse(arch2.store.get(R.REPORTS+"pending-dates-v1/2026-12-17.json")).pendingDates;
 a.ok(cp2.includes("2026-12-15"));a.deepEqual(cp2,[...cp2].sort());
});
test("not-ready labels: a confirmed final tier and a held legacy partial date are named, not 'not ready'",async()=>{
 const arch=memory();
 await R.recordPosts(arch,"2026-12-15",[m("1"),m("2"),m("3",{tier:"standard"})],Date.parse(start)-3600000);
 const idMap=new Map([["1",ids.get("1")],["2",ids.get("2")],["3",ids.get("3")]]),send=async()=>true;
 const t=Date.parse("2026-12-16T16:05:00Z");
 await runWith(arch,t,idMap,[fin("p3",11)],send,{legacyClaimed:async()=>false});// Standard final; Goblin provisional
 const log=await runWith(arch,t+3600000,idMap,[fin("p3",11)],send);
 a.ok(log.some(x=>x.tier==="standard"&&x.status==="record_final_confirmed"));
 a.ok(log.some(x=>x.tier==="goblin"&&x.status==="record_not_ready"));
 const arch2=memory();await R.recordPosts(arch2,"2026-12-15",[m("1"),m("2")],Date.parse(start)-3600000);
 const log2=await runWith(arch2,t,idMap,[fin("p1",12)],send,{legacyClaimed:async()=>true});
 a.ok(log2.some(x=>x.tier==="goblin"&&x.status==="record_legacy_partial_held"&&x.legacyPartial===true));
});
test("NHL market/side counts: counts only by tier, market, line and posted side, with games, slates and Wilson intervals",()=>{
 const acc=new Map(),g=(o,extra)=>({sport:"NHL",market:"powerPlayPoints",line:0.5,side:"Lower",gameStartAt:start,team:"AAA",opponent:"BBB",outcome:o,...extra});
 R.marketSideAdd(acc,"2026-12-15","goblin",[g("hit"),g("hit",{team:"BBB",opponent:"AAA"}),g("miss",{gameStartAt:late,team:"CCC",opponent:"DDD"}),
  g("pending",{pendingKind:"final_overdue"}),g("hit",{market:"assists"}),g("hit",{sport:"NBA",market:"assists"}),g("hit",{market:"points"})]);
 R.marketSideAdd(acc,"2026-12-16","goblin",[g("push")]);
 const s=R.marketSideSummary(acc,new Set(["2026-12-16","2026-12-15"]));
 a.equal(s.countsOnly,true);a.deepEqual(s.datesGraded,["2026-12-15","2026-12-16"]);a.deepEqual(s.absent,["powerPlayAssists"]);
 const ppp=s.rows.find(r=>r.market==="powerPlayPoints");
 a.deepEqual({...ppp,hitRateWilson95:undefined},{tier:"goblin",market:"powerPlayPoints",line:0.5,side:"Lower",decided:3,hit:2,miss:1,push:1,pending:1,
  pendingKinds:{final_overdue:1},games:2,slates:2,hitRateWilson95:undefined});
 a.deepEqual(ppp.hitRateWilson95,R.wilson(2,3));a.ok(ppp.hitRateWilson95[0]<2/3&&ppp.hitRateWilson95[1]>2/3);
 a.equal(s.rows.length,2);// NBA assists and NHL points are excluded
 for(const r of s.rows)for(const k of Object.keys(r))a.ok(!/player|offer|name|score|prob/i.test(k));
 a.equal(R.wilson(0,0),null);
});
test("run: the NHL market/side summary is logged once over graded dates",async()=>{
 const arch=memory(),now=Date.parse("2026-12-16T17:00:00Z");
 await R.recordPosts(arch,"2026-12-15",[m("1",{sport:"NHL",market:"powerPlayPoints",line:0.5,side:"Lower"})],Date.parse(start)-3600000);
 const log=await runWith(arch,now,new Map([["1",ids.get("1")]]),[{...fin("p1",0),sport:"NHL",market:"powerPlayPoints"}],async()=>true);
 const s=log.filter(x=>x.status==="nhl_market_side_counts");
 a.equal(s.length,1);// The NBA-only discovery fixture leaves this NHL pick unresolved, so it is counted as pending, never as a result.
 a.deepEqual(s[0].rows.map(r=>[r.market,r.side,r.decided,r.pending]),[["powerPlayPoints","Lower",0,1]]);a.deepEqual(s[0].datesGraded,["2026-12-15"]);
});
test("run: sport history is read once per run, lines stream as they happen, timing is counts-only",async()=>{
 const arch=memory(),now=Date.parse("2026-12-17T17:00:00Z"),s16="2026-12-16T18:00:00.000Z";
 await R.recordPosts(arch,"2026-12-15",[m("1"),m("2")],Date.parse(start)-3600000);
 await R.recordPosts(arch,"2026-12-16",[m("7",{gameStartAt:s16})],Date.parse(s16)-3600000);
 const idMap=new Map([["1",ids.get("1")],["2",ids.get("2")],["7",{playerId:"p7",eventId:"e"+s16,startAt:s16}]]);
 let calls=0;const finals=[fin("p1",12),fin("p7",3,s16)];
 const d={history:()=>{calls++;return finals;},root:".",discover:async()=>[{platform:"PrizePicks",sport:"NBA",r:{sha256:"a".repeat(64),observedAt:"2026-12-15T14:00:00.000Z"},d:{rows:[1]}}],
  asOfIdentity:async()=>({events:[]}),convert:()=>[],exactOffers:()=>[...idMap].map(([offerId,v])=>({offerId,...v}))};
 const streamed=[];
 const log=await R.run(arch,now,d,{send:async()=>true,onLog:x=>streamed.push(x)});
 a.equal(calls,1);// two dates, one sport
 a.deepEqual(streamed,log);
 const timing=log.filter(x=>x.status==="record_date_timing");
 a.deepEqual(timing.map(x=>x.date),["2026-12-16","2026-12-15"]);
 for(const t of timing){a.deepEqual(Object.keys(t.ms),["read_posts","read_state","resolve_identities","history"]);a.ok(Object.values(t.ms).every(Number.isFinite));}
});
test("run: a started date past the hard budget is deferred before its next phase and kept in the checkpoint",async()=>{
 const arch=memory(),now=Date.parse("2026-12-17T17:00:00Z");
 await R.recordPosts(arch,"2026-12-15",[m("1")],Date.parse(start)-3600000);
 const d={discover:async()=>{throw Error("unexpected_identity");},history:()=>{throw Error("unexpected_history");},root:"."};
 let t=0;const clock=()=>t++;// starts before the soft deadline, then passes the hard one
 const log=await R.run(arch,now,d,{send:async()=>{throw Error("unexpected_send");},deadline:100,hardDeadline:1,clock});
 a.ok(log.some(x=>x.status==="record_deferred_time_budget"&&x.date==="2026-12-15"&&x.phase==="resolve_identities"));
 a.ok(JSON.parse(arch.store.get(R.REPORTS+"pending-dates-v1/2026-12-17.json")).pendingDates.includes("2026-12-15"));
});
test("run: identity resolution stops between capture groups once the hard budget is spent (no partial grading)",async()=>{
 const arch=memory(),now=Date.parse("2026-12-17T17:00:00Z");
 await R.recordPosts(arch,"2026-12-15",[m("1"),m("2",{observedAt:"2026-12-15T15:00:00.000Z"})],Date.parse(start)-3600000);
 let t=0,groups=0;const clock=()=>t;
 const d={discover:async()=>[{platform:"PrizePicks",sport:"NBA",r:{sha256:"a".repeat(64),observedAt:"2026-12-15T14:00:00.000Z"},d:{rows:[1]}},{platform:"PrizePicks",sport:"NBA",r:{sha256:"a".repeat(64),observedAt:"2026-12-15T15:00:00.000Z"},d:{rows:[1]}}],
  asOfIdentity:async()=>{groups++;t=20;return {events:[]};},convert:()=>[],exactOffers:()=>[],history:()=>{throw Error("unexpected_history");},root:"."};
 const log=await R.run(arch,now,d,{send:async()=>{throw Error("unexpected_send");},deadline:100,hardDeadline:10,clock});
 a.equal(groups,1);// the second archived group is never started
 a.ok(log.some(x=>x.status==="record_deferred_time_budget"&&x.date==="2026-12-15"&&x.phase==="resolve_identities"));
 a.ok(!log.some(x=>x.status==="record_not_ready"||x.status==="record_planned"));
 a.ok(JSON.parse(arch.store.get(R.REPORTS+"pending-dates-v1/2026-12-17.json")).pendingDates.includes("2026-12-15"));
});
test("readManifests: windowed reads return the contiguous prefix in order and the append cursor continues after it",async()=>{
 const mem=memory(),date="2026-12-15",put=(n,id)=>mem.store.set(R.PREFIX+date+"/"+n+".json",Buffer.from(JSON.stringify({kind:"goblin_watchlist_posts_v1",date,postedAt:start,members:[m(id)]})+"\n"));
 for(let n=0;n<20;n++)put(n,String(n));put(21,"after-gap");// index 20 missing: 21 must not be read into the record
 const got=await R.readManifests(mem,date);
 a.deepEqual(got.map(x=>x.n),[...Array(20).keys()]);a.deepEqual(got.map(x=>x.members[0].offerId),[...Array(20).keys()].map(String));
 a.equal((await R.readPosts(mem,date)).length,20);
 a.equal(await R.recordPosts(mem,date,[m("new")],start),20);
 mem.store.set(R.PREFIX+date+"/3.json",Buffer.from("{}"));
 await a.rejects(R.readManifests(mem,date),/watchlist_manifest_invalid/);
});
test("resolveIdentities: one as-of identity read per observation clock",async()=>{
 const obs="2026-12-15T14:00:00.000Z",ps=[m("1",{sport:"NBA",sourceDigest:"a".repeat(64)}),m("2",{sport:"NHL",sourceDigest:"b".repeat(64)})];
 let calls=0;const rows={rows:[]};
 const deps={discover:async()=>ps.map(p=>({platform:"PrizePicks",sport:p.sport,r:{sha256:p.sourceDigest,observedAt:obs},d:rows})),convert:()=>[],
  exactOffers:()=>[],asOfIdentity:async()=>(calls++,{events:[]})};
 const out=await R.resolveIdentities(memory(),ps,deps,"2026-12-15",Date.parse("2026-12-15T20:00:00Z"));
 a.equal(out.size,0);a.equal(calls,1);
});
test("resolveIdentities: every clock in one call shares one identity file cache",async()=>{
 const ps=[m("1",{sport:"NBA",sourceDigest:"a".repeat(64),observedAt:"2026-12-15T14:00:00.000Z"}),m("2",{sport:"NHL",sourceDigest:"b".repeat(64),observedAt:"2026-12-15T17:00:00.000Z"})];
 const seen=[];
 const deps={discover:async()=>ps.map(p=>({platform:"PrizePicks",sport:p.sport,r:{sha256:p.sourceDigest,observedAt:p.observedAt},d:{rows:[]}})),convert:()=>[],
  exactOffers:()=>[],asOfIdentity:async(_a,_t,o)=>(seen.push(o?.fileCache),{events:[]})};
 await R.resolveIdentities(memory(),ps,deps,"2026-12-15",Date.parse("2026-12-15T20:00:00Z"));
 a.equal(seen.length,2);a.ok(seen[0] instanceof Map);a.equal(seen[1],seen[0]);
 const again=[];deps.asOfIdentity=async(_a,_t,o)=>(again.push(o?.fileCache),{events:[]});
 await R.resolveIdentities(memory(),ps,deps,"2026-12-15",Date.parse("2026-12-15T20:00:00Z"));
 a.notEqual(again[0],seen[0]);
});
test("resolveIdentities: counts-only sub-step stats never change the identity map",async()=>{
 const obs="2026-12-15T14:00:00.000Z",ps=[m("1",{sport:"NBA",sourceDigest:"a".repeat(64)}),m("2",{sport:"NHL",sourceDigest:"b".repeat(64)})];
 const deps={discover:async()=>ps.map(p=>({platform:"PrizePicks",sport:p.sport,r:{sha256:p.sourceDigest,observedAt:obs},d:{rows:[]}})),convert:()=>[],
  exactOffers:(rows,sport)=>[{offerId:"o-"+sport,playerId:"p",eventId:"e",startAt:obs}],asOfIdentity:async()=>({events:[]})};
 const now=Date.parse("2026-12-15T20:00:00Z"),stats={};
 const plain=await R.resolveIdentities(memory(),ps,deps,"2026-12-15",now);
 const timed=await R.resolveIdentities(memory(),ps,deps,"2026-12-15",now,()=>false,stats);
 a.deepEqual([...timed],[...plain]);
 a.equal(stats.groups,2);a.equal(stats.discoverHits,2);a.equal(stats.identityReads,1);a.equal(stats.findArchivedCalls,undefined);
 for(const k of ["discoverMs","identityMs","matchMs"])a.ok(Number.isFinite(stats[k])&&stats[k]>=0,k);
});
// Handoff cm-20261224-watchlist-record-dnp-voids: participation settlements close DNP and verified-zero picks.
const pv=(playerId,extra={})=>({sport:"NBA",playerId,eventId:"e"+start,startAt:start,market:"rebounds",outcome:"void",settlement:{rule:"prizepicks_dnp_removed_regardless_of_side",reason:"did_not_play",resolvedAt:"2026-12-16T08:00:00.000Z"},...extra});
const pz=(playerId,market,extra={})=>({sport:"NBA",playerId,eventId:"e"+start,startAt:start,market,outcome:"lower",actual:0,settlement:{rule:"participated_stat_absent_from_complete_official_final_is_zero",reason:"participated_no_stat_recorded",verification:"espn_category_absent_team_total_reconciled",resolvedAt:"2026-12-16T08:00:00.000Z"},...extra});
test("participation: a DNP void is a player-game fact, a verified zero only settles the same market",()=>{
 const now=Date.parse("2026-12-16T16:00:00Z"),three=[m("1"),m("2"),m("3")];
 const g=R.gradePicks(three,ids,[],now,[pv("p1"),pz("p2","points"),pz("p3","assists")]);
 a.equal(g[0].outcome,"void");a.equal(g[0].reason,"did_not_play");// void from another market's row: same player and game
 a.equal(g[1].outcome,"miss");a.equal(g[1].actual,0);// Higher 10.5 with a verified 0
 a.equal(g[2].outcome,"pending");a.equal(g[2].pendingKind,"final_overdue");// zero on a different market does not apply
 // Without participation rows nothing changes.
 a.ok(R.gradePicks(three,ids,[],now).every(x=>x.outcome==="pending"&&x.pendingKind==="final_overdue"));
});
test("participation: start mismatch, unverified zero, unknown reason, future resolution and official-final conflict stay pending",()=>{
 const now=Date.parse("2026-12-16T16:00:00Z");
 const pend=(rows,finals=[])=>R.gradePicks([m("1")],ids,finals,now,rows)[0];
 a.equal(pend([pv("p1",{startAt:late})]).outcome,"pending");
 a.equal(pend([pz("p1","points",{settlement:{...pz("p1","points").settlement,verification:"unverified"}})]).outcome,"pending");
 a.equal(pend([pv("p1",{settlement:{rule:"x",reason:"maybe_injured"}})]).outcome,"pending");
 a.equal(pend([pv("p1",{settlement:{...pv("p1").settlement,resolvedAt:"2026-12-17T00:00:00.000Z"}})]).outcome,"pending");
 a.equal(pend([pz("p1","points",{period:"first_half"})]).outcome,"pending");
 // A did-not-play row contradicted by an official final for that player and game is held as a grading error.
 const c=pend([pv("p1")],[{...fin("p1",4),market:"rebounds"}]);a.equal(c.reason,"participation_conflict");a.equal(c.pendingKind,"grading_error");
 // Early records carry the reason only through the evidence source.
 a.equal(pend([pv("p1",{settlement:{rule:"r",source:"nhl_official_boxscore_complete_dressed_list"}})]).outcome,"void");
});
test("participation: voids close the record as final, shown outside hits and misses",()=>{
 const now=Date.parse("2026-12-16T16:00:00Z");
 const g=R.gradePicks([m("1"),m("2")],ids,[fin("p2",12)],now,[pv("p1")]);
 const p=R.plan("2026-12-15",g,{reported:new Set(),done:0,final:false},now);a.equal(p.mode,"final");
 const items=R.recordItems("2026-12-15",g,"goblin",{mode:"final",fresh:p.fresh});
 a.match(items[0].content,/1 hits · ❌ 0 misses · ➖ 0 pushes · 🚫 1 void \(did not play\)/);a.match(items[0].content,/Hit rate \(pushes excluded\): 100\.0%/);
 a.ok(items.some(x=>/🚫 Fixture 1 Higher 10\.5 points — did not play/.test(x.content)));
 // A record with no voids keeps its previous wording.
 a.doesNotMatch(R.recordItems("2026-12-15",R.gradePicks([m("2")],ids,[fin("p2",12)],now),"goblin")[0].content,/void|Void/);
});
test("run: participation is read once per run, back to the oldest open date, and reported in settledBy",async()=>{
 const arch=memory();await R.recordPosts(arch,"2026-12-15",[m("1"),m("2")],Date.parse(start)-3600000);
 const calls=[];const participation=async(_a,at,back)=>{calls.push(back);return [pv("p1")];};
 const log=await runWith(arch,Date.parse("2026-12-16T16:05:00Z"),new Map([["1",ids.get("1")],["2",ids.get("2")]]),[fin("p2",12)],async()=>true,{participation});
 a.equal(calls.length,1);a.ok(calls[0]>=7);
 const s=log.find(x=>x.status==="record_planned"&&x.tier==="goblin");a.ok(s);a.equal(s.mode,"final");a.deepEqual(s.settledBy,{"participation_void:did_not_play":1});
 a.equal(s.pendingReasons.did_not_play,undefined);
});


test("same-day final is reopened only for exact newly confirmed manifest members; final revision and partial retry remain deduplicated",async()=>{
 const arch=memory(),date="2026-12-15",t1=Date.parse("2026-12-16T07:00:00Z"),t2=Date.parse("2026-12-16T07:30:00Z"),t3=Date.parse("2026-12-16T16:05:00Z");
 const sent=new Set(),idMap=new Map([["1",ids.get("1")],["2",ids.get("2")],["3",ids.get("3")]]);let partial=false;
 const send=async(r,items)=>{const it=partial?items.slice(0,1):items;for(const item of it)sent.add(item.id);return it.length===items.length;};
 await R.recordPosts(arch,date,[m("1")],Date.parse(start)-3600000);
 await runWith(arch,t1,idMap,[fin("p1",12)],send);
 a.equal((await R.readState(arch,date,"goblin")).final,true);
 const n=sent.size;
 await runWith(arch,t1+1000,idMap,[fin("p1",12)],send);a.equal(sent.size,n);
 // Another manifest is appended (recovery of earlier confirmed receipts); no original grade is changed.
 await R.recordPosts(arch,date,[m("2"),m("3")],Date.parse(start)-3600000);
 const pending=await runWith(arch,t2,idMap,[fin("p1",12)],send);
 a.ok(pending.some(r=>r.date===date&&r.counts?.pending===2&&r.reports?.final===false));
 a.equal(sent.size,n);
 partial=true;
 await runWith(arch,t3,idMap,[fin("p1",12),fin("p2",8)],send);
 const updated=await R.readState(arch,date,"goblin");a.equal(updated.final,true);a.equal(updated.plans,2);a.ok(updated.open);const stored=updated.open.items.map(x=>x.id);
 partial=false;
 await runWith(arch,t3+3600000,idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);
 const resumed=await R.readState(arch,date,"goblin");a.equal(resumed.final,false);a.equal(resumed.done,2);a.equal(resumed.open,null);a.ok(stored.every(x=>sent.has(x)));
 await runWith(arch,t3+7200000,idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);
 const st=await R.readState(arch,date,"goblin");a.equal(st.final,true);a.equal(st.reported.size,3);a.equal(st.plans,3);a.equal(st.done,3);a.equal(st.open,null);
 const finalCount=sent.size;await runWith(arch,t3+10800000,idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);a.equal(sent.size,finalCount);
});

test("reopen does not revise old confirmed grades when changed or missing final evidence conflicts",async()=>{
 const arch=memory(),date="2026-12-15",t1=Date.parse("2026-12-16T07:00:00Z"),t2=Date.parse("2026-12-16T16:05:00Z");
 const sent=[],idMap=new Map([["1",ids.get("1")],["2",ids.get("2")]]);
 const send=async(r,items)=>{sent.push(...items);return true;};
 await R.recordPosts(arch,date,[m("1")],Date.parse(start)-3600000);
 await runWith(arch,t1,idMap,[fin("p1",12)],send);
 await R.recordPosts(arch,date,[m("2")],Date.parse(start)-3600000);
 const n=sent.length;
 for(const changed of [[fin("p1",9),fin("p2",8)],[fin("p2",8)]]){
  const log=await runWith(arch,t2,idMap,changed,send);
  a.ok(log.some(x=>x.date===date&&x.status==="record_prior_final_reconciliation_required"));
  a.equal(sent.length,n);a.equal((await R.readState(arch,date,"goblin")).plans,1);
 }
 await runWith(arch,t2+3600000,idMap,[fin("p1",12),fin("p2",8)],send);
 a.equal((await R.readState(arch,date,"goblin")).plans,2);
 a.equal((await R.readState(arch,date,"goblin")).reported.size,2);
 a.ok(sent.length>n);a.match(sent[n].content,/final record \(revision\)/);
});

test("a confirmed post-final update is also protected from changed outcome on the next recovered member",async()=>{
 const arch=memory(),date="2026-12-15",t1=Date.parse("2026-12-16T07:00:00Z"),t2=Date.parse("2026-12-16T16:05:00Z");
 const sent=[],idMap=new Map([["1",ids.get("1")],["2",ids.get("2")],["3",ids.get("3")]]);
 const send=async(r,items)=>{sent.push(...items);return true;};
 await R.recordPosts(arch,date,[m("1")],Date.parse(start)-3600000);
 await runWith(arch,t1,idMap,[fin("p1",12)],send);
 await R.recordPosts(arch,date,[m("2"),m("3")],Date.parse(start)-3600000);
 await runWith(arch,t2,idMap,[fin("p1",12),fin("p2",8)],send);
 const st=await R.readState(arch,date,"goblin");a.equal(st.final,false);a.equal(st.done,2);a.equal(st.afterFinal.length,1);
 const n=sent.length;
 const log=await runWith(arch,t2+3600000,idMap,[fin("p1",12),fin("p2",12),fin("p3",11)],send);
 a.ok(log.some(x=>x.date===date&&x.status==="record_prior_final_reconciliation_required"));
 a.equal(sent.length,n);
 await runWith(arch,t2+7200000,idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);
 a.equal((await R.readState(arch,date,"goblin")).final,true);
 a.equal((await R.readState(arch,date,"goblin")).reported.size,3);
});
test("pending detail counts final stages without changing outcomes",()=>{
 const now=Date.parse("2026-12-16T07:00:00Z");
 const finals=[fin("p1",12),{...fin("p2",3),market:"rebounds"},{...fin("p3",9),startAt:late}];
 const g=R.gradePicks([m("1"),m("2"),m("3"),m("5")],ids,finals,now);
 a.deepEqual(g.map(x=>x.outcome),["hit","pending","pending","pending"]);
 a.deepEqual(g.map(x=>x.finalStage??null),[null,"other_market_final_only","final_start_mismatch",null]);
 a.deepEqual(R.pendingDetail(g),{"NBA|points|Higher|final_overdue|final_missing|other_market_final_only":1,
  "NBA|points|Higher|final_overdue|final_missing|final_start_mismatch":1,"NBA|points|Higher|grading_error|identity_unresolved|-":1});
 const none=R.gradePicks([m("2")],ids,[],now);
 a.equal(none[0].finalStage,"no_player_game_final");
 const detail=JSON.stringify(R.pendingDetail(none));
 a.ok(!/Fixture|p2|10\.5/.test(detail));
});
