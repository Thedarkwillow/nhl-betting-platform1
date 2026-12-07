"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {fields}=require("../scripts/inspect-bdl-workload-schema.cjs");
test("field discovery flattens nested objects two levels deep",()=>{
 const f=[...fields({player:{id:1,position:"WR"},offense_snaps:50,offense_snap_pct:0.8,game:{id:3,home_team:{id:9}},list:[1,2]})];
 a.deepEqual(f.sort(),["game.home_team.id","game.id","list","offense_snap_pct","offense_snaps","player.id","player.position"]);
});
