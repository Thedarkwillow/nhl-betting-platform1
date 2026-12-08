"use strict";
// Resolves pending paper grades from independent participation evidence. PrizePicks rule (help center, "DNPs,
// Reboots, and Ties"): a player who does not play a single second/snap is marked DNP and removed from the lineup
// regardless of More/Less; a player who plays settles on official stats. So a pending row becomes "void" only with
// positive evidence of non-participation:
//  NBA: absent from the official box appearances AND listed as did-not-play in the reconciled ESPN box (reason kept);
//  NHL: absent from a complete official gamecenter boxscore (>=18 skaters and a goalie for the team are listed,
//   zero-stat players included)
//  (fetched for the pending games only: one official boxscore request per game).
// NFL rows stay pending until an independent active/inactive list exists (a missing stat can mean zero catches).
// Original forecasts and assessments are never modified: void rows are written to a separate immutable
// participation-settlement chain that the grade publisher reads. Counts only are printed.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const path=require("node:path");
const BASE="morning/paper-cal-v1/assessments/",PART=BASE+"participation/",ESPN="morning/nba-espn-history-v1";
const gradeKey=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
const canon=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b/g,"").replace(/[^a-z0-9]/g,"");
const nameOf=r=>r.player??r.identity?.player??null,teamOf=r=>r.team??r.identity?.team??null;

async function pendingRows(a,t,lookbackDays){
 const saved=new Map();
 for(let i=0;i<=lookbackDays;i++){const d=dayClock(t-i*86400000).date;
  const intraday=i<=1?Array.from({length:48},(_,h)=>BASE+d+"-intraday-"+String(Math.floor(h/2)).padStart(2,"0")+(h%2?"30":"00")+".json"):[];
  for(const key of [BASE+d+".json",BASE+d+"-recovery.json",...intraday]){const raw=await a.read(key,{missingOk:true});if(!raw)continue;
   const doc=JSON.parse(raw.toString());if(doc?.kind!=="restricted_morning_paper_settlement_v1")continue;
   for(const r of doc.grades??[]){const k=gradeKey(r),old=saved.get(k);if(!old||old.outcome==="pending"&&r.outcome!=="pending")saved.set(k,r);}}}
 const already=new Set((await readParticipation(a,t,lookbackDays)).map(gradeKey));
 return [...saved.values()].filter(r=>r.outcome==="pending"&&!already.has(gradeKey(r)));
}
async function readParticipation(a,t,lookbackDays){
 const out=[];for(let i=0;i<=lookbackDays;i++){const d=dayClock(t-i*86400000).date;
  for(let n=1;n<=50;n++){const raw=await a.read(PART+d+"-"+n+".json",{missingOk:true});if(!raw)break;const doc=JSON.parse(raw.toString());
   if(doc?.kind==="restricted_participation_settlement_v1")out.push(...doc.grades);}}
 return out;
}
// Pure classification of one pending row given the evidence lookups.
function classify(r,{nbaGame,nhlGame,names=new Map(),now=Infinity}){
 if(!(Date.parse(r.startAt??r.identity?.startAt??"")<=now))return {status:"pending",reason:"event_not_started"};
 if(r.sport==="NBA"){
  const g=nbaGame(r.eventId);if(!g)return {status:"pending",reason:"nba_reconciled_game_not_collected"};
  if(g.players.some(p=>String(p.playerId)===String(r.playerId)))return {status:"pending",reason:"nba_played_market_not_settled"};
  const team=teamOf(r),nm=nameOf(r)??names.get(String(r.playerId))??null;
  if(!nm)return {status:"pending",reason:"nba_player_name_unverified"};
  const hits=g.absences.filter(x=>x.nameKey===canon(nm)&&(!team||x.team===team));
  if(hits.length!==1)return {status:"pending",reason:hits.length?"nba_absence_ambiguous":"nba_not_in_box_or_absence_list"};
  return {status:"void",reason:"did_not_play",evidence:{source:"espn_box_did_not_play_reconciled_to_official_box",dnpReason:hits[0].reason,espnEventId:g.espnEventId,responseSha256:g.responseSha256,officialBoxAppearance:false}};
 }
 if(r.sport==="NHL"){
  const g=nhlGame(r.eventId);if(!g)return {status:"pending",reason:"nhl_official_box_not_archived"};
  const team=teamOf(r),dressed=g.rows.filter(p=>!team||p.team===team);
  // A dressed list is complete only with at least 18 skaters and a goalie for the player's team.
  if(!team||dressed.filter(p=>p.group!=="goalies").length<18||!dressed.some(p=>p.group==="goalies"))return {status:"pending",reason:"nhl_official_box_incomplete"};
  if(g.rows.some(p=>String(p.playerId)===String(r.playerId)))return {status:"pending",reason:"nhl_dressed_market_not_settled"};
  return {status:"void",reason:"did_not_dress",evidence:{source:"nhl_official_boxscore_complete_dressed_list",sourceUrl:g.sourceUrl??null,dressedOnTeam:dressed.length,officialBoxAppearance:false}};
 }
 if(r.sport==="NFL")return {status:"pending",reason:"nfl_no_independent_inactive_list"};
 return {status:"pending",reason:"unsupported_sport"};
}
async function run(a,{now=()=>new Date(),lookbackDays=7,root=path.join(__dirname,".."),client=fetch}={}){
 let requests=0;
 const t=Date.parse(now().toISOString()),pending=await pendingRows(a,t,lookbackDays);
 const espn=new Map(),nhl=new Map();
 // NHL: the official gamecenter boxscore lists every dressed forward, defenseman and goalie (zero-stat ones too).
 for(const id of [...new Set(pending.filter(r=>r.sport==="NHL"&&Date.parse(r.startAt??"")<=t).map(r=>String(r.eventId)))]){
  if(!/^\d{10}$/.test(id))continue;requests++;
  try{const res=await client("https://api-web.nhle.com/v1/gamecenter/"+id+"/boxscore",{headers:{Accept:"application/json"},signal:AbortSignal.timeout(20000)});
   if(res.status!==200)continue;const b=JSON.parse(Buffer.from(await res.arrayBuffer()).toString());
   if(b?.gameState!=="OFF"&&b?.gameState!=="FINAL")continue;const rows=[];
   for(const [side,abbr] of [["awayTeam",b.awayTeam?.abbrev],["homeTeam",b.homeTeam?.abbrev]])for(const grp of ["forwards","defense","goalies"])
    for(const p of b.playerByGameStats?.[side]?.[grp]??[])if(Number.isSafeInteger(p?.playerId))rows.push({playerId:p.playerId,team:abbr,group:grp});
   nhl.set(id,{rows,sourceUrl:"https://api-web.nhle.com/v1/gamecenter/"+id+"/boxscore"});}catch{}
 }
 const names=new Map();
 for(const d of require("./report-native-workload-matchup.cjs").archive(root,"NBA"))for(const x of d.rows??[]){
  if(x.identityVerified!==true||!x.player)continue;const id=String(x.playerId),old=names.get(id);
  names.set(id,old===undefined||old===x.player?x.player:null);}
 const nbaIds=[...new Set(pending.filter(r=>r.sport==="NBA").map(r=>String(r.eventId)))];
 for(const id of nbaIds){const mk=await a.read(ESPN+"/done/"+id+".json",{missingOk:true});if(!mk)continue;const k=JSON.parse(mk.toString()).key;const b=k&&await a.read(k,{missingOk:true});if(b)espn.set(id,JSON.parse(b.toString()));}
 const out=[],counts={},diag={byCohort:{},eventIdShape:{},nbaNotFound:{}};
 for(const r of pending){const c=classify(r,{nbaGame:id=>espn.get(String(id)),nhlGame:id=>nhl.get(String(id)),names,now:t});
  const k=r.sport+":"+(c.status==="void"?"void_"+c.reason:"pending_"+c.reason);counts[k]=(counts[k]??0)+1;
  // Counts-only diagnostics: cohort date, event-id shape, whether the event has started, NBA name/team match shape.
  const day=String(r.asOf??"").slice(0,10)||"unknown",started=Date.parse(r.identity?.startAt??r.startAt??"")<=t;
  const dk=r.sport+":"+day+":"+(c.status==="void"?"void":c.reason)+":"+(started?"started":"not_started_or_unknown");diag.byCohort[dk]=(diag.byCohort[dk]??0)+1;
  const shape=r.sport+":"+(/^\d{10}$/.test(String(r.eventId))?"10digit":/^\d+$/.test(String(r.eventId))?"numeric":"other");diag.eventIdShape[shape]=(diag.eventIdShape[shape]??0)+1;
  if(c.reason==="nba_not_in_box_or_absence_list"){const g=espn.get(String(r.eventId)),nk=canon(nameOf(r)??names.get(String(r.playerId)));
   const m=g.absences.some(x=>x.nameKey===nk)?"name_in_absences_team_differs":g.players.some(p=>canon(p.name??p.player)===nk)?"name_in_played_id_differs":"name_absent_everywhere";
   const tm=g.absences.concat(g.players).some(x=>x.team===teamOf(r))?"team_code_matches":"team_code_unmatched";diag.nbaNotFound[m+":"+tm]=(diag.nbaNotFound[m+":"+tm]??0)+1;}
  if(c.status==="void")out.push({...r,outcome:"void",settlement:{rule:"prizepicks_dnp_removed_regardless_of_side",ruleSource:"https://www.prizepicks.com/help-center/injuries-and-dnps",...c.evidence,resolvedAt:new Date(t).toISOString()}});}
 let part=null;
 if(out.length){const d=dayClock(t).date;let n=1;while(await a.read(PART+d+"-"+n+".json",{missingOk:true}))n++;
  const bytes=Buffer.from(JSON.stringify({kind:"restricted_participation_settlement_v1",at:new Date(t).toISOString(),grades:out})+"\n");
  await immutable(a,PART+d+"-"+n+".json",bytes);part={key:d+"-"+n,digest:sha(bytes)};}
 return {kind:"public_participation_resolution_receipt_v1",at:new Date(t).toISOString(),pendingExamined:pending.length,voided:out.length,stillPending:pending.length-out.length,counts,diagnostics:diag,part,
  officialRequests:requests,originalForecastsMutated:false,originalAssessmentsMutated:false,paidRequests:0,rawRowsPublished:0};
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(JSON.stringify({status:"participation_resolution_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={classify,run,readParticipation,canon,PART};
