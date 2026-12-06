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
test("NBA archive diagnosis reports the as-of join per team pair without player rows",async()=>{
 const {archived}=require("../scripts/diagnose-nba-identity.cjs");
 const at="2026-12-06T17:06:00Z",rows=[{providerEventId:"1",identity:{team:"LA",opponent:"MIN"},native:{eventLabel:"LA @ MIN"}}];
 const store={"morning/2026-12-06/09/underdog-native/scheduled/NBA-receipt.json":{archiveDigest:"d"},"morning/2026-12-06/09/underdog-native/scheduled/NBA-d.json":{at,rows}};
 const archive={read:async k=>store[k]?Buffer.from(JSON.stringify(store[k])):null};
 const out=await archived(archive,"2026-12-06","09",["NBA"]);
 const j=out.sports.NBA.join;
 require("node:assert/strict").ok(j&&(j.byPair||j.status==="as_of_join_unavailable"));
 require("node:assert/strict").equal(JSON.stringify(out).includes("providerEventId"),false);
});
