"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const P=require("../assets/player-profiles.js");
const row=o=>({sport:"NHL",platform:"PrizePicks",player:"Trevor Zegras",market:"points",line:0.5,tier:"standard",observedAt:"2026-12-08T14:06:16Z",gameStartAt:"2026-12-09T00:00:00Z",
 historyProfile:{windows:[{limit:5,n:5,higher:1,lower:4,mean:0.2},{limit:10,n:10,higher:1,lower:9,mean:0.1}],headToHead:{n:0},seasons:[{season:"2026",n:32,higher:12,mean:0.5}],streak:{outcome:"lower",n:3},workload:{unit:"ice_minutes",n:10,mean:17.1}},
 contextResearch:{features:2,missing:17},...o});
const doc={generatedAt:"2026-12-08T14:08:21Z",rows:[row(),row({tier:"demon",line:1.5}),row({player:"<img src=x onerror=1>",sport:"NBA"})]};

test("indexes players by sport, filters by sport and name",()=>{
 const ix=P.index(doc);assert.deepEqual(ix.sports,["NBA","NHL"]);assert.equal(ix.players.length,2);
 assert.equal(P.filterPlayers(ix,{sport:"NHL"}).length,1);assert.equal(P.filterPlayers(ix,{query:"zeg"}).length,1);assert.equal(P.filterPlayers(ix,{query:"nobody"}).length,0);
});
test("profile shows last-N hit counts at the exact line, tiers, history labels, and escapes names",()=>{
 const ix=P.index(doc),z=ix.players.find(p=>p.player==="Trevor Zegras");
 const h=P.profile(z,"all",Date.parse("2026-12-08T15:00:00Z"));
 assert.match(h,/Last 5/);assert.match(h,/1\/5 over/);assert.match(h,/not probabilities/);assert.match(h,/ice minutes avg 17\.1/);assert.match(h,/Standard \(1\)/);assert.match(h,/Demon \(1\)/);
 assert.equal((P.profile(z,"demon").match(/class="pp-prop"/g)||[]).length,1);
 assert.doesNotMatch(P.listHtml(P.filterPlayers(ix,{})),/<img/);
});
test("model estimate is separate from history and labelled uncalibrated research",()=>{
 const pp=require("../assets/player-profiles.js");
 const html=pp.modelLine({side:"Lower",rawOutcomeMass:0.74,calibrated:false});
 const a=require("node:assert/strict");a.match(html,/Model estimate/);a.match(html,/Lower 74%/);a.match(html,/uncalibrated research, not a recommendation/);
 a.match(pp.modelLine({side:"Higher",rawOutcomeMass:null}),/not available/);
 a.match(pp.modelLine({side:"<b>",rawOutcomeMass:0.5}),/not available/);
});
test("both sides of one prop merge into a single card",()=>{
 const pp=require("../assets/player-profiles.js");const a=require("node:assert/strict");
 const base={sport:"NHL",player:"A B",market:"points",line:0.5,tier:"standard",gameStartAt:"2026-12-09T00:00:00Z",observedAt:"2026-12-08T14:06:16Z"};
 const ix=pp.index({rows:[{...base,side:"Lower",rawOutcomeMass:0.74},{...base,side:"Higher",rawOutcomeMass:0.26},{...base,tier:"demon",line:1.5,side:"Higher",rawOutcomeMass:0.1}]});
 a.equal(ix.players[0].rows.length,2);a.match(pp.modelLine(ix.players[0].rows.find(r=>r.tier==="standard")),/Higher 26% \/ Lower 74%/);
});
test("line movement shows previous and first lines, nothing without history",()=>{
 const pp=require("../assets/player-profiles.js");const a=require("node:assert/strict");const now=Date.parse("2026-12-08T17:00:00Z");
 const h=pp.moveLine({line:3.5,lineMovement:{firstLine:2.5,firstSeenAt:"2026-12-08T14:00:00Z",previousLine:3,previousSeenAt:"2026-12-08T16:00:00Z"}},now);
 a.match(h,/moved up 3 → 3.5/);a.match(h,/earlier line seen 1 h ago/);a.match(h,/first seen at 2.5/);
 a.equal(pp.moveLine({line:3.5},now),"");
});
test("team/opponent filters, pagination, abstention and context lines",()=>{
 const pp=require("../assets/player-profiles.js");const a=require("node:assert/strict");
 const rows=[];for(let i=0;i<65;i++)rows.push({sport:"NHL",player:"P"+String(i).padStart(2,"0"),team:i%2?"BOS":"TOR",opponent:i%2?"TOR":"MTL",market:"sog",line:1.5,tier:"standard",side:"Higher",rawOutcomeMass:0.4,gameStartAt:"2026-12-09T00:00:00Z",observedAt:"2026-12-08T17:00:00Z"});
 const ix=pp.index({generatedAt:"2026-12-08T17:05:00Z",rows});
 a.deepEqual(ix.teams,["BOS","MTL","TOR"]);
 a.equal(pp.filterPlayers(ix,{team:"BOS"}).length,32);a.equal(pp.filterPlayers(ix,{opponent:"MTL"}).length,33);
 const all=pp.filterPlayers(ix,{});a.equal((pp.listHtml(all,0).match(/pp-player/g)||[]).length,30);a.equal((pp.listHtml(all,2).match(/pp-player/g)||[]).length,5);
 a.match(pp.pagerHtml(65,0),/Page 1 of 3/);a.match(pp.pagerHtml(65,0),/disabled>Previous/);a.match(pp.pagerHtml(10,0),/10 players/);
 a.match(pp.abstain({tier:"demon",sides:{Higher:0.22}}),/abstains: it favours Lower, but only Higher/);
 a.equal(pp.abstain({tier:"standard",sides:{Higher:0.3,Lower:0.7}}),"");a.equal(pp.abstain({tier:"goblin",sides:{Higher:0.8}}),"");
 a.match(pp.contextLine({contextResearch:{features:2,missing:17,availability:"unknown"}}),/2 of 19 features available, 17 missing · participation unknown/);
 const html=pp.profile(ix.players[1],"all",Date.parse("2026-12-08T18:00:00Z"));a.match(html,/BOS vs TOR/);a.match(html,/not qualified/);
});
