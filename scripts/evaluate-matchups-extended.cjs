"use strict";
// Retrospective NFL head-to-head, NHL head-to-head and NHL defense-vs-position over digest-verified archives. Offline; no provider request.
const fs=require("node:fs"),path=require("node:path");
const {list,readVerified,sha}=require("./evaluate-playing-time.cjs"),{load:loadNfl}=require("./evaluate-position-defense.cjs");
const {evaluateH2H}=require("../src/h2h-evaluation.cjs"),{evaluateMarket}=require("../src/position-defense-evaluation.cjs");
const ROOT=path.resolve(__dirname,"..");
function loadNhl(){
 const v=readVerified(list("research/pickfinder-public-identity-v1/nhl-final-stat-facts")),seen=new Map();let used=0;
 for(const {doc:d} of v.docs){if(d.kind!=="nhl_official_recent_final_stats_v1")continue;used++;
  for(const g of d.games||[]){const e=g.event;if(!e?.completed||e.teams?.length!==2)continue;const [a,b]=e.teams;
   for(const r of g.rows||[]){if(!r.appeared||!r.listedGamePosition||!r.stats)continue;const opp=r.team===a.abbr?b.abbr:r.team===b.abbr?a.abbr:null;if(!opp)continue;
    const key=e.eventId+"|"+r.playerId,row={playerId:r.playerId,team:r.team,opponent:opp,position:r.listedGamePosition,gameId:e.eventId,startAt:e.startAt,stats:{sog:r.stats.sog,points:r.stats.points,goals:r.stats.goals}};
    if(!seen.has(key))seen.set(key,row);}}}
 return {rows:[...seen.values()],prov:{filesVerified:v.docs.length,digestMismatch:v.digestMismatch,filesUsed:used,playerGames:seen.size,publisher:"NHL official final game statistics (declared by kind)"}};
}
const NFL_SPECS={rushing_yards:{stat:"rushing_yards",positions:["RB"],floor:15},receiving_yards:{stat:"receiving_yards",positions:["WR","TE","RB"],floor:15},receptions:{stat:"receptions",positions:["WR","TE","RB"],floor:1.5},passing_yards:{stat:"passing_yards",positions:["QB"],floor:100}};
const NHL_SPECS={sog:{stat:"sog",positions:["C","L","R","D"],floor:1.2},points:{stat:"points",positions:["C","L","R","D"],floor:.3}};
function run(){
 const nfl=loadNfl(),nhl=loadNhl(),out={nflH2H:{},nhlH2H:{},nhlDvP:{}};
 for(const [m,s] of Object.entries(NFL_SPECS))out.nflH2H[m]=evaluateH2H(nfl.rows,m,s,{familySize:Object.keys(NFL_SPECS).length});
 for(const [m,s] of Object.entries(NHL_SPECS))out.nhlH2H[m]=evaluateH2H(nhl.rows,m,s,{familySize:Object.keys(NHL_SPECS).length});
 for(const m of Object.keys(NHL_SPECS))out.nhlDvP[m]=evaluateMarket(nhl.rows,m,{markets:NHL_SPECS,familySize:Object.keys(NHL_SPECS).length,gates:{minHoldoutRows:300}});
 return {kind:"matchup_extended_evaluation_v1",retrospectiveOnly:true,prospectiveProjectionsRecorded:0,productionPromoted:false,
  caveats:["NHL archive holds a limited set of captured games; a player meets an opponent rarely, so H2H coverage is low and reported.","NBA defense-vs-position cannot be evaluated: archived NBA rows carry no player position.","Conditional on appearing; retrospective evidence only; nothing promoted."],
  provenance:{nflRows:nfl.rows.length,nhl:nhl.prov},results:out,inputsFingerprint:sha(JSON.stringify([nfl.rows.length,nhl.prov]))};
}
if(require.main===module){const r=run(),o=path.join(ROOT,"research/matchup-extended-evaluation-v1/report.json");fs.mkdirSync(path.dirname(o),{recursive:true});fs.writeFileSync(o,JSON.stringify(r,null,1)+"\n");
 console.log(JSON.stringify(r.provenance));
 for(const [grp,ms] of Object.entries(r.results))for(const [m,x] of Object.entries(ms))console.log(grp,m,x.status,x.status==="evaluated"?`cov ${x.coverageOfEligible??"-"} n=${x.holdout.rows} base ${x.holdout.baseline.mae} sel ${x.holdout.selected.mae} d=${x.selectedMinusBaselineMae.meanMaeDifference} ci=${x.selectedMinusBaselineMae.ci95} | ${x.verdict.slice(0,50)}`:x.reasons.join("; "));}
module.exports={run,loadNhl};
