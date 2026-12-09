"use strict";
// Official Underdog Pick'em esports fantasy scoring (help centre "Pick'em Scoring - Esports",
// https://help.underdogfantasy.com/en/articles/10905524-pick-em-scoring-esports, read 2026-12-09):
// LoL and Dota 2: kill 3, assist 2, death -1, creep score / last hits 0.02. Only the listed maps count; no overtime;
// a player must play every listed map. Denies are not listed, so they are not counted. Other platforms' fantasy
// formulas are not assumed to be the same.
const UNDERDOG_MOBA={kill:3,assist:2,death:-1,lastHit:0.02,source:"https://help.underdogfantasy.com/en/articles/10905524-pick-em-scoring-esports",verifiedAt:"2026-12-09"};
function mapScore(p){
 if(![p?.kills,p?.assists,p?.deaths,p?.lastHits].every(Number.isSafeInteger))return null;// missing components are never zero
 return Math.round((UNDERDOG_MOBA.kill*p.kills+UNDERDOG_MOBA.assist*p.assists+UNDERDOG_MOBA.death*p.deaths+UNDERDOG_MOBA.lastHit*p.lastHits)*100)/100;
}
// Sum over exactly the listed maps; null unless the player has a complete row for every listed map.
function seriesScore(mapsByNumber,listed){
 let s=0;for(const n of listed){const v=mapScore(mapsByNumber.get(n));if(v===null)return null;s+=v;}return Math.round(s*100)/100;
}
module.exports={UNDERDOG_MOBA,mapScore,seriesScore};
