"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {prepareIdentities}=require("../assets/current-prop-research.js");
const at="2026-12-09T17:05:00Z",start="2026-12-10T00:00:00Z";
const ev=(sport,teams,p)=>({sport,source:"Independent event roster test",eventId:"e1",startAt:start,observedAt:"2026-12-09T16:25:00Z",teams:teams.map(code=>({code})),roster:[{...p,matchRoster:true}]});
const off=(sport,team,opp,position,jersey)=>({sport,player:"Test Player",team,opponent:opp,startAt:start,observedAt:at,position,jersey});
test("NHL forward labels and NBA adjacent labels match only with the same exact jersey",()=>{
 const nhl=ev("NHL",["BOS","TOR"],{playerId:"8470001",name:"Test Player",team:"BOS",position:"C",jersey:"12"});
 a.equal(prepareIdentities({identityEvents:[nhl],offers:[off("NHL","BOS","TOR","RW","12")]},at)[0].offer?.playerId,"8470001");
 a.equal(prepareIdentities({identityEvents:[nhl],offers:[off("NHL","BOS","TOR","RW",null)]},at)[0].status,"identity_roster_fields_conflict");
 a.equal(prepareIdentities({identityEvents:[nhl],offers:[off("NHL","BOS","TOR","D","12")]},at)[0].status,"identity_roster_fields_conflict");
 const nba=ev("NBA",["BOS","NYK"],{playerId:"1630001",name:"Test Player",team:"BOS",position:"G",jersey:"7"});
 a.equal(prepareIdentities({identityEvents:[nba],offers:[off("NBA","BOS","NYK","SF","7")]},at)[0].offer?.playerId,"1630001");
 a.equal(prepareIdentities({identityEvents:[nba],offers:[off("NBA","BOS","NYK","C","7")]},at)[0].status,"identity_roster_fields_conflict");
 a.equal(prepareIdentities({identityEvents:[nba],offers:[off("NBA","BOS","NYK","SF","8")]},at)[0].status,"identity_roster_fields_conflict");
});
