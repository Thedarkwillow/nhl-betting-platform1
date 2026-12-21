"use strict";
// Synthetic fixture only. Never a claim that production sources exist.
const d="a".repeat(64),e="b".repeat(64),base={higher:.6,lower:.4,tie:0},conditioned={higher:.7,lower:.3,tie:0};
const count=n=>({n,higher:n,lower:0,tie:0,mean:11});
const scenario={expected:30,sourceDigests:[d]};
function fixture(sport="NBA",tier="standard",side="Higher",{at="2026-12-20T17:00:00.000Z",start="2026-12-20T20:00:00.000Z",offerId="offer",playerId="player",eventId="game",team="AAA",opponent="BBB",line=10.5,market=sport==="NBA"?"points":sport==="NFL"?"rushing_yards":"sog"}={}){
 const s={sport,market,eventId,playerId,offerId,team,opponent,line,tier,side,startAt:start};
 const specialists=["teamMatchupShadow","positionShadow",...(sport==="NBA"?["shotZoneShadow"]:sport==="NFL"?["weatherShadow"]:[])].map(name=>({name,knownThrough:at,digests:[d],probability:base}));
 return {...s,archivedContextShadow:{revision:"independent_all_tier_context_archive_v1",status:"paper_challenger",archivalOnly:true,knownThrough:at,probability:base,history:{last5:count(5),last10:count(10),last15:count(15),last20:count(20),headToHead:count(5),historyDigest:d},workload:{n:20,historyMean:25},verifiedSpecialists:specialists,components:["history","matchup",...(sport==="NFL"?["weather"]:[])].map(name=>({name,probability:base})),availability:{status:"available",positiveParticipationVerified:true,reportedAt:at,digest:d},missing:[]},
 lineupConditionedShadow:{revision:"lineup_conditioned_workload_research_v2",status:"scored",knownThrough:at,baselineAsOf:at,baseline:base,probability:conditioned,researchOnly:true,approved:false,calibrated:false,currentLineupVerified:true,lineupCoverageDigests:[d],completeInjuryContextVerified:true,injuryCoverageDigests:[e],playerParticipationVerified:true,reportedOut:1,reportedOpponentOut:1,questionable:0,expectedWorkload:30,baselineWorkload:25,positionRole:scenario,injury:scenario,opponentInjury:scenario,qb:scenario},
 nflWatchlistContext:{asOf:at,checks:{starting_qb:"verified",current_lineup:"verified",player_participation:"verified",injury_status:"verified"}},
 fullContextSportsbook:{...s,kind:"exact_line_two_sided_sportsbook_consensus_v1",knownThrough:at,quotes:[{book:"fixture1",digest:d,observedAt:at,higherDecimal:2,lowerDecimal:2},{book:"fixture2",digest:e,observedAt:at,higherDecimal:2,lowerDecimal:2}],fit:{sport,market,tier,digest:e,rows:100,distinctGames:30,weight:.2,fitAt:new Date(Date.parse(at)-86400000).toISOString(),lastFinalAt:new Date(Date.parse(at)-2*86400000).toISOString()}}};
}
module.exports={fixture};
