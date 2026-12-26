"use strict";
// Only attach archived, independently verified evidence known by the board clock.
// Identity recovered later does not certify player activity or workload.
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const team=require("./morning-team-matchup-paper.cjs"),position=require("./morning-court-ice-role-shadow.cjs"),shot=require("./nba-shot-zone-paper.cjs");
const {makeRoleShadow}=require("./morning-nfl-role-shadow.cjs");
const {readStatuses,statusLookup}=require("./morning-prop-evidence-audit.cjs");
const nhlPreview=require("./collect-independent-nhl-preview.cjs");
const dt=Date.parse;
async function attach(a,board,rows,identities,hist){
 const counts={rows:rows.length,headToHead:0,seasonSplits:0,recordedWorkload:0,teamMatchup:0,positionMatchup:0,shotZone:0,officialInjury:0,positiveParticipation:0};
 if(board.sport==="NHL"){counts.nhlProjectedRole=0;counts.projectedWorkloadContext=0;}
 if(board.sport==="NBA"){counts.nbaTrackingShotZone=0;counts.nbaGeometricShotZone=0;}
 if(!rows.length)return counts;
 const at=board.observedAt,s=board.sport,safe=async f=>{try{return await f();}catch{return null;}};
 const [teamPacket,positionPacket,shots,statuses,preview,nhp]=await Promise.all([safe(()=>team.readPacket(a,s,at)),s==="NFL"?null:safe(()=>position.readPacket(a,s,at)),s==="NBA"?safe(()=>shot.readPackets(a,at)):null,safe(()=>readStatuses(a,board)),s==="NHL"?safe(()=>nhlPreview.read(a,at)):null,s==="NHL"?safe(()=>require("./audit-nhl-shot-quality-context.cjs").readProfiles(a,at)):null]);
 const known=identities.filter(x=>dt(x.observedAt)<=dt(at));
 const legacyTeamFn=await safe(()=>team.prepare(teamPacket,at,hist));
 const nhlTeamFn=await safe(()=>s==="NHL"?require("../src/nhl-reconciled-team-matchup.cjs").prepare(nhp,at,hist,known):null);
 const teamFn=o=>legacyTeamFn?.(o)??nhlTeamFn?.(o);
 const roleDiagnostics={};
 const roleFn=await safe(()=>s==="NFL"?makeRoleShadow(ROOT,at,known,roleDiagnostics):position.prepare(positionPacket,at,known));
 if(s==="NFL"){counts.positionDiagnostics=roleDiagnostics;if(!roleFn)roleDiagnostics.sourceUnavailable=1;}
 const shotDiagnostics={};
 const shotFn=await safe(()=>s==="NBA"&&shots?.length?shot.prepare(shots,at,shotDiagnostics):null);
 const trackingShotFn=await safe(()=>s==="NBA"&&shots?.length?shot.prepareTracking(shots,at):null);
 if(s==="NBA"){
  counts.shotDiagnostics=shotDiagnostics;
  // Report retained frames separately; never combine their sample sizes to qualify
  // a specialist. These are archive coverage counts, not eligible predictions.
  const games=(shots??[]).flatMap(p=>p.games);
  shotDiagnostics.trackingGames=new Set(games.filter(g=>g.coordinateFrame==="propline_nba_tracking_zones_v1").map(g=>g.eventId)).size;
  shotDiagnostics.geometricGames=new Set(games.filter(g=>g.coordinateFrame!=="propline_nba_tracking_zones_v1").map(g=>g.eventId)).size;
  if(!shotFn&&!trackingShotFn)shotDiagnostics.sourceUnavailable=1;
 }
 const schedule={games:known.filter(e=>e.sport===s&&e.teams?.length===2&&e.teams.some(t=>t.homeAway==="home")&&e.teams.some(t=>t.homeAway==="away")).map(e=>({eventId:e.eventId,startAt:e.startAt,home:e.teams.find(t=>t.homeAway==="home").code,away:e.teams.find(t=>t.homeAway==="away").code,status:1}))};
 const statusFn=await safe(()=>statusLookup(board,statuses??[],known,schedule));
 for(const r of rows){
  if(r.historyContext?.headToHead?.n)counts.headToHead++;if(Object.keys(r.historyContext?.seasons??{}).length)counts.seasonSplits++;if(r.historyContext?.recentRecordedWorkload)counts.recordedWorkload++;
  const offer={...r,eventId:String(r.nativeEventId),playerId:String(r.nativePlayerId),sport:s};
  const context={teamMatchup:null,positionMatchup:null,shotZone:null,officialInjury:null,confirmedPregameWorkload:false,positiveParticipationVerified:false};
  // Never promote post-observation roster identity into a contemporaneous context.
  if(!r.identityEvidenceAfterCapture){
   for(const [k,fn] of [["teamMatchup",teamFn],["positionMatchup",roleFn],["officialInjury",statusFn]])if(typeof fn==="function"){const v=await safe(()=>fn(offer));if(v){context[k]=v;counts[k]++;if(k==="teamMatchup"&&v.revision==="nhl_reconciled_game_team_matchup_shadow_v1")counts.nhlReconciledTeamMatchup=(counts.nhlReconciledTeamMatchup??0)+1;}}
   if(s==="NHL"&&preview?.length){const v=nhlPreview.lookup(preview,offer,at);if(v?.status){context.officialInjury={...v,source:"league_published_preview",blocksResearch:true};counts.officialInjury++;}else if(v?.projectedRole){context.nhlProjectedRole=v;counts.nhlProjectedRole++;
    const w=r.historyContext?.recentRecordedWorkload;if(w?.unit==="ice_minutes"&&w.sample>=3&&Number.isFinite(w.average)&&w.average>0){context.projectedWorkloadContext={basis:"historical_recent_average_conditional_on_projected_role",unit:w.unit,sample:w.sample,average:w.average,projectedRole:v.projectedRole,confirmed:false,researchOnly:true};counts.projectedWorkloadContext++;}}
   }
   if((trackingShotFn||shotFn)&&/^(points|fantasyTenths|pra|pr|pa|(?:two|three)Pointers(?:Made|Attempted)|fieldGoals(?:Made|Attempted))$/.test(r.market)){
    const exact=["points","threePointersMade"].includes(r.market);
    const scoped={...offer,market:r.market.startsWith("threePointers")?"threePointersMade":"points",line:exact?r.line:0};
    // Same frame precedence as native archival research; both independently
    // enforce existing receipt/season/sample/zone gates.
    const relevantZones=v=>!Array.isArray(v?.zones)?[]:r.market.startsWith("twoPointers")?v.zones.filter(x=>!["corner3","other3"].includes(x.zone)):v.zones;
    const tracking=await safe(()=>trackingShotFn?.(scoped)),v=relevantZones(tracking).length?tracking:await safe(()=>shotFn?.(scoped));
    if(v){const {probability,neutralProbability,zones,...details}=v;
     const relevant=relevantZones(v);
     if(relevant.length){
      context.shotZone={...details,zones:relevant,contextOnly:!exact,...(exact?{probability,...(neutralProbability?{neutralProbability}:{})}:{})};
      counts.shotZone++;counts[v.revision==="nba_tracking_zone_reconciled_shadow_v1"?"nbaTrackingShotZone":"nbaGeometricShotZone"]++;
     }
    }
   }
  }
  r.independentContext=context;
 }
 counts.thresholdContextTrial=require("./archived-all-tier-context.cjs").attachProviderThresholds(rows,hist,at);
 return counts;
}
module.exports={attach};
