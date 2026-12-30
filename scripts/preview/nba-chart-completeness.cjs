"use strict";
// Temporary: the changed collector over the real archive, every write kept in memory.
const {archiveFrom}=require("../morning-board-identity-join.cjs"),S=require("../nba-shot-zone-paper.cjs");
(async()=>{const real=archiveFrom(process.env),m=new Map(),a={read:async(k,o)=>m.get(k)??real.read(k,o),putIfAbsent:async(k,v)=>!m.has(k)&&!!m.set(k,v)};
 let n=0;const now=()=>new Date(Date.parse("2026-12-31T00:05:00Z")+n++*1000).toISOString();
 const packets=await S.readPackets(real,"2026-12-31T00:04:00Z"),_=0;
 const r=await S.collect(a,{now,slot:"midday"});console.log(JSON.stringify({replay:r,memoryWrites:m.size,geoBefore:S.prepare(packets,"2026-12-31T00:04:00Z").sample,geoAfter:S.prepare(await S.readPackets(a,"2026-12-31T00:30:00Z"),"2026-12-31T00:30:00Z").sample}));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
