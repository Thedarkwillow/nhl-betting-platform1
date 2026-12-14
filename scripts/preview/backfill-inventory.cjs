"use strict";
// Throwaway read-only inventory (owner request, Dec 13 PT): which archived offers could become V5 fit rows.
// Per Pacific date: frozen paper rows (by sport/platform/lane/tier), how many of them appear graded in the settlement
// archive, and whether raw scheduled board captures exist for dates with no freeze. Counts only; writes nothing.
const {archiveFrom}=require("../morning-board-identity-join.cjs");
const crypto=require("node:crypto");
const a=archiveFrom(process.env),B="morning/paper-cal-v1",dt=Date.parse;
const get=async k=>{try{return await a.read(k,{missingOk:true});}catch(e){return "ERR:"+e.message;}};
const J=b=>{try{return b&&typeof b!=="string"?JSON.parse(b.toString()):null;}catch{return null;}};
const dates=[];for(let t=dt(process.env.FROM||"2026-10-15");t<=dt(process.env.TO||"2026-12-13");t+=86400000)dates.push(new Date(t).toISOString().slice(0,10));
const sports=["NFL","NHL","NBA"],slots=["06","09"],lanes=["scheduled","deployment","underdog-scheduled","alltier-scheduled","alltier-deployment","alltier-underdog-scheduled"];
async function pool(xs,n,f){let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<xs.length){const x=xs[i++];await f(x);}}));}
const gk=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
(async()=>{
 // 1. Settlement archive: union of every primary/recovery assessment.
 const graded=new Map();let docs=0;
 await pool(dates.flatMap(d=>[d+".json",d+"-recovery.json"]),12,async f=>{const x=J(await get(B+"/assessments/"+f));if(!x?.grades)return;docs++;
  for(const r of x.grades){const k=gk(r),o=graded.get(k);if(!o||o.outcome==="pending")graded.set(k,r);}});
 const gStd={};for(const r of graded.values()){if(r.tier!=="standard")continue;const d=String(r.asOf).slice(0,10);const b=gStd[d]??={decided:0,other:0};["higher","lower"].includes(r.outcome)?b.decided++:b.other++;}
 // 2. Freezes.
 const out={};
 const jobs=dates.flatMap(date=>slots.flatMap(slot=>sports.flatMap(sport=>lanes.map(lane=>({date,slot,sport,lane})))));
 await pool(jobs,16,async j=>{const base=[B,j.date,j.slot,j.sport,j.lane].join("/");const r=J(await get(base+"/receipt.json"));if(!r?.digest)return;
  const b=await get(base+"/frames/"+r.digest+".json");if(!b||typeof b==="string")return;
  if(crypto.createHash("sha256").update(b).digest("hex")!==r.digest)return;const f=J(b);const rows=f?.rows??[];
  const o=out[j.date]??={};const k=j.sport+"/"+j.lane;const c=o[k]??={rows:0,std:0,stdGradedDecided:0,stdGradedOther:0,stdNotInSettlement:0,udTwoSided:0,udUnequal:0};
  for(const x of rows){c.rows++;if(x.tier&&x.tier!=="standard")continue;c.std++;
   const g=graded.get(gk({...x,slot:j.slot}))??graded.get(gk(x));if(!g)c.stdNotInSettlement++;else if(["higher","lower"].includes(g.outcome))c.stdGradedDecided++;else c.stdGradedOther++;
   const s=x.nativeOffer?.selections;if(x.platform==="Underdog"&&Array.isArray(s)&&s.length===2){c.udTwoSided++;const h=s.find(y=>y.side==="higher"),l=s.find(y=>y.side==="lower");if(h?.payoutMultiplier>0&&l?.payoutMultiplier>0&&h.payoutMultiplier!==l.payoutMultiplier)c.udUnequal++;}}});
 // 3. Raw scheduled board captures (existence + row count) for every date.
 const raw={};
 await pool(dates.flatMap(date=>slots.flatMap(slot=>sports.map(sport=>({date,slot,sport})))),8,async j=>{const p="morning/"+j.date+"/"+j.slot;
  const pp=J(await get(p+"/partner-prizepicks/"+j.sport+".json")),pb=J(await get(p+"/prizepicks/"+j.sport+".json"));
  const ud=await get(p+"/underdog-native/scheduled/"+j.sport+"-receipt.json");
  const n=(pp?.rows?.length??0)+(pb?.rows?.length??0);if(!n&&!(ud&&typeof ud!=="string"))return;
  const o=raw[j.date]??={};o[j.sport+"@"+j.slot]={prizepicksRows:n,underdogReceipt:!!(ud&&typeof ud!=="string")};});
 const sortObj=o=>Object.fromEntries(Object.entries(o).sort());
 console.log("SETTLEMENT",JSON.stringify({docs,gradedKeys:graded.size,standardByAsOfDate:sortObj(gStd)}));
 for(const [d,v] of Object.entries(sortObj(out)))console.log("FREEZE",d,JSON.stringify(sortObj(v)));
 for(const [d,v] of Object.entries(sortObj(raw)))console.log("RAW",d,JSON.stringify(sortObj(v)));
})().catch(e=>{console.error("inventory_failed",e?.message);process.exitCode=1;});
