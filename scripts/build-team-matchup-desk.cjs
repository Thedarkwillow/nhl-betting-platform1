"use strict";
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {archive}=require('./report-native-workload-matchup.cjs');
const dt=Date.parse,pin='17a055bd10a267ac9f408dbbcd22aa080069cfb1720c4465f02ff39a5d05a2d7';
const digest=x=>/^[a-f0-9]{64}$/.test(x??'');
const alias={LA:'LAR',JAC:'JAX',WSH:'WAS',AZ:'ARI'};
const club=t=>alias[t]??t;
const data={
 NBA:{metrics:{points:'Points',rebounds:'Rebounds',assists:'Assists',threePointersMade:'Made threes'},n:30},
 NHL:{metrics:{goals:'Credited skater goals',sog:'Skater shots on goal',hits:'Hits',blockedShots:'Blocked shots'},n:32},
 NFL:{metrics:{passing:'Passing yards',rushing:'Rushing yards'},n:32}
};
function project(docs,at,yards){
 const result={kind:'team_matchup_desk_v1',sports:{}};
 for(const [sport,cfg] of Object.entries(data)){
  const events=new Map(),season=2026;
  const add=(id,start,seen,sides)=>{
   if(!(dt(start)<dt(seen)&&dt(seen)<=dt(at))||sides.length!==2||sides[0][0]===sides[1][0]||
     !sides.every(([t,v])=>/^[A-Z]{2,4}$/.test(t)&&v.every(x=>Number.isSafeInteger(x)&&x>=0)))return;
   sides.sort((a,b)=>a[0].localeCompare(b[0]));
   const shape=[id,start,sides],old=events.get(id);
   if(old===null||old&&JSON.stringify(old.shape)!==JSON.stringify(shape)){events.set(id,null);return;}
   if(!old||dt(seen)<dt(old.seen))events.set(id,{shape,seen});
  };
  const sum=(players,fn)=>Object.keys(cfg.metrics).map(k=>players.every(p=>Number.isSafeInteger(fn(p,k))&&fn(p,k)>=0)?players.reduce((a,p)=>a+fn(p,k),0):null);
  if(sport==='NBA')for(const n of docs.NBA){
   if(n.kind!=='nba_official_web_final_history_v1'||n.officialFinalClockVerified!==true||!digest(n.sourceResponseSha256)||
     !String(n.gameId).padStart(10,'0').startsWith('00226'))continue;
   const ps=n.rows.filter(p=>p.appeared===true&&p.officialGameFinalVerified===true&&p.identityVerified===true&&p.gameId===n.gameId);
   if(new Set(ps.map(p=>p.playerId)).size!==ps.length)continue;
   const sides=[...new Set(ps.map(p=>p.team))].map(t=>[t,ps.filter(p=>p.team===t)]);
   if(sides.length!==2||sides.some(([t,v])=>v.length<5||v.some(p=>p.opponent===t||!sides.some(([q])=>q===p.opponent))))continue;
   add(String(n.gameId),n.startAt,n.capturedAt,sides.map(([t,v])=>[t,sum(v,(p,k)=>p[k])]));
  }
  if(sport==='NHL')for(const packet of docs.NHL)for(const g of packet.kind==='nhl_official_recent_final_stats_v1'?packet.games:[]){
   const e=g.event;
   if(e?.namespace!=='nhl:official'||e.status!=='post'||!e.completed||!/^202602/.test(e.eventId)||!digest(g.sourceDigest))continue;
   const ps=g.rows.filter(p=>p.appeared===true&&Number.isSafeInteger(p.stats?.sog));
   if(new Set(ps.map(p=>p.playerId)).size!==ps.length)continue;
   const sides=e.teams.map(({abbr})=>[abbr,ps.filter(p=>p.team===abbr)]);
   if(sides.some(([,v])=>v.length<12)||sides.reduce((a,[,v])=>a+v.length,0)!==ps.length)continue;
   add(e.eventId,e.startAt,g.observedAt,sides.map(([t,v])=>[t,sum(v,(p,k)=>p.stats[k])]));
  }
  if(sport==='NFL'){
   const doc=docs.NFL.find(v=>v.native&&v.season===season);
   const grouped=new Map();
   for(const [id,off,def,passing,rushing] of yards.rows){
    if(!grouped.has(id))grouped.set(id,[]);
    grouped.get(id).push([club(off),club(def),passing,rushing]);
   }
   for(const g of doc?.games??[]){
    if(!g.completedScoreObserved||g.season!==season||!(g.week>=1&&g.week<=18))continue;
    const a=grouped.get(g.gameId)??[],teams=[club(g.home),club(g.away)];
    if(a.length!==2||!teams.every((t,i)=>a.filter(v=>v[0]===t&&v[1]===teams[1-i]).length===1))continue;
    add(g.gameId,g.startAt,'2026-11-29T06:03:12.999Z',a.map(([off,,p,r])=>[off,[p,r]]));
   }
  }
  result.sports[sport]={...cfg,season:sport==='NFL'?'2026':'2026–27',events:[...events.values()].filter(Boolean)
   .map(v=>[...v.shape,v.seen]).sort((a,b)=>dt(a[1])-dt(b[1])),conflicts:[...events.values()].filter(x=>x===null).length};
 }
 return result;
}
if(require.main===module){
 const p=fs.readFileSync('research/independent-native/nfl-team-yards-2026.json');
 if(createHash('sha256').update(p).digest('hex')!==pin)throw Error('NFL team stats digest mismatch');
 const yards=JSON.parse(p),root=process.cwd(),docs=Object.fromEntries(Object.keys(data).map(s=>[s,archive(root,s)]));
 const nr=fs.readFileSync(path.join('research/pickfinder-public-nfl-v1/season',yards.nativeDigest+'.json'));
 if(createHash('sha256').update(nr).digest('hex')!==yards.nativeDigest)throw Error('NFL final digest mismatch');
 docs.NFL=[{...JSON.parse(nr),native:true}];
 const packet=project(docs,new Date().toISOString(),yards);
 fs.writeFileSync(process.argv[2],JSON.stringify(packet)+'\n',{flag:'wx'});
 console.log(JSON.stringify(Object.fromEntries(Object.entries(packet.sports).map(([s,v])=>[s,{finals:v.events.length,clubs:new Set(v.events.flatMap(e=>e[2].map(p=>p[0]))).size,conflicts:v.conflicts}]))));
}
module.exports={project};
