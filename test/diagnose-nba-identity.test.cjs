"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {shape,archived}=require("../scripts/diagnose-nba-identity.cjs");
test("label shapes classify two-code, one-code, names and malformed labels",()=>{
 assert.equal(shape("LAL @ DEN"),"both_codes");assert.equal(shape("NAVI @ Falcons"),"one_code");assert.equal(shape("Team Liquid @ Falcon Esports"),"names");assert.equal(shape("x"),"no_at_separator");assert.equal(shape(null),"no_label");
});
test("archive diagnosis reports counts and never row content",async()=>{
 const rows=[{providerEventId:"1",native:{eventLabel:"LAL @ DEN",player:"Secret Name"},identity:{team:"LAL",opponent:"DEN"}},{providerEventId:"1",native:{eventLabel:"LAL @ DEN"},identity:null}];
 const m=new Map([["morning/d/06/underdog-native/scheduled/NBA-receipt.json",JSON.stringify({archiveDigest:"abc"})],["morning/d/06/underdog-native/scheduled/NBA-abc.json",JSON.stringify({rows,identityResearch:[{status:"identity_event_not_matched"},{status:"incomplete_source_identity"}]})]]);
 const r=await archived({read:async k=>m.get(k)??null},"d","06",["NBA","CS2"]);
 assert.deepEqual([r.sports.NBA.rows,r.sports.NBA.withIdentity,r.sports.NBA.distinctEvents],[2,1,1]);assert.equal(r.sports.CS2.status,"no_receipt");
 assert.ok(!JSON.stringify(r).includes("Secret Name"));
});
