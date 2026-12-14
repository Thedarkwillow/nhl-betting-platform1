"use strict";
// Throwaway read-only preview (owner request, Dec 13 PT): per-model provisional results for one Pacific date's
// archived pregame snapshots (challenger-pregame-v1), joined to the same graded rows the qualification report uses.
// Pick = side with frozen p>=0.5 (Higher) else Lower. Pending/void/push/missing grade are counted, never guessed.
// Prints aggregate counts only (no player, event or offer ids). Writes nothing.
const {archiveFrom}=require("../morning-board-identity-join.cjs");
const {load}=require("../publish-paper-grade-performance.cjs");
const {readSnapshots}=require("../challenger-pregame-snapshot.cjs");
const date=process.env.PREVIEW_DATE||"2026-12-13";
(async()=>{
 const a=archiveFrom(process.env);
 const {rows}=await load(a,{lookbackDays:3});
 const g=new Map();for(const r of rows)g.set(JSON.stringify([r.platform,r.offerId,r.asOf]),r);
 const snaps=(await readSnapshots(a,date)).sort((x,y)=>Date.parse(x.readbackAt)-Date.parse(y.readbackAt));
 const seen=new Set(),out={},bump=(k,f)=>{const b=out[k]??={hit:0,miss:0,pending:0,void:0,push:0,noGrade:0,late:0,other:0};b[f]++;};
 let props=0;
 for(const s of snaps)for(const x of s.rows){
  const id=JSON.stringify([x.platform,x.offerId,x.line]);if(seen.has(id))continue;seen.add(id);props++;
  const late=!(Date.parse(s.readbackAt)<Date.parse(x.startAt)-15*60000);
  const r=g.get(JSON.stringify([x.platform,x.offerId,x.asOf]));
  for(const [m,p] of Object.entries(x.pHigher??{})){if(!Number.isFinite(p))continue;
   let f;if(late)f="late";else if(!r)f="noGrade";else if(["pending","void","push"].includes(r.outcome))f=r.outcome;
   else if(!["higher","lower"].includes(r.outcome))f="other";else f=((p>=0.5)===(r.outcome==="higher"))?"hit":"miss";
   const tier=x.tier??"standard";
   for(const k of [m+"|ALL",m+"|"+x.sport,m+"|"+x.sport+"|"+x.platform+"|"+tier,m+"|"+x.platform+"|"+tier,"SIDE|"+m+"|"+x.sport+"|"+x.platform+"|"+tier+"|"+(p>=0.5?"higher":"lower")])bump(k,f);}}
 console.log(JSON.stringify({date,snapshots:snaps.map(s=>({readbackAt:s.readbackAt,rows:s.rows.length,v5:s.v5?.revision??null})),uniqueProps:props,gradedRowsLoaded:rows.length}));
 for(const k of Object.keys(out).sort()){const b=out[k],d=b.hit+b.miss;console.log("RESULT\t"+k+"\t"+JSON.stringify({...b,decided:d,hitRate:d?Math.round(b.hit/d*1000)/10:null}));}
})().catch(e=>{console.error("preview_failed",String(e?.message).slice(0,200));process.exitCode=1;});
