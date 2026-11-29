"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {stage,archiveEvidence}=require("../scripts/stage-esports-card-history.cjs");
const {terms}=require("../assets/current-prop-native-history.js");
const at="2026-11-29T18:00:00Z",eventAt="2026-11-25T18:00:00Z",availableAt="2026-11-26T18:00:00Z";
const fixture=sport=>{
 const segment={id:"m01",kind:"map",ordinalScope:"map1",...(sport==="COD"?{mode:"Hardpoint",edition:"BO7"}:{})};
 const row={sport,playerId:"player",opponent:"team-2",eventId:"event",season:"2026",market:"kills",period:"map",rulesId:"kills-v1",
  segment,eventAt,availableAt,source:"Independent final archive",evidenceSha256:"b".repeat(64),finalVerified:true,value:17,privateField:"must not leak"};
 const doc={kind:"current_prop_native_history_v1",sport,rows:[row]};
 const b=Buffer.from(JSON.stringify(doc)),packetSha256=createHash("sha256").update(b).digest("hex");
 return {doc,b,released:{sport,provider:{CS2:"ektarr",VALORANT:"vct-reference",DOTA2:"opendota",LOL:"chaincc",COD:"cod-wiki"}[sport],
  packetSha256,permission:"approved_public_card_history",permissionEvidenceSha256:"c".repeat(64),identityReviewSha256:"d".repeat(64),
  reviewedAt:at,sourceUrl:"https://example.com/results"}};
};
const manifest=entries=>({kind:"esports_card_history_release_manifest_v1",entries});
test("five reviewed history packets auto-load with exact map and mode and no unrelated fields",async()=>{
 const f=["CS2","VALORANT","DOTA2","LOL","COD"].map(fixture),by=new Map(f.map(x=>[x.doc.sport,x.b])),saved=new Map();
 const out=await stage({manifest:manifest(f.map(x=>x.released)),at,load:async k=>by.get(k.split("/")[2]),write:async(k,v)=>saved.set(k,JSON.parse(v))});
 a.equal(out.results.filter(x=>x.status==="published").length,5);a.equal(saved.size,5);
 for(const x of saved.values())a.equal(x.rows[0].privateField,undefined);
 const p=saved.get("current-prop-native-cod.json"), o={...p.rows[0],observedAt:at};
 a.equal(terms(p,"COD",[o]).length,1);
 a.equal(terms(p,"COD",[{...o,segment:{...o.segment,edition:"BO6"}}]).length,0);
 a.equal(terms(p,"COD",[{...o,segment:{...o.segment,mode:"Control"}}]).length,0);
});
test("restricted approvals never load bytes, changed bytes never publish, and missing evidence cannot pass",async()=>{
 const x=fixture("CS2");
 const out=await stage({manifest:manifest([{...x.released,permission:"authorized_restricted_research"}]),at,
  load:()=>a.fail("no restricted read"),write:()=>a.fail("no writes")});
 a.equal(out.results[0].status,"restricted_research_only");
 const changed=await stage({manifest:manifest([x.released]),at,load:async()=>Buffer.from("changed"),write:()=>a.fail("no writes")});
 a.equal(changed.results[0].status,"reviewed_packet_unavailable_or_invalid");
 await a.rejects(stage({manifest:manifest([{...x.released,identityReviewSha256:null}]),at}),/invalid_release_review/);
});
test("content-addressed existing receipts keep Dota games and Valorant maps separate from release",()=>{
 const evidence=archiveEvidence(require("node:path").resolve(__dirname,".."));
 a.ok(evidence.find(x=>x.title==="DOTA2").archivedFinalScopes>0);
 a.ok(evidence.find(x=>x.title==="VALORANT").verifiedResultRows>0);
});
