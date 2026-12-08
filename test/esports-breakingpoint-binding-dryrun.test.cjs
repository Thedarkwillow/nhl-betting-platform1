"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {bindOffers,teamNames,norm}=require("../scripts/esports-breakingpoint-binding-dryrun.cjs");
test("binds only with a unique event within 90 minutes and a unique roster tag; never guesses",()=>{
 const up=[{startAt:"2026-12-08T20:00:00Z",teams:teamNames({team1:{id:1,name:"Team Vitality"},team2:{id:2,name:"NAVI"}})},
  {startAt:"2026-12-08T23:00:00Z",teams:teamNames({team1:{id:3,name:"FaZe"},team2:{id:4,name:"G2 Esports"}})}];
 const rosters=new Map([[1,new Set(["ZywOo","apEX"])],[2,new Set(["iM","b1t"])],[3,new Set(["ropz"])]]);
 const o=(player,start,title)=>({player,startAt:start,matchup:{sides:title.split(" vs ")}});
 const c=bindOffers([o("ZywOo","2026-12-08T20:30:00Z","Vitality vs NAVI"),o("b1t","2026-12-08T19:00:00Z","NAVI vs Vitality"),
  o("ZywOo","2026-12-08T22:00:00Z","Vitality vs NAVI"),o("unknown","2026-12-08T20:00:00Z","Vitality vs NAVI"),
  o("NiKo","2026-12-08T23:00:00Z","FaZe vs G2"),o("x","2026-12-08T20:00:00Z","Solo")],up,rosters);
 a.equal(c.bound,2);a.equal(c.noEventWithin90Minutes,1);a.equal(c.noMatchupLabel,1);
 // "unknown" and NiKo (FaZe roster lacks him; G2 has no roster) are not bound.
 a.equal(c.playerNotOnRoster,2);a.equal(c.noRosterForTeam,0);
 a.equal(norm("Team Vitality"),norm("Vitality"));
});
test("duplicate tags across both teams are ambiguous, not bound",()=>{
 const up=[{startAt:"2026-12-08T20:00:00Z",teams:teamNames({team1:{id:1,name:"A"},team2:{id:2,name:"B"}})}];
 const c=bindOffers([{player:"dup",startAt:"2026-12-08T20:00:00Z",matchup:{sides:["A","B"]}}],up,new Map([[1,new Set(["dup"])],[2,new Set(["DUP"])]]));
 a.equal(c.ambiguousPlayer,1);a.equal(c.bound,0);
});
