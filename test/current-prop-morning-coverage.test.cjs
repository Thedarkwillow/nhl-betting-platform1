"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {summarize,sanitize}=require("../src/current-prop-morning-coverage.cjs");
const {stage}=require("../scripts/stage-current-prop-morning-coverage.cjs");
const fixture=(slot="06",platform="PrizePicks",sport="NFL")=>{
 const date="2026-12-01",h=slot==="06"?14:17,at=date+"T"+h+":10:00Z",sha256="a".repeat(64);
 const report={kind:"public_morning_readiness_v1",timing:{date,slot,sameWindow:true,status:"started_in_slot"},
  capture:{platforms:[{platform,archiveReceipts:[{kind:"public_morning_archive_readback_v1",platform,league:sport,date,slot,
   firstReadAt:at,lastReadAt:at,archiveReadbackAt:at,offers:1,sha256,archiveReadbackVerified:true,rawRowsPublished:0}],
   scopeCoverage:[{league:sport,sha256,markets:[{market:"passing_yards",period:"full_game",status:"mapped_scope",
    offers:1,sides:2,internalId:"never-export-me"}]}]}]}};
 return report;
};
test("both Pacific slots and both providers stay separate; public view transports only counts and canonical labels",()=>{
 const runs=[{runId:"123",report:fixture()},{runId:"124",report:fixture("09","Underdog")}];
 const output=stage(runs);
 a.equal(output.slots.length,2);
 const p=output.slots[0].results.find(r=>r.sport==="NFL"&&r.platform==="PrizePicks");
 a.equal(p.offers,1);a.equal(p.categories[0].hasNativeNFLContext,true);a.equal(p.categories[0].sides,2);
 a.equal(output.slots[1].results.find(r=>r.sport==="NFL"&&r.platform==="Underdog").offers,1);
 a.doesNotMatch(JSON.stringify(output),/never-export-me|aaaaaaaaa/);
});
test("a duplicate claim or late readback cannot supplant a verified receipt",()=>{
 const first=fixture(),duplicate=fixture();
 duplicate.capture.platforms[0]={platform:"PrizePicks",status:"slot_already_claimed",archiveReceipts:[]};
 const r=stage([{runId:"3",report:duplicate},{runId:"2",report:first}]);
 a.equal(r.slots[0].runId,"2");
 first.capture.platforms[0].archiveReceipts[0].archiveReadbackAt="2026-12-01T15:10:00Z";
 const x=sanitize(first,"2").results.find(r=>r.platform==="PrizePicks"&&r.sport==="NFL");
 a.equal(x.status,"receipt_unverified");a.equal(x.offers,null);a.deepEqual(x.categories,[]);
});
test("scope counts reject wrong digest or wrong totals; unknown labels are not emitted",()=>{
 const first=fixture(),p=first.capture.platforms[0];
 p.scopeCoverage[0].markets[0].offers++;
 const x=sanitize(first,"2").results.find(r=>r.platform==="PrizePicks"&&r.sport==="NFL");
 a.equal(x.status,"verified_board_category_counts_unavailable");a.deepEqual(x.categories,[]);
 const rows=[{market:{stat:"secret label",period:"full_game"},selections:[{available:true},{available:false}]}];
 a.deepEqual(summarize({platform:"PrizePicks",league:"NFL",rows},()=>({status:"unmapped_market"})),
  [{market:null,period:null,status:"unmapped_market",offers:1,sides:1}]);
});
