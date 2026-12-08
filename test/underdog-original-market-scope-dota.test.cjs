"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {originalScope}=require("../src/underdog-original-market-scope.cjs");
test("Dota 2 maps scope: explicit kills only; fantasy points and headshots stay unmapped",()=>{
 a.deepEqual(originalScope("DOTA2","kills_on_maps_1_2","Kills on Maps 1+2"),{market:"kills",period:"1+2",maps:[1,2],offerScopeOnly:true});
 a.equal(originalScope("DOTA2","fantasy_points_on_games_1_2","Fantasy Points in Games 1+2"),null);
 a.equal(originalScope("DOTA2","headshots_on_maps_1_2","Headshots on Maps 1+2"),null);
 a.equal(originalScope("DOTA2","kills_on_maps_1_2","Kills on Maps 1+3"),null);
 a.deepEqual(originalScope("CS2","headshots_on_maps_1_2","Headshots on Maps 1+2")?.maps,[1,2]);
});
