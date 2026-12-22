"use strict";
// Live-only bridge. Inputs must be from the existing first-Git roster and
// immutable status readers. A depth chart, projection or omission is not active.
const {createHash}=require("node:crypto");
const {gameDay,officialGameKeyMatchesOriginal}=require("./nfl-point-in-time-readiness-v1.cjs");
const {assess}=require("./nfl-watchlist-live-context.cjs");
const dt=x=>typeof x==="string"&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const sha=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const canon=x=>({LAR:"LA",JAC:"JAX",WSH:"WAS",AZ:"ARI"}[x]??x);
const adverse=new Set(["out","doubtful","questionable","conflict","conflicting","inactive","injured","scratched","unavailable"]);
const H=3600000,verified=new WeakSet();
function status(o,at,inputs,previous=null,injury=null){
 if(o?.sport!=="NFL"||!/^00-\d{7}$/.test(o.playerId??"")||!(dt(at)<dt(o.startAt)-900000))return previous;
 const p={sport:"NFL",gameId:o.eventId,historicalPlayerId:o.playerId,team:canon(o.team),opponent:canon(o.opponent),eventStartsAt:o.startAt};
 if(!officialGameKeyMatchesOriginal(p))return previous;
 const exact=[];
 // The caller's packets are the existing digest/readback-validated status receipts.
 for(const q of inputs?.statuses??[]){
  if(!digest(q.digest)||!(dt(q.first)<=dt(at)))continue;
  for(const r of q.doc?.rows??[]){
   if(r.playerId!==p.historicalPlayerId||r.eventId!==p.gameId||canon(r.team)!==p.team||
      dt(r.startAt)!==dt(p.eventStartsAt)||!adverse.has(r.status)||
      !(dt(r.reportedAt)<=dt(q.first)&&dt(at)-dt(r.reportedAt)<=72*H))continue;
   exact.push({status:r.status,reportedAt:r.reportedAt,receiptDigest:q.digest,availableAt:q.first,positiveParticipationVerified:false});
  }
 }
 if(previous&&adverse.has(previous.status)&&digest(previous.receiptDigest)&&dt(previous.reportedAt)<=dt(at))exact.push(previous);
 if(exact.length){
  exact.sort((a,b)=>dt(b.reportedAt)-dt(a.reportedAt));
  const latest=exact.filter(x=>dt(x.reportedAt)===dt(exact[0].reportedAt));
  // Preserve conflicting adverse claims as a hard hold, not an unknown.
  if(new Set(latest.map(x=>x.status)).size>1)return {...latest[0],status:"conflict",receiptDigest:sha([...new Set(latest.map(x=>x.receiptDigest))].sort()),positiveParticipationVerified:false};
  return {...latest[0],positiveParticipationVerified:false};
 }
 const candidates=(inputs?.rosters??[]).filter(x=>x.gameId===p.gameId);
 if(candidates.length!==1)return previous;
 const roster=candidates[0];
 // If any source kickoff is present it is required to match; the official
 // season/week/home-away game key is already verified above.
 if(["startAt","eventStartsAt","gameStartAt"].some(k=>roster[k]!==undefined&&dt(roster[k])!==dt(p.eventStartsAt)))return previous;
 const inactive=roster.entries?.filter(x=>x.gameId===p.gameId&&x.team===p.team&&x.gsisId===p.historicalPlayerId&&x.status==="inactive"&&x.sourcePlayerAndGSISExact===true&&x.signedOrAuthenticatedOfficialPublication===true&&/^https:\/\/(?:(?:www|fantasy-www)\.)?nfl\.com\//.test(x.sourceUrl??""))??[];
 if(inactive.length===1){
  // The existing full-roster validator must authenticate the complete
  // official roster. It checks both teams' active counts and every active
  // row's source; the inactive row must independently carry the same proof.
  const active=roster.entries.find(x=>x.team===p.team&&x.status==="active");
  if(active&&gameDay({...p,historicalPlayerId:active.gsisId},roster,at).gameDayActiveVerified)
   return {status:"inactive",reportedAt:roster.capturedAt,availableAt:roster.firstGitCommittedAt,receiptDigest:sha(roster),positiveParticipationVerified:false};
 }
 const q=gameDay(p,roster,at);
 const live=assess(p,{now:at,roster,injury,starters:inputs?.starters??[]});
 if(!q.gameDayActiveVerified||live.positiveParticipationVerified!==true||
    !(dt(roster.capturedAt)<=dt(roster.firstGitCommittedAt)&&dt(roster.firstGitCommittedAt)<=dt(at))||
    dt(at)-dt(roster.capturedAt)>75*60000)return previous;
 // Digest the actually independently first-Git authenticated roster object
 // returned by the reader, including the proven first-Git clock.
 const receiptDigest=sha(roster);
 const out={status:"active",reportedAt:roster.capturedAt,availableAt:roster.firstGitCommittedAt,receiptDigest,
  positiveParticipationVerified:true,proof:{kind:"nfl_first_git_exact_active_roster_bridge_v1",eventId:p.gameId,playerId:p.historicalPlayerId,team:p.team,opponent:p.opponent,startAt:p.eventStartsAt,receiptDigest,firstGitAt:roster.firstGitCommittedAt}};
 verified.add(out);return out;
}
function attach(offer,proof,at){
 const c=offer.archivedContextShadow,x=offer.lineupConditionedShadow,p=proof?.proof;
 // A participation flag is evidence metadata only. Never infer a workload,
 // injury clearance or five-man lineup from an authenticated active roster.
 if(!verified.has(proof)||!x||x.knownThrough!==at||!p||proof.status!=="active"||proof.positiveParticipationVerified!==true||
    c?.knownThrough!==at||c.availability?.positiveParticipationVerified!==true||c.availability.digest!==proof.receiptDigest||
    p.kind!=="nfl_first_git_exact_active_roster_bridge_v1"||p.eventId!==offer.eventId||p.playerId!==offer.playerId||
    p.team!==canon(offer.team)||p.opponent!==canon(offer.opponent)||dt(p.startAt)!==dt(offer.startAt)||
    p.receiptDigest!==proof.receiptDigest||!digest(p.receiptDigest)||dt(p.firstGitAt)>dt(at))return false;
 offer.lineupConditionedShadow={...x,playerParticipationVerified:true,participationEvidenceDigests:[p.receiptDigest],participationEvidence:p};
 return true;
}
module.exports={status,attach};
