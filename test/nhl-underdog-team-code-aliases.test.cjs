"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {prepareIdentities}=require("../assets/current-prop-research.js");
const reg=require("../config/team-identity-registry.json").sports.NHL.aliases;
const at="2026-12-09T14:05:00Z",start="2026-12-10T00:00:00Z";
const ev=(teams,roster)=>({sport:"NHL",source:"Independent event roster test",eventId:"2026020400",startAt:start,observedAt:"2026-12-09T12:20:00Z",teams:teams.map(code=>({code})),roster});
const offer=(team,opponent)=>({sport:"NHL",player:"Test Winger",team,opponent,startAt:start,observedAt:at,position:"F",jersey:"9"});
test("every verified NHL registry alias resolves to its canonical event team; unknown codes do not",()=>{
 for(const [raw,code] of Object.entries(reg)){
  const e=ev([code,"BOS"],[{playerId:"8470000",name:"Test Winger",team:code,position:"F",jersey:"9",matchRoster:true}]);
  a.equal(prepareIdentities({identityEvents:[e],offers:[offer(raw,"BOS")]},at)[0].offer?.playerId,"8470000",raw);
 }
 const e=ev(["LAK","BOS"],[{playerId:"1",name:"Test Winger",team:"LAK",position:"F",jersey:"9",matchRoster:true}]);
 a.equal(prepareIdentities({identityEvents:[e],offers:[offer("XYZ","BOS")]},at)[0].offer?.playerId,undefined);
 a.equal(prepareIdentities({identityEvents:[e],offers:[offer("LA","NYR")]},at)[0].offer?.playerId,undefined);
});
