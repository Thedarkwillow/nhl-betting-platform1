"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {collect,espnGames,previewLinks}=require("../scripts/nba-official-preview-schedule.cjs");
const date="2026-11-25",at="2026-11-25T13:00:00Z",route="/game/mia-vs-phi-0022600055",start="2026-11-25T22:00:00Z";
const event={id:"123",competitions:[{date:start,status:{type:{name:"STATUS_SCHEDULED",state:"pre",completed:false}},competitors:[{homeAway:"home",team:{abbreviation:"PHI"}},{homeAway:"away",team:{abbreviation:"MIA"}}]}]};
function fixture({preview=true,clock="5:00 PM",events=[event]}={}){
 return async url=>({ok:true,text:async()=>url.includes("scoreboard?")?JSON.stringify({events}):url.includes("/games?")?'<a href="'+route+'">'+(preview?"Preview":"Final")+'</a>':'<a href="'+route+'">Summary</a> Wednesday, November 25th, 2026 '+clock+' ET'});
}
test("requires exact official ID, preview, independent scheduled status and page time",async()=>{
 const r=await collect(date,at,fixture(),()=>at);
 assert.equal(r.games.length,1);assert.equal(r.games[0].gameId,22600055);assert.equal(r.games[0].espnEventId,"123");
 assert.equal(r.games[0].status,1);assert.equal(r.paidRequests,0);
 await assert.rejects(collect(date,at,fixture({preview:false}),()=>at),/preview/);
 await assert.rejects(collect(date,at,fixture({clock:"6:00 PM"}),()=>at),/verified/);
 await assert.rejects(collect(date,at,fixture(),()=>start),/expired/);
});
test("completed games and ambiguous opponent pairs cannot be accepted",()=>{
 const done=structuredClone(event);done.competitions[0].status.type={name:"STATUS_FINAL",state:"post",completed:true};
 assert.deepEqual(espnGames({events:[done]},date,at),[]);
 assert.throws(()=>espnGames({events:[event,{...event,id:"124"}]},date,at),/ambiguous/);
 assert.equal(previewLinks('<a href="'+route+'">Final</a>').size,0);
});

test("preview schedule accepts today and the next two Eastern dates only",async()=>{
 const {collect}=require("../scripts/nba-official-preview-schedule.cjs");
 const at="2026-12-09T12:20:00Z",client=async()=>({ok:true,status:200,text:async()=>"",arrayBuffer:async()=>Buffer.from("")});
 await assert.rejects(collect("2026-12-12",at,client),/incorrect date/);
 // Tomorrow passes the date gate (then fails later on the empty fixture, not on the date).
 await assert.rejects(collect("2026-12-10",at,client),e=>!/incorrect date/.test(e.message));
});

test("a next-day schedule is not rejected as expired; a past-date one is",async()=>{
 const P=require("../scripts/nba-official-preview-schedule.cjs");
 const src=require("node:fs").readFileSync(require.resolve("../scripts/nba-official-preview-schedule.cjs"),"utf8");
 assert.match(src,/\[0,1,2\]\.map\(k=>et\(dt\(capturedAt\)\+k\*86400000\)\)\.includes\(date\)/);
 await assert.rejects(P.collect("2026-12-08","2026-12-09T12:20:00Z",async()=>({ok:true,status:200,text:async()=>""})),/incorrect date/);
});
test("transient CDN 403 on a preview page is retried once; a persistent failure excludes only that game",async()=>{
 const base=fixture(),pause=async()=>{};
 let n=0;const flaky=async(url,o)=>url.includes("/game/")&&n++===0?{ok:false,status:403,text:async()=>""}:base(url,o);
 const r=await collect(date,at,flaky,()=>at,{pause});assert.equal(r.games.length,1);assert.equal(r.excluded.previewFetchFailed,0);
 const down=async(url,o)=>url.includes("/game/")?{ok:false,status:403,text:async()=>""}:base(url,o);
 await assert.rejects(collect(date,at,down,()=>at,{pause}),/verified/);
 // non-transient statuses are not retried
 let calls=0;const gone=async(url,o)=>url.includes("/game/")?(calls++,{ok:false,status:404,text:async()=>""}):base(url,o);
 await assert.rejects(collect(date,at,gone,()=>at,{pause}),/verified/);assert.equal(calls,1);
});

test("NBA Cup knockout games (season type 006) are accepted with the same checks; other types are not",async()=>{
 const cup="/game/mia-vs-phi-0062600002",mk=r=>async url=>({ok:true,text:async()=>url.includes("scoreboard?")?JSON.stringify({events:[event]}):url.includes("/games?")?'<a href="'+r+'">Preview</a>':'<a href="'+r+'">Summary</a> Wednesday, November 25th, 2026 5:00 PM ET'});
 const r=await collect(date,at,mk(cup),()=>at);assert.equal(r.games.length,1);assert.equal(r.games[0].gameId,62600002);
 await assert.rejects(collect(date,at,mk("/game/mia-vs-phi-0042600002"),()=>at),/preview/);
 const {links}=require("../scripts/nba-public-schedule-corroboration.cjs");
 assert.equal(links('<a href="'+cup+'">x</a>').size,0);assert.equal(links('<a href="'+cup+'">x</a>',{includeCupKnockout:true}).size,1);
});
