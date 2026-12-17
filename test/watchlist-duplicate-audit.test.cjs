"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {reconcile,audit}=require("../scripts/watchlist-duplicate-audit.cjs");
const R=require("../scripts/goblin-watchlist-record.cjs");
const start="2026-12-21T18:00:00.000Z";
const m=(id,o={})=>({tier:"standard",offerId:id,sport:"NFL",player:"Player "+id,team:"WAS",opponent:"HOU",market:"receiving_yards",line:5.5,side:"Higher",gameStartAt:start,...o});
const man=(postedAt,members,n=0)=>({date:"2026-12-20",n,postedAt,members});
test("classifies exact repeats, reissues, label drift, reschedules and changed lines and sides by period",()=>{
 const out=reconcile([
  man("2026-12-17T15:00:00Z",[m("1"),m("2"),m("3"),m("4"),m("5"),m("6",{tier:undefined})]),
  man("2026-12-17T16:00:00Z",[m("1"),m("2b",{player:"Player 2"}),m("3",{player:"PLAYER 3."}),m("4",{gameStartAt:"2026-12-22T01:00:00.000Z"}),m("5",{line:6.5}),m("1"),m("7",{sport:"NBA"})],1),
  man("2026-12-17T21:00:00Z",[m("5",{side:"Lower",line:6.5}),m("1"),m("8"),m("9",{team:null})],2)
 ],{cutoff:"2026-12-17T20:07:25Z"});
 a.deepEqual(out.before.counts,{new:5,exact_repeat:1,exact_repeat_reissued_offer:1,same_manifest_repeat:1,label_drift:1,reschedule:1,changed_line:1,changed_side:0,incomplete_member:0});
 a.equal(out.before.manifests,2);
 a.deepEqual(out.after.counts,{new:1,exact_repeat:1,exact_repeat_reissued_offer:0,same_manifest_repeat:0,label_drift:0,reschedule:0,changed_line:0,changed_side:1,incomplete_member:1});
 a.equal(out.after.repeatOfEarlierPeriod,1);
 a.ok(!JSON.stringify(out).includes("Player"));
});
test("reads confirmed manifests only, reports unreadable dates and never writes",async()=>{
 const store=new Map(),writes=[];
 const arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)??null};
 await R.recordPosts(arch,"2026-12-16",[m("1")],Date.parse("2026-12-16T18:00:00Z"));
 await R.recordPosts(arch,"2026-12-17",[m("1"),m("2")],Date.parse("2026-12-17T18:00:00Z"));
 store.set("morning/goblin-watchlist-posts/2026-12-15/0.json",Buffer.from("{}"));
 const ro={read:arch.read,putIfAbsent:async k=>{writes.push(k);return false;}};
 const r=await audit(ro,{from:"2026-12-15",to:"2026-12-17",tier:"standard",sport:"NFL",cutoff:null});
 a.equal(writes.length,0);a.equal(r.incompleteHistoryDates,1);a.equal(r.manifestsRead,2);
 a.equal(r.periods.all.counts.exact_repeat,1);a.equal(r.periods.all.counts.new,2);
 a.equal(r.messagesSent,0);
});
