"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {uniqueRoster}=require("../scripts/odds-dfs-independent-identity.cjs");
const {current,read,refresh}=require("../scripts/current-independent-identity.cjs");
const at="2026-12-02T19:00:00Z",later="2026-12-02T19:01:00Z",startAt="2026-12-04T01:15:00Z";
const p={playerId:"00-0000001",name:"Example Player",team:"LAR",position:"RB"};
const e={sport:"NFL",eventId:"2026_13_KC_LA",startAt,observedAt:at,teams:[{code:"LAR",homeAway:"home"},{code:"KC",homeAway:"away"}],identityProofs:["a".repeat(64),"b".repeat(64)],roster:[p]};
test("empty source position cannot overwrite known role; disagreeing nonempty roles stay unknown",()=>{
 for(const rows of [[p,{...p,position:null}],[{...p,position:null},p]])a.equal(uniqueRoster(rows)[0].position,"RB");
 a.equal(uniqueRoster([p,{...p,position:"WR"},{...p,position:null},p])[0].position,null);
 a.equal(uniqueRoster([p,{...p,playerId:"00-0000002"}]).length,0);
});
test("current identity expires, rejects future and conflicting scope",()=>{
 a.equal(current([e],at).length,1);a.equal(current([e],startAt).length,0);
 a.equal(current([{...e,observedAt:later}],at).length,0);
 a.equal(current([e,{...e,startAt:"2026-12-04T02:00:00Z"}],at).length,0);
 a.equal(current([{...e,identityProofs:["a".repeat(64),"a".repeat(64)]}],at).length,0);
 a.equal(current([{...e,observedAt:"2026-11-30T00:00:00Z"}],at).length,0);
});
test("current collection archives digest and exact readback clock, no repeat of same slot",async()=>{
 const m=new Map(),mem={read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>!m.has(k)&&!!m.set(k,v)};
 let calls=0,clock=at;
 const discover=async(d,o)=>{a.deepEqual(d,[]);a.equal(o.discover,true);calls++;clock=later;return {events:[e],sourceProofs:[],requests:2};};
 const q=await refresh(mem,{clock:()=>clock,discover,slot:"midday"});
 a.equal(q.events[0].observedAt,later);a.equal(q.status,"current_identity_readback_verified");
 a.equal((await read(mem,at)).events.length,0);a.equal((await read(mem,later)).events.length,1);
 a.equal((await refresh(mem,{clock:()=>clock,discover,slot:"midday"})).status,"existing_current_identity");a.equal(calls,1);
 const k=[...m.keys()].find(k=>k.endsWith(q.digests[0]+".json"));m.set(k,Buffer.from("{}"));await a.rejects(read(mem,later),/current_identity_digest/);
});
