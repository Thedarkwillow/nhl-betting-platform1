"use strict";
// Official full-game skater facts only. Reconcile every regulation/OT goal
// and every assist to the independently archived final before admitting zeros.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const dir="research/independent-traditional-history/day-receipts/nhl-power-play";
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const hash=s=>/^[a-f0-9]{64}$/.test(s),dt=Date.parse;
const kind="nhl_reconciled_power_play_v1";
const url=id=>"https://api-web.nhle.com/v1/gamecenter/"+id+"/landing";
const valid=n=>Number.isSafeInteger(n)&&n>=0;
function check(ok){if(!ok)throw Error("nhl_pp_unreconciled");}
function reconcile(g,d){
 const e=g.event;
 check(e.namespace==="nhl:official"&&e.completed===true&&e.status==="post"&&/^\d{4}02\d{4}$/.test(e.eventId)&&
  String(d.id)===e.eventId&&d.gameType===2&&["OFF","FINAL"].includes(d.gameState)&&dt(d.startTimeUTC)===dt(e.startAt));
 const teams=new Map();
 for(const side of ["home","away"]){
  const team=d[side+"Team"];
  check(team?.abbrev&&team.abbrev===e.teams.find(t=>t.homeAway===side)?.abbr&&valid(team.score));
  teams.set(team.abbrev,{score:team.score,goals:0,skaters:0});
 }
 check(teams.size===2);
 const by=new Map(),seen=new Set();
 for(const p of g.rows){
  if(!p.appeared)continue;
  check(teams.has(p.team)&&/^\d+$/.test(p.playerId)&&!by.has(String(p.playerId)));
  const goalie=p.listedGamePosition==="G"||"saves" in p.stats||"goalsAgainst" in p.stats;
  if(!goalie)teams.get(p.team).skaters++;
  by.set(String(p.playerId),{p,goalie,goals:0,assists:0,pp:0});
 }
 const periods=d.summary?.scoring;
 check(Array.isArray(periods)&&periods.length>=3&&periods.length<=5);
 for(const [i,period] of periods.entries()){
  const desc=period.periodDescriptor;
  check(desc.number===i+1&&desc.periodType===(i<3?"REG":i===3?"OT":"SO"));
  if(i===4)continue;
  check(Array.isArray(period.goals));
  for(const goal of period.goals){
   const team=goal.teamAbbrev?.default;
   check(teams.has(team)&&Number.isSafeInteger(goal.eventId)&&!seen.has(goal.eventId)&&
    ["ev","pp","sh"].includes(goal.strength)&&Array.isArray(goal.assists)&&goal.assists.length<=2);
   teams.get(team).goals++;seen.add(goal.eventId);
   const ids=[goal.playerId,...goal.assists.map(a=>a.playerId)];
   check(new Set(ids).size===ids.length);
   for(const [j,id] of ids.entries()){
    const x=by.get(String(id));check(Number.isSafeInteger(id)&&x?.p.team===team);
    x[j?"assists":"goals"]++;
    if(goal.strength==="pp")x.pp++;
   }
  }
 }
 const shootout=d.gameOutcome?.lastPeriodType==="SO"||periods.length===5;
 let extra=0;
 for(const t of teams.values()){
  check(t.skaters>=5&&[0,1].includes(t.score-t.goals));extra+=t.score-t.goals;
 }
 check(extra===(shootout?1:0));
 if(shootout)check(new Set([...teams.values()].map(t=>t.goals)).size===1);
 const values={};
 for(const {p,goalie,goals,assists,pp} of by.values()){
  if(goalie)continue;
  check(p.stats.goals===goals&&p.stats.assists===assists&&p.stats.points===goals+assists&&
   (p.stats.powerPlayPoints===undefined||p.stats.powerPlayPoints===pp));
  values[p.playerId]=pp;
 }
 return values;
}
function receipts(root){
 const folder=path.join(root,dir);
 if(!fs.existsSync(folder))return [];
 return fs.readdirSync(folder).filter(f=>/^[a-f0-9]{64}\.json$/.test(f)).map(f=>{
  const b=fs.readFileSync(path.join(folder,f));check(sha(b)===f.slice(0,64));
  const d=JSON.parse(b);check(d.kind===kind&&hash(d.boxDigest)&&hash(d.landingDigest)&&d.source===url(d.eventId));
  return d;
 });
}
function index(root,at){
 const out=new Map();
 for(const d of receipts(root)){
  if(!d.values||!hash(d.verifiedBoxDigest)||!(dt(d.startAt)<dt(d.observedAt)&&dt(d.observedAt)<=dt(at)))continue;
  const key=[d.eventId,d.startAt,d.boxDigest].join("|");
  if(!out.has(key))out.set(key,d);
  else if(JSON.stringify(out.get(key)?.values)!==JSON.stringify(d.values))out.set(key,null);
 }
 return g=>out.get([g.event.eventId,g.event.startAt,g.sourceDigest].join("|"));
}
async function recover(root,games,at,get,save){
 const done=new Set(receipts(root).filter(d=>d.values||dt(at)-dt(d.observedAt)<86400000).map(d=>d.boxDigest));
 const stats={attempted:0,verified:0,rejected:0,skaters:0};
 for(const g of games.sort((a,b)=>dt(b.event.startAt)-dt(a.event.startAt))){
  const e=g.event;
  if(done.has(g.sourceDigest)||!hash(g.sourceDigest)||!/^\d{4}02\d{4}$/.test(e.eventId)||!e.completed||e.status!=="post")continue;
  if(stats.attempted>=24)break;
  if(stats.attempted)await new Promise(resolve=>setTimeout(resolve,350));
  stats.attempted++;done.add(g.sourceDigest);
  // Older archives read defensemen, but the league also uses defense.
  // Re-read incomplete rosters without rewriting the earlier observation.
  let box=g;
  if(!g.rows.some(p=>p.listedGamePosition==="D")){
   const b=await get("https://api-web.nhle.com/v1/gamecenter/"+e.eventId+"/boxscore","application/json");
   if(!b)break;
   try{
    const rows=require("../scripts/pickfinder-public-identity.cjs").nhlFinal(JSON.parse(b.b),e);
    check(sha(b.b)===b.digest&&g.rows.every(p=>rows.some(x=>x.playerId===p.playerId&&x.team===p.team&&
     ["points","goals","assists"].every(k=>p.stats[k]===x.stats[k]))));
    box={...g,rows,sourceDigest:b.digest,observedAt:b.at};
   }catch{stats.rejected++;continue;}
  }
  const source=url(e.eventId),q=await get(source,"application/json");if(!q)break;
  const doc={kind,eventId:e.eventId,startAt:e.startAt,observedAt:q.at,boxDigest:g.sourceDigest,landingDigest:q.digest,source};
  try{
   check(dt(e.startAt)<dt(g.observedAt)&&dt(g.observedAt)<=dt(q.at)&&sha(q.b)===q.digest);
   check(dt(box.observedAt)<=dt(q.at));
   const values=reconcile(box,JSON.parse(q.b));
   doc.verifiedBoxDigest=box.sourceDigest;
   doc.skaters=box.rows.filter(p=>Object.hasOwn(values,p.playerId)).map(p=>({playerId:p.playerId,team:p.team,toi:p.toi,assists:p.stats.assists}));
   doc.values=values;stats.verified++;stats.skaters+=Object.keys(doc.values).length;
  }catch{stats.rejected++;doc.status="unreconciled";}
  save(root,dir,doc);
 }
 return stats;
}
module.exports={reconcile,index,recover};
