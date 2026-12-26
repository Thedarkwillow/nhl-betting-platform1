"use strict";
// Descriptive, independently tagged historical defensive possession context.
// No shot-zone, generic PBP, inferred screens or season-total lookahead.
const dt=Date.parse,DAY=86400000,valid=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const TYPES=["pick_roll_ball_handler","pick_roll_roll_man"];
const TEAM=new Set("ATL BOS BKN CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR UTA WAS".split(" "));
const clock=x=>typeof x==="string"&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x)?dt(x):NaN;
const integer=x=>Number.isSafeInteger(x)&&x>=0;
function validate(doc){
 if(doc?.kind!=="restricted_nba_tagged_pick_roll_defense_v1"||doc.sport!=="NBA"||doc.measurement!=="explicit_tagged_defensive_possessions"||doc.sourceRights!=="approved_restricted_model_research"||!valid(doc.rightsReceiptSha256)||!valid(doc.rawSourceSha256)||!Number.isFinite(clock(doc.observedAt))||!Array.isArray(doc.games)||doc.games.length>1500)throw Error("pnr_packet_contract");
 const seen=new Set();
 for(const g of doc.games){
  if(!g||!/^\d{1,12}$/.test(g.eventId??"")||seen.has(g.eventId)||!TEAM.has(g.home)||!TEAM.has(g.away)||g.home===g.away||g.officialFinal!==true||!valid(g.officialFinalSha256)||!valid(g.taggedSourceSha256)||!Number.isFinite(clock(g.startAt))||!(clock(g.startAt)<clock(g.finalizedAt)&&clock(g.finalizedAt)<=clock(doc.observedAt))||!Array.isArray(g.defense)||g.defense.length!==4)throw Error("pnr_game_contract");
  seen.add(g.eventId);const sides=new Set();
  for(const r of g.defense){
   if(!r||![g.home,g.away].includes(r.team)||r.opponent!==(r.team===g.home?g.away:g.home)||!TYPES.includes(r.playType)||r.side!=="defense"||r.explicitTagVerified!==true||!integer(r.possessions)||r.possessions>200||!integer(r.pointsAllowed)||r.pointsAllowed>r.possessions*6||(r.possessions===0&&r.pointsAllowed!==0))throw Error("pnr_defense_contract");
   const key=r.team+"|"+r.playType;if(sides.has(key))throw Error("pnr_duplicate_type");sides.add(key);
  }
 }return doc;
}
function index(packets,at){
 const t=clock(at),games=new Map(),conflicts=new Set();if(!Number.isFinite(t))return [];
 for(const p of packets??[]){
  if(!p||!valid(p.digest)||!Number.isFinite(clock(p.retainedAt))||clock(p.retainedAt)>t)continue;
  const d=validate(p.doc);if(clock(d.observedAt)>clock(p.retainedAt))throw Error("pnr_receipt_clock");
  for(const g of d.games){
   if(clock(g.finalizedAt)>t||clock(g.startAt)>=t||t-clock(g.startAt)>120*DAY)continue;
   const old=games.get(g.eventId);
   // Identical re-reads are not independent observations. Contradictory
   // revisions are excluded instead of choosing the most useful one.
   if(old&&JSON.stringify(old.g)!==JSON.stringify(g)){conflicts.add(g.eventId);continue;}
   if(!old)games.set(g.eventId,{g,digest:p.digest});
  }
 }
 return [...games].filter(([k])=>!conflicts.has(k)).flatMap(([,x])=>x.g.defense.map(r=>({...r,eventId:x.g.eventId,startAt:x.g.startAt,digest:x.digest})));
}
function lookup(packets,at){
 const rows=index(packets,at);
 return offer=>{
  if(offer?.sport!=="NBA"||!TEAM.has(offer.opponent)||!(clock(at)<clock(offer.startAt)-15*60000))return null;
  const result={};
  for(const type of TYPES){
   const own=rows.filter(r=>r.team===offer.opponent&&r.playType===type&&r.possessions>0),league=rows.filter(r=>r.team!==offer.opponent&&r.playType===type&&r.possessions>0);
   const total=rs=>rs.reduce((s,r)=>({possessions:s.possessions+r.possessions,points:s.points+r.pointsAllowed}),{possessions:0,points:0});
   const a=total(own),b=total(league),teamGames=new Set(own.map(r=>r.eventId)).size,leagueTeams=new Set(league.map(r=>r.team)).size;
   if(teamGames<8||a.possessions<80||leagueTeams<20||b.possessions<2000)continue;
   result[type]={defendedGames:teamGames,possessions:a.possessions,pointsAllowed:a.points,pointsPerPossession:a.points/a.possessions,leaguePossessions:b.possessions,leagueTeams,leaguePointsPerPossession:b.points/b.possessions,difference:a.points/a.possessions-b.points/b.possessions,sourceDigests:[...new Set([...own,...league].map(r=>r.digest))].sort()};
  }
  return Object.keys(result).length?{kind:"nba_pick_roll_defensive_context_v1",asOf:at,measurement:"explicit_tagged_defensive_possessions",researchOnly:true,approved:false,calibrated:false,probabilityAdjustmentApplied:false,types:result}:null;
 };
}
module.exports={validate,index,lookup,TYPES};
