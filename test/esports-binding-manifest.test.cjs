"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {bindCs2,bindDota}=require("../scripts/esports-binding-manifest.cjs");
const o=(player,sides,extra={})=>({offerId:"o",market:"kills",maps:[1,2],startAt:"2026-12-09T18:00:00Z",playerLabel:player,matchup:{sides},...extra});
test("CS2 binds only unique event and roster tag; never claims grading",()=>{
 const up=[{id:9,startAt:"2026-12-09T18:30:00Z",teams:[{id:1,names:["navi"]},{id:2,names:["vitality"]}]}];
 const rosters=new Map([[1,new Set(["s1mple"])],[2,new Set(["ZywOo"])]]);
 const r=bindCs2([o("ZywOo",["Navi","Vitality"]),o("unknown",["Navi","Vitality"]),o("ZywOo",["Navi","G2"]),o("ZywOo",["Navi","Vitality"],{maps:null})],up,rosters);
 a.equal(r.counts.bound,1);a.equal(r.counts.playerNotOnRoster,1);a.equal(r.counts.noEvent,1);a.equal(r.counts.noScope,1);
 a.equal(r.records[0].team.id,2);a.equal(r.records[0].opponent.id,1);a.equal(r.records[0].independentResults.status,"unavailable");a.deepEqual(r.records[0].settlementScope.maps,[1,2]);
});
test("Dota binds pro name plus team in matchup and a unique opponent; ambiguity stays unbound",()=>{
 const pros=[{account_id:11,name:"Yatoro",team_id:100,team_name:"Team Spirit",team_tag:"TSpirit"},{account_id:12,name:"Dup",team_id:100,team_name:"Team Spirit"},{account_id:13,name:"Dup",team_id:100,team_name:"Team Spirit"}];
 const teams=[{team_id:100,name:"Team Spirit",tag:"TSpirit"},{team_id:200,name:"Tundra Esports",tag:"Tundra"}];
 const r=bindDota([o("Yatoro",["Team Spirit","Tundra Esports"]),o("Dup",["Team Spirit","Tundra Esports"]),o("Yatoro",["Team Spirit","Nobody"])],pros,teams);
 a.equal(r.counts.bound,1);a.equal(r.counts.ambiguousPro,1);a.equal(r.counts.opponentTeamUnknown,1);
 a.equal(r.records[0].player.accountId,11);a.equal(r.records[0].opponent.id,200);
});

test("scope recomputed from native labels when the captured row has none",()=>{
 const {offerOf}=require("../scripts/esports-binding-manifest.cjs");
 const x=offerOf({native:{sourceMarket:"fantasy_points_on_games_1_2",displayMarket:"Fantasy Points in Games 1+2",player:"P",startAt:"2026-12-09T00:00:00Z"}},"t","DOTA2");
 a.equal(x.market,"underdogFantasyPoints");a.deepEqual(x.maps,[1,2]);
 a.equal(offerOf({native:{sourceMarket:"x",displayMarket:"y"}},"t","DOTA2").market,null);
});
