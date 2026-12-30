"use strict";
// Read-only: why frozen NBA rows have no tracking-zone forecast. Counts only.
const {archiveFrom}=require("../morning-board-identity-join.cjs"),P=require("../nba-shot-zone-paper.cjs"),{todaysRows}=require("../challenger-pregame-snapshot.cjs");
const F="propline_nba_tracking_zones_v1";
(async()=>{
 const a=archiveFrom(process.env),all=await P.readPackets(a,new Date().toISOString());
 console.log(JSON.stringify({packets:all.map(p=>[p.observedAt.slice(0,16),p.games.filter(g=>g.coordinateFrame===F).length,p.games.length,p.games.filter(g=>g.coordinateFrame===F).map(g=>g.startAt.slice(5,10)+g.home+g.away).join(" ")]).filter(x=>x[1])}));
 const hist=n=>v=>v.reduce((o,x)=>{o[x]=(o[x]??0)+1;return o;},{});
 const games=new Map(all.flatMap(p=>p.games.filter(g=>g.coordinateFrame===F).map(g=>[g.eventId,g]))),team={},player={};
 for(const g of games.values()){for(const t of [g.home,g.away])team[t]=(team[t]??0)+1;for(const r of g.rows)player[r.team+r.playerId]=(player[r.team+r.playerId]??0)+1;}
 console.log(JSON.stringify({trackingGames:games.size,team,playerGames:hist()(Object.values(player))}));
 for(const date of ["2026-12-28","2026-12-29","2026-12-30"]){
  const rows=(await todaysRows(a,date)).filter(r=>r.sport==="NBA"),byClock=new Map();
  for(const r of rows){if(!byClock.has(r.asOf))byClock.set(r.asOf,[]);byClock.get(r.asOf).push(r);}
  for(const [at,rs] of byClock){
   const packets=all.filter(p=>Date.parse(p.readbackAt)<=Date.parse(at)),had=rs.filter(r=>r.trackingShotZoneShadow).length;
   for(const platform of new Set(rs.map(r=>r.platform)))console.log(JSON.stringify({at,platform,had,rows:rs.length,...P.attachTracking(rs.filter(r=>r.platform===platform).map(({trackingShotZoneShadow,...r})=>r),packets,at)}));
  }
 }
})().catch(e=>{console.error(e.name,/^[a-z0-9_ ]+$/i.test(e.message)?e.message:"hidden");process.exitCode=1;});
