"use strict";
// Temporary read-only probe: sizes and read times of recent settlement documents, sequential versus parallel ranges.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {createHash}=require("node:crypto");
const a=archiveFrom(process.env),base="morning/paper-cal-v1/assessments/",C=32e6;
const S=require("../src/settlement-archive.cjs");
async function raw(key,parallel){
 const t=Date.now(),first=await a.readRange(key,0,C-1);if(!first)return null;
 const h=createHash("sha256").update(first.bytes),q=[];let next=C,bytes=first.bytes.length;
 const fill=()=>{for(;q.length<parallel&&next<first.total;next+=C)q.push(a.readRange(key,next,next+C-1));};
 for(fill();q.length;fill()){const r=await q.shift();h.update(r.bytes);bytes+=r.bytes.length;}
 return {mb:Math.round(bytes/1e6),s:(Date.now()-t)/1000,digest:h.digest("hex").slice(0,12)};
}
(async()=>{
 let total=0;for(let i=0;i<=21;i++){const d=new Date(Date.now()-8*3600e3-i*864e5).toISOString().slice(0,10);for(const x of ["","-recovery"]){const r=await a.readRange(base+d+x+".json",0,99).catch(e=>({total:"err "+e.message}));if(r){total+=Number(r.total)||0;console.log(d+x,typeof r.total==="number"?Math.round(r.total/1e6)+"MB":r.total);}}}
 console.log("total MB",Math.round(total/1e6));
 const key=base+"2026-12-24.json";
 for(const p of [1,4,8,2,1,4])console.log("parallel",p,JSON.stringify(await raw(key,p)));
 for(const p of [1,4,1,4]){const t=Date.now(),r=await S.readSettlement(a,key,{parallel:p});console.log("readSettlement",p,(Date.now()-t)/1000,r.doc.grades.length,r.digest.slice(0,12));}
})().catch(e=>{console.error("probe_failed",/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified");process.exitCode=1;});
