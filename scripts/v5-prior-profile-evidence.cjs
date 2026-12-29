"use strict";
// Prospective feature-only sidecar, never a forecast/qualification. The original
// parent is unchanged. Available profiles may postdate the original offer, but
// must predate this separately labelled capture and the game cutoff.
const {createHash}=require("node:crypto");
const dt=Date.parse,H=3600000,MIN=60000,hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const sha=b=>createHash("sha256").update(b).digest("hex"),bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const ROOT="morning/v5-prior-profile-evidence-v1";
const pvalid=p=>Number.isFinite(p)&&p>=0&&p<=1;
const valid=(p,at)=>p?.researchOnly===true&&p.modelApproved===false&&hash(p.digest)&&dt(p.asOf)<=dt(p.availableAt)&&dt(p.availableAt)<dt(at)&&dt(p.asOf)>=dt(at)-24*H;
function feature(offer,at,nba,nhl){
 if(!/^\d+$/.test(String(offer.playerId))||offer.team===offer.opponent)return null;
 if(offer.sport==="NBA"&&valid(nba,at)&&nba.team===offer.team){
  const rows=nba.rates.filter(r=>r.playerId===String(offer.playerId)&&r.team===offer.team);
  if(rows.length!==1)return null;const x=rows[0];
  return {kind:"nba_observed_personal_fouls_per36",digest:nba.digest,availableAt:nba.availableAt,sourceAsOf:nba.asOf,player:{games:x.games,minutes:x.minutes,personalFoulsPer36:x.personalFoulsPer36,eventIds:x.eventIds},foulsDrawn:null,...(x.explicitFoulDraws?{explicitFoulDraws:x.explicitFoulDraws}:{})};
 }
 if(offer.sport==="NHL"&&Array.isArray(nhl)){
  // Select one intact, prior verified packet by coverage and availability only.
  // Never combine records across scopes or use feature values to choose a packet.
  const candidates=nhl.slice(0,3).map(packet=>feature(offer,at,null,packet)).filter(Boolean).sort((a,b)=>Number(Boolean(b.player&&b.opponent))-Number(Boolean(a.player&&a.opponent))||dt(b.availableAt)-dt(a.availableAt));
  return candidates[0]??null;
 }
 if(offer.sport==="NHL"&&valid(nhl,at)){
  const team=nhl.teams.find(t=>t.team===offer.team)?.teamId,opp=nhl.teams.find(t=>t.team===offer.opponent)?.teamId;
  if(!team||!opp||team===opp)return null;
  const p=nhl.profiles.filter(x=>x.playerId===String(offer.playerId)&&x.teamId===team),d=nhl.defense.filter(x=>x.teamId===opp);
  if(p.length!==1&&d.length!==1)return null;
  return {kind:"nhl_observed_shot_quality_and_opponent_defense",digest:nhl.digest,availableAt:nhl.availableAt,sourceAsOf:nhl.asOf,player:p.length===1?p[0]:null,opponent:d.length===1?d[0]:null};
 }
 return null;
}
function matchReason(p,events,at){
 const {row:r,offer:o,doc:d}=p;
 if(!r||!o||!d||!["NBA","NHL"].includes(o.sport)||!pvalid(r.pHigher?.v5_pregame)||!pvalid(r.v4Archived)||
    !/^[a-f0-9]{16}$/.test(d.revisions?.v5_pregame??"")||!/^morning\/challenger-pregame-v1\//.test(d.key??""))return "parent_unverified";
 if(!(dt(r.asOf)<=dt(d.clock)&&dt(d.clock)<=dt(d.completedAt)&&dt(d.completedAt)<=dt(d.readbackAt)&&dt(d.readbackAt)<=dt(at)&&dt(at)<dt(o.startAt)-15*MIN))return "parent_clock";
 if(!["platform","sport","market","tier","offerId","asOf","line"].every(k=>r[k]===o[k])||dt(r.startAt)!==dt(o.startAt))return "offer_key_mismatch";
 // Legacy parent rows omit identity; never accept an explicit contradiction.
 if(["playerId","eventId","team","opponent"].some(k=>r[k]!=null&&String(r[k])!==String(o[k])))return "parent_identity_conflict";
 const es=events.filter(e=>e.sport===o.sport&&String(e.eventId)===String(o.eventId)&&dt(e.startAt)===dt(o.startAt));
 if(es.length!==1||es[0].teams?.length!==2||!es[0].teams.some(t=>t.code===o.team)||!es[0].teams.some(t=>t.code===o.opponent)||o.team===o.opponent)return "current_event_unverified";
 const e=es[0];
 if(!(dt(e.observedAt)<=dt(at)))return "current_identity_clock";
 // The caller supplies independently verified current identity receipts, not
 // actives. A historical player profile cannot certify a conflicting roster.
 if(!Array.isArray(e.roster)||!/^\d+$/.test(String(o.playerId)))return "current_roster_unverified";
 const players=e.roster.filter(x=>String(x.playerId)===String(o.playerId));
 if(players.length!==1||players[0].team!==o.team)return players.length?"current_roster_conflict":"current_roster_unmatched";
 return null;
}
function match(p,events,at){return matchReason(p,events,at)===null;}
async function capture(a,parents,events,at,{clock=()=>Date.now(),protectedWindow=()=>false,immutable,readNba,readNhl}={}){
 const report={status:"no_supported_prior_profiles",paidRequests:0,researchOnly:true,modelApproved:false,counts:{NBA:{eligible:0,covered:0,sourceHeld:0},NHL:{eligible:0,covered:0,sourceHeld:0}}};
 if(protectedWindow(clock()))return {...report,status:"protected_window_skip"};
 readNba??=require("./research-nba-reconciled-fouls.cjs").readTeam;
 readNhl??=require("./audit-nhl-shot-quality-context.cjs").readProfiles;
 immutable??=require("./morning-board-identity-join.cjs").immutable;
 const rejected={NBA:{},NHL:{}};
 const exact=parents.filter(p=>{const sport=p.offer?.sport;if(!Object.hasOwn(rejected,sport))return false;const lane=rejected[sport];const reason=matchReason(p,events,at);if(reason)lane[reason]=(lane[reason]??0)+1;return reason===null;});
 report.identityRejections=rejected;
 const teams=[...new Set(exact.filter(p=>p.offer.sport==="NBA").map(p=>p.offer.team))];
 const nb=new Map(),errors=new Set();
 for(const team of teams){if(protectedWindow(clock()))return {...report,status:"protected_window_skip"};try{nb.set(team,await readNba(a,team,at));}catch{errors.add(team);}}
 let nhl=null,nhlError=false;if(exact.some(p=>p.offer.sport==="NHL")){try{nhl=await readNhl(a,at,{maxPackets:3});}catch{nhlError=true;}}
 report.nhlProfilePackets=Array.isArray(nhl)?nhl.length:Number(Boolean(nhl));
 const rows=[];
 for(const p of exact){const {row:r,offer:o,doc:d}=p,c=report.counts[o.sport];c.eligible++;
  if(o.sport==="NBA"?errors.has(o.team):nhlError){c.sourceHeld++;continue;}
  const f=feature(o,at,nb.get(o.team),nhl);if(!f)continue;c.covered++;
  rows.push({platform:r.platform,sport:r.sport,tier:r.tier,market:r.market,offerId:r.offerId,asOf:r.asOf,startAt:r.startAt,line:r.line,playerId:o.playerId,eventId:o.eventId,team:o.team,opponent:o.opponent,parentKey:d.key,parentReadbackAt:d.readbackAt,parentRevision:d.revisions.v5_pregame,parentV5:r.pHigher.v5_pregame,parentV4:r.v4Archived,feature:f});
 }
 const done=clock();if(protectedWindow(done))return {...report,status:"protected_window_skip"};
 const kept=rows.filter(r=>dt(r.startAt)>done+15*MIN);
 if(!kept.length)return report;
 const date=new Date(dt(at)).toISOString().slice(0,10),body=bytes({kind:"restricted_v5_prior_profile_evidence_v1",researchOnly:true,modelApproved:false,featureOnly:true,captureAt:at,completedAt:new Date(done).toISOString(),rows:kept}),digest=sha(body),key=ROOT+"/"+date+"/"+digest+".json";
 await immutable(a,key,body);if(!body.equals(Buffer.from(await a.read(key))))throw Error("prior_profile_payload_readback");
 const readbackAt=new Date(clock()).toISOString();if(protectedWindow(dt(readbackAt)))return {...report,status:"profile_payload_without_index"};
 const pointer=bytes({kind:"restricted_v5_prior_profile_index_v1",key,digest,readbackAt});
 for(let i=0;i<500;i++){const ik=ROOT+"/"+date+"/index/"+i+".json";if(await a.putIfAbsent(ik,pointer)){if(!pointer.equals(Buffer.from(await a.read(ik))))throw Error("prior_profile_index_readback");return {...report,status:"prior_profile_evidence_readback_verified",timelyRows:kept.filter(r=>dt(r.startAt)>dt(readbackAt)+15*MIN).length,digest,readbackAt};}}
 throw Error("prior_profile_index_capacity");
}
module.exports={match,feature,capture};

