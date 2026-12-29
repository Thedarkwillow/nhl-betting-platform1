"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs");
const {compactJson}=require("../scripts/compact-json-file.cjs");
test("only whitespace is dropped and the document stays the same",()=>{
 const doc={rows:[{p:0.1,s:"a  b\n é",n:null},{p:1e-7}],empty:{},list:[]};
 for(const indent of [undefined,1,2]){const out=compactJson(JSON.stringify(doc,null,indent)+"\n");a.deepEqual(JSON.parse(out),doc);a.equal(out,JSON.stringify(doc)+"\n");}
});
test("a layout that parsing would change is refused",()=>{
 for(const text of ['{"a":1,"a":2}','{"a":1.0}','{"a":12345678901234567890}','{"a" : 1}'])a.throws(()=>compactJson(text),/json_layout_not_reproducible/);
 a.throws(()=>compactJson("{"),SyntaxError);
});
test("the NHL grading workflow checks the file size before it commits",()=>{
 const y=fs.readFileSync(__dirname+"/../.github/workflows/private-nhl-prospective-grading.yml","utf8");
 const check=y.indexOf("node ../scripts/compact-json-file.cjs"),add=y.indexOf('git add -f -- "${files[@]}"');
 a.ok(check>0&&check<add);a.match(y,/oversized=1; git checkout -q HEAD -- "\$grade"/);
});
