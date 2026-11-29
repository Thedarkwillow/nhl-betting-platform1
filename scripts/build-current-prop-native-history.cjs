"use strict";
const {writeFileSync}=require("node:fs"),path=require("node:path");
const {archive}=require("./report-native-workload-matchup.cjs");
const {fields}=require("../assets/current-prop-native-history.js");
const dt=Date.parse, hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const id=x=>/^\d{1,12}$/.test(String(x));
const team=x=>/^[A-Z]{2,4}$/.test(x??"");
const iso=x=>new Date(dt(x)).toISOString();
function clock(eventAt,availableAt,asOf){return Number.isFinite(dt(eventAt))&&dt(eventAt)<dt(availableAt)&&dt(availableAt)<=dt(asOf);}
function season(eventAt){const d=new Date(dt(eventAt)), y=d.getUTCFullYear()-(d.getUTCMonth()<6?1:0);return y+"-"+(y+1);}
function project(sport,docs,at){
 const markets=Object.keys(fields[sport]), out=new Map(),conflicts=new Set();
 function add(eventId,playerId,opponent,eventAt,availableAt,venue,minutes,p){
  if(!id(playerId)||!id(eventId)||!team(opponent)||!Number.isFinite(minutes)||minutes<=0||minutes>90||!clock(eventAt,availableAt,at))return;
  const values=markets.map(m=>p[fields[sport][m]]).map(n=>Number.isInteger(n)&&n>=0?n:null);
  if(values.every(x=>x===null))return;
  const row=[String(playerId),String(eventId),opponent,season(eventAt),iso(eventAt),iso(availableAt),venue,minutes,values];
  const token=JSON.stringify(row.slice(0,2)), old=out.get(token);
  const sig=x=>JSON.stringify(x.filter((_,i)=>i!==5));
  if(old&&sig(old)!==sig(row))conflicts.add(token);
  if(!old||dt(row[5])<dt(old[5]))out.set(token,row);
 }
 for(const d of docs){
  if(sport==="NBA"){
   if(d.kind!=="nba_official_web_final_history_v1"||d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true||
      !hash(d.sourceResponseSha256)||!/^https:\/\/www\.nba\.com\/game\//.test(d.sourceUrl??"")||
      !String(d.gameId).padStart(10,"0").startsWith("002"))continue;
   for(const p of d.rows??[])if(p.gameId===d.gameId&&p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true&&team(p.team)&&p.opponent!==p.team)
    // The box-score flag does not establish a non-neutral physical venue.
    add(d.gameId,p.playerId,p.opponent,d.startAt,d.capturedAt,"unknown",p.minutes,p);
  }else if(sport==="NHL"&&d.kind==="nhl_official_recent_final_stats_v1"&&dt(d.observedAt)<=dt(at)){
   for(const g of d.games??[]){
    const e=g.event;
    if(e?.namespace!=="nhl:official"||e.completed!==true||e.status!=="post"||!/^\d{4}02\d{4}$/.test(e.eventId)||
      !hash(g.sourceDigest)||!clock(e.startAt,g.observedAt,d.observedAt)||e.teams?.length!==2||
      !e.teams.every(x=>team(x.abbr))||e.teams[0].abbr===e.teams[1].abbr)continue;
    for(const p of g.rows??[]){
     const own=e.teams.find(x=>x.abbr===p.team),opp=e.teams.find(x=>x.abbr!==p.team), m=/^(\d{1,2}):([0-5]\d)$/.exec(p.toi);
     if(p.appeared!==true||!own||!opp||!m)continue;
     add(e.eventId,p.playerId,opp.abbr,e.startAt,g.observedAt,"unknown",Number(m[1])+Number(m[2])/60,p.stats??{});
    }
   }
  }
 }
 return {kind:"current_prop_native_history_v1",sport,markets,
  rows:[...out].filter(([k])=>!conflicts.has(k)).map(([,v])=>v),conflictingAppearances:conflicts.size};
}
if(require.main===module){
 for(const sport of ["NBA","NHL"]){
  const doc=project(sport,archive(process.cwd(),sport),new Date().toISOString());
  if(!doc.rows.length)throw Error("No independently usable "+sport+" final appearances");
  writeFileSync(path.join(process.argv[2],"current-prop-native-"+sport.toLowerCase()+".json"),JSON.stringify(doc)+"\n",{flag:"wx"});
  console.log(JSON.stringify({sport,appearances:doc.rows.length,players:new Set(doc.rows.map(r=>r[0])).size,finals:new Set(doc.rows.map(r=>r[1])).size,
   conflicts:doc.conflictingAppearances,paidRequests:0}));
 }
}
module.exports={project};
