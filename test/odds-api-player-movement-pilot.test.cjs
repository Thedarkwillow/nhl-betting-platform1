"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {run,parse,summarize}=require("../scripts/odds-api-player-movement-pilot.cjs");
const e={id:"a".repeat(32),commence_time:"2026-11-28T21:00:00Z",home_team:"Vegas Golden Knights",away_team:"Montreal Canadiens"};
const t1="2026-11-28T18:00:00Z",t2="2026-11-28T20:55:00Z";
const m=(line,p)=>[{name:"Over",description:"Test Player",point:line,price:p},{name:"Under",description:"Test Player",point:line,price:110}];
const snap=(timestamp,outcomes)=>({timestamp,data:{...e,bookmakers:[{key:"testbook",markets:[{key:"player_shots_on_goal",last_update:timestamp,outcomes}]}]}});
const response=(body,cost,balance)=>({ok:true,status:200,headers:new Headers({"x-requests-last":String(cost),"x-requests-remaining":String(balance)}),json:async()=>body});
test("compares two original-time same-book pairs and never calls last snapshot a close",async()=>{
 const queue=[response([],0,400),response({timestamp:"2026-11-28T20:30:00Z",data:[e]},1,399),response(snap(t1,m(2.5,-120)),10,389),response(snap(t2,m(3.5,-125)),10,379)];
 const r=await run("secret",{client:async u=>{a.equal(u.host,"api.the-odds-api.com");return queue.shift();}});
 a.equal(r.status,"verified_snapshot_comparison");a.equal(r.movement.lineChanged,1);
 a.equal(r.confirmedCredits,21);a.equal(r.officialCloseVerified,false);
 a.doesNotMatch(JSON.stringify(r),/secret|Test Player|testbook/);
});
test("rejects post-request snapshots, stale market quotes and duplicates",()=>{
 a.equal(parse(snap(t2,m(2.5,-115)),e,t1),null);
 const stale=snap(t2,m(2.5,-115));stale.data.bookmakers[0].markets[0].last_update=t1;
 a.equal(parse(stale,e,t2).groups.size,0);
 const o=m(2.5,-110);
 a.equal(parse(snap(t1,[...o,o[0]]),e,t1).groups.size,0);
 a.equal(summarize(parse(snap(t1,o),e,t1),parse(snap(t2,m(2.5,-125)),e,t2)).sameLinePriceChanged,1);
});
test("stops on missing balance or reserve and sends no metered request",async()=>{
 for(const bal of [370,null]){
  let n=0;const r=await run("secret",{client:async()=>{n++;return response([],0,bal);}});
  a.equal(n,1);a.equal(r.confirmedCredits,0);
 }
 a.equal((await run(null)).status,"missing_ODDS_API_KEY");
});
test("does not continue after an ambiguous charge",async()=>{
 let n=0;const r=await run("secret",{client:async()=>[++n===1?response([],0,400):response({},null,399)][0]});
 a.equal(n,2);a.equal(r.status,"quota_unverifiable");
});

test("discovery reports safe counters and never queries props on an ambiguous event",async()=>{
 const q=[response([],0,400),response({timestamp:"2026-11-28T20:30:00Z",data:[e,e]},1,399)];
 const r=await run("secret",{client:async()=>q.shift()});
 a.equal(r.status,"event_not_uniquely_verified");a.equal(r.requests,2);
 a.equal(r.discovery.exactTeamRows,2);a.equal(r.confirmedCredits,1);
 a.doesNotMatch(JSON.stringify(r),/Vegas|Montreal|aaaaaaaa/);
});
test("uses the earlier of NHL scheduled and provider start as the pregame cutoff",()=>{
 const early={...e,commence_time:"2026-11-28T20:54:00Z"};
 const b=snap(t2,m(2.5,-110));b.data.commence_time=early.commence_time;
 a.equal(parse(b,early,t2),null);
});
