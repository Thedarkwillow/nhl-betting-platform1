"use strict";
// Mandatory publication gate for NFL Standard + Goblin only. It consumes the
// exact immutable restricted model packet, not claims inside public display rows.
// This does not change archived scores or the V1–V5 research/grade lanes.
const {createHash}=require("node:crypto");
const dt=x=>typeof x==="string"&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const sha=b=>createHash("sha256").update(b).digest("hex");
const canon=x=>({JAC:"JAX",LA:"LAR",WSH:"WAS",AZ:"ARI"}[x]??x);
const KIND="nfl_watchlist_full_context_v1";
const FACTORS=["history","head_to_head","team_defense","position_defense","historical_workload","weather","player_participation","starting_qb","current_lineup","injury_status","projected_workload","injury_redistribution","current_context_score"];
const good=(x,n)=>x?.n>=n&&Number.isSafeInteger(x.n)&&[x.higher,x.lower,x.tie].every(v=>Number.isSafeInteger(v)&&v>=0)&&x.higher+x.lower+x.tie===x.n&&Number.isFinite(x.mean);
const key=(offerId,tier,side,market,line,start)=>JSON.stringify([String(offerId),tier,side,market,line,dt(start)]);
function assessment(row,live,at){
 const c=row.archivedContextShadow,h=row.historyProfile,checks={};
 const specialists=new Set((c?.verifiedSpecialists??[]).map(x=>x.name));
 const complete=c?.status==="paper_challenger"&&c.revision==="independent_all_tier_context_archive_v1"&&c.knownThrough===at&&c.archivalOnly===true&&c.approved===false;
 const windows=h?.windows??[];
 const put=(k,ok,reason)=>checks[k]=ok?"verified":reason;
 put("history",complete&&[5,10,15,20].every(n=>good(windows.find(x=>x.limit===n),n)),"insufficient_exact_market_history");
 put("head_to_head",complete&&good(h?.headToHead,5)&&!c.missing?.includes("compatible_head_to_head"),"insufficient_head_to_head");
 put("team_defense",complete&&specialists.has("teamMatchupShadow"),"team_defense_not_in_score");
 put("position_defense",complete&&specialists.has("positionShadow"),"position_defense_not_in_score");
 put("historical_workload",complete&&Number.isSafeInteger(h?.workload?.n)&&h.workload.n>=10&&Number.isFinite(h.workload.mean),"historical_workload_missing");
 put("weather",complete&&specialists.has("weatherShadow")&&c.components?.some(x=>x.name==="weather"),"verified_weather_adjustment_missing");
 put("player_participation",live?.positiveParticipationVerified===true,"positive_participation_missing");
 put("starting_qb",live?.startingQBVerified===true,"starting_qb_missing");
 put("current_lineup",live?.offensiveLineVerified===true&&live?.startingQBVerified===true,"verified_lineup_missing");
 put("injury_status",live?.positiveParticipationVerified===true&&!live?.reasons?.includes("player_injury_risk")&&!live?.reasons?.includes("fresh_player_injury_report_missing"),"verified_current_injury_context_missing");
 // Existing rush/position shadows use historical shares. V5's sparse, separate
 // injury challenger is not an exact all-tier lineup-conditioned forecast.
 // Never upgrade these to verified projected role or a joint injury effect.
 checks.projected_workload="current_lineup_conditioned_workload_missing";
 checks.injury_redistribution="exact_all_tier_injury_effect_missing";
 checks.current_context_score="complete_context_rescore_missing";
 const missing=FACTORS.filter(k=>checks[k]!=="verified");
 return {kind:KIND,asOf:at,status:missing.length?"hold":"complete",checks,
   reasons:missing.map(k=>checks[k]),researchOnly:true,calibrated:false,modelApproved:false};
}
function matchProof(proof,r,o,now){
 if(!proof||proof.platform!=="PrizePicks"||proof.sport!=="NFL"||proof.sourceDigest!==r.sourceDigest||proof.observedAt!==r.observedAt)return "nfl_context_packet_missing";
 const at=dt(proof.observedAt),evalAt=dt(proof.evaluatedAt),start=dt(r.gameStartAt);
 if(![at,evalAt,start].every(Number.isFinite)||at>evalAt||evalAt>now||start<=now+900000||now-at>30*60000)return "nfl_context_stale_or_clock_invalid";
 const q=proof.rows.get(key(o.offerId,r.tier,r.side,r.market,r.line,r.gameStartAt));
 if(!q||canon(q.team)!==canon(r.team)||canon(q.opponent)!==canon(r.opponent))return "nfl_context_exact_offer_missing";
 const x=q.nflWatchlistContext;
 if(x?.kind!==KIND||x.asOf!==r.observedAt||x.researchOnly!==true||x.calibrated!==false||x.modelApproved!==false)return "nfl_context_receipt_missing";
 if(x.status!=="complete"||!FACTORS.every(k=>x.checks?.[k]==="verified")||!Array.isArray(x.reasons)||x.reasons.length!==0)return "nfl_required_context_incomplete";
 // A full-context score must actually be from the captured complete-context
 // model, not a high baseline mass plus a list of context flags.
 if(!Number.isFinite(x.score)||x.score<0||x.score>1||Math.round(x.score*1e6)/1e6!==r.contextResearch?.score)return "nfl_complete_context_score_unverified";
 return null;
}
function publicReasons(r){
 const h=r.historyProfile,c=r.contextResearch??{},reasons=[];
 if(![5,10,15,20].every(n=>good(h?.windows?.find(x=>x.limit===n),n)))reasons.push("insufficient_exact_market_history");
 if(!good(h?.headToHead,5)||(c.missing&1)!==0)reasons.push("insufficient_head_to_head");
 if(!(c.features&2))reasons.push("team_defense_not_in_score");
 if(!(c.features&1))reasons.push("position_defense_not_in_score");
 if(!h?.workload||h.workload.n<10)reasons.push("historical_workload_missing");
 if(!(c.features&8)||!(c.components&16))reasons.push("verified_weather_adjustment_missing");
 if(r.positiveParticipationVerified!==true)reasons.push("positive_participation_unverified_in_public_report");
 if(["unknown","out","doubtful","questionable","probable"].includes(c.availability))reasons.push("availability_unverified_or_adverse");
 return reasons;
}
function decodePacket(bytes,result,now){
 if(!Buffer.isBuffer(bytes)||!digest(result?.packetDigest)||sha(bytes)!==result.packetDigest)throw Error("nfl_context_packet_digest");
 const p=JSON.parse(bytes);
 if(p.kind!=="restricted_multisport_board_model_v1"||p.platform!=="PrizePicks"||p.sport!=="NFL"||
    p.sourceDigest!==result.sourceDigest||p.observedAt!==result.observedAt||
    !(dt(p.observedAt)<=dt(p.evaluatedAt)&&dt(p.evaluatedAt)<=now)||
    p.retrospectiveOnly!==true||p.prospectiveFreeze!==false||p.calibrated!==false||
    !Array.isArray(p.rows)||p.rows.length>50000)throw Error("nfl_context_packet_contract");
 const rows=new Map();
 for(const q of p.rows){
  const k=key(q.offerId,q.tier,q.side,q.market,q.line,q.startAt);
  if(rows.has(k))rows.set(k,null);else rows.set(k,q);
 }
 return {platform:p.platform,sport:p.sport,sourceDigest:p.sourceDigest,observedAt:p.observedAt,evaluatedAt:p.evaluatedAt,rows};
}
async function readProofs(a,report,now,pacificDate){
 const results=(report?.results??[]).filter(r=>r.platform==="PrizePicks"&&r.sport==="NFL"&&r.source==="partner-api.prizepicks.com"&&r.status==="evaluated"&&digest(r.packetDigest)&&digest(r.sourceDigest)&&dt(r.observedAt)<=now&&pacificDate(dt(r.observedAt))===pacificDate(now));
 const max=Math.max(-Infinity,...results.map(r=>dt(r.observedAt)));
 const latest=results.filter(r=>dt(r.observedAt)===max);
 if(latest.length!==1)return null;
 const r=latest[0],path="morning/multisport-board-model-v1/"+pacificDate(max)+"/PrizePicks/NFL/"+r.packetDigest+".json";
 try{return decodePacket(await a.read(path,{missingOk:true}),r,now);}catch{return null;}
}
module.exports={KIND,FACTORS,assessment,matchProof,publicReasons,decodePacket,readProofs,key};
