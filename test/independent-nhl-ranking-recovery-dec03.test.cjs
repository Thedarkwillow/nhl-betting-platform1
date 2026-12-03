"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {readPinned,rankTier,base}=require("../scripts/independent-nhl-ranking-recovery-dec03.cjs");
const {sha}=require("../scripts/morning-board-identity-join.cjs"),{COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const enc=x=>Buffer.from(JSON.stringify(x)+"\n");
test("pinned manual NHL receipt checks clock, source, original count and readback digest",async()=>{
 const at="2026-12-03T17:28:24.220Z",d={kind:"manual_direct_partner_observation_v1",source:"partner-api.prizepicks.com",sport:"NHL",originalAppVerified:false,observedAt:at,columns:COLUMNS,rows:[COLUMNS.map(()=>null)]};
 const body=enc(d),hash=sha(body),r={platform:"PrizePicks",sport:"NHL",count:1,observedAt:at,readbackAt:at,sha256:hash,status:"manual_archive_readback_verified"};
 const expected={runId:"123",count:1,sha256:hash,observedAt:at};
 const m=new Map([[base+"/summary.json",enc({kind:"manual_board_recovery_receipt_v1",status:"manual_recovery_evaluated",trigger:"push",originalSlot:null,scheduledCaptureVerified:false,paidRequests:0,rawRowsPublished:0,startedAt:at,scopes:[r]})],[base+"/claim.json",enc({at,runId:"123"})],[base+"/PrizePicks/NHL-receipt.json",enc(r)],[base+"/PrizePicks/NHL-"+hash+".json",body]]);
 const vault={read:async k=>m.get(k)};
 a.equal((await readPinned(vault,expected)).d.rows.length,1);
 m.set(base+"/PrizePicks/NHL-"+hash+".json",enc({...d,rows:[]}));await a.rejects(readPinned(vault,expected),/digest/);
});
test("only internal outcome mass and exact offered sides rank within each separate tier",()=>{
 const row={offerId:"a",tier:"standard",sides:["Higher","Lower"],estimatedOutcomeMass:{higher:.6,lower:.3,tie:.1},offeredSideMass:{Higher:.6,Lower:.3}};
 const g={...row,offerId:"b",tier:"goblin",sides:["Higher"],offeredSideMass:{Higher:.6}};
 const x=rankTier([row,g],"standard");a.equal(x.length,2);a.equal(x[0].side,"Higher");a.equal(x[0].calibrated,false);a.equal(x[1].researchRankWithinTier,2);
 a.equal(rankTier([row,g],"goblin").length,1);a.equal(rankTier([row,g],"demon").length,0);
 a.throws(()=>rankTier([{...row,offeredSideMass:{Higher:.99,Lower:.3}}],"standard"),/model_side/);
});
