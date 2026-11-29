"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {allocate,platformCapture,runCapture}=require("../scripts/capture-public-morning-boards.cjs");
const {makeArchive}=require("../src/morning-r2-archive.cjs");
const now="2026-12-01T14:07:00Z",seen="2026-12-01T14:06:20Z";
const timing={date:"2026-12-01",slot:"06",sameWindow:true};
const meta={platform:"PrizePicks",status:"authenticated_independent_metadata",chargedCredits:0,
 quota:{remainingRequests:1000,usageUnit:"requests",resetAt:"2027-01-01T00:00:00Z"},
 traditionalSportRows:[{code:"NHL",observedAt:seen,sourceStatus:"fresh",freshnessVerified:true,offers:1}]};
const row={id:"provider-1",source_projection_id:"source-1",sport:"NHL",source:"prizepicks",status:"active",is_demo:false,
 player:{id:"player-1",name:"SYNTHETIC"},event:{id:"e-1",starts_at:"2026-12-01T22:00:00Z"},
 market:{stat:"Shots on Goal",period:"full_game"},line:1.5,observed_at:seen,selections:[{side:"more",available:true,tier:"standard"}]};
const page={meta:{mode:"live",source_status:"fresh",count:1,next_cursor:null,observed_at:seen},data:[row]};
const mem=()=>{const m=new Map();return {putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k),m};};
test("November lock and a proportional plan protect monthly balance",()=>{
 a.equal(allocate(meta,"2026-11-29T14:07:00Z").status,"awaiting_approved_post_reset_usage");
 const plan=allocate(meta,now);
 a.equal(plan.cap,14);a.equal(plan.priorities[0].status,"planned");
 a.equal(allocate({...meta,quota:{...meta.quota,remainingRequests:75}},now).status,"protected_reserve");
});
test("original rows are set once in the restricted archive and never returned to public logs",async()=>{
 let n=0;
 const archive=mem(), c={key:"sensitive",archive,timing,clock:()=>now,client:async u=>{
  n++;a.equal(u.host,"prizepicksapi.com");a.equal(u.searchParams.get("limit"),"1");
  return Response.json(page,{headers:{"x-usage-unit":"requests","x-requests-remaining":"999"}});
 }};
 const r=await platformCapture(meta,c);
 a.equal(r.status,"partial_league_coverage");a.equal(r.archiveReceipts[0].offers,1);
 a.equal(r.quotaUsed,1);a.equal(n,1);
 a.doesNotMatch(JSON.stringify(r),/SYNTHETIC|source-1|sensitive/);
 a.equal((await platformCapture(meta,c)).status,"slot_already_claimed");
 a.equal(n,1);a.equal(archive.m.size,2);
});
test("no board retrieval without scheduled first attempt, slot, and archive readback",async()=>{
 a.equal((await runCapture([meta],timing,{})).status,"r2_configuration_missing");
 const make=()=>mem();
 for(const [ctx,t] of [[{GITHUB_EVENT_NAME:"push"},timing],[{GITHUB_EVENT_NAME:"schedule",GITHUB_RUN_ATTEMPT:"2"},timing],
  [{GITHUB_EVENT_NAME:"schedule",GITHUB_RUN_ATTEMPT:"1"},{...timing,sameWindow:false}]]){
  a.equal((await runCapture([meta],t,ctx,{make})).projectionRequests,0);
 }
 a.equal((await runCapture([meta],timing,{GITHUB_EVENT_NAME:"schedule"},{make:()=>({putIfAbsent:async()=>false})})).status,"r2_read_write_unverified");
});
test("Underdog cost must reconcile and old source snapshot never becomes archived",async()=>{
 const ud={...meta,platform:"Underdog",quota:{remainingCredits:2000,usageUnit:"credits",resetAt:meta.quota.resetAt}};
 const r=await platformCapture(ud,{archive:mem(),key:"x",timing,clock:()=>now,client:async u=>{
  a.equal(u.host,"underdogapi.com");a.equal(u.searchParams.get("sport"),"NHL");
  return Response.json(page,{headers:{"x-usage-unit":"credits","x-credits-remaining":"1997","x-credits-charged":"3"}});
 }});
 a.equal(r.scopes[0].status,"quota_unverified_after_request");
 a.equal(r.archiveReceipts.length,0);
});
test("R2 endpoint is scoped, signed, and sent with atomic create-only headers",async()=>{
 let captured;
 const storage=makeArchive({account:"a".repeat(32),bucket:"restricted-board",access:"x".repeat(32),secret:"z".repeat(64)},
  {clock:()=>new Date(now),client:async (u,o)=>{captured={u,o};return new Response("",{status:412});}});
 a.equal(await storage.putIfAbsent("morning/2026-12-01/06/nhl.json",Buffer.from("payload")),false);
 a.match(captured.u,/\.r2\.cloudflarestorage\.com\/restricted-board\//);
 a.equal(captured.o.headers["if-none-match"],"*");
 a.match(captured.o.headers.authorization,/SignedHeaders=content-type;host;if-none-match;x-amz-content-sha256;x-amz-date/);
 await a.rejects(storage.putIfAbsent("morning/../escape",Buffer.from("x")),/invalid_key/);
});
