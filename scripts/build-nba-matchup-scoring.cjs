"use strict";
const fs=require('node:fs'),{createHash}=require('node:crypto');
const source='https://site.api.espn.com/apis/v2/sports/basketball/nba/standings?season=2027';
const ids='ATL BOS BKN CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR UTA WAS'.split(' ');
function parse(raw,observedAt){
 const d=JSON.parse(raw),entries=d.children?.flatMap(c=>c.standings?.entries??[])??[],teams=new Set();
 if(d.season?.year!==2027||entries.length!==30||!Number.isFinite(Date.parse(observedAt)))throw Error('Incomplete NBA standings scope');
 const rows=entries.map(e=>{
  const k=e.team?.abbreviation,t=({GS:'GSW',NO:'NOP',NY:'NYK',SA:'SAS',UTAH:'UTA',WSH:'WAS',BKN:'BKN',BK:'BKN',PHO:'PHX'})[k]??k;
  if(!ids.includes(t)||teams.has(t))throw Error('Invalid NBA standings club');teams.add(t);
  const s=Object.fromEntries(e.stats.map(x=>[x.name,x.value]));
  const fields=[s.wins,s.losses,s.pointsFor,s.pointsAgainst],g=s.wins+s.losses;
  if(!fields.every(n=>Number.isSafeInteger(n)&&n>=0)||g<5||g>82||!Number.isFinite(s.avgPointsFor)||!Number.isFinite(s.avgPointsAgainst)||
     Math.abs(s.pointsFor/g-s.avgPointsFor)>.011||Math.abs(s.pointsAgainst/g-s.avgPointsAgainst)>.011)
   throw Error('NBA standings totals/averages disagree');
  return [t,g,s.pointsFor,s.pointsAgainst,s.wins,s.losses];
 });
 const sum=i=>rows.reduce((n,r)=>n+r[i],0);
 if(sum(2)!==sum(3)||sum(4)!==sum(5))throw Error('NBA league standings do not reconcile');
 return {kind:'nba_standings_scoring_v1',source:'ESPN regular-season standings',observedAt,
  digest:createHash('sha256').update(raw).digest('hex'),season:'2026–27',rows:rows.map(r=>r.slice(0,4))};
}
if(require.main===module){
 const d=parse(fs.readFileSync(process.argv[2]),new Date().toISOString());
 fs.writeFileSync(process.argv[3],JSON.stringify(d)+'\n',{flag:'wx'});
 console.log(JSON.stringify({teams:d.rows.length,games:d.rows.reduce((a,r)=>a+r[1],0)/2,paidRequests:0}));
}
module.exports={parse,source};
