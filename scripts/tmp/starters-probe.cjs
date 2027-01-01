"use strict";
// Temporary read-only replay. Counts only.
const F=require("../collect-free-lineups.cjs"),P=require("../role-propline-archive-reader.cjs"),R=require("../morning-board-identity-join.cjs");
(async()=>{
 const real=R.archiveFrom(process.env),cache=new Map();
 const a={read:(k,o)=>{if(!cache.has(k))cache.set(k,real.read(k,o));return cache.get(k);},putIfAbsent:()=>{throw Error("read_only");}};
 for(const date of ["2026-12-31","2026-12-30","2026-12-29"])await Promise.all([...Array(40).keys()].map(async i=>{
  const b=await a.read("morning/free-lineups-v2/"+date+"/"+i+".receipt.json",{missingOk:true});if(!b)return;const at=JSON.parse(b).retainedAt;
  const base=await F.inspect(a,at),nba=base.rows.filter(r=>r.kind==="nba_published_starter").length;
  const d=JSON.parse(await a.read("morning/free-lineups-v2/"+date+"/"+i+".json"));if(!d.events.some(e=>e.sport==="NBA"))return;
  let reports,err=null;try{reports=await P.read({...real,...a},"NBA",at);}catch(e){err=e.message.slice(0,60);reports=[];}
  const none=await F.listedStarters(a,at,[]),s=await F.listedStarters(a,at,reports);
  console.log(JSON.stringify({date,i,at,nbaRows:nba,reports:reports.length,err,teamsNoReports:none.teams,holdsNoReports:none.holds,teams:s.teams,holds:s.holds}));
 }));
})().catch(e=>{console.error(e.message);process.exit(1);});
