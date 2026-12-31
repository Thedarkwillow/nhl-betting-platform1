"use strict";
// Read only independent, digest-verified packets as of original quote clock.
// This lane is retrospective research; never replace incumbent masses or frozen frames.
const parity=require("../src/model-parity-context.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const team=require("./morning-team-matchup-paper.cjs"),role=require("./morning-court-ice-role-shadow.cjs");
const {makeRoleShadow}=require("./morning-nfl-role-shadow.cjs");
const shot=require("./nba-shot-zone-paper.cjs"),weather=require("./morning-nfl-weather-paper.cjs");
const rush=require("./morning-nfl-rush-forward.cjs"),goalie=require("./morning-goalie-saves-shadow.cjs");
const {readStatuses,statusLookup}=require("./morning-prop-evidence-audit.cjs");
const preview=require("./collect-independent-nhl-preview.cjs");
const dt=Date.parse, names=["positionShadow","teamMatchupShadow","shotZoneShadow","weatherShadow","rushEfficiencyShadow"];
const safe=async f=>{try{return await f();}catch{return null;}};
// Report only bounded reason codes from the existing strict receipt readers.
// No partial salvage after a corrupt packet, no extra reads and no inference
// of active status from an empty or unmatched report.
const availabilityFailures=new Set(["bad_status_receipt","bad_status_date","bad_status_digest","bad_status_rows",
 "bad_nba_status","bad_nfl_status","preview_receipt","preview_digest","preview_receipt_clock",
 "r2_read_denied","r2_transport_failed","r2_object_too_large"]);
async function readAvailability(a,board){
 const diagnostics={read:"no_timely_verified_packets",packets:0,lookups:0,dispositions:{}};
 try{
  const packets=await (board.sport==="NHL"?preview.read(a,board.observedAt):readStatuses(a,board));
  diagnostics.packets=packets.length;
  if(packets.length)diagnostics.read="verified_packets";
  return {packets,diagnostics};
 }catch(e){
  diagnostics.read="packet_read_unverified";
  diagnostics.failure=availabilityFailures.has(e?.message)?e.message:e instanceof SyntaxError?"invalid_json":"unclassified_read_failure";
  return {packets:[],diagnostics};
 }
}

// Diagnostic only: inspect existing verified NFL adverse-report rows using
// the exact event/team/player and time comparisons of statusLookup. This
// never supplies a status, changes a hold, or treats player silence as active.
function nflUnmatchedReason(packets,at){
 const events=new Map();
 for(const p of packets)for(const r of p.doc.rows){
  if(!r||typeof r!=="object")continue;
  const rows=events.get(r.eventId)??[];
  if(!events.has(r.eventId))events.set(r.eventId,rows);
  rows.push({row:r,first:p.first});
 }
 return o=>{
  let rows=events.get(o.eventId);
  if(!rows?.length)return "event_not_in_report";
  rows=rows.filter(x=>dt(x.row.startAt)===dt(o.startAt));
  if(!rows.length)return "event_clock_unmatched";
  rows=rows.filter(x=>x.row.team===o.team);
  if(!rows.length)return "team_not_in_report";
  rows=rows.filter(x=>x.row.playerId===o.playerId);
  if(!rows.length)return "player_not_in_report";
  rows=rows.filter(x=>["out","doubtful","questionable"].includes(x.row.status));
  if(!rows.length)return "adverse_status_not_in_report";
  rows=rows.filter(x=>dt(x.row.reportedAt)<=dt(x.first)&&dt(at)-dt(x.row.reportedAt)<=72*3600000);
  if(!rows.length)return "report_clock_unverified";
  return "eligible_status_unresolved";
 };
}

// A newer scheduled profile may have a narrower team scope. Try up to three
// independently verified, intact packets in returned newest-first order. Do
// not pool different source samples or change the full-season specialist.
const nhlTeamEligible=o=>o.sport==="NHL"&&o.period==="full_game"&&["goals","sog"].includes(o.market);
function prepareNhlTeamPackets(packets,at,history,known,offers){
 const d={profileRead:packets===null?"profile_read_unverified":packets?.length?"verified_packets":"no_verified_packets",
  packets:Array.isArray(packets)?Math.min(packets.length,3):0,offers:0,matched:0,unmatched:0,attempts:0,reasons:{},byTierMarket:{}};
 const reason=k=>{d.reasons[k]=(d.reasons[k]??0)+1;};
 const T=require("../src/nhl-reconciled-team-matchup.cjs");
 const key=o=>JSON.stringify([String(o.playerId),o.market]);
 const keys=new Set(offers.filter(nhlTeamEligible).map(key));
 let fns=[];
 if(keys.size&&Array.isArray(packets)&&packets.length){
  // Preserve one isolated index per verified packet. A preparation failure
  // still fails the entire fallback closed, as before.
  try{
   const h=history.filter(x=>x.sport==="NHL"&&keys.has(key(x)));
   fns=packets.slice(0,3).map(p=>T.prepare(p,at,h,known,reason));
  }catch{d.profileRead="packet_preparation_unverified";}
 }
 const lookup=o=>{
  if(!nhlTeamEligible(o))return null;
  const tier=["goblin","standard","demon","native_variant","provider_unclassified"].includes(o.tier)?o.tier:"other";
  const g=d.byTierMarket[tier+"/"+o.market]??={offers:0,matched:0,unmatched:0};
  d.offers++;g.offers++;
  for(const fn of fns){
   d.attempts++;
   let x;
   try{x=fn(o);}catch{reason("packet_evaluation_unverified");break;}
   if(x){d.matched++;g.matched++;return x;}
  }
  d.unmatched++;g.unmatched++;return null;
 };
 return {lookup,diagnostics:d};
}
async function prepare(a,board,offers,identities,hist){
 const at=board.observedAt,s=board.sport,known=identities.filter(e=>dt(e.observedAt)<=dt(at));
 const [tp,rp,sp,wp,script,gp,availability,nhp]=await Promise.all([
  safe(()=>team.readPacket(a,s,at)),s==="NFL"?null:safe(()=>role.readPacket(a,s,at)),
  s==="NBA"?safe(()=>shot.readPackets(a,at)):null,s==="NFL"?safe(()=>weather.readPackets(a,at)):null,
  s==="NFL"?safe(()=>rush.readScript(a,at)):null,
  s==="NHL"&&offers.some(o=>o.market==="saves")?safe(()=>goalie.readGoalie(a,at,known)):null,
  readAvailability(a,board),
  s==="NHL"&&offers.some(o=>["goals","sog"].includes(o.market))?safe(()=>require("./audit-nhl-shot-quality-context.cjs").readProfiles(a,at,{maxPackets:3})):null
 ]);
 const h=[...hist,...(gp?.history??[])];
 const teamFn=await safe(()=>team.prepare(tp,at,h));
 const nhlTeam=await safe(()=>s==="NHL"&&offers.some(nhlTeamEligible)?prepareNhlTeamPackets(nhp,at,h,known,offers):null);
 const roleFn=await safe(()=>s==="NFL"?makeRoleShadow(ROOT,at,known):role.prepare(rp,at,known));
 const shotFn=await safe(()=>sp?.length?shot.prepare(sp,at):null);
 const trackingShotFn=await safe(()=>sp?.length?shot.prepareTracking(sp,at):null);
 const weatherFn=await safe(()=>wp?.length?weather.prepare(wp,at,h):null);
 const rushFn=await safe(()=>tp&&script?rush.prepare(tp,script,wp??[],h,known,at):null);
 const schedule={games:known.filter(e=>e.sport===s&&e.teams?.length===2&&e.teams.some(t=>t.homeAway==="home")&&e.teams.some(t=>t.homeAway==="away")).map(e=>({eventId:e.eventId,startAt:e.startAt,home:e.teams.find(t=>t.homeAway==="home").code,away:e.teams.find(t=>t.homeAway==="away").code,status:1}))};
 const {packets,diagnostics}=availability;
 const statusFn=await safe(()=>statusLookup(board,s==="NHL"?[]:packets,known,schedule));
 const nflGap=s==="NFL"&&packets.length?await safe(()=>nflUnmatchedReason(packets,at)):null;
 const disposition=k=>{diagnostics.dispositions[k]=(diagnostics.dispositions[k]??0)+1;};
 return {history:h,positionShadow:o=>s==="NHL"&&o.market==="saves"?gp?.prediction(o):roleFn?.(o),
  nhlTeamFallback:nhlTeam?.diagnostics,teamMatchupShadow:o=>teamFn?.(o)??nhlTeam?.lookup(o),shotZoneShadow:o=>trackingShotFn?.(o)??shotFn?.(o),weatherShadow:weatherFn,rushEfficiencyShadow:rushFn,
  officialAvailability:diagnostics,
  availability:o=>{
   diagnostics.lookups++;
   try{
    const q=s==="NHL"?preview.lookup(packets,o,at):null;
    if(["injured","scratched"].includes(q?.status)){
     disposition("exact_adverse_status");return {status:"out",reportedAt:q.knownAt,receiptDigest:q.receiptDigest,positiveParticipationVerified:false};
    }
    const x=statusFn?.(o);
    if(x){disposition(["out","doubtful","questionable"].includes(x.status)?"exact_adverse_status":"exact_other_status");return {...x,reportedAt:x.reportedAt??x.reportPublishedAt};}
    disposition(q?.projectedRole?"projected_role_only":q?"event_only_no_player_status":statusFn?"no_exact_status":"lookup_preparation_unverified");
    if(nflGap&&statusFn){
     // A separate denominator of unsuccessful NFL lookups only; keep the
     // existing dispositions and exact acceptance path unchanged.
     let reason;try{reason=nflGap(o);}catch{reason="diagnostic_unverified";}
     const counts=diagnostics.unmatchedNfl??={};
     counts[reason]=(counts[reason]??0)+1;
    }
    return null;
   }catch(e){disposition("lookup_unverified");throw e;}
  }};
}
async function attach(a,board,offers,identities,hist,{prepareContext=prepare}={}){
 const counts={revision:parity.ARCHIVED_REV,archivalOnly:true,approved:false,prospectiveFreeze:false,eligible:0,withheld:0,unavailable:0,byTier:{},features:{},missing:{}};
 if(!offers.length)return counts;
 const ctx=await safe(()=>prepareContext(a,board,offers,identities,hist));
 if(!ctx){counts.unavailable=offers.length;return counts;}
 if(ctx.nhlTeamFallback)counts.nhlTeamFallback=ctx.nhlTeamFallback;
 if(ctx.officialAvailability)counts.officialAvailability=ctx.officialAvailability;
 const index=parity.historyIndex(ctx.history??hist,board.observedAt);
 for(const o of offers){
  const input={...o};
  for(const name of names){const fn=ctx[name];if(typeof fn==="function"){const x=await safe(()=>fn(input));if(x)input[name]=x;}}
  // Existing rushing specialist contains a separately computed weather/game-
  // script forecast. Expose that actual component to the all-tier pool rather
  // than silently using only the nonweather rushing baseline.
  const rw=input.rushEfficiencyShadow,wx=rw?.weather;
  if(!input.weatherShadow&&o.sport==="NFL"&&["rushing_attempts","rushing_yards"].includes(o.market)&&
     rw?.revision==="nfl_rush_efficiency_forward_shadow_v1"&&rw.researchOnly===true&&rw.approved===false&&
     Array.isArray(rw.receipts)&&rw.receipts.length&&rw.receipts.every(x=>/^[a-f0-9]{64}$/.test(x))&&
     wx&&/^[a-f0-9]{64}$/.test(wx.packet)&&dt(wx.issuedAt)<=dt(wx.knownThrough)&&
     dt(wx.knownThrough)<=dt(rw.knownThrough)&&dt(rw.knownThrough)<=dt(board.observedAt)&&wx.probability){
   input.weatherShadow={revision:"verified_nfl_kickoff_weather_shadow_v1",researchOnly:true,approved:false,
    knownThrough:rw.knownThrough,issuedAt:wx.issuedAt,packet:wx.packet,probability:wx.probability};
  }
  const status=await safe(()=>ctx.availability?.(input));
  const x=parity.archivedCandidate(input,index,board.observedAt,status);
  const tier=counts.byTier[o.tier]??={eligible:0,withheld:0,unavailable:0};
  if(!x){counts.unavailable++;tier.unavailable++;continue;}
  o.archivedContextShadow=x;
  if(x.status==="withheld_official_status"){counts.withheld++;tier.withheld++;continue;}
  // Never rank saves without independently confirmed starter evidence.
  if(o.sport==="NHL"&&o.market==="saves"&&!x.verifiedSpecialists.some(y=>y.name==="positionShadow")){
   o.archivedContextShadow={...x,status:"withheld_unconfirmed_goalie",probability:null};counts.withheld++;tier.withheld++;continue;
  }
  counts.eligible++;tier.eligible++;
  for(const v of x.verifiedSpecialists){
   counts.features[v.name]=(counts.features[v.name]??0)+1;
   if(v.name==="teamMatchupShadow"&&v.revision==="nhl_reconciled_game_team_matchup_shadow_v1")counts.features.nhlReconciledTeamMatchup=(counts.features.nhlReconciledTeamMatchup??0)+1;
   if(v.name==="shotZoneShadow"){
    const frame=v.revision==="nba_tracking_zone_reconciled_shadow_v1"?"nbaTrackingShotZone":"nbaGeometricShotZone";
    counts.features[frame]=(counts.features[frame]??0)+1;
   }
  }
  for(const v of x.components)counts.features["family_"+v.name]=(counts.features["family_"+v.name]??0)+1;
  if(x.history.headToHead.n>=5)counts.features.headToHead=(counts.features.headToHead??0)+1;
  for(const reason of x.missing)counts.missing[reason]=(counts.missing[reason]??0)+1;
 }
 return counts;
}
function rankShadow(ranked){
 const list=ranked.filter(r=>r.archivedContextShadow?.status==="paper_challenger"&&Number.isFinite(r.archivedContextShadow.probability?.[r.side.toLowerCase()]));
 list.sort((a,b)=>b.archivedContextShadow.probability[b.side.toLowerCase()]-a.archivedContextShadow.probability[a.side.toLowerCase()]||a.offerId.localeCompare(b.offerId)||a.side.localeCompare(b.side));
 list.forEach((r,i)=>{r.archivedContextRankWithinTier=i+1;r.archivedContextOutcomeMass=r.archivedContextShadow.probability[r.side.toLowerCase()];});
 return ranked;
}
// Odds API thresholds do not identify native tier or offer. Preserve that distinction.
function attachProviderThresholds(rows,hist,at){
 const index=parity.historyIndex(hist,at);
 const counts={evaluated:0,withheld:0,unavailable:0,laterIdentityExcluded:0};
 for(const r of rows){
  if(r.identityEvidenceAfterCapture||!(dt(r.identityEvidenceAt)<=dt(at))){counts.laterIdentityExcluded++;continue;}
  const c=r.independentContext??{},q=c.officialInjury;
  const status=q&&["injured","scratched"].includes(q.status)?{status:"out",reportedAt:q.knownAt,receiptDigest:q.receiptDigest}:q?{...q,reportedAt:q.reportedAt??q.reportPublishedAt}:null;
  const o={sport:r.sport,market:r.market,period:r.period,tier:"provider_unclassified",provider:"The Odds API",
   playerId:String(r.nativePlayerId),eventId:String(r.nativeEventId),team:r.team,opponent:r.opponent,startAt:r.startAt,line:r.statLine,
   estimatedOutcomeMass:r.shadowProbability,positionShadow:c.positionMatchup,teamMatchupShadow:c.teamMatchup,shotZoneShadow:c.shotZone};
  const x=parity.archivedCandidate(o,index,at,status);
  if(!x){counts.unavailable++;continue;}
  r.archivedContextShadow={...x,nativeTierVerified:false,originalOfferVerified:false};
  if(x.status==="withheld_official_status"){counts.withheld++;continue;}
  if(o.sport==="NHL"&&o.market==="saves"&&!x.verifiedSpecialists.some(v=>v.name==="positionShadow")){
   r.archivedContextShadow={...r.archivedContextShadow,status:"withheld_unconfirmed_goalie",probability:null};counts.withheld++;continue;
  }
  counts.evaluated++;
 }
 return counts;
}
module.exports={prepare,attach,rankShadow,attachProviderThresholds};
