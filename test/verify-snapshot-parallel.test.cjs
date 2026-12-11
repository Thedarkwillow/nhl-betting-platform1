"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {compare}=require("../scripts/verify-snapshot-parallel.cjs");
const key=(o)=>JSON.stringify(["PrizePicks",o,"2026-12-10T14:00:00Z","points",1.5,"9"]);
test("identical when every archived probability equals the rounded sequential value",()=>{
 const snap={rows:[{platform:"PrizePicks",offerId:"a",asOf:"2026-12-10T14:00:00Z",pHigher:{v1:0.61234,v2:0.5,v3:0.4,v4:0.45}}]};
 const w={keys:[key("a")],values:{v1:[0.612341],v2:[0.5],v3:[0.4],v4:[0.450001]}};
 const r=compare(snap,w);a.equal(r.verdict,"identical");a.equal(r.byModel.v4.identical,1);
});
test("differences, missing values and unmatched offers are counted",()=>{
 const snap={rows:[{platform:"PrizePicks",offerId:"a",asOf:"2026-12-10T14:00:00Z",pHigher:{v1:0.6,v3:0.4}},{platform:"PrizePicks",offerId:"z",asOf:"2026-12-10T14:00:00Z",pHigher:{v1:0.5}}]};
 const w={keys:[key("a")],values:{v1:[0.61],v2:[0.5],v3:[null],v4:[null]}};
 const r=compare(snap,w);a.equal(r.verdict,"differs");a.equal(r.unmatchedRows,1);a.equal(r.byModel.v1.different,1);a.equal(r.byModel.v2.sequentialOnly,1);a.equal(r.byModel.v3.archivedOnly,1);
});
test("entry point resolves the restricted archive factory",()=>{
 a.equal(typeof require("../scripts/morning-board-identity-join.cjs").archiveFrom,"function");
 a.match(require("node:fs").readFileSync(require.resolve("../scripts/verify-snapshot-parallel.cjs"),"utf8"),/archiveFrom\}=require\("\.\/morning-board-identity-join\.cjs"\)/);
});
