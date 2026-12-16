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
