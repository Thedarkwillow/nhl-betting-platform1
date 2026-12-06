"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {audit,classify}=require("../scripts/audit-legacy-named-archives.cjs");
test("classification ignores directory names and uses declared origin only",()=>{
 assert.equal(classify({kind:"nba_official_web_final_history_v1",source:"nba.com official game box score"}).cls,"independent_declared_publisher");
 assert.equal(classify({kind:"nba_official_web_final_history_v1",source:"something else"}).cls,"unclassified");
 assert.equal(classify({schema:"pickfinder-public-board-part-v1",rows:[]}).cls,"pickfinder_service_derived");
 assert.equal(classify({kind:"x",pickfinderIdentityVerified:true}).cls,"unclassified");
 assert.equal(classify([1]).cls,"unclassified");
});
test("every classified record's digest matches its filename and the committed audit is reproducible",()=>{
 const r=audit();
 for(const d of Object.values(r.directories))for(const g of d.groups)assert.equal(g.digestMismatch,0,g.declaredKind);
 assert.deepEqual(r,JSON.parse(fs.readFileSync(__dirname+"/../research/provenance-audit-v1/legacy-named-archives.json","utf8")));
 assert.equal(r.totals.pickfinder_service_derived>0,true);
});
test("audit output carries counts only",()=>{
 const s=JSON.stringify(audit());assert.ok(!/playerId|"rows"\s*:\s*\[/.test(s));
});
