"use strict";
// Read-only adapter for the existing independently authenticated restricted NFL
// lineup/roster archive. Never infer a starter from a depth chart, injury list,
// old forecast or name. No new provider calls, predictions, or approvals.
const {context,timely}=require("./nfl-qb-live-context-v1.cjs");
const {gameDay,officialGameKeyMatchesOriginal,sameOfficialClubHost}=require("./nfl-point-in-time-readiness-v1.cjs");
const {attachNflAvailability}=require("./nfl-current-injury-evidence.cjs");
const {confirm}=require("./official-lineup-confirmation.cjs");
const stamp=x=>typeof x==="string"&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const gsis=x=>typeof x==="string"&&/^00-\d{7}$/.test(x);
const no=reason=>({status:"hold",reasons:[reason],startingQBVerified:false,positiveParticipationVerified:false,medicalClearanceVerified:false,researchOnly:true,modelPromoted:false});
function assess(p,{now,roster=null,injury=null,starters=[],quotes=[],weather=[],confirmations=[]}={}){
 const t=stamp(now),start=stamp(p?.eventStartsAt);
 if(p?.sport!=="NFL"||!officialGameKeyMatchesOriginal(p)||!gsis(p.historicalPlayerId)||
    !Number.isFinite(t)||!Number.isFinite(start)||t>=start-900000)return no("invalid_event_or_pregame_clock");
 if(!Array.isArray(starters)||!Array.isArray(confirmations)||!Array.isArray(quotes)||!Array.isArray(weather))return no("invalid_context_inputs");
 // Consider the newest visible exact-event/team record. Never fall back to an
 // earlier starter if a newer record is contradictory, incomplete or stale.
 const candidates=starters.filter(s=>s?.gameId===p.gameId&&s.team===p.team&&
   Number.isFinite(stamp(s.observedAt))&&stamp(s.observedAt)<=t);
 const latest=Math.max(-Infinity,...candidates.map(s=>stamp(s.observedAt)));
 const newest=candidates.filter(s=>stamp(s.observedAt)===latest);
 const lineup=newest.length===1?newest[0]:null;
 const valid=lineup&&timely(lineup,p,now)&&sameOfficialClubHost(lineup.sourceUrl,p.team)&&
    lineup.explicitStartingLineup===true&&Array.isArray(lineup.entries)&&
    (lineup.eventStartsAt===undefined||stamp(lineup.eventStartsAt)===start)&&
    (lineup.opponent===undefined||lineup.opponent===p.opponent);
 const qbs=valid?lineup.entries.filter(x=>x?.position==="QB"):[];
 const candidate=qbs.length===1&&gsis(qbs[0].gsisId)?qbs[0].gsisId:null;
 const ownHealth=attachNflAvailability(p,injury,now);
 const ownRoster=gameDay(p,roster,now);
 const named=confirm({sport:"NFL",eventId:p.gameId,playerId:p.historicalPlayerId,
    team:p.team,opponent:p.opponent,startAt:p.eventStartsAt},confirmations,now);
 const active=(ownRoster.gameDayActiveVerified||named.confirmed)&&!ownHealth.blocksResearch;
 const qb=candidate?context({...p,historicalPlayerId:candidate},{now,roster,injury,starters:[lineup],quotes,weather,confirmations}):null;
 const reasons=[];
 if(!candidate||!qb?.startingQBVerified)reasons.push("verified_starting_qb_missing");
 if(!active)reasons.push("positive_player_participation_missing_or_adverse");
 if(!ownHealth.freshReport)reasons.push("fresh_player_injury_report_missing");
 if(ownHealth.blocksResearch)reasons.push("player_injury_risk");
 if(!qb?.offensiveLineStartingFiveVerified||qb.offensiveLineInjuryRisk)reasons.push("verified_offensive_line_missing_or_adverse");
 if(!qb?.market)reasons.push("verified_game_market_missing");
 if(!qb?.weather)reasons.push("verified_outdoor_weather_missing_or_venue_not_resolved");
 // This is only the live lineup/availability adapter. Complete context still
 // requires exact-market history, defense, projected workload, injury effects
 // and calibration from their own independent adapters.
 return {status:reasons.length?"hold":"live_lineup_inputs_verified",
   reasons,startingQBVerified:qb?.startingQBVerified===true,
   positiveParticipationVerified:active,playerInjuryStatus:ownHealth.status,
   offensiveLineVerified:qb?.offensiveLineStartingFiveVerified===true&&!qb.offensiveLineInjuryRisk,
   gameMarketVerified:!!qb?.market,outdoorWeatherVerified:!!qb?.weather,
   medicalClearanceVerified:false,fullModelContextVerified:false,
   // Restricted caller only; public report must redact native identifiers.
   ...(qb?.startingQBVerified?{startingQBId:candidate,startingQBObservedAt:lineup.observedAt}:{}),
   researchOnly:true,modelPromoted:false};
}
module.exports={assess};
