"use strict";
// Provider-native research only: never label BDL IDs as official NBA IDs.
const {partition,scan,plan}=require("./bdl-history-archive.cjs");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {zone,Z}=require("./nba-shot-zone-paper.cjs");
const pos=x=>Number.isSafeInteger(x)&&x>0,n=x=>Number.isSafeInteger(x)&&x>=0;
const final=g=>g?.status_state==="final"&&g.postseason===false&&g.postponed===false&&g.ist_stage!=="Championship";
const blank=()=>Z.map(()=>[0,0]);
function reconcile(g,shots,boxes,season){
 if(!final(g)||g.season!==season||!pos(g.id)||!pos(g.home_team?.id)||!pos(g.visitor_team?.id)||g.home_team.id===g.visitor_team.id||!n(g.home_team_score)||!n(g.visitor_team_score))throw Error("game_scope");
 const teams=[g.home_team.id,g.visitor_team.id],rows=new Map(),seen=new Set();
 for(const b of boxes){
  if(b.game?.id!==g.id||b.game.season!==season||!pos(b.player?.id)||!teams.includes(b.team?.id)||rows.has(b.player.id)||![b.fga,b.fgm,b.fg3a,b.fg3m,b.ftm,b.pts].every(n)||b.fgm>b.fga||b.fg3m>b.fg3a||b.fg3a>b.fga||b.fg3m>b.fgm||b.pts!==2*b.fgm+b.fg3m+b.ftm)throw Error("box_scope");
  rows.set(b.player.id,{playerId:b.player.id,teamId:b.team.id,opponentId:teams.find(t=>t!==b.team.id),zones:blank(),expected:[b.fga,b.fgm,b.fg3a,b.fg3m],points:b.pts,ft:b.ftm});
 }
 for(const [i,t] of teams.entries()){const a=[...rows.values()].filter(r=>r.teamId===t);if(a.length<5||a.reduce((s,r)=>s+r.points,0)!==[g.home_team_score,g.visitor_team_score][i])throw Error("box_team_total");}
 for(const s of shots){const row=rows.get(s.player_id);
  if(!pos(s.id)||seen.has(s.id)||s.game_id!==g.id||s.season!==season||!["regular","ist"].includes(s.season_type)||!row||row.teamId!==s.team_id||typeof s.made!=="boolean"||![2,3].includes(s.shot_value)||![s.coordinate_x,s.coordinate_y,s.shot_distance].every(Number.isFinite))throw Error("shot_scope");
  const z=Z.indexOf(zone({xLegacy:(s.coordinate_x-25)*10,yLegacy:s.coordinate_y*10,shotDistance:s.shot_distance,shotValue:s.shot_value}));
  if(z<0)throw Error("shot_geometry");seen.add(s.id);row.zones[z][0]++;row.zones[z][1]+=Number(s.made);
 }
 for(const row of rows.values()){
  const sum=(start,field)=>row.zones.slice(start).reduce((s,z)=>s+z[field],0);
  if(JSON.stringify([sum(0,0),sum(0,1),sum(3,0),sum(3,1)])!==JSON.stringify(row.expected))throw Error("shot_box_disagreement");
  delete row.expected;
 }
 return {providerGameId:g.id,season,homeTeamId:teams[0],awayTeamId:teams[1],rows:[...rows.values()].sort((a,b)=>a.playerId-b.playerId)};
}
async function archiveResearch(archive,{cap=12,clock=()=>new Date().toISOString()}={}){
 if(!Number.isInteger(cap)||cap<1||cap>12)throw Error("scope_cap");
 const result={kind:"bdl_shot_zone_research_receipt_v1",status:"awaiting_complete_shot_and_box_pages",scopesChecked:0,completedScopes:0,pairStates:{shotIncomplete:0,boxIncomplete:0,bothIncomplete:0},newPackets:0,scopesAlreadyPacketed:0,verifiedGames:0,playerCharts:0,attempts:0,rejections:{},providerRequests:0,paidRequests:0,rawRowsPublished:0,independentFinalsVerified:false,modelApproved:false,blockedSources:["www.nba.com","cdn.nba.com","site.api.espn.com"]};
 const parts=(await plan(archive)).filter(p=>p.kind==="shots");
 // Prefer current-season batches with a persisted shot first page; cap actual scans.
 const {pageKey}=require("./bdl-history-archive.cjs");
 const schedule=new Map();
 for(const season of [2026,2025,2024,2023]){
  await scan(archive,partition("games",season),{visit:d=>{for(const g of d.data)if(final(g))schedule.set(g.id,g);}});
 }
 for(const p of parts){
  if(result.scopesChecked>=cap)break;
  if(!await archive.read(pageKey(p,0),{missingOk:true}))continue;
  const q=partition("stats",p.season,p.ids);
  if(!await archive.read(pageKey(q,0),{missingOk:true}))continue;
  // Scopes already reconciled into a packet are skipped without using the cap, so each run advances to new scopes.
  const done="morning/bdl-shot-zone-research/v1/scope/"+sha(Buffer.from(p.id+"|"+q.id)).slice(0,40)+".json";
  if(await archive.read(done,{missingOk:true})){result.scopesAlreadyPacketed++;continue;}
  result.scopesChecked++;
  const shots=[],boxes=[],pages=[];
  const load=async(part,rows)=>scan(archive,part,{visit:(d,e,b)=>{rows.push(...d.data);pages.push({partition:part.id,digest:sha(b),observedAt:e.observedAt});}});
  const a=await load(p,shots),b=await load(q,boxes);if(!a.complete||!b.complete){result.pairStates[!a.complete&&!b.complete?"bothIncomplete":!a.complete?"shotIncomplete":"boxIncomplete"]++;continue;}
  result.completedScopes++;
  const games=[];
  for(const id of p.ids){
   try{games.push(reconcile(schedule.get(id),shots.filter(x=>x.game_id===id),boxes.filter(x=>x.game?.id===id),p.season));}
   catch(e){const k=/^(game_scope|box_scope|box_team_total|shot_scope|shot_geometry|shot_box_disagreement)$/.test(e.message)?e.message:"unverified_game";result.rejections[k]=(result.rejections[k]??0)+1;}
  }
  // A scope rejected only for data-intrinsic reasons is final; a missing or non-final schedule entry may still arrive.
  if(!games.length){if(p.ids.some(id=>!schedule.has(id)))continue;await immutable(archive,done,Buffer.from(JSON.stringify({kind:"bdl_shot_zone_scope_done_v1",shotPartition:p.id,boxPartition:q.id,packet:null,games:0})+"\n"));continue;}
  const data={kind:"bdl_provider_native_shot_zone_packet_v1",source:"BALLDONTLIE",providerNativeIds:true,independentFinalsVerified:false,modelApproved:false,sourcePages:pages,games};
  const bytes=Buffer.from(JSON.stringify(data)+"\n"),digest=sha(bytes),key="morning/bdl-shot-zone-research/v1/"+digest+".json";
  const existing=await archive.read(key,{missingOk:true});if(existing&&!existing.equals(bytes))throw Error("archive_digest");
  if(!existing){await immutable(archive,key,bytes);result.newPackets++;}
  await immutable(archive,done,Buffer.from(JSON.stringify({kind:"bdl_shot_zone_scope_done_v1",shotPartition:p.id,boxPartition:q.id,packet:digest,games:games.length})+"\n"));
  result.verifiedGames+=games.length;result.playerCharts+=games.reduce((s,g)=>s+g.rows.length,0);
  result.attempts+=games.reduce((s,g)=>s+g.rows.reduce((t,r)=>t+r.zones.reduce((u,z)=>u+z[0],0),0),0);
 }
 if(result.verifiedGames)result.status="provider_native_shot_box_reconciled";
 else if(result.scopesAlreadyPacketed&&!result.scopesChecked)result.status="all_available_scopes_packeted";
 else if(result.completedScopes)result.status="no_box_reconciled_shot_games";
 return result;
}
if(require.main===module)archiveResearch(archiveFrom(process.env)).then(r=>{console.log(JSON.stringify(r));if(!["provider_native_shot_box_reconciled","all_available_scopes_packeted"].includes(r.status))process.exitCode=1;}).catch(()=>{console.error(JSON.stringify({status:"bdl_shot_archive_unverified",providerRequests:0,rawRowsPublished:0}));process.exitCode=1;});
module.exports={reconcile,archiveResearch};
