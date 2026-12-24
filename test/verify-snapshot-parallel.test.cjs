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
test("ablation parity compares every value bit for bit and scores without the refits first",()=>{
 const {ablationParity}=require("../scripts/challenger-pregame-snapshot.cjs"),keys={v3:"k3",v4:"k4"},order=[];
 const mk=()=>[0.1,0.2,NaN].map(p=>({p,c:{}}));
 const run=(rows,off=0)=>ablationParity("v3,v4",rows,skip=>{order.push(skip);for(const r of rows)if(Number.isFinite(r.p)){r.c.k3=r.p;r.c.k4=r.p+(skip?0:off);}},keys);
 const same=run(mk());a.equal(same.verdict,"identical");a.deepEqual(same.byModel.v4,{identical:2,different:0,unscored:1});a.deepEqual(order,[true,false]);
 const diff=run(mk(),1e-15);a.equal(diff.verdict,"differs");a.equal(diff.byModel.v4.different,2);a.equal(diff.byModel.v3.different,0);
 // Nothing scored is not proof.
 a.equal(ablationParity("v3",mk(),()=>{},keys).verdict,"differs");
 a.throws(()=>ablationParity("v9",[],()=>{},keys),/ablation_parity_models_invalid/);
});
test("snapshots and early-line scoring skip the refits only for models proven on real rows",()=>{
 const {SKIP_ABLATION}=require("../scripts/challenger-pregame-snapshot.cjs"),fs=require("node:fs");
 a.deepEqual([...SKIP_ABLATION],["v1","v2","v3","v4"]);
 for(const [f,n] of [["challenger-pregame-snapshot","name"],["early-line-score","m"]])
  a.ok(fs.readFileSync(require.resolve("../scripts/"+f+".cjs"),"utf8").includes("skipAblation:SKIP_ABLATION.has("+n+")"));
});
