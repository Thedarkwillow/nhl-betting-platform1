"use strict";
// Native provider archive scope, not independent finals or model eligibility.
const {createHash}=require("node:crypto");
const routes={NHL:"nhl",NFL:"nfl",CS2:"cs",VALORANT:"valorant",DOTA2:"dota",LOL:"lol"};
const seasons=[2026,2025,2024,2023],esports=["CS2","VALORANT","DOTA2","LOL"];
const pos=x=>Number.isSafeInteger(x)&&x>0;
const day=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x;
const hash=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0,24);
function scope(sport,kind,season,values=[]){
 if(!routes[sport]||!seasons.includes(season)||!Array.isArray(values))throw Error("multi_scope");
 const traditional=["NHL","NFL"].includes(sport);
 if(traditional){
  if(!["games",...(sport==="NHL"?["boxes","periods"]:["stats","snaps"])].includes(kind)|| (kind==="games"?values.length!==0:!values.length||values.length>20||values.some(x=>!pos(x))))throw Error("multi_scope");
 }else if(!["matches","maps","map_stats"].includes(kind)||!values.length||(kind==="matches"?values.length>7||values.some(x=>!day(x)||!x.startsWith(String(season))||x>"2026-12-01"):values.length!==1||!pos(values[0])))throw Error("multi_scope");
 const v=[...new Set(values)].sort();if(v.length!==values.length)throw Error("multi_scope");
 return {sport,kind,season,values:v,id:["multi",sport,season,kind,hash(v)].join("/")};
}
// Valorant map-stat responses, like CS2 map stats, are documented unpaginated.
const nonpaged=p=>p.kind==="maps"||(["CS2","VALORANT"].includes(p.sport)&&p.kind==="map_stats");
function rowIdentity(p,x){if(p.kind==="boxes"||(p.sport==="NFL"&&p.kind==="stats"))return pos(x.game?.id)&&pos(x.player?.id)?JSON.stringify([x.game.id,x.player.id]):null;return p.sport==="CS2"&&p.kind==="map_stats"?x.player?.id??x.player_id:x.id;}
function urlFor(p,cursor){
 const {sport,kind,season,values}=p,u=new URL("/"+routes[sport]+"/v1/"+({games:"games",boxes:"box_scores",periods:"player_period_stats",stats:"stats",snaps:"snap_counts",matches:"matches",maps:"match_maps",map_stats:"player_match_map_stats"}[kind]),"https://api.balldontlie.io");
 if(!nonpaged(p)){u.searchParams.set("per_page","100");if(cursor!==null)u.searchParams.set("cursor",String(cursor));}
 else if(cursor!==null)throw Error("cursor_invalid");
 if(kind==="games"){u.searchParams.append("seasons[]",String(season));if(sport==="NFL")u.searchParams.append("season_types[]","2");}
 if(["boxes","periods","stats","snaps"].includes(kind)){for(const x of values)u.searchParams.append("game_ids[]",String(x));if(kind==="periods"){u.searchParams.set("season",String(season));u.searchParams.set("postseason","false");}if(kind==="snaps")u.searchParams.set("season_type","2");}
 if(kind==="matches")for(const x of values)u.searchParams.append("dates[]",x);
 if(kind==="maps")u.searchParams.append(sport==="CS2"?"match_ids[]":"match_id",String(values[0]));
 if(kind==="map_stats")u.searchParams.set("match_map_id",String(values[0]));
 return u;
}
function validate(p,doc,cursor){
 if(!Array.isArray(doc?.data)||doc.data.length>100||(!nonpaged(p)&&(!doc.meta||typeof doc.meta!=="object")))throw Error("page_schema");
 if(nonpaged(p)&&cursor!==null)throw Error("cursor_invalid");
 const next=doc.meta?.next_cursor??null;
 if(next!==null&&(nonpaged(p)||!pos(next)||next===cursor||!doc.data.length))throw Error("cursor_invalid");
 const seen=new Set();
 for(const x of doc.data){
  const id=rowIdentity(p,x);if(!((p.kind==="boxes"||(p.sport==="NFL"&&p.kind==="stats"))?typeof id==="string":pos(id))||seen.has(id))throw Error("row_id");seen.add(id);
  if(p.kind==="games"&&(x.season!==p.season||(p.sport==="NFL"&&x.postseason!==false)))throw Error("season_mismatch");
  if(["boxes","periods","stats","snaps"].includes(p.kind)&&(!p.values.includes(x.game_id??x.game?.id)||!pos(x.player?.id??x.player_id)))throw Error("game_scope_mismatch");
  if(p.sport==="NFL"&&p.kind==="stats"&&(!finalGame("NFL",x.game??{})||x.game.season!==p.season||!pos(x.team?.id)||![x.game.home_team?.id,x.game.visitor_team?.id].includes(x.team.id)||(x.game_id!==undefined&&x.game_id!==x.game.id)||(x.player_id!==undefined&&x.player_id!==x.player.id)))throw Error("game_scope_mismatch");
  if(p.kind==="boxes"&&(x.game?.season!==p.season||x.game?.status_state!=="final"||x.game?.postseason!==false||!pos(x.team?.id)||![x.game?.home_team?.id,x.game?.away_team?.id].includes(x.team.id)))throw Error("game_scope_mismatch");
  if(p.kind==="matches"){
   const t=x.start_time??x.start_date??x.start_at;if(typeof t!=="string"||!Number.isFinite(Date.parse(t))||!p.values.includes(new Date(t).toISOString().slice(0,10)))throw Error("match_date_scope");
  }
  if(p.kind==="maps"&&x.match_id!==p.values[0])throw Error("map_scope");
  if(p.kind==="map_stats"&&(x.match_map_id!==p.values[0]||!pos(x.player?.id??x.player_id)||(p.sport==="VALORANT"&&x.is_final!==true)))throw Error("map_scope");
 }
 return next;
}
const finalGame=(sport,x)=>x.status_state==="final"&&(x.postseason===false&&(sport!=="NFL"||x.season_type===undefined||x.season_type===2));
const finalMatch=x=>x.status_state==="final";
const finalMap=(sport,x)=>sport==="CS2"?pos(x.winner?.id)&&pos(x.duration_seconds)&&Number.isInteger(x.team1_score)&&Number.isInteger(x.team2_score)&&x.team1_score!==x.team2_score:x.status_state==="final"&&pos(x.winner?.id);
function dateGroups(year){
 const end=Date.parse(year===2026?"2026-12-01":year+"-12-31"),start=Date.parse(year+"-01-01"),out=[];
 for(let t=end;t>=start;){const a=[];for(let i=0;i<7&&t>=start;i++,t-=86400000)a.push(new Date(t).toISOString().slice(0,10));out.push(a);}
 return out;
}
// Scan only verified immutable pages; never derive map work from provisional parents.
async function planSport(sport,scan){
 const pending=[],coverage={sport,completedPartitions:0,completedEmpty:0,verifiedRows:0,finalParents:0,unverifiedParents:0};
 const inspect=async(p,visit)=>{const s=await scan(p,{visit});coverage.verifiedRows+=s.rows; if(s.complete){coverage.completedPartitions++;if(!s.rows)coverage.completedEmpty++;}return s;};
 if(["NHL","NFL"].includes(sport)){
  for(const season of seasons){
   const p=scope(sport,"games",season),ids=[];
   const s=await inspect(p,d=>{for(const x of d.data){if(finalGame(sport,x))ids.push(x.id);else coverage.unverifiedParents++;}});
   coverage.finalParents+=ids.length;
   if(!s.complete){pending.push(p);continue;}
   ids.sort((a,b)=>a-b);
   for(let i=0;i<ids.length&&pending.length<12;i+=20){for(const kind of sport==="NHL"?["boxes","periods"]:["stats","snaps"]){const q=scope(sport,kind,season,ids.slice(i,i+20));if(!(await inspect(q)).complete)pending.push(q);}}
   if(pending.length>=12)break;
  }
 }else{
  // Work backwards, completing a weekly cohort before claiming its map coverage.
  outer:for(const season of seasons)for(const days of dateGroups(season)){
   const p=scope(sport,"matches",season,days),matches=[];
   const s=await inspect(p,d=>{for(const x of d.data){if(finalMatch(x))matches.push(x.id);else coverage.unverifiedParents++;}});
   coverage.finalParents+=matches.length;
   if(!s.complete){pending.push(p);break outer;}
   for(const id of matches){
    const q=scope(sport,"maps",season,[id]),maps=[];
    const m=await inspect(q,d=>{for(const x of d.data){if(finalMap(sport,x))maps.push(x.id);else coverage.unverifiedParents++;}});
    if(!m.complete){pending.push(q);if(pending.length>=12)break outer;continue;}
    for(const map of maps){const z=scope(sport,"map_stats",season,[map]);if(!(await inspect(z)).complete)pending.push(z);if(pending.length>=12)break outer;}
   }
   if(pending.length)break outer;
  }
 }
 return {pending,coverage:{...coverage,planningPartial:pending.length>0,independentFinalsVerified:false}};
}
module.exports={scope,urlFor,validate,rowIdentity,planSport,esports,dateGroups,finalGame,finalMap};
