"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs");
const {build}=require("../scripts/build-current-prop-identity-context.cjs");
const {ROOT}=require("../scripts/build-current-prop-nfl-rush-context.cjs");

// Clocks with committed native facts (NHL, NBA and NFL events) plus a clock with none.
const clocks=["2026-11-27T17:00:00Z","2026-11-28T21:30:00Z","2026-11-29T04:00:00Z","2026-12-22T14:00:00Z"];

test("identity build with a shared file cache equals the uncached build at every clock",()=>{
 const cache=new Map();let events=0;
 for(const at of clocks){
  const plain=build(ROOT,at),cached=build(ROOT,at,{cache});
  assert.deepEqual(cached,plain,at);events+=plain.events.length;
 }
 assert.ok(events>0,"fixture clocks should produce identity events");
 assert.ok(cache.size>0);
});

test("a cached identity build does not re-read archive files",()=>{
 const cache=new Map();build(ROOT,clocks[0],{cache});
 const read=fs.readFileSync;let n=0;
 fs.readFileSync=(...x)=>{n++;return read(...x);};
 try{build(ROOT,clocks[1],{cache});}finally{fs.readFileSync=read;}
 assert.equal(n,0);
});

test("uncached identity build keeps no state",()=>{
 assert.deepEqual(build(ROOT,clocks[0]),build(ROOT,clocks[0]));
});
