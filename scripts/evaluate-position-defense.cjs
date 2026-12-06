"use strict";
// Retrospective NFL defense-vs-position evaluation over digest-verified nflverse archives (CC BY 4.0).
// Offline; no provider request, credential, paid use, or PickFinder access. Positions come from the nflverse weekly roster-role archive.
const fs=require("node:fs"),path=require("node:path");
const {list,readVerified,sha}=require("./evaluate-playing-time.cjs");
const {evaluateMarket,MARKETS}=require("../src/position-defense-evaluation.cjs");
const ROOT=path.resolve(__dirname,"..");
function load(){
 const stats=readVerified(list("research/pickfinder-public-nfl-v1/season")),latest=new Map();let used=0;
 for(const {doc:d} of stats.docs){if(d.kind!=="nflverse_public_native_history_v1")continue;used++;const seen=Date.parse(d.observedAt);
  for(const r of d.playerRows||[]){const key=r.playerId+"|"+r.gameId,old=latest.get(key);if(!old||seen>old.seen)latest.set(key,{...r,seen,season:d.season});}}
 const pos=readVerified(list("research/independent-native/nfl-weekly-position-history")),roles=new Map();let posFiles=0;const bySeason=new Map();
 for(const {doc:d} of pos.docs){if(d.kind!=="independent_nfl_weekly_positions_v1")continue;posFiles++;const seen=Date.parse(d.observedAt);const c=bySeason.get(d.season);if(!c||seen>c.seen)bySeason.set(d.season,{seen,d});}
 for(const [season,{d}] of bySeason)for(const [id,team,position,weeks] of d.groups)for(const w of weeks)roles.set(season+"|"+id+"|"+team+"|"+w,position);
 const rows=[];let unmapped=0;
 for(const r of latest.values()){const p=roles.get(r.season+"|"+r.playerId+"|"+r.team+"|"+r.week);if(!p){unmapped++;continue;}rows.push({playerId:r.playerId,team:r.team,opponent:r.opponent,position:p,gameId:r.gameId,startAt:r.gameStartAt,stats:r.stats});}
 return {rows,prov:{statFilesVerified:stats.docs.length,statDigestMismatch:stats.digestMismatch,statFilesUsed:used,positionFilesUsed:posFiles,positionDigestMismatch:pos.digestMismatch,
  positionSeasons:[...bySeason.keys()].sort(),playerGamesLoaded:latest.size,playerGamesWithoutPosition:unmapped,license:"CC BY 4.0 (nflverse)",note:"latest snapshot per player-game; weekly position role from nflverse roster archive"}};
}
function run(){
 const {rows,prov}=load(),markets={};
 for(const m of Object.keys(MARKETS))markets[m]=evaluateMarket(rows,m);
 return {kind:"nfl_position_defense_evaluation_v1",retrospectiveOnly:true,prospectiveProjectionsRecorded:0,productionPromoted:false,
  caveats:["Defense factor is the opponent's allowed position total relative to the league; it is not adjusted for opposing offense strength, so part of any effect may be offense quality.",
   "Conditional on appearing with a prior-mean workload floor; players absent from a game are not scored.","Retrospective evidence is not prospective performance; no model is promoted."],
  provenance:prov,markets,inputsFingerprint:sha(JSON.stringify([prov.statFilesVerified,prov.positionFilesUsed,prov.playerGamesLoaded]))};
}
if(require.main===module){
 const r=run(),out=path.join(ROOT,"research/position-defense-evaluation-v1/report.json");fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(r,null,1)+"\n");
 console.log(JSON.stringify(r.provenance));
 for(const [m,x] of Object.entries(r.markets))console.log(m,x.status,x.status==="evaluated"?`hold n=${x.holdout.rows} base ${x.holdout.baseline.mae} sel ${x.selectedByDevelopmentMae} ${x.holdout.selected.mae} diff ${x.selectedMinusBaselineMae.meanMaeDifference} ci ${x.selectedMinusBaselineMae.ci95} | ${x.verdict.slice(0,60)}`:x.reasons.join("; "));
}
module.exports={run,load};
