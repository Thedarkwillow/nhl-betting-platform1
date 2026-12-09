"use strict";
// Publishes Standard-tier diagnosis and chronological calibration research (aggregates only).
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {load}=require("./publish-paper-grade-performance.cjs");
const S=require("../src/standard-calibration-research.cjs");
if(require.main===module)(async()=>{const out=process.argv[2];if(out!=="data/standard-calibration-research.json")throw Error("invalid_output");
 const {rows,t,sources}=await load(archiveFrom(process.env),{lookbackDays:14});
 const r={...S.report(rows,{generatedAt:new Date(t).toISOString()}),sources};S.validatePublic(r);fs.writeFileSync(out,JSON.stringify(r)+"\n");
 const c=r.calibration;console.log(JSON.stringify({rows:r.uniqueDecidedForecasts,slates:r.slates,decomposition:r.decomposition.all,testSlates:c.testSlates,methods:Object.fromEntries(Object.entries(c.methods).map(([k,v])=>[k,{n:v.n,brier:v.brier,nhl:v.bySport.NHL?.brier,nba:v.bySport.NBA?.brier,nfl:v.bySport.NFL?.brier}]))}));
})().catch(e=>{console.error(JSON.stringify({status:"standard_calibration_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
