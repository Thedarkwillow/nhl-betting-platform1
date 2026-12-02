"use strict";
const {build}=require("./bdl-research-request-contracts.cjs");
const pos=x=>Number.isSafeInteger(x)&&x>0;
const sports=["NBA","NHL","NFL","MLB"];
const dates=["2026-12-01","2026-11-30","2026-11-29"];
function scope(kind,sport,date=null,gameId=null){
 if(!sports.includes(sport)||!["stories_games","stories_postgame","lab_factors"].includes(kind))throw Error("aux_scope");
 if(kind==="stories_games"&&!dates.includes(date)||kind==="stories_postgame"&&(!dates.includes(date)||!pos(gameId)))throw Error("aux_scope");
 return {aux:true,kind,sport,date,gameId,id:["aux",kind,sport,date??"catalog",gameId??"all"].join("/")};
}
function route(p){
 if(p.kind==="stories_postgame"){const u=new URL("https://api.balldontlie.io/stories/"+p.sport.toLowerCase()+"/games/"+p.gameId+"/postgame");u.searchParams.set("audience","stats");u.searchParams.set("tone","editorial");return {url:u,bearer:true};}
 const x=build(p.kind,{sport:p.sport,date:p.date});return {url:new URL(x.url),bearer:p.kind==="stories_games"};
}
function rows(p,doc){
 if(p.kind==="stories_postgame"){
  if(doc?.game?.id!==p.gameId||!pos(doc?.story?.id)||!Number.isFinite(Date.parse(doc.story.created_at))||typeof doc.story.content!=="string"||typeof doc.story.entity_tags!=="object")throw Error("aux_schema");
  return [doc.story];
 }
 if(!Array.isArray(doc?.data)||doc.data.length>5000||doc.meta?.next_cursor!=null)throw Error("aux_schema");
 const seen=new Set();
 for(const x of doc.data){
  if(!pos(x.id)||seen.has(x.id))throw Error("aux_schema");seen.add(x.id);
  if(p.kind==="lab_factors"&&(x.sport!==p.sport.toLowerCase()||typeof x.slug!=="string"||typeof x.category!=="string"))throw Error("aux_schema");
  if(p.kind==="stories_games"){
   if(!pos(x.home_team?.id)||!pos(x.away_team?.id)||x.home_team.id===x.away_team.id||!Number.isFinite(Date.parse(x.start_time)))throw Error("aux_schema");
   const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(x.start_time));const d=Object.fromEntries(parts.map(y=>[y.type,y.value]));if([d.year,d.month,d.day].join("-")!==p.date)throw Error("aux_schema");
  }
 }
 return doc.data;
}
async function plan(archive,scan){
 const all=[],pending=[];
 for(const sport of sports){const p=scope("lab_factors",sport);all.push(p);if(!(await scan(archive,p)).complete)pending.push(p);}
 for(const date of dates)for(const sport of ["NBA","NHL","NFL"]){
  const p=scope("stories_games",sport,date),ids=[];all.push(p);
  const s=await scan(archive,p,{visit:d=>{for(const x of d.data)ids.push(x.id);}});
  if(!s.complete){pending.push(p);continue;}
  // Past-date narratives are research-only, not pregame inputs.
  if(date!=="2026-12-01")for(const id of ids){const q=scope("stories_postgame",sport,date,id);all.push(q);if(!(await scan(archive,q)).complete)pending.push(q);}
 }
 return {all,pending};
}
module.exports={scope,route,rows,plan};
