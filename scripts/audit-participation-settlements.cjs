"use strict";
const {readSettlement}=require("../src/settlement-archive.cjs");
// Counts-only audit reconciling participation evidence records, forecast appearances and unique settlements.
// Reads the same immutable settlement and participation chains as the grade publisher; prints no identifiers.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {readParticipation,ZERO_VERIFIED}=require("./resolve-pending-participation.cjs");
const BASE="morning/paper-cal-v1/assessments/";
const appearanceKey=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
// Early records (2026-12-08 chains 1-2) carry the reason only through their evidence source.
const reasonOf=r=>r.settlement?.reason??({espn_box_did_not_play_reconciled_to_official_box:"did_not_play",nhl_official_boxscore_complete_dressed_list:"did_not_dress"})[r.settlement?.source]??null;
const forecastKey=r=>JSON.stringify([r.platform,r.sport,r.market,r.period,r.eventId,r.playerId,r.line,r.tier]);
// Official platform rules (help centres, read 2026-12-08). Research settlements apply the did-not-play part only.
const RULES={
 PrizePicks:{dnp:"a player who does not play a single second/snap is DNP; the projection is removed regardless of More/Less",source:"https://www.prizepicks.com/help-center/injuries-and-dnps",
  notApplied:"Reboots (early injury exit, More picks only, selection-dependent) cannot be identified from box scores and are not applied"},
 Underdog:{dnp:"a pick is voided if the player does not participate at all or is marked DNP; basketball voids whether inactive or never off the bench; NFL voids if officially inactive or active without a snap",
  source:"https://help.underdogfantasy.com/en/articles/8923389-what-happens-if-my-player-doesn-t-play",
  notApplied:"Rescue (early injury exit, Higher picks only, selection-dependent) cannot be identified from box scores and is not applied"}};
async function run(a,{now=()=>new Date(),lookbackDays=7}={}){
 const t=Date.parse(now().toISOString()),apps=new Map();
 for(let i=0;i<=lookbackDays;i++){const d=dayClock(t-i*86400000).date;
  const intraday=i<=1?Array.from({length:48},(_,h)=>BASE+d+"-intraday-"+String(Math.floor(h/2)).padStart(2,"0")+(h%2?"30":"00")+".json"):[];
  for(const key of [BASE+d+".json",BASE+d+"-recovery.json",...intraday]){let got;try{got=await readSettlement(a,key);}catch(e){if(e?.message==="invalid_settlement_archive")continue;throw e;}if(!got)continue;const doc=got.doc;
   if(doc?.kind!=="restricted_morning_paper_settlement_v1")continue;
   for(const r of doc.grades??[]){const k=appearanceKey(r),o=apps.get(k);if(!o||o.outcome==="pending"&&r.outcome!=="pending")apps.set(k,r);}}}
 const part=await readParticipation(a,t,lookbackDays),partKeys=new Map(part.map(r=>[appearanceKey(r),r]));
 const inc=(o,k)=>{o[k]=(o[k]??0)+1;};
 const out={kind:"public_participation_settlement_audit_v1",at:new Date(t).toISOString(),rules:RULES,participationRecords:part.length,byPlatformSport:{},
  appearances:{preexistingVoids:0,participationVoids:0,participationRecordsWithoutPendingAppearance:0},uniqueForecasts:{preexistingVoids:{},participationVoids:{},voidInBothSources:0},unsupported:[]};
 for(const r of part){const why=reasonOf(r);inc(out.byPlatformSport,r.platform+":"+r.sport+":"+why+":"+r.outcome);
  const voidOk=r.outcome==="void"&&["did_not_play","did_not_dress","officially_inactive","active_no_snap","not_on_game_day_roster_no_snap"].includes(why),zeroOk=r.outcome!=="void"&&why==="participated_no_stat_recorded"&&r.actual===0;
  // Correction (2026-12-09): zeros without independent player-level verification are withdrawn from publication.
  if(zeroOk&&!ZERO_VERIFIED.has(r.settlement?.verification)){out.withdrawnUnverifiedZero=(out.withdrawnUnverifiedZero??0)+1;continue;}
  if(!RULES[r.platform]||!(voidOk||zeroOk))out.unsupported.push({platform:r.platform,sport:r.sport,reason:why,outcome:r.outcome});
  if(apps.get(appearanceKey(r))?.outcome!=="pending")out.appearances.participationRecordsWithoutPendingAppearance++;}
 const uniq=new Map();
 for(const [k,r] of apps){const p=partKeys.get(k);const src=r.outcome==="void"?"preexisting":p&&r.outcome==="pending"?(p.outcome==="void"?"participation":p.settlement?.verification==="espn_category_absent_team_total_reconciled"?"zero":null):null;if(!src)continue;
  out.appearances[{preexisting:"preexistingVoids",participation:"participationVoids",zero:"participationZeroSettlements"}[src]]=(out.appearances[{preexisting:"preexistingVoids",participation:"participationVoids",zero:"participationZeroSettlements"}[src]]??0)+1;const f=forecastKey(r),o=uniq.get(f)??{platform:r.platform,src:new Set()};o.src.add(src);uniq.set(f,o);}
 out.uniqueForecasts.participationZeroSettlements={};
 for(const o of uniq.values()){if(o.src.size>1)out.uniqueForecasts.voidInBothSources++;inc(o.src.has("preexisting")?out.uniqueForecasts.preexistingVoids:o.src.has("participation")?out.uniqueForecasts.participationVoids:out.uniqueForecasts.participationZeroSettlements,o.platform);}
 out.uniqueSettled=uniq.size;out.duplicateAppearances=Object.values(out.appearances).reduce((a,b)=>a+b,0)-out.appearances.participationRecordsWithoutPendingAppearance-uniq.size;
 out.unsupported=out.unsupported.slice(0,20);
 out.status=out.unsupported.length?"unsupported_settlements_found":"all_participation_voids_supported_by_platform_rules";
 out.note="Research settlements are independently derived and are not platform-confirmed.";
 return out;
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(JSON.stringify({status:"settlement_audit_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run,RULES};
