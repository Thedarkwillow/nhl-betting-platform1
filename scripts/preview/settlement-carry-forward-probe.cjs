"use strict";
// Temporary read-only probe (counts only): does reading just the newest settlement documents give every consumer the same rows?
const {createHash}=require("node:crypto"),{archiveFrom}=require("../morning-board-identity-join.cjs");
const {readGrades,finalsAsOfEachFreeze}=require("../evaluate-model-challengers.cjs");
const {buildRows}=require("../../src/challenger-v2-evaluation.cjs"),{marketIndex}=require("../../src/challenger-v5-evaluation.cjs");
const {buildTierRows,TIERS}=require("../../src/tier-challenger-evaluation.cjs"),{distinctNflArchiveClocks}=require("../evaluate-challenger-v5.cjs");
const digest=xs=>{const h=createHash("sha256");let n=0;for(const x of xs){h.update(JSON.stringify(x)+"\n");n++;}return {n,sha:h.digest("hex").slice(0,16)};};
const gk=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
const views=g=>{const clocks=[];finalsAsOfEachFreeze("",g,new Date().toISOString().slice(0,10)+"T00:00:00.000Z",(_,c)=>{clocks.push(c);return [];});
 return {standard:digest(buildRows(g,[]).rows),...Object.fromEntries(Object.keys(TIERS).map(t=>[t,digest(buildTierRows(g,[],t).rows)])),market:digest(marketIndex(g)),clocks:digest(clocks),nflClocks:digest(distinctNflArchiveClocks(g))};};
(async()=>{const a=archiveFrom(process.env),t=Date.now(),out={};
 let s=Date.now();const few=await readGrades(a,t,45);out.newest={docs:few.docs,rows:few.grades.length,seconds:Math.round((Date.now()-s)/1000)};out.newestViews=views(few.grades);console.log(JSON.stringify(out));
 s=Date.now();const all=await readGrades(a,t,45,{everyDocument:true});out.all={docs:all.docs,rows:all.grades.length,seconds:Math.round((Date.now()-s)/1000)};out.allViews=views(all.grades);
 out.prefixIdentical=few.grades.every((g,i)=>JSON.stringify(g)===JSON.stringify(all.grades[i]));
 const have=new Set(few.grades.map(gk)),decided=new Set(few.grades.filter(g=>g.outcome!=="pending").map(g=>gk(g)+g.outcome)),x={byOutcome:{},forecastMissing:0,decidedMissing:0};
 for(const g of all.grades.slice(few.grades.length)){x.byOutcome[g.outcome]=(x.byOutcome[g.outcome]??0)+1;if(!have.has(gk(g)))x.forecastMissing++;if(g.outcome!=="pending"&&!decided.has(gk(g)+g.outcome))x.decidedMissing++;}
 out.onlyInOlder=x;out.identicalViews=JSON.stringify(out.newestViews)===JSON.stringify(out.allViews);console.log(JSON.stringify(out));
})().catch(e=>{console.error(/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified "+e?.name);process.exitCode=1;});
