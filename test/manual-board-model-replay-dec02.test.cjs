"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{readScope,nbaExisting,pinned}=require("../scripts/manual-board-model-replay-dec02.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs");
const at="2026-12-02T17:11:32.298Z",base="morning/manual-recovery/2026-12-02/v2",enc=x=>Buffer.from(JSON.stringify(x)+"\n");
test("manual archive reader checks source contract, receipt digest and exact count",async()=>{
 const d={kind:"manual_native_underdog_observation_v1",source:"https://api.underdogfantasy.com/v1/over_under_lines",sport:"NBA",observedAt:at,httpDate:at,sourceDigest:"a".repeat(64),originalAppVerified:false,rows:[{offerId:"x"}]},body=enc(d),hash=sha(body);
 const r={platform:"Underdog",sport:"NBA",count:1,observedAt:at,readbackAt:at,sha256:hash,status:"manual_archive_readback_verified"},s={startedAt:at,scopes:[r]},m=new Map([[base+"/Underdog/NBA-receipt.json",enc(r)],[base+"/Underdog/NBA-"+hash+".json",body]]);
 const vault={read:async k=>m.get(k)??null};
 a.equal((await readScope(vault,["Underdog","NBA",1,hash],s)).d.rows.length,1);
 m.set(base+"/Underdog/NBA-"+hash+".json",enc({...d,rows:[]}));await a.rejects(readScope(vault,["Underdog","NBA",1,hash],s),/digest/);
 a.equal(pinned.reduce((n,x)=>n+x[2],0),10536);
});
test("NBA archive recovery never calls a provider and distinguishes missing receipt",async()=>{const calls=[];const r=await nbaExisting({read:async k=>{calls.push(k);return null;}});a.equal(calls.length,2);a.ok(r.every(x=>x.status==="no_verified_partner_receipt"));});
