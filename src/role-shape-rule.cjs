"use strict";
// The NFL role-shape rule fixed on 2027-01-01, for games from 2027-01-02. Do not change it before it is judged: a new idea
// needs a new id and later games. The slope is the last one learned in replay run 53188749571 (8,076 graded board lines,
// learned from slates before 2026-12-31); it is a constant here so later results can never tune it.
const ROLE_RULE=Object.freeze({id:"nfl-role-shape-v1",sport:"NFL",from:"2027-01-02",slope:0.1924,strength:0.1,bar:0.543,looks:[300,600],minSlates:6});
// rows: archived forecasts joined to a result ("higher","lower","push"). The earliest forecast of a prop counts, PrizePicks
// before Underdog, so one prop is one pick. Outcomes never decide which row counts.
function rulePicks(rows,rule=ROLE_RULE){
 const best=new Map(),rank=r=>[r.platform==="PrizePicks"?0:1,Date.parse(r.asOf),String(r.offerId)];
 for(const r of rows){
  if(r.sport!==rule.sport||r.slate<rule.from||!Number.isFinite(r.p)||Math.abs(r.p-0.5)<rule.strength-1e-12)continue;
  const k=JSON.stringify([r.eventId,r.playerId,r.market]),o=best.get(k);
  if(!o){best.set(k,r);continue;}
  const a=rank(r),b=rank(o),i=a.findIndex((x,j)=>x!==b[j]);if(i>=0&&a[i]<b[i])best.set(k,r);
 }
 return [...best.values()].filter(r=>r.result!=="push").map(r=>({slate:r.slate,platform:r.platform,market:r.market,p:r.p,anchored:r.anchored,
  side:r.p>0.5?"higher":"lower",hit:Number((r.p>0.5?"higher":"lower")===r.result)}));
}
module.exports={ROLE_RULE,rulePicks};
