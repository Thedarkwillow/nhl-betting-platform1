"use strict";
// No new source calls. Load only existing independently first-Git-proven
// lineup/active records and digest-verified as-of official injury packets.
// Missing archives stay missing; never infer an active player from omission.
const {assessment}=require("../src/nfl-watchlist-full-context.cjs");
const {assess}=require("../src/nfl-watchlist-live-context.cjs");
const dt=Date.parse,alias=t=>({JAC:"JAX",LAR:"LA",WSH:"WAS",AZ:"ARI"}[t]??t);
async function load(a,board){
 const at=board.observedAt;
 let starters=[],rosters=[],statuses=[];
 try{
  starters=require("./report-nfl-qb-live-context.cjs").archives("outputs/nfl/availability/official-starting-lineup-snapshots",/^\d{8}T\d{6}Z__[A-Z0-9_]+\.json$/,at)
   .filter(x=>x.doc.kind==="nfl_official_explicit_starting_lineup_v1").map(x=>({...x.doc,firstGitAt:x.firstGitAt,firstGitVerified:true}));
 }catch{}
 try{rosters=require("./report-nfl-live-prop-readiness.cjs").firstGitOfficialRosters(at);}catch{}
 try{statuses=await require("./morning-prop-evidence-audit.cjs").readStatuses(a,board);}catch{}
 return {starters,rosters,statuses};
}
function exactInjury(row,packets,at){
 // A negative-only report can establish a reported risk, but not full active
 // or absence coverage. No synthetic "cleared" rows.
 const eventRows=(packets??[]).filter(x=>dt(x.first)<=dt(at)&&dt(at)-dt(x.first)<=12*3600000)
   .map(x=>({...x,rows:x.doc.rows.filter(r=>r.eventId===row.eventId&&dt(r.startAt)===dt(row.startAt))}))
   .filter(x=>x.rows.length);
 if(!eventRows.length)return null;
 const latest=Math.max(...eventRows.map(x=>dt(x.first)));
 const exact=eventRows.filter(x=>dt(x.first)===latest);
 if(exact.length!==1)return null;
 const q=exact[0],parts=row.eventId.split("_"),year=Number(parts[0]),week=Number(parts[1]);
 return {kind:"nfl_first_party_published_game_status_v1",capturedAt:q.first,
  rows:q.rows.filter(r=>["out","doubtful","questionable"].includes(r.status)&&dt(r.reportedAt)<=dt(q.first)).map(r=>({gsisId:r.playerId,team:alias(r.team),season:year,week,status:r.status,modifiedAt:r.reportedAt}))};
}
async function attach(a,board,rows,{loadInputs=load}={}){
 let inputs={};try{inputs=await loadInputs(a,board);}catch{}
 const summary={evaluated:0,complete:0,held:0,missing:{}},at=board.observedAt;
 const liveCache=new Map();
 for(const row of rows){
  const k=JSON.stringify([row.eventId,row.playerId,row.team,row.opponent,row.startAt]);
  let live=liveCache.get(k);
  if(!live){
   try{
    const season=Number(row.eventId.split("_")[0]),week=Number(row.eventId.split("_")[1]);
    const p={sport:"NFL",gameId:row.eventId,historicalPlayerId:row.playerId,team:alias(row.team),opponent:alias(row.opponent),eventStartsAt:row.startAt,season,week};
    const roster=(inputs.rosters??[]).filter(x=>x.gameId===row.eventId);
    live=assess(p,{now:at,roster:roster.length===1?roster[0]:null,injury:exactInjury(row,inputs.statuses,at),starters:inputs.starters??[]});
   }catch{live={};}
   liveCache.set(k,live);
  }
  const proof=assessment(row,live,at);row.nflWatchlistContext=proof;
  summary.evaluated++;
  if(proof.status==="complete")summary.complete++;else summary.held++;
  for(const reason of proof.reasons)summary.missing[reason]=(summary.missing[reason]??0)+1;
 }
 return summary;
}
module.exports={attach,load,exactInjury};
