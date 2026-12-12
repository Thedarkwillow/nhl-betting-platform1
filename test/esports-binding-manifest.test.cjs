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
test("Dota same-name opponents bind only when exactly one was active in the 90 days before the offer",()=>{
 const pros=[{account_id:11,name:"Yatoro",team_id:100,team_name:"Team Spirit"}],start=Date.parse("2026-12-09T18:00:00Z")/1000,day=86400;
 const mk=last=>[{team_id:100,name:"Team Spirit"},{team_id:201,name:"Tundra Esports",last_match_time:start-5*day},{team_id:202,name:"Tundra Esports",last_match_time:last}];
 let r=bindDota([o("Yatoro",["Team Spirit","Tundra Esports"])],pros,mk(start-400*day));
 a.equal(r.counts.bound,1);a.equal(r.counts.opponentByRecentActivity,1);a.equal(r.records[0].opponent.id,201);a.equal(r.records[0].opponent.rule,"only_candidate_active_90d");
 r=bindDota([o("Yatoro",["Team Spirit","Tundra Esports"])],pros,mk(start-10*day));a.equal(r.counts.bound,0);a.equal(r.counts.ambiguousOpponent,1);
 // activity after the offer start is not evidence
 r=bindDota([o("Yatoro",["Team Spirit","Tundra Esports"])],pros,[{team_id:100,name:"Team Spirit"},{team_id:201,name:"Tundra Esports",last_match_time:start+day},{team_id:202,name:"Tundra Esports"}]);
 a.equal(r.counts.bound,0);a.equal(r.counts.ambiguousOpponent,1);
});
test("Underdog line variants are labelled by tier and keep their multipliers",()=>{
 const {underdogTier}=require("../scripts/esports-binding-manifest.cjs");
 const sel=(h,l)=>[{id:"a",side:"higher",payoutMultiplier:h},{id:"b",side:"lower",payoutMultiplier:l}];
 a.equal(underdogTier({lineType:"balanced",sides:sel(1,1)}).tier,"Standard");
 const alt=underdogTier({lineType:"balanced",sides:sel(1.08,0.88)});a.equal(alt.tier,"Underdog alternate");a.deepEqual(alt.variant.multipliers,{higher:1.08,lower:0.88});
 a.equal(underdogTier({lineType:"discounted",sides:sel(1,1)}).tier,"Underdog alternate");
 a.equal(underdogTier({lineType:"balanced",sides:[{id:"a",side:"higher",payoutMultiplier:1.5}]}).tier,"Underdog one-sided");
 a.equal(underdogTier({sides:[{id:"a",side:"higher"}]}).tier,"Underdog unpriced");
});
test("Dota same-name opponents resolve from the opponent side's own players in the same event",()=>{
 const pros=[{account_id:11,name:"Yatoro",team_id:100,team_name:"Team Spirit"},{account_id:21,name:"Opp1",team_id:202,team_name:"Tundra Esports"},{account_id:22,name:"Opp2",team_id:202,team_name:"Tundra Esports"}];
 const teams=[{team_id:100,name:"Team Spirit"},{team_id:201,name:"Tundra Esports"},{team_id:202,name:"Tundra Esports"}],ev={providerEventId:"e1"};
 const sides=["Team Spirit","Tundra Esports"];
 let r=bindDota([o("Yatoro",sides,ev),o("Opp1",sides,ev),o("Opp2",sides,ev)],pros,teams);
 const y=r.records.find(x=>x.player.accountId===11);a.equal(y.opponent.id,202);a.equal(y.opponent.rule,"opponent_players_same_event");
 // A different event gives no evidence; disagreeing opponent players leave it ambiguous.
 r=bindDota([o("Yatoro",sides,ev),o("Opp1",sides,{providerEventId:"e2"})],pros,teams);a.equal(r.records.filter(x=>x.player.accountId===11).length,0);
 const split=[...pros,{account_id:23,name:"Opp3",team_id:201,team_name:"Tundra Esports"}];
 r=bindDota([o("Yatoro",sides,ev),o("Opp1",sides,ev),o("Opp3",sides,ev)],split,teams);a.equal(r.records.filter(x=>x.player.accountId===11).length,0);
});
