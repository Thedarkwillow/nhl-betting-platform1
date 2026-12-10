"use strict";
// Identity rosters carry the source's listed jersey so the matcher's existing jersey-gated position tolerance can apply.
const {test}=require("node:test"),a=require("node:assert/strict");
const {espnRoster}=require("../scripts/pickfinder-public-identity.cjs");
const {uniqueRoster}=require("../scripts/odds-dfs-independent-identity.cjs");
const {prepareIdentities}=require("../assets/current-prop-research.js");
const team={id:"2",abbr:"BOS"};
test("ESPN roster rows keep a valid listed jersey and drop anything else",()=>{
 const rows=espnRoster({team:{id:"2"},athletes:[{id:"11",fullName:"Test One",jersey:"7",position:{abbreviation:"G"}},{id:"12",fullName:"Test Two",jersey:"00"},{id:"13",fullName:"Test Three",jersey:"100"},{id:"14",fullName:"Test Four"}]},team);
 a.deepEqual(rows.map(r=>r.jersey),["7","00",null,null]);
});
test("uniqueRoster keeps one jersey, clears disagreeing listings and leaves rows without one unchanged",()=>{
 const p={playerId:"1",name:"Test Player",team:"BOS",position:"G"};
 a.equal(uniqueRoster([{...p,jersey:"7"},{...p,jersey:null}])[0].jersey,"7");
 a.equal(uniqueRoster([{...p,jersey:"7"},{...p,jersey:"8"}])[0].jersey,null);
 a.equal("jerseyConflict" in uniqueRoster([{...p,jersey:"7"},{...p,jersey:"8"}])[0],false);
 a.deepEqual(uniqueRoster([p]),[{...p,position:"G"}]);
});
test("a roster jersey lets an adjacent position label match only when it is the same exact jersey",()=>{
 const at="2026-12-10T14:05:00Z",start="2026-12-11T00:00:00Z";
 const ev=jersey=>({sport:"NBA",source:"Independent event roster test",eventId:"e1",startAt:start,observedAt:"2026-12-10T13:25:00Z",teams:[{code:"BOS"},{code:"NYK"}],
  roster:uniqueRoster([{playerId:"1630001",name:"Test Player",team:"BOS",position:"G",jersey}]).map(r=>({...r,matchRoster:true}))});
 const off=jersey=>({sport:"NBA",player:"Test Player",team:"BOS",opponent:"NYK",startAt:start,observedAt:at,position:"SF",jersey});
 a.equal(prepareIdentities({identityEvents:[ev(null)],offers:[off("7")]},at)[0].status,"identity_roster_fields_conflict");
 a.equal(prepareIdentities({identityEvents:[ev("7")],offers:[off("7")]},at)[0].offer?.playerId,"1630001");
 a.equal(prepareIdentities({identityEvents:[ev("8")],offers:[off("7")]},at)[0].status,"identity_roster_fields_conflict");
});
