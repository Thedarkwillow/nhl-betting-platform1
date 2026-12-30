"use strict";
// Temporary, read-only, counts only: how complete are the retained ESPN charts?
const {archiveFrom,sha}=require("../morning-board-identity-join.cjs"),S=require("../nba-shot-zone-paper.cjs"),{chartCompleteness}=require("../collect-nba-espn-history.cjs"),{ROOT}=require("../build-current-prop-nfl-rush-context.cjs");
(async()=>{
 const a=archiveFrom(process.env),at=new Date().toISOString(),add=(o,k,v=1)=>{o[k]=(o[k]??0)+v;};
 const cur={},packets=await S.readPackets(a,at),used=new Map();
 for(const p of packets)for(const g of p.games)if(g.coordinateFrame==="espn_halfcourt_checked_shot_distances_v1")used.set(g.eventId,g.source??"");
 const T=S.retained(ROOT,at).filter(x=>x.id.slice(3,5)==="26");
 const out={at,packetGames:used.size,targets:T.length,states:{},frames:{},details:{all:{},used:{}},attemptErr:{},gameNet:{},surplusPlayers:0,deficitPlayers:0,surplus:0,deficit:0,madeErr:0,usedComplete:0,usedIncomplete:0,firstMiss:{},officialAttempts:{}};
 for(let i=0;i<T.length;i+=10)await Promise.all(T.slice(i,i+10).map(async x=>{
  let m,d;try{m=await a.read("morning/nba-espn-history-v1/done/"+Number(x.id)+".json",{missingOk:true});if(!m)return add(out.states,"no_marker");
   const k=JSON.parse(m).key,b=await a.read(k,{missingOk:true});if(!b||!k.endsWith("-"+sha(b).slice(0,16)+".json"))return add(out.states,"digest");d=JSON.parse(b);}catch{return add(out.states,"unreadable");}
  add(out.frames,d.shotFrame?.status??"none");if(d.shotFrame?.status!=="verified")return;
  const c=chartCompleteness(d.players,true);add(out.states,(used.has(x.id)?"used_":"unused_")+c.status);
  for(const [k,v] of Object.entries(c))if(typeof v==="number"&&v){add(out.details.all,k,v);if(used.has(x.id))add(out.details.used,k,v);}
  let net=0;const off=new Map(x.doc.rows.filter(r=>r.appeared).map(r=>[String(r.playerId),r]));
  for(const p of d.players){const z=p.zones??[],n=z.reduce((s,v)=>s+v[0],0),e=n-p.fga,me=z.reduce((s,v)=>s+v[1],0)-p.fgm;net+=e;add(out.attemptErr,String(e));if(e>0){out.surplusPlayers++;out.surplus+=e;}if(e<0){out.deficitPlayers++;out.deficit-=e;}if(me)out.madeErr++;
   const o=off.get(String(p.playerId));add(out.officialAttempts,!o?"absent":o.fieldGoalsAttempted===undefined?"no_official_field":o.fieldGoalsAttempted===p.fga&&o.threePointersAttempted===p.tpa?"match":"mismatch");}
  add(out.gameNet,String(net));
 }));
 console.log(JSON.stringify(out));
})().catch(e=>{console.error(e.message);process.exitCode=1;});
