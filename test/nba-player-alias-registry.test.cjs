"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const reg=require("../scripts/nba-player-alias-registry.cjs");
const {evaluate}=require("../scripts/odds-dfs-model-input.cjs");
const {normalize}=require("../scripts/odds-dfs-board-recovery.cjs");
const at="2026-12-05T14:06:00Z",e={id:"a".repeat(32),sport_key:"basketball_nba",home_team:"A",away_team:"B",commence_time:"2026-12-06T02:00:00Z"};
const mk=name=>({...e,bookmakers:[{key:"prizepicks",markets:[{key:"player_points",last_update:at,outcomes:[{description:name,name:"Over",point:20.5,price:1.8,multiplier:1}]}]}]});
const event={sport:"NBA",eventId:"official-game",startAt:e.commence_time,observedAt:"2026-12-05T12:00:00Z",teams:[{code:"AAA",aliases:["A"]},{code:"BBB",aliases:["B"]}],roster:[{playerId:"1630194",team:"AAA",name:"Paul Reed"},{playerId:"1629057",team:"BBB",name:"Robert Williams III"},{playerId:"2",team:"BBB",name:"Robert Williams"}]};
const hist=pid=>Array.from({length:8},(_,i)=>({sport:"NBA",market:"points",playerId:pid,eventId:"old-"+i,startAt:new Date(Date.parse(at)-(i+3)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+2)*86400000).toISOString(),value:22,officialFinal:true}));
const run=(name,opts={},ev=event)=>{const d=mk(name),rows=normalize(d,e,["player_points"],at);return evaluate({event:e,observedAt:at,rows},"NBA",[ev],[...hist("1630194"),...hist("1629057")],opts);};
test("registry entries are well formed, evidence-backed and unique",()=>{
 const entries=reg.load();a.ok(entries.length>=2);
 for(const x of entries)a.ok(new Set(x.evidence.map(v=>v.source)).size>=2);
 a.throws(()=>reg.load({kind:"nba_player_alias_registry_v1",entries:[{...entries[0],evidence:[entries[0].evidence[0]]}]}),/invalid_alias_entry/);
 a.throws(()=>reg.load({kind:"nba_player_alias_registry_v1",entries:[entries[0],entries[0]]}),/duplicate_alias/);
});
test("alias is never applied at an earlier clock and never without the explicit later-identity pass",()=>{
 const r=run("Paul Reed Jr");a.equal(r.rows.length,0,"original clock predates verifiedAt");
 const later=run("Paul Reed Jr",{allowLaterIdentity:true});
 a.equal(later.rows.length,1);a.equal(later.rows[0].nativePlayerId,"1630194");a.equal(later.rows[0].identityBasis,"verified_alias_registry");a.equal(later.counts.aliasRecovered,1);
});
test("alias binds to the registered playerId only; an ambiguous or absent roster id is refused",()=>{
 const noId={...event,roster:event.roster.filter(p=>p.playerId!=="1630194")};
 a.equal(run("Paul Reed Jr",{allowLaterIdentity:true},noId).rows.length,0);
 const dup={...event,roster:[...event.roster,{playerId:"1630194",team:"AAA",name:"Paul Reed"}]};
 a.equal(run("Paul Reed Jr",{allowLaterIdentity:true},dup).rows.length,0);
});
test("exact roster name still wins over any alias and unregistered near-names stay unmatched",()=>{
 const exact=run("Robert Williams",{allowLaterIdentity:true});
 a.equal(exact.rows.length,0,"exact roster name has insufficient history so is not rescued by alias");
 a.equal(run("Jay Reed",{allowLaterIdentity:true}).rows.length,0);
 a.equal(reg.lookup("NBA","Paul Reed Jr","2027-01-01T00:00:00Z")?.playerId,"1630194");
 a.equal(reg.lookup("NBA","Jay Reed","2027-01-01T00:00:00Z",{laterPath:true}),null);
});
