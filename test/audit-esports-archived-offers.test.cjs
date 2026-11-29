"use strict";
const test=require("node:test"),a=require("node:assert/strict");
const {scope,inspect}=require("../scripts/audit-esports-archived-offers.cjs");
const {sha}=require("../scripts/morning-board-identity-join.cjs");
test("explicit scope stays separate from generic or span kills",()=>{
 a.equal(scope("MAP 4 Kills"),"explicit_single_game_kills_label");
 a.equal(scope("Kills (Game 2)"),"explicit_single_game_kills_label");
 a.equal(scope("Maps 1-2 Kills"),"kills_other_or_unproven_scope");
 a.equal(scope("Headshot Kills"),"other_market");
});
test("checks bytes, board provenance and exact counts without revealing sources",()=>{
 const d={kind:"restricted_underdog_native_research_v1",platform:"Underdog",source:"https://api.underdogfantasy.com/v1/over_under_lines",
  sport:"CS2",date:"2026-11-29",slot:"09",trigger:"push",at:"2026-11-29T17:00:00Z",sourceDigest:"pinned",
  rows:[{offerId:"original-id",providerPlayerId:"player",providerEventId:"event",identity:null,
   native:{displayMarket:"MAP 1 Kills",threshold:4.5,startAt:"2026-11-29T18:00:00Z"}}],identityResearch:[]};
 const b=Buffer.from(JSON.stringify(d));
 const p={...d,boards:{CS2:[1,sha(b)]}};
 const r=inspect(b,"CS2",p);
 a.equal(r.scopeLabels.explicit_single_game_kills_label,1);
 a.equal(r.originalSourceIdentityMissing,1);
 a.equal(r.offerResultMatches,0);
 a.equal(JSON.stringify(r).includes("original-id"),false);
 a.throws(()=>inspect(Buffer.concat([b,Buffer.from(" ")]),"CS2",p),/board_digest_mismatch/);
 a.throws(()=>inspect(b,"CS2",{...p,at:"later"}),/board_contract_mismatch/);
});
