"use strict";
const {test}=require("node:test"),assert=require("node:assert");
const {clustered,pick,card,report,NHL_RULE,fixedRulePicks,judge,byDay}=require("../scripts/preview/early-line-edge.cjs");
const row=x=>({id:"a",platform:"Underdog",sport:"NHL",tier:"standard",market:"assists",player:"p1",game:"g1",slate:"2026-12-20",line:0.5,close:0.5,moved:false,
 result:"lower",closeResult:"lower",p:{v1:0.3},sides:{higher:1,lower:1},...x});
test("priced Underdog lines stay out of Standard and their payout is counted",()=>{
 const r=report([row({}),row({id:"b",tier:"native_variant",sides:{higher:1.4,lower:0.6}})],{split:"2026-12-22"});
 assert.deepEqual(Object.keys(r),["Underdog|all|standard","Underdog|NHL|native_variant","Underdog|NHL|standard"]);
 assert.equal(r["Underdog|NHL|standard"].all.v1.all.hit.n,1);
 assert.equal(r["Underdog|NHL|native_variant"].all.v1.all.hit.mean,1);
 assert.equal(r["Underdog|NHL|native_variant"].all.v1.all.payoutAdjusted,0.6);
});
test("a lean on a side that was not offered is not a pick",()=>{
 assert.equal(pick(row({sides:{higher:1}}),"v1"),null);
 assert.equal(pick(row({result:"push"}),"v1"),null);
 assert.equal(pick(row({p:{v1:0.5}}),"v1"),null);
 assert.equal(pick(row({}),"v1").hit,1);
});
test("a card takes the strongest five per slate, one per game and player, whatever the outcome",()=>{
 const xs=Array.from({length:8},(_,i)=>pick(row({id:"r"+i,game:"g"+i,player:"p"+i,p:{v1:0.1+i*0.02},result:i%2?"higher":"lower"}),"v1"));
 const dup=pick(row({id:"z",game:"g0",player:"other",p:{v1:0.05}}),"v1");
 assert.deepEqual(card(xs).map(x=>x.id),["r0","r1","r2","r3","r4"]);
 assert.deepEqual(card([...xs,dup]).map(x=>x.id),["z","r1","r2","r3","r4"]);
});
test("intervals resample whole slates and need two of them",()=>{
 assert.equal(clustered([row({})],()=>1).ci95,null);
 const c=clustered([...Array(50).fill({slate:"a"}),...Array(50).fill({slate:"b"})],r=>r.slate==="a"?1:0);
 assert.equal(c.mean,0.5);assert.deepEqual(c.ci95,[0,1]);
});
const nhl=x=>row({platform:"PrizePicks",slate:"2026-12-28",openedAt:"2026-12-28T10:00:00Z",startAt:"2026-12-29T00:00:00Z",forecastAt:"2026-12-28T10:30:00Z",forecastLine:0.5,...x});
test("the fixed NHL rule counts a prop once, on PrizePicks, before any outcome is known",()=>{
 const ud=nhl({id:"u",platform:"Underdog",openedAt:"2026-12-28T08:00:00Z",line:1.5,forecastLine:1.5}),pp=nhl({id:"p"});
 for(const rows of [[ud,pp],[pp,ud]]){const r=fixedRulePicks(rows);assert.deepEqual([r.picks.length,r.picks[0].platform,r.counts.samePropAgain],[1,"PrizePicks",1]);}
 // A push on the chosen line is not swapped for the other platform's result.
 const push=fixedRulePicks([ud,{...pp,result:"push"}]);assert.deepEqual([push.picks.length,push.counts.push],[0,1]);
 assert.equal(fixedRulePicks([pp,nhl({id:"q",market:"points"})]).picks.length,2);
});
test("the fixed NHL rule leaves out what it was not written for",()=>{
 const c=x=>fixedRulePicks([nhl(x)]).counts;
 assert.equal(c({slate:"2026-12-26"}).standardRows,0);assert.equal(c({sport:"NBA"}).standardRows,0);assert.equal(c({tier:"native_variant"}).standardRows,0);
 assert.equal(c({sides:{higher:1,lower:0.9}}).notNeutralPayout,1);assert.equal(c({forecastLine:1.5}).lineMovedBeforeForecast,1);
 assert.equal(c({forecastAt:"2026-12-29T00:00:00Z"}).forecastNotBeforeStart,1);
 assert.equal(c({p:{v1:0.41}}).weakLean,1);assert.equal(c({p:{v1:0.6}}).picks,1);assert.equal(c({p:{v1:0.4}}).picks,1);
});
test("the rule is judged only at 300 and 600 picks over whole slates",()=>{
 const make=(slates,per,hits)=>Array.from({length:slates},(_,s)=>Array.from({length:per},(_,i)=>({slate:"2027-01-"+String(s+1).padStart(2,"0"),hit:Number(i<hits(s))}))).flat();
 assert.equal(judge(make(14,30,()=>30)).status,"collecting");
 assert.equal(judge(make(20,14,()=>14)).status,"collecting");
 assert.equal(judge(make(15,20,()=>13)).status,"pass");
 assert.equal(judge(make(15,20,()=>10)).status,"stop");
 const wide=s=>s%2?4:18,mid=judge(make(16,20,wide));assert.deepEqual([mid.status,mid.looks[0].through],["continue","2027-01-15"]);
 // Later slates cannot change the first look.
 assert.deepEqual(judge([...make(15,20,()=>10),...make(30,20,()=>20).filter(x=>x.slate>"2027-01-15")]).status,"stop");
 assert.equal(judge(make(30,20,wide)).status,"stop");
 assert.deepEqual([NHL_RULE.from,NHL_RULE.strength,NHL_RULE.bar],["2026-12-27",0.1,0.543]);
});
test("days read side by side keep date order",async()=>{
 assert.deepEqual(await byDay([3,1,2],async x=>{await new Promise(r=>setTimeout(r,x));return x;},2),[3,1,2]);
});
