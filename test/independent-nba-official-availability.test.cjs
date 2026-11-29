"use strict";
const t=require("node:test"),a=require("node:assert/strict"),{verifiedSchedule,run}=require("../scripts/collect-independent-nba-injury-morning.cjs");
const at="2026-11-29T17:00:00Z",startAt="2026-11-29T23:30:00Z",digest="a".repeat(64);
const evt={sport:"NBA",eventId:"22600306",observedAt:at,startAt,teams:[{code:"CHI"},{code:"BOS"}]};
const g={gameId:22600306,home:"BOS",away:"CHI",startAt,status:1,sourceResponseSha256:digest};
const receipt={digest,first:at,doc:{kind:"nba_official_schedule_v1",capturedAt:at,games:[g]}};
t("doubly verified schedule requires exact game clock, sides and an unambiguous orientation",()=>{
 a.equal(verifiedSchedule([evt],[receipt],at).games[0].away,"CHI");
 a.equal(verifiedSchedule([evt],[{...receipt,first:startAt}],at).games.length,0);
 a.equal(verifiedSchedule([{...evt,startAt:"2026-11-29T23:32:00Z"}],[receipt],at).games.length,0);
 a.equal(verifiedSchedule([evt],[receipt,{...receipt,doc:{...receipt.doc,games:[{...g,home:"CHI",away:"BOS"}]}}],at).games.length,0);
});
t("missing official report remains unknown while later same-day games may be queried",async()=>{
 let calls=0;const mem={read:async()=>null,putIfAbsent:async()=>{throw Error("unexpected write");}};
 const r=await run(mem,{clock:()=>at,sources:()=>({events:[evt],docs:[receipt]}),get:async()=>{calls++;return {ok:true,body:[Buffer.from("no reports")]};}});
 a.equal(calls,1);a.equal(r.status,"no_recent_official_report");a.equal(r.verifiedEvents,1);
});
