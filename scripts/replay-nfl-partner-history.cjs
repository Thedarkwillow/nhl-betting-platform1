"use strict";
const {createHash}=require("node:crypto");
const fs=require("node:fs"),path=require("node:path");
const {COLUMNS,SOURCE,offeredSides}=require("../src/partner-prizepicks-board.cjs");
const {makeArchive}=require("../src/morning-r2-archive.cjs");
const {team}=require("../src/nfl-goblin-schedule-bridge-v1.cjs");
const {build:candidates,normalize}=require("../src/nfl-goblin-free-identity-research.cjs");
const {classify}=require("../src/operator-prop-research-scope.cjs");
const {nflScope}=require("../assets/current-prop-research.js");
const {ROOT,project,readDocs}=require("./build-current-prop-nfl-rush-context.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
const stamp=s=>typeof s==="string"?Date.parse(s):NaN;
const present=s=>typeof s==="string"&&s.trim().length>0;
const comparison=(a,b)=>[team(a),team(b)].sort().join("|");
const receipt=Object.freeze({
 runId:"46272959089",count:7222,observedAt:"2026-11-29T14:28:25.737Z",
 key:"morning/2026-11-29/06/partner-prizepicks/NFL.json",
 digest:"6369dee6519422d83bd40da2e305205169376072f27f5dea736e9aa3151e83b2"
});
function verify(bytes,proof=receipt){
 if(sha(bytes)!==proof.digest)throw Error("archive_digest_mismatch");
 const d=JSON.parse(bytes);
 if(d?.kind!=="original_partner_projection_snapshot_v1"||d?.source!==SOURCE||
   d.sport!==(proof.sport??"NFL")||d.observedAt!==proof.observedAt||!Number.isFinite(stamp(d.observedAt))||
   d.nativeAppEntitlementVerified!==false||JSON.stringify(d.columns)!==JSON.stringify(COLUMNS)||
   !Array.isArray(d.rows)||d.rows.length!==proof.count)throw Error("archive_receipt_mismatch");
 const seen=new Set();
 return d.rows.map(r=>{
  if(!Array.isArray(r)||r.length!==COLUMNS.length||!present(r[0])||seen.has(r[0]))throw Error("archive_row_invalid");
  seen.add(r[0]);return Object.fromEntries(COLUMNS.map((k,i)=>[k,r[i]]));
 });
}
function replay(rows,at,items,positions){
 const time=stamp(at),active=items.find(x=>x.doc.season===2026)?.doc;
 if(!active||stamp(active.observedAt)>time)throw Error("prior_schedule_unavailable");
 const posKey=(id,t)=>JSON.stringify([id,team(t)]);
 const posMap=new Map();
 if(positions?.kind==="independent_nfl_weekly_positions_v1"&&positions.season===2026&&
    positions.nativeDigest===items.find(x=>x.doc===active).digest&&stamp(positions.upstreamPublishedAt)<=time){
  for(const [id,t,p,weeks] of positions.groups)for(const w of weeks){
   const k=posKey(id,t)+":"+w, a=posMap.get(k)??new Set();
   a.add(p);posMap.set(k,a);
  }
 }
 const weekly=active.rosters.flatMap(r=>[...(posMap.get(posKey(r.gsisId,r.team)+":"+r.week)??[])].map(p=>({
  season:2026,week:r.week,team:r.team,position:p,full_name:r.name,gsis_id:r.gsisId
 })));
 const rawGameFacts=new Map();
 const eligible=rows.filter(r=>{
  if(r.status!=="pre_game"||r.isLive===true||r.inGame===true||!(stamp(r.eventStartsAt)>time+15*60000)||
     !present(r.providerGameId)||!/^[A-Z]{2,3}$/.test(team(r.team))||
     !/^[A-Z]{2,3}$/.test(team(r.opponent))||team(r.team)===team(r.opponent))return false;
  const observations=rawGameFacts.get(r.providerGameId)??new Map();
  const pair=comparison(r.team,r.opponent),start=stamp(r.eventStartsAt);
  observations.set(pair+"|"+start,{pair,start});rawGameFacts.set(r.providerGameId,observations);
  return true;
 });
 const eventMap=new Map(),games={matched:0,ambiguous:0,missing:0,conflicting:0};
 for(const [id,facts] of rawGameFacts){
  if(facts.size!==1){games.conflicting++;eventMap.set(id,"conflicting_event");continue;}
  const {pair,start}=facts.values().next().value;
  const match=active.games.filter(g=>g.season===2026&&comparison(g.home,g.away)===pair&&
   stamp(g.startAt)>time+15*60000&&Math.abs(stamp(g.startAt)-start)<=5*60000);
  if(match.length!==1){games[match.length?"ambiguous":"missing"]++;eventMap.set(id,match.length?"ambiguous_event":"unmatched_event");continue;}
  games.matched++;
  eventMap.set(id,{providerGameId:id,officialGameId:match[0].gameId,officialKickoffAt:match[0].startAt,
   archiveObservedAt:active.observedAt,source:"pregame_nflverse_content_addressed_schedule",verifiedBeforeKickoff:true});
 }
 // Bridge input uses a content-addressed archived observation clock, not a new claim of independent first-Git verification.
 const player=candidates(eligible,weekly,[...eventMap.values()].filter(v=>typeof v==="object"),
  {sourceCapturedAt:at,archiveObservedAt:active.observedAt,now:at});
 const unique=new Map(player.rows.map(r=>[String(r.providerPlayerId),r]));
 // Also reject a candidate if any other archived pregame row gives it contradictory identity.
 const fingerprints=new Map();
 for(const r of eligible){
  if(r.combo===true||r.eventType==="combo"||!present(r.providerPlayerId)||!present(r.player))continue;
  const a=fingerprints.get(r.providerPlayerId)??new Set();
  a.add(JSON.stringify([normalize(r.player),team(r.team),String(r.position??"").toUpperCase().replace(/[^A-Z]/g,""),r.providerGameId]));
  fingerprints.set(r.providerPlayerId,a);
 }
 const contexts=new Map(),byMarket={},counts={};
 const context=m=>{
  if(!contexts.has(m)){
   const p=project(items,[2023,2024,2025,2026],m,true);
   contexts.set(m,{history:new Set(p.history.filter(x=>stamp(x.availableAt)<=time).map(x=>x.playerId)),
    defense:new Set(p.defense.filter(x=>stamp(x.availableAt)<=time).map(x=>x.defense))});
  }
  return contexts.get(m);
 };
 const eligibleSet=new Set(eligible);
 for(const r of rows){
  let reason,market=null;
  if(!eligibleSet.has(r))reason="not_eligible_pregame_event";
  else if(r.combo===true||r.eventType==="combo"||r.player?.includes?.(" + "))reason="combo_requires_exact_components";
  else if(!present(r.player)||!present(r.providerPlayerId)||!Number.isFinite(r.line)||
   !Number.isFinite(stamp(r.lineUpdatedAt))||stamp(r.lineUpdatedAt)>time||!offeredSides(r.tier,r.offeredWagerTypes).length)reason="invalid_offer_details";
  else{
   const c=classify({sport:"NFL",platform:"PrizePicks",market:r.market,period:r.period});
   const scope=c.status==="mapped_scope"&&nflScope({sport:"NFL",market:c.market,period:c.segment});
   if(!scope)reason="unsupported_market_or_period";
   else{
    market=scope.market;
    const event=eventMap.get(r.providerGameId), p=unique.get(r.providerPlayerId);
    if(typeof event!=="object")reason=event??"unmatched_event";
    else if((fingerprints.get(r.providerPlayerId)?.size??0)>1)reason="conflicting_player_identity";
    else if(!p||p.officialGameId!==event.officialGameId)reason="no_unique_identity_candidate";
    else{
     const ctx=context(market);
     reason=!ctx.history.has(p.gsisId)?"candidate_missing_prior_history":
      !ctx.defense.has(team(r.opponent))?"candidate_missing_opponent_cohort":"candidate_history_and_cohort_unverified_id";
    }
   }
  }
  counts[reason]=(counts[reason]??0)+1;
  if(market){const a=byMarket[market]??{};a[reason]=(a[reason]??0)+1;byMarket[market]=a;}
 }
 return {sourceRows:rows.length,counts,byMarket,games,candidatePlayers:[...unique.keys()].filter(id=>fingerprints.get(id)?.size===1).length,
  independentlyVerifiedPlayerIds:0,verifiedResearchCards:0,
  archiveSeasons:items.map(x=>x.doc.season),missingCompletedSeasons:[2023,2024,2025].filter(y=>!items.some(x=>x.doc.season===y)),
  originalAppAvailabilityVerified:false,scheduledCaptureVerified:false,rawRowsPublished:0,paidRequests:0};
}
async function main(){
 const env=process.env;
 const a=makeArchive({account:env.MORNING_R2_ACCOUNT_ID,bucket:env.MORNING_R2_BUCKET,
  access:env.MORNING_R2_ACCESS_KEY_ID,secret:env.MORNING_R2_SECRET_ACCESS_KEY});
 const rows=verify(await a.read(receipt.key)),at=receipt.observedAt;
 const items=readDocs(ROOT,[2023,2024,2025,2026],{notAfter:at,allowMissing:true});
 const positions=JSON.parse(fs.readFileSync(path.join(ROOT,"research/independent-native/nfl-weekly-positions-2026.json")));
 console.log(JSON.stringify({kind:"nfl_partner_history_replay_v1",captureRun:receipt.runId,observedAt:at,
  ...replay(rows,at,items,positions)}));
}
if(require.main===module)main().catch(e=>{
 const known=/^(archive_(digest|receipt)_mismatch|archive_row_invalid|prior_schedule_unavailable|r2_[a-z_]+)$/;
 console.error(JSON.stringify({status:known.test(e.message)?e.message:"replay_failed",rawRowsPublished:0,paidRequests:0}));
 process.exitCode=1;
});
module.exports={verify,replay,receipt};
