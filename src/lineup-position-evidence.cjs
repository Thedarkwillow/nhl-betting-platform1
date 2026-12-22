"use strict";
// Separate research inputs. A pregame published starter flag is not proof a
// player appeared, nor is a projected NHL unit a confirmed line.
const dt=Date.parse,H=3600000,digest=x=>/^[a-f0-9]{64}$/.test(x??""),key=(...x)=>JSON.stringify(x);
function nbaPublishedFive(doc,event,observedAt){
 const g=doc?.game,teams=event?.teams??[];
 if(event?.sport!=="NBA"||!/^002\d{7}$/.test(String(event.eventId))||String(g?.gameId)!==String(event.eventId)||
  g.gameStatus!==1||g.period!==0||dt(g.gameTimeUTC)!==dt(event.startAt)||
  !(dt(event.observedAt)<=dt(observedAt)&&dt(observedAt)<dt(event.startAt)-900000)||
  teams.length!==2||!Array.isArray(event.roster))return [];
 const out=[];
 for(const side of ["home","away"]){
  const t=g[side+"Team"],tm=teams.find(x=>x.homeAway===side)?.code;
  if(!tm||t?.teamTricode!==tm||!Array.isArray(t.players)||t.score!==0)return [];
  if(t.players.some(p=>String(p.played)!=="0"||!["0","1"].includes(String(p.starter))))return [];
  const five=t.players.filter(p=>String(p.starter)==="1");
  if(five.length!==5||new Set(five.map(p=>String(p.personId))).size!==5||
   five.some(p=>p.status!=="ACTIVE"||!/^\d+$/.test(String(p.personId))))return [];
  for(const p of five){
   const match=event.roster.filter(r=>String(r.playerId)===String(p.personId)&&r.team===tm);
   if(match.length!==1)return [];
   out.push({eventId:String(event.eventId),startAt:event.startAt,team:tm,playerId:String(p.personId),role:"starter",position:match[0].position??null,observedAt});
  }
 }
 return out;
}
// Verified historical starter packet has exact five starting positions for a
// team. Bench status can be inferred ONLY for a player with a reconciled
// positive-minute final in that same game/team and a complete five.
function nbaHistory(packet,at){
 if(!packet||packet.sport!=="NBA"||!digest(packet.packetSha256)||!(dt(packet.observedAt)<=dt(packet.readbackAt)&&dt(packet.readbackAt)<=dt(at)))return [];
 const groups=new Map();
 for(const r of packet.rows??[]){const k=key(r.eventId,r.team,r.startAt);const a=groups.get(k)??[];a.push(r);groups.set(k,a);}
 return [...groups.values()].filter(a=>a.length===5&&new Set(a.map(r=>r.position)).size===5&&new Set(a.map(r=>r.playerId)).size===5&&a.every(r=>["PG","SG","SF","PF","C"].includes(r.position)&&r.minutes>0&&dt(r.startAt)<dt(packet.readbackAt)))
  .map(a=>({eventId:String(a[0].eventId),team:a[0].team,startAt:a[0].startAt,retainedAt:packet.readbackAt,digest:packet.packetSha256,starterIds:a.map(r=>String(r.playerId))}));
}
function nhlHistory(packets,at){
 const m=new Map();
 for(const p of packets??[]){
  if(!digest(p.receiptDigest)||!(dt(p.capturedAt)<=dt(p.readbackAt)&&dt(p.readbackAt)<=dt(at)))continue;
  for(const r of p.projectedRoles??[]){
   if(!/^(F[1-4]|D[1-3]|G[12])$/.test(r.role)||!(dt(p.readbackAt)<dt(r.eventStartsAt)-900000&&dt(r.eventStartsAt)<dt(at)))continue;
   const g=p.sources?.find(s=>String(s.gameId)===String(r.gameId)&&s.startAt===r.eventStartsAt&&[s.home,s.away].includes(r.team));
   if(!g||p.rows?.some(x=>String(x.gameId)===String(r.gameId)&&String(x.playerId)===String(r.playerId)&&x.team===r.team))continue;
   const k=key(String(r.gameId),r.team,String(r.playerId)),x={eventId:String(r.gameId),team:r.team,playerId:String(r.playerId),startAt:r.eventStartsAt,role:r.role,retainedAt:p.readbackAt,digest:p.receiptDigest},old=m.get(k);
   if(!old||dt(x.retainedAt)>dt(old.retainedAt))m.set(k,x);
   else if(dt(x.retainedAt)===dt(old.retainedAt)&&x.role!==old.role)m.set(k,{...old,role:null});
  }
 }
 return [...m.values()].filter(x=>x.role);
}
module.exports={nbaPublishedFive,nbaHistory,nhlHistory};
