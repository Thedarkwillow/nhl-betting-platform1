"use strict";
// Temporary read-only probe: counts only.
const S=require("../challenger-pregame-snapshot.cjs"),G=require("../snapshot-already-covered.cjs"),{archiveFrom}=require("../morning-board-identity-join.cjs"),{dayClock}=require("../public-morning-readiness.cjs");
const dt=Date.parse,hm=t=>new Intl.DateTimeFormat("en-GB",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit"}).format(new Date(t));
(async()=>{const a=archiveFrom(process.env),total={};
 for(let i=0;i<=16;i++){const d=dayClock(Date.now()-i*86400000).date;if(d<"2026-12-10")break;
  let raw;try{raw=await S.readSnapshots(a,d);}catch(e){console.log(JSON.stringify({d,error:e.name}));continue;}
  const snaps=raw.sort((x,y)=>dt(x.readbackAt)-dt(y.readbackAt));
  const first=new Map(),info=[];
  // Slim passes, in read-back order: first value per offer and model against every later one.
  for(const [n,s] of snaps.entries()){const c={at:hm(s.startedAt),read:hm(s.readbackAt),rows:s.rows.length,complete:G.complete(s),newOffers:0,repeat:0,changed:{},changedNew:{},maxDiff:0,diffOver02:0};
   for(const x of s.rows){const k=JSON.stringify([x.platform,x.offerId,x.asOf]);let o=first.get(k);if(!o){first.set(k,{p:x.pHigher,n,bad:{}});c.newOffers++;continue;}c.repeat++;
    for(const m of ["v1","v2","v3","v4"]){const p=x.pHigher[m],q=o.p[m];if(p==null)continue;if(q==null){o.p[m]=p;continue;}
     if(p!==q){const g=x.sport+"|"+m;c.changed[g]=(c.changed[g]??0)+1;const z=Math.abs(p-q);c.maxDiff=Math.max(c.maxDiff,z);if(z>.02)c.diffOver02++;
      if(!o.bad[m]){o.bad[m]=true;c.changedNew[g]=(c.changedNew[g]??0)+1;total[n+"|"+x.sport]=(total[n+"|"+x.sport]??0)+1;}}}}
   info.push(c);}
  // The gate, replayed at the start clock of each archived snapshot.
  const gate=[];for(const s of snaps){try{const t0=dt(s.startedAt);gate.push({at:hm(s.startedAt),...G.coverage(await G.openRows(a,d,t0),snaps,t0)});}catch(e){gate.push({error:e.name});}}
  console.log(JSON.stringify({d,info,gate}));raw=null;}
 console.log(JSON.stringify({total}));
})().catch(e=>{console.error(e.name);process.exitCode=1;});
