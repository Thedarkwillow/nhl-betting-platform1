"use strict";
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {persist}=require("./nba-shot-zone-paper.cjs");
if(require.main===module)(async()=>{
 const f=process.argv[2];
 if(!f||!fs.existsSync(f)){console.log(JSON.stringify({status:"no_reconciled_alternate_shot_packet",paidRequests:0,rawRowsPublished:0}));return;}
 if(process.env.SDV_ESPN_SHOT_RESEARCH_AUTHORIZED!=="1")throw Error("source_permission");
 if(fs.statSync(f).size>8000000)throw Error("packet_bound");
 const p=JSON.parse(fs.readFileSync(f));
 const result=await persist(archiveFrom(process.env),p,()=>new Date().toISOString(),{alternate:true});
 console.log(JSON.stringify({...result,source:"SportsDataverse",modelInput:"nba-shot-zone-paper",paidRequests:0,rawRowsPublished:0}));
})().catch(()=>{console.error("Alternate shot intake stopped safely");process.exitCode=1;});
