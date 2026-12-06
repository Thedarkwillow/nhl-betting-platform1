"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {prepareIdentities}=require("../assets/current-prop-research.js");
const at="2026-12-06T17:06:00Z",start="2026-12-06T22:10:00Z";
const ev=(teams,roster)=>({sport:"NBA",source:"Independent event roster test",eventId:"g1",startAt:start,observedAt:"2026-12-06T16:00:00Z",
 teams:teams.map(code=>({code})),roster});
const offer=(team,opponent)=>({sport:"NBA",player:"Test Guard",team,opponent,startAt:start,observedAt:at,position:"G",jersey:"3"});
const clippers=ev(["LAC","MIN"],[{playerId:"11",name:"Test Guard",team:"LAC",position:"G",jersey:"3",matchRoster:true}]);
const lakers=ev(["LAL","MIN"],[{playerId:"22",name:"Test Guard",team:"LAL",position:"G",jersey:"3",matchRoster:true}]);
test("Underdog NBA short codes resolve only to the same event, opponent and start",()=>{
 a.equal(prepareIdentities({identityEvents:[clippers],offers:[offer("LA","MIN")]},at)[0].offer?.playerId,"11");
 a.equal(prepareIdentities({identityEvents:[clippers,lakers],offers:[offer("LA","MIN")]},at)[0].offer?.playerId,"11");
 a.equal(prepareIdentities({identityEvents:[lakers],offers:[offer("LA","MIN")]},at)[0].offer?.playerId,undefined);
 a.equal(prepareIdentities({identityEvents:[clippers],offers:[offer("LA","DEN")]},at)[0].offer?.playerId,undefined);
});
test("WSH, PHO and BRK resolve; LAL stays distinct from LA",()=>{
 for(const [raw,code] of [["WSH","WAS"],["PHO","PHX"],["BRK","BKN"]]){
  const e=ev([code,"MIN"],[{playerId:"33",name:"Test Guard",team:code,position:"G",jersey:"3",matchRoster:true}]);
  a.equal(prepareIdentities({identityEvents:[e],offers:[offer(raw,"MIN")]},at)[0].offer?.playerId,"33");
 }
 a.equal(prepareIdentities({identityEvents:[lakers],offers:[offer("LAL","MIN")]},at)[0].offer?.playerId,"22");
});
