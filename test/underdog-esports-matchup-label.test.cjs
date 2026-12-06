const test=require("node:test"),assert=require("node:assert/strict");
const {matchupLabel}=require("../scripts/underdog-native-morning.cjs");
test("esports A vs B titles yield a research-only label, never identity",()=>{
 const m=matchupLabel("CS2","Team Spirit vs. FaZe Clan");
 assert.deepEqual(m.sides,["Team Spirit","FaZe Clan"]);
 assert.equal(m.researchLabelOnly,true);assert.equal(m.independentlyVerified,false);
 assert.deepEqual(matchupLabel("VALORANT","Sentinels vs 100 Thieves").sides,["Sentinels","100 Thieves"]);
 assert.equal(matchupLabel("DOTA2","Liquid @ OG").format,"at");
});
test("non-esports, malformed, identical-side and missing titles are rejected",()=>{
 assert.equal(matchupLabel("NBA","LAL vs BOS"),null);
 assert.equal(matchupLabel("CS2","Spirit"),null);
 assert.equal(matchupLabel("CS2","Spirit vs spirit"),null);
 assert.equal(matchupLabel("CS2",null),null);
 assert.equal(matchupLabel("LOL","vs T1"),null);
});
