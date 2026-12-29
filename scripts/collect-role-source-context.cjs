"use strict";
// Event-driven shared context source intake. No scheduled task, no paid route,
// no raw named data in logs. Missing source is explicit and never fabricated.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const protectedWindow=require("./challenger-pregame-snapshot.cjs").protectedWindow;
async function run(a,{clock=()=>Date.now()}={}){
 const t=clock(),at=new Date(t).toISOString();if(protectedWindow(t))return {status:"protected_window_skip",paidRequests:0};
 const {events,digests}=await require("./current-independent-identity.cjs").read(a,at);
 const P=require("../src/role-profile-window.cjs"),scope=P.scopes(events,t),{near:eligible,history}=scope;
 const mixedNBA=P.mixedNBAHistory(events,t,scope),mixedNHL=P.mixedNHLHistory(events,t,scope);
 const propLinePlan=P.propLinePlan(scope,process.env.PROPLINE_INJURIES==="1"),scopeDiagnostics=P.diagnostics(events,digests,t,scope);
 if(!eligible.length&&!history.NBA.events.length&&!history.NHL.events.length)return {status:"no_verified_upcoming_events",scopeDiagnostics,paidRequests:0};
 const out={status:eligible.length||propLinePlan?"source_attempts_completed":"archive_only_profile_preparation",eligibleNearGames:eligible.length,scopeDiagnostics,mixedNBAHistoricalEligible:mixedNBA?.futureGames??0,mixedNBAHistoricalExpanded:false,mixedNHLHistoricalEligible:mixedNHL?.futureGames??0,mixedNHLHistoricalExpanded:false,earlyNBAInjurySource:!eligible.length&&!!propLinePlan,prewarmNBA:history.NBA.mode==="archive_only"?history.NBA.events.length:0,prewarmNHL:history.NHL.mode==="archive_only"?history.NHL.events.length:0,paidRequests:0};
 // Archive-only refreshes are bounded once per sport per actual UTC hour.
 // No near-game collector runs here and no extra underlying source calls.
 const claim=async(sport,purpose=null)=>{const now=clock();if(protectedWindow(now))return false;const hour=new Date(now).toISOString().slice(0,13).replace("T","/");return a.putIfAbsent("morning/role-profile-prewarm-v1/"+hour+"/"+sport+(purpose?"-"+purpose:"")+".json",Buffer.from(JSON.stringify({at:new Date(now).toISOString(),sport,archiveOnly:true,...(purpose?{purpose}:{})})+"\n"));}; 
 const collect=async(name,fn)=>{try{if(protectedWindow(clock())){out[name]={status:"protected_window_skip"};return;}out[name]=await fn();}catch(e){out[name]={status:"source_readback_failed",reason:/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified"};}};
 const nearNFL=eligible.some(e=>e.sport==="NFL");
 if(nearNFL)await collect("nflRole",()=>require("./collect-nfl-lineup-role-evidence.cjs").run(a,{clock:()=>new Date(clock()).toISOString()}));
 // Live lineup/injury/odds receipts expire at the strict pregame cutoff.
 // A historical snap or foul profile scan must not consume their window.
 // Use the same original plan, immutable quota ledger and capture slots.
 if(propLinePlan)await collect("propLine",()=>require("./collect-propline-lineups.cjs").collect(a,{clock:()=>new Date(clock()).toISOString(),...propLinePlan}));
 // No new PropLine requests. A separately authorized free-only backup may
 // fill missing verified near-game NBA starting fives after the primary.
 if(eligible.some(e=>e.sport==="NBA")){
  if(process.env.NBA_DUNK_LINEUPS_FREE_ONLY_CONFIRMED==="1")await collect("nbaIndependentLineupBackup",()=>require("./dunk-nba-lineup-backup.cjs").collect(a,{clock:()=>new Date(clock()).toISOString(),events,protect:protectedWindow,requirePrimaryEvidence:true}));
  else out.nbaIndependentLineupBackup={status:"free_allowance_or_credential_unverified",requests:0,paidRequests:0};
 }
 if(nearNFL)await collect("nflSnaps",()=>require("./collect-nfl-position-snaps.cjs").collect(a,{clock:()=>new Date(clock()).toISOString()}));
 if(history.NBA.events.length)await collect("nbaReconciledFouls",async()=>{
  if(history.NBA.mode==="archive_only"&&!await claim("NBA"))return {status:"archive_only_hour_already_claimed",paidRequests:0};
  // Share the archive-only NBA hourly claim; on a repeat, preserve the
  // original near-game scan rather than expanding again. No new provider call.
  const expanded=mixedNBA&&await claim("NBA");
  out.mixedNBAHistoricalExpanded=!!expanded;
  return require("./research-nba-reconciled-fouls.cjs").run(a,expanded?mixedNBA.events:history.NBA.events,{clock:()=>new Date(clock()).toISOString(),protectedWindow,archiveOnly:history.NBA.mode==="archive_only",...(expanded?{priorityTeams:mixedNBA.priorityTeams}:{})});
 });
 if(history.NHL.mode==="near_game"&&history.NHL.events.length){
  const PP=require("./collect-nhl-power-play-workload.cjs");let rp=null;
  await collect("nhlPowerPlayWorkload",async()=>{rp=await require("./morning-court-ice-role-shadow.cjs").readPacket(a,"NHL",at);return PP.collect(a,rp,events,{clock:()=>new Date(clock()).toISOString()});});
  // Reuse the same prior-final game scope and existing box receipts. One bounded,
  // free PBP call per not-yet-retained game; no extra schedule or board request.
  let shotGames=[];
  await collect("nhlShotQuality",async()=>{const readyAt=new Date(clock()).toISOString();const scope=await PP.candidateScope(a,rp,events,readyAt);shotGames=scope.games;out.nhlShotIdentityConflictIds=scope.identityConflictIds;return require("./collect-nhl-shot-quality-context.cjs").collect(a,shotGames,{clock:()=>new Date(clock()).toISOString(),protectedWindow});});
  // The live PP and PBP source calls above keep the original near-only
  // scope. Later clubs are archive-only; share the same hourly claims with
  // the no-near path and run just one bounded shot-profile audit.
  if(mixedNHL){
   await collect("nhlPowerPlayPrewarm",async()=>{
    if(!await claim("NHL","pp-reuse"))return {status:"archive_only_hour_already_claimed",paidRequests:0};
    return PP.prewarmRetained(a,rp,mixedNHL.events,{clock:()=>new Date(clock()).toISOString(),protectedWindow});
   });
   await collect("nhlShotQualityArchiveExpansion",async()=>{
    if(!await claim("NHL"))return {status:"archive_only_hour_already_claimed",paidRequests:0};
    const readyAt=new Date(clock()).toISOString(),opts={lookaheadHours:24};
    const expanded=await PP.candidateScope(a,rp,events,readyAt,opts);
    // Do not resurrect a conflict discovered by a newly available anchor,
    // even if the larger archive scan must fall back to its earlier scope.
    shotGames=shotGames.filter(g=>!expanded.heldIds.has(g.eventId));
    if(expanded.games.length>512)return {status:"archive_scope_over_existing_cap",identityConflictIds:expanded.identityConflictIds,paidRequests:0};
    const prior=new Set(shotGames.map(g=>g.eventId)),newCount=expanded.games.filter(g=>!prior.has(g.eventId)).length;
    shotGames=expanded.games;out.mixedNHLHistoricalExpanded=newCount>0;
    return {status:newCount?"retained_scope_expanded":"no_verified_prior_final_scope",candidates:newCount,identityConflictIds:expanded.identityConflictIds,paidRequests:0};
   });
  }
  if(shotGames.length)await collect("nhlShotQualityResearch",()=>require("./audit-nhl-shot-quality-context.cjs").run(a,shotGames,{clock:()=>new Date(clock()).toISOString(),protectedWindow}));
 }else if(history.NHL.events.length){
  // Do not call Schedule.collect, PP.collect, or the PBP source collector in
  // this mode. Distinct hourly archive-only claims allow historical PP reuse
  // without replacing the existing shot-quality claim or making source calls.
  const PP=require("./collect-nhl-power-play-workload.cjs");let rp,loaded=false;
  const prior=async()=>{if(!loaded){rp=await require("./morning-court-ice-role-shadow.cjs").readPacket(a,"NHL",at).catch(()=>null);loaded=true;}return rp;};
  await collect("nhlPowerPlayPrewarm",async()=>{
   if(!await claim("NHL","pp-reuse"))return {status:"archive_only_hour_already_claimed",paidRequests:0};
   return PP.prewarmRetained(a,await prior(),history.NHL.events,{clock:()=>new Date(clock()).toISOString(),protectedWindow});
  });
  await collect("nhlShotQualityResearch",async()=>{
   if(!await claim("NHL"))return {status:"archive_only_hour_already_claimed",paidRequests:0};
   const rp=await prior(),readyAt=new Date(clock()).toISOString(),opts={lookaheadHours:24};
   const {games,identityConflictIds}=await PP.candidateScope(a,rp,history.NHL.events,readyAt,opts);out.nhlShotIdentityConflictIds=identityConflictIds;
   if(!games.length)return {status:"no_verified_prior_final_scope",requests:0,paidRequests:0};
   return require("./audit-nhl-shot-quality-context.cjs").run(a,games,{clock:()=>new Date(clock()).toISOString(),protectedWindow});
  });
 }
 return out;
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("role source context failed");process.exitCode=1;});
module.exports={run};





