"use strict";
// Official final Event Summary: exact skater total and PP/SH/EV time.
// Official final gamecenter box and landing: exact player IDs and PP goals/assists.
const dt=Date.parse,canon=x=>String(x??"").normalize("NFD").replace(/\p{M}/gu,"").toUpperCase().replace(/[^A-Z0-9]/g,"");
const clean=x=>x.replace(/<[^>]*>/g,"").replace(/&nbsp;|&#160;/gi," ").replace(/&amp;/gi,"&").trim();
const cells=s=>[...s.matchAll(/<td\b[^>]*>(.*?)<\/td>/gis)].map(m=>clean(m[1]));
const time=s=>{const m=String(s??"").match(/^(\d{1,2}):([0-5]\d)$/);return m?60*Number(m[1])+Number(m[2]):null;};
const rows=s=>[...s.matchAll(/<tr(?:\s[^>]*)?>((?:(?!<tr\b).)*?)<\/tr>/gis)].map(m=>m[1]);
const final=d=>["OFF","FINAL"].includes(d?.gameState);
function parse(html,box,landing,expected){
 const id=String(expected.eventId),start=expected.startAt;
 if(!/^\d{4}02\d{4}$/.test(id)||String(box?.id)!==id||String(landing?.id)!==id||!final(box)||!final(landing)||dt(box.startTimeUTC)!==dt(start)||dt(landing.startTimeUTC)!==dt(start)||
    box.gameDate!==landing.gameDate||box.periodDescriptor?.periodType==="SO"||landing.periodDescriptor?.periodType==="SO")throw Error("nhl_pp_final_identity");
 if(typeof html!=="string"||html.length>2000000||!html.includes("Event Summary")||!new RegExp("Game\\s+(?:0*)"+Number(id.slice(-4))+"<","i").test(html)||!/>\s*Final\s*</i.test(html))throw Error("nhl_pp_summary_identity");
 const date=new Date(box.gameDate+"T12:00:00Z").toLocaleDateString("en-US",{timeZone:"UTC",weekday:"long",month:"long",day:"numeric",year:"numeric"});
 if(!html.includes(date))throw Error("nhl_pp_summary_date");
 const sides=["away","home"],points=new Map(),goals=new Map(),byId=new Map(),result=[];
 for(const side of sides){
  const tm=box[side+"Team"],lt=landing[side+"Team"],opp=box[(side==="away"?"home":"away")+"Team"],ps=box.playerByGameStats?.[side+"Team"];
  if(tm?.abbrev!==lt?.abbrev||tm?.score!==lt?.score||!expected.teams.includes(tm.abbrev)||!expected.teams.includes(opp.abbrev)||tm.abbrev===opp.abbrev||!Array.isArray(ps?.forwards)||!Array.isArray(ps?.defense))throw Error("nhl_pp_team_identity");
  const skaters=[...ps.forwards,...ps.defense];
  if(skaters.length!==18||new Set(skaters.map(p=>p.playerId)).size!==18||new Set(skaters.map(p=>p.sweaterNumber)).size!==18)throw Error("nhl_pp_incomplete_skaters");
  for(const p of skaters){if(!Number.isSafeInteger(p.playerId)||byId.has(p.playerId))throw Error("nhl_pp_duplicate_player");byId.set(p.playerId,tm.abbrev);points.set(p.playerId,0);goals.set(p.playerId,0);}
  const cls=side==="away"?"visitorsectionheading":"homesectionheading",marker=new RegExp('<td[^>]*colspan="3"[^>]*rowspan="2"[^>]*'+cls+'[^>]*>([^<]+)</td>','gi');
  const marks=[...html.matchAll(marker)];
  if(marks.length!==1||canon(marks[0][1])!==canon(tm.placeName?.default+" "+tm.commonName?.default))throw Error("nhl_pp_summary_team");
  const body=html.slice(marks[0].index),header=rows(body.slice(body.indexOf("</tr>")+5))[0];
  if(JSON.stringify(cells(header??""))!==JSON.stringify(["TOT","SHF","AVG","PP","SH","EV"]))throw Error("nhl_pp_summary_columns");
  const end=body.indexOf("TEAM TOTALS");if(end<0)throw Error("nhl_pp_summary_totals");
  const table=rows(body.slice(0,end)).map(cells).filter(r=>r.length===25&&/^\d{1,2}$/.test(r[0])&&r[1]!=="G");
  if(table.length!==18||new Set(table.map(r=>r[0])).size!==18)throw Error("nhl_pp_summary_skaters");
  for(const p of skaters){
   const r=table.find(x=>Number(x[0])===p.sweaterNumber),bname=canon(p.name?.default),nameParts=r?.[2].split(",")??[];
   if(!r||r[1]!==p.position||nameParts.length!==2||!canon(nameParts[1])||canon(nameParts[1])[0]+canon(nameParts[0])!==bname)throw Error("nhl_pp_sweater_name_identity");
   const [total,pp,sh,ev]=[r[9],r[12],r[13],r[14]].map(time);
   if([total,pp,sh,ev].some(x=>x===null)||total<=0||Math.abs(total-(pp+sh+ev))>1||Math.abs(total-time(p.toi))>1)throw Error("nhl_pp_toi_reconcile");
   result.push({eventId:id,playerId:String(p.playerId),team:tm.abbrev,opponent:opp.abbrev,startAt:start,position:p.position,totalSeconds:total,ppSeconds:pp,shSeconds:sh,evSeconds:ev,powerPlayGoals:p.powerPlayGoals});
  }
 }
 const scored=new Map(sides.map(s=>[box[s+"Team"].abbrev,0]));
 for(const period of landing.summary?.scoring??[]){
  if(!Array.isArray(period.goals))throw Error("nhl_pp_goal_rows");
  for(const g of period.goals){
   const tm=g.teamAbbrev?.default,ids=[g.playerId,...(g.assists??[]).map(a=>a.playerId)];
   if(!scored.has(tm)||new Set(ids).size!==ids.length||ids.some(p=>byId.get(p)!==tm)||!["pp","ev","sh"].includes(g.strength))throw Error("nhl_pp_goal_identity");
   scored.set(tm,scored.get(tm)+1);
   if(g.strength==="pp"){for(const p of ids)points.set(p,points.get(p)+1);goals.set(g.playerId,goals.get(g.playerId)+1);}
  }
 }
 for(const side of sides)if(scored.get(box[side+"Team"].abbrev)!==box[side+"Team"].score)throw Error("nhl_pp_score_reconcile");
 for(const r of result){const id=Number(r.playerId);if(!Number.isSafeInteger(r.powerPlayGoals)||goals.get(id)!==r.powerPlayGoals||points.get(id)>0&&r.ppSeconds===0)throw Error("nhl_pp_points_reconcile");r.powerPlayPoints=points.get(id);}
 return result;
}
module.exports={parse,time};
