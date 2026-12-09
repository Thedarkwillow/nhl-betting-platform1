"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {originalScope}=require("../src/underdog-original-market-scope.cjs");
test("Dota 2 maps scope: explicit kills and verified Underdog fantasy points; headshots stay unmapped",()=>{
 a.deepEqual(originalScope("DOTA2","kills_on_maps_1_2","Kills on Maps 1+2"),{market:"kills",period:"1+2",maps:[1,2],offerScopeOnly:true});
 a.deepEqual(originalScope("DOTA2","fantasy_points_on_games_1_2","Fantasy Points in Games 1+2"),{market:"underdogFantasyPoints",period:"1+2",maps:[1,2],offerScopeOnly:true,formula:"underdog_moba_fantasy_v1"});
 a.equal(originalScope("DOTA2","fantasy_points_on_games_1_2","Fantasy Points in Games 1+3"),null);
 a.equal(originalScope("CS2","fantasy_points_on_games_1_2","Fantasy Points in Games 1+2"),null);
 a.equal(originalScope("DOTA2","headshots_on_maps_1_2","Headshots on Maps 1+2"),null);
 a.equal(originalScope("DOTA2","kills_on_maps_1_2","Kills on Maps 1+3"),null);
 a.deepEqual(originalScope("CS2","headshots_on_maps_1_2","Headshots on Maps 1+2")?.maps,[1,2]);
});

test("Underdog MOBA fantasy formula: official weights, exact maps, missing components never zero",()=>{
 const f=require("../src/esports-fantasy-scoring.cjs");
 a.equal(f.mapScore({kills:5,assists:10,deaths:3,lastHits:250}),5*3+10*2-3+5);
 a.equal(f.mapScore({kills:5,assists:10,deaths:3,lastHits:null}),null);
 const m=new Map([[1,{kills:1,assists:1,deaths:1,lastHits:100}],[2,{kills:2,assists:0,deaths:0,lastHits:0}]]);
 a.equal(f.seriesScore(m,[1,2]),6+6);a.equal(f.seriesScore(m,[1,3]),null);
 const {classify}=require("../src/operator-prop-research-scope.cjs");
 a.equal(classify({platform:"PrizePicks",sport:"DOTA2",market:"Fantasy Points",period:"maps 1 2",maps:[1,2]}).status,"unmapped_market");
});
