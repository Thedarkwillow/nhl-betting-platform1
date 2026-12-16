"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const R=require("../scripts/goblin-watchlist-record.cjs");
const start="2026-12-15T18:00:00.000Z",late="2026-12-16T03:00:00.000Z";
const m=(id,extra={})=>({offerId:id,sport:"NBA",player:"Fixture "+id,team:"AAA",opponent:"BBB",market:"points",line:10.5,side:"Higher",gameStartAt:start,score:0.5,...extra});
const fin=(p,value,startAt=start)=>({sport:"NBA",market:"points",playerId:p,eventId:"e"+startAt,startAt,availableAt:"2026-12-16T06:00:00.000Z",value,officialFinal:true});
const ids=new Map([["1",{playerId:"p1",eventId:"e"+start,startAt:start}],["2",{playerId:"p2",eventId:"e"+start,startAt:start}],["3",{playerId:"p3",eventId:"e"+start,startAt:start}],["4",{playerId:"p4",eventId:"e"+late,startAt:late}]]);
const picks=[m("1"),m("2"),m("3"),m("4",{gameStartAt:late,team:"CCC",opponent:"DDD"}),m("5")];
test("pending picks are classified: not started, awaiting final, official stats missing, grading error",()=>{
 const soon="2026-12-16T09:00:00.000Z",six=[...picks,m("6",{gameStartAt:soon})],ids6=new Map([...ids,["6",{playerId:"p6",eventId:"e"+soon,startAt:soon}]]);
 const g=R.gradePicks(six,ids6,[fin("p1",12)],Date.parse("2026-12-16T07:00:00Z"));
 a.deepEqual(g.map(x=>x.pendingKind??x.outcome),["hit","official_stats_missing","official_stats_missing","awaiting_final","grading_error","not_started"]);
 const later=R.gradePicks(picks,ids,[fin("p1",12)],Date.parse("2026-12-16T16:00:00Z"));
 a.deepEqual(later.map(x=>x.pendingKind??x.outcome),["hit","official_stats_missing","official_stats_missing","official_stats_missing","grading_error"]);
});
test("provisional at 08:00 PT next day, then updates only for newly settled picks, then the final record",()=>{
 const before=Date.parse("2026-12-16T15:30:00Z"),open=Date.parse("2026-12-16T16:05:00Z");// 07:30 and 08:05 PT
 let g=R.gradePicks(picks,ids,[fin("p1",12),fin("p2",8)],open);
 a.equal(R.plan("2026-12-15",g,new Set(),before).mode,null);
 const p=R.plan("2026-12-15",g,new Set(),open);a.equal(p.mode,"provisional");a.equal(p.fresh.length,2);
 const items=R.recordItems("2026-12-15",g,"goblin",{mode:"provisional",fresh:p.fresh});
 a.match(items[0].content,/Goblin Watchlist provisional record/);a.match(items[0].content,/✅ 1 hits · ❌ 1 misses · ➖ 0 pushes · ⏳ 3 pending/);
 a.match(items[0].content,/Pending: 2 official stats missing · 1 grading errors|Pending: .*grading errors/);
 a.match(items[1].content,/Fixture 1 Higher 10\.5 points — 12/);a.doesNotMatch(items[1].content,/Fixture 3/);
 a.ok(items.every(x=>x.content.length<=1900&&x.deliveryType==="watchlistRecord"));
 a.deepEqual(R.recordItems("2026-12-15",g,"goblin",{mode:"provisional",fresh:p.fresh}).map(x=>x.id),items.map(x=>x.id));
 const reported=new Set(p.fresh.map(R.pickKey));
 a.equal(R.plan("2026-12-15",g,reported,open+3600000).mode,null);// nothing new: no post
 g=R.gradePicks(picks,ids,[fin("p1",12),fin("p2",8),fin("p3",11)],open+7200000);
 const u=R.plan("2026-12-15",g,reported,open+7200000);a.equal(u.mode,"update");a.equal(u.fresh.length,1);
 const up=R.recordItems("2026-12-15",g,"goblin",{mode:"update",fresh:u.fresh});
 a.match(up[0].content,/Goblin Watchlist update/);a.match(up[0].content,/Newly settled since the last post: 1/);
 a.match(up[1].content,/Fixture 3/);a.doesNotMatch(up[1].content,/Fixture 1 /);
 a.ok(up.every(x=>!items.some(y=>y.id===x.id)));
 const all=new Map([...ids,["5",{playerId:"p5",eventId:"e"+start,startAt:start}]]);
 g=R.gradePicks(picks,all,[fin("p1",12),fin("p2",8),fin("p3",11),fin("p4",10,late),fin("p5",11)],open+9000000);
 const f=R.plan("2026-12-15",g,reported,open+9000000);a.equal(f.mode,"final");
 const final=R.recordItems("2026-12-15",g,"goblin");a.match(final[0].content,/Goblin Watchlist record/);a.doesNotMatch(final[0].content,/Pending/);
 a.equal(R.recordItems("2026-12-15",g,"standard",{mode:"update",fresh:[]}).length,0);
});
test("report manifest is append-only and read back",async()=>{
 const store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)??null};
 a.equal(await R.recordReported(arch,"2026-12-15","standard",["x","y"],0),0);
 a.equal(await R.recordReported(arch,"2026-12-15","standard",["z"],1),1);
 a.deepEqual([...await R.readReported(arch,"2026-12-15","standard")].sort(),["x","y","z"]);
 a.equal((await R.readReported(arch,"2026-12-15","goblin")).size,0);
});
