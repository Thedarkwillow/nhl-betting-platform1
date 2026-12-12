"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {credentials,run}=require("../scripts/kaggle-cs2-dataset-probe.cjs");
test("credential shapes: single token as Bearer, plus Basic when a username exists",()=>{
 assert.deepEqual(credentials({KAGGLE_KEY:"t"}).candidates.map(c=>c.label),["bearer:KAGGLE_KEY"]);
 assert.deepEqual(credentials({KAGGLE_KEY:"t",KAGGLE_USERNAME:"u"}).candidates.map(c=>c.label),["bearer:KAGGLE_KEY","basic:KAGGLE_USERNAME+KAGGLE_KEY"]);
 assert.equal(credentials({}).candidates.length,0);
});
test("probe reports metadata only and never logs secret values",async()=>{
 const lines=[];const client=async(url,{headers})=>{assert.ok(headers.Authorization);
  if(url.includes("/datasets/view/"))return {ok:true,status:200,json:async()=>({title:"T",licenseName:"CC0",lastUpdated:"2026-01-01",totalBytes:5})};
  return {ok:true,status:200,json:async()=>({datasetFiles:[{name:"a.csv",totalBytes:3,columns:[{name:"kills"}]}]})};};
 const r=await run({KAGGLE_API_TOKEN:"secret-value"},client,l=>lines.push(l));
 assert.equal(r.status,"metadata_read");assert.equal(r.working,"bearer:KAGGLE_API_TOKEN");assert.deepEqual(r.datasets[0].files[0].columns,["kills"]);
 assert.ok(!lines.join("").includes("secret-value"));
});
test("no secret means no request",async()=>{let n=0;const r=await run({},async()=>{n++;},()=>{});assert.equal(r.status,"no_kaggle_secret");assert.equal(n,0);});
