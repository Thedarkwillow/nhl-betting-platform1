"use strict";
const S=require("../nba-shot-zone-paper.cjs"),{archiveFrom}=require("../morning-board-identity-join.cjs");
(async()=>{
 const real=archiveFrom(process.env),mem=new Map(),at=()=>new Date().toISOString();
 // Read-only on R2: writes stay in memory.
 const archive={read:async(k,o)=>mem.get(k)??await real.read(k,o),putIfAbsent:async(k,b)=>!mem.has(k)&&!!mem.set(k,b)};
 const stored=await S.readStoredPackets(archive,at()),kinds={};
 for(const p of stored)for(const g of p.games){const k=[g.source??"official",g.coordinateFrame??"none",g.withheldRows===undefined?"old":"new"].join("|"),c=kinds[k]??={games:0,rows:0};c.games++;c.rows+=g.rows.length;}
 console.log(JSON.stringify({packets:stored.length,kinds}));
 const t0=Date.now(),r=await S.proveLegacy(archive);console.log(JSON.stringify({...r,ms:Date.now()-t0}));
 const later="2026-12-31T14:00:00.000Z",after=await S.readPackets(archive,later);
 console.log(JSON.stringify({before:S.prepare(stored,later).sample,after:S.prepare(after,later).sample}));
 const pairs=ps=>{const m=new Map();for(const p of ps)for(const g of p.games)if(g.coordinateFrame!=="propline_nba_tracking_zones_v1")for(const r of g.rows)m.set(r.playerId+"|"+r.team+"|"+r.opponent,r);return m;};
 const A=S.prepare(stored,later),B=S.prepare(after,later),c={};
 for(const r of pairs(stored).values())for(const market of ["points","threePointersMade"]){const o={sport:"NBA",period:"full_game",market,line:market==="points"?12.5:1.5,startAt:"2027-01-01T00:00:00Z",eventId:"1",playerId:r.playerId,team:r.team,opponent:r.opponent},x=A(o),y=B(o),z=c[market]??={asked:0,before:0,after:0,maxShift:0};
  z.asked++;z.before+=!!x;z.after+=!!y;if(x&&y)z.maxShift=Math.max(z.maxShift,Math.abs(x.probability.higher-y.probability.higher));}
 console.log(JSON.stringify(c));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
