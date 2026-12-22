"use strict";
// Manual research-only same-publisher consistency control export; no chart data, model score, or write
// to the archive. Source digest must match the FTN audit's PBP download.
const dt=Date.parse,day=86400000,hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const pt=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
function controls(packet,canonical,now){
 if(packet?.season!==2026||!hash(packet.sourceDigest)||!(dt(packet.observedAt)<=dt(packet.readbackAt)&&dt(packet.readbackAt)<now)||!Array.isArray(packet.teams))throw Error("ftn_control_packet");
 const games=new Map();
 for(const x of packet.teams){
  const valid=/^2026_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(x.eventId??"")&&canonical(x.team)===x.team&&canonical(x.opponent)===x.opponent&&x.team!==x.opponent&&
   dt(x.startAt)<dt(packet.observedAt)&&[x.attempts,x.carries,x.dropbacks].every(n=>Number.isSafeInteger(n)&&n>=0)&&x.dropbacks>=x.attempts&&x.dropbacks+x.carries>=20;
  if(!valid)throw Error("ftn_control_team_contract");
  const g=games.get(x.eventId)??games.set(x.eventId,new Map()).get(x.eventId);
  if(g.has(x.team))throw Error("ftn_control_duplicate_team");
  g.set(x.team,{team:x.team,opponent:x.opponent,startAt:x.startAt,attempts:x.attempts,carries:x.carries});
 }
 const pairs=[];
 for(const [game,g] of games){if(g.size!==2)continue;const [a,b]=[...g.values()];if(a.team!==b.opponent||a.opponent!==b.team||dt(a.startAt)!==dt(b.startAt))throw Error("ftn_control_team_pair");pairs.push({game,teams:[a,b]});}
 return {sourceDigest:packet.sourceDigest,readbackAt:packet.readbackAt,pairs};
}
async function collect(a,{now=Date.now(),readDay,canonical,aliases}){
 const packets=[];
 for(let i=0;i<8;i++){const p=await readDay(a,pt.format(new Date(now-i*day)));if(p)packets.push(controls(p,canonical,now));}
 return {kind:"restricted_ftn_official_final_controls_v1",researchOnly:true,modelApproved:false,controlLineage:"nflverse_player_team_stats_same_pbp_workflow",independentOfficialFinalVerified:false,aliases,packets};
}
if(require.main===module)(async()=>{
 const fs=require("node:fs"),{archiveFrom}=require("./morning-board-identity-join.cjs"),{readDay}=require("./v5-nfl-pbp-archive.cjs"),{canonicalTeam,registry}=require("../src/team-identity-registry.cjs"),{protectedWindow}=require("./challenger-pregame-snapshot.cjs"),now=Date.now();
 if(protectedWindow(now)){console.log(JSON.stringify({status:"protected_morning_window"}));return;}
 const output=process.argv[2];if(!output)throw Error("ftn_control_output");
 const {canonical,aliases}=registry.sports.NFL,lookup=Object.fromEntries([...canonical.map(x=>[x,x]),...Object.entries(aliases)]);
 const doc=await collect(archiveFrom(process.env),{now,readDay,canonical:x=>canonicalTeam("NFL",x),aliases:lookup});
 if(protectedWindow(Date.now()))return;
 fs.writeFileSync(output,JSON.stringify(doc),{mode:0o600,flag:"wx"});
 console.log(JSON.stringify({status:"same_publisher_final_controls_readback",controlLineage:doc.controlLineage,independentOfficialFinalVerified:false,packets:doc.packets.length,gamePairs:doc.packets.reduce((n,p)=>n+p.pairs.length,0),paidRequests:0}));
})().catch(()=>{console.error(JSON.stringify({status:"same_publisher_final_controls_held",paidRequests:0}));process.exitCode=1;});
module.exports={controls,collect};
