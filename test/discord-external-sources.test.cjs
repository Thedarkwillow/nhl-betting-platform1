"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const X=require("../scripts/discord-external-sources.cjs");
test("external servers stay inactive without exact IDs and owner confirmation",()=>{
 a.equal(X.allowlist("").status,"not_configured");a.equal(X.allowlist("{").status,"invalid_allowlist");
 a.equal(X.allowlist(JSON.stringify([{guildId:"123456789012345678",channelIds:["223456789012345678"]}])).status,"owner_confirmation_missing");
 const l=X.allowlist(JSON.stringify([{guildId:"123456789012345678",channelIds:["223456789012345678"],ownerConfirmed:true,confirmedAt:"2026-12-10"}]));
 a.equal(l.status,"configured");a.ok(X.authorized(l,"123456789012345678","223456789012345678"));
 a.ok(!X.authorized(l,"123456789012345678","323456789012345678"));a.ok(!X.authorized(l,"999456789012345678","223456789012345678"));
});
