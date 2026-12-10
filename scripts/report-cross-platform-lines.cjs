"use strict";
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {load}=require("./publish-paper-grade-performance.cjs");
const X=require("../src/cross-platform-line-research.cjs");
if(require.main===module)(async()=>{const out=process.argv[2];if(out!=="data/cross-platform-line-research.json")throw Error("invalid_output");
 const {rows,t,sources}=await load(archiveFrom(process.env),{lookbackDays:21});const r={...X.report(rows,{generatedAt:new Date(t).toISOString()}),sources};X.validatePublic(r);
 fs.writeFileSync(out,JSON.stringify(r)+"\n");const c=r.cells;console.log(JSON.stringify({pairs:r.pairs,all:c.all,NBA:c.NBA,NFL:c.NFL,NHL:c.NHL}));
})().catch(e=>{console.error(JSON.stringify({status:"cross_platform_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
