"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),crypto=require("crypto");
const {manifest,tally}=require("../scripts/replay-nba-odds-archive.cjs");
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
function fake(files){return {async read(k,o){if(!files.has(k)){if(o?.missingOk)return null;throw Error("missing");}return files.get(k);}};}
test("tally counts only identity-unmatched exclusion categories and ignores malformed keys",()=>{
 const t=tally({events:[{eventMatched:true,sourceRows:10,researchRows:6,excluded:{independent_player_not_matched:3,insufficient_prior_appearances:1}},{eventMatched:false,sourceRows:5,researchRows:0,excluded:{independent_event_not_matched:5,"BAD KEY":9}}]});
 a.equal(t.events,2);a.equal(t.matchedEvents,1);a.equal(t.sourceRows,15);a.equal(t.identityUnmatchedRows,8);a.equal(t.excluded["BAD KEY"],undefined);
});
test("manifest verifies every event archive digest and drops tampered archives",async()=>{
 const good=Buffer.from('{"x":1}'),bad=Buffer.from('{"x":2}'),base="morning/2026-12-05/06/odds-dfs-scheduled";
 const files=new Map([[base+"/run-receipt.json",Buffer.from(JSON.stringify({sourceRun:1,events:[{sport:"NBA",eventId:"a".repeat(32),sha256:sha(good)},{sport:"NBA",eventId:"b".repeat(32),sha256:sha(good)},{sport:"NHL",eventId:"c".repeat(32),sha256:sha(good)}]}))],
  [base+"/NBA/"+"a".repeat(32)+".json",good],[base+"/NBA/"+"a".repeat(32)+"-receipt.json",Buffer.from(JSON.stringify({sha256:sha(good),eventId:"a".repeat(32),rows:3}))],
  [base+"/NBA/"+"b".repeat(32)+".json",bad],[base+"/NBA/"+"b".repeat(32)+"-receipt.json",Buffer.from(JSON.stringify({sha256:sha(good),eventId:"b".repeat(32),rows:3}))]]);
 const m=await manifest(fake(files),"2026-12-05","06","odds-dfs-scheduled");
 a.equal(m.events.length,1);a.equal(m.failures.length,1);
 a.equal((await manifest(fake(new Map()),"2026-12-05","06","odds-dfs-scheduled")).status,"run_receipt_missing");
});
test("rosterGap classifies unmatched players by counts only",()=>{
 const {rosterGap}=require("../scripts/replay-nba-odds-archive.cjs");
 const ev={startAt:"2026-12-06T01:00:00Z",roster:[{name:"Jaylen Brown"},{name:"Jayson Tatum"}]};
 const doc={event:{commence_time:"2026-12-06T01:00:00Z"},rows:[{player:"Jaylen Brown"},{player:"Jay Brown Jr."},{player:"Nobody Else"},{player:"Nobody Else"}]};
 const g=rosterGap([doc,{event:{commence_time:"2027-01-01T00:00:00Z"},rows:[]}],[ev]);
 a.equal(g.distinctUnmatchedPlayers,2);a.equal(g.unmatchedRows,3);a.equal(g.onlyLastNameInRoster+g.sameLastNameAndInitialInRoster,1);a.equal(g.noSimilarRosterEntry,1);a.equal(g.docsWithoutIdentityEvent,1);
 a.ok(!JSON.stringify(g).includes("Brown"));
});
