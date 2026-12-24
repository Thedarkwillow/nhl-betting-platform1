"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {reconcile,select}=require("../scripts/independent-nhl-regulation-toi.cjs");
const id="2026020331",at="2026-12-02T01:00:00Z",g={event:{eventId:id,startAt:"2026-11-29T20:00:00Z",teams:[{abbr:"DAL"},{abbr:"SEA"}]},rows:[{playerId:"100",team:"DAL",appeared:true,listedGamePosition:"C",toi:"02:15"},{playerId:"101",team:"SEA",appeared:true,listedGamePosition:"G",toi:"02:15"}]};
const shift=(id,period,startTime,endTime,duration,playerId=100,teamAbbrev="DAL")=>({id,gameId:Number(g.event.eventId),playerId,teamAbbrev,period,startTime,endTime,duration,typeCode:517});
const rows=[shift(1,1,"00:00","01:00","01:00"),shift(2,2,"00:00","00:30","00:30"),shift(3,3,"00:00","00:30","00:30"),shift(4,4,"00:00","00:15","00:15")];
const pages=rs=>[{total:rs.length,data:rs}];
test("regulation ice time excludes overtime and reconciles exact full-game seconds",()=>{
 const [x]=reconcile(g,pages(rows));a.equal(x.regulationSeconds,120);a.equal(x.totalSeconds,135);a.equal(x.value,200);a.deepEqual(x.periodSeconds,[60,30,30,15]);
 a.equal(reconcile(g,pages(rows.slice(0,3))).length,0);a.equal(reconcile(g,pages([...rows.slice(0,3),{...rows[3],teamAbbrev:"SEA"}])).length,0);
 a.equal(reconcile(g,pages([...rows.slice(0,3),{...rows[3],startTime:"00:01"}])).length,0);
 a.throws(()=>reconcile(g,[{total:5,data:rows}]),/pagination/);
 a.equal(reconcile(g,pages([...rows.slice(0,2),{...rows[2],period:1},rows[3]])).length,0);
 const regulation={...g,rows:[{...g.rows[0],toi:"02:00"}]};a.equal(reconcile(regulation,pages(rows.slice(0,3)))[0].value,200);
});
test("bounded queue skips accepted and recently attempted games",()=>{
 a.equal(select([g],[],at).length,1);
 a.equal(select([g],[{doc:{kind:"independent_nhl_regulation_toi_v1",eventId:id,observedAt:at}}],at).length,0);
 a.equal(select([g],[{doc:{kind:"independent_nhl_regulation_toi_attempt_v1",eventId:id,observedAt:at}}],at).length,0);
});

test("duplicate active native skater identity cannot poison a later archive read",()=>{
 a.throws(()=>reconcile({...g,rows:[...g.rows,{...g.rows[0]}]},pages(rows)),/native_duplicate_player/);
 a.throws(()=>reconcile({...g,rows:[...g.rows,{...g.rows[0],team:"SEA"}]},pages(rows)),/native_duplicate_player/);
});
test("ordinary bounded pagination distinguishes explicit unpublished, truncated and inconsistent source",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{sha}=require("../scripts/morning-board-identity-join.cjs"),{run}=require("../scripts/independent-nhl-regulation-toi.cjs");
 for(const [responses,expected] of [
  [[{total:0,data:[]}],"source_explicit_zero"],
  [[{total:4,data:[]}],"source_empty_page"],
  [[{total:5,data:rows.slice(0,2)},{total:4,data:rows.slice(2)}],"source_total_changed"],
  [[{total:1,data:rows}],"source_rows_over_total"],
  [[{total:-1,data:[]}],"source_total_invalid"],
  [[{total:4}],"source_data_invalid"],
  [[{total:100,data:[rows[0]]},{total:100,data:[rows[1]]},{total:100,data:[rows[2]]},{total:100,data:[rows[3]]},{total:100,data:[rows[0]]},{total:100,data:[rows[1]]},{total:100,data:[rows[2]]},{total:100,data:[rows[3]]}],"source_page_cap_incomplete"]
 ]){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),"nhl-shift-pages-"));
  try{
   const dir=path.join(root,"research/pickfinder-public-identity-v1/nhl-final-stat-facts");fs.mkdirSync(dir,{recursive:true});
   const b=Buffer.from(JSON.stringify({kind:"nhl_official_recent_final_stats_v1",observedAt:at,games:[{...g,event:{...g.event,namespace:"nhl:official",completed:true,status:"post"},observedAt:at,sourceDigest:"a".repeat(64)}]}));
   fs.writeFileSync(path.join(dir,sha(b)+".json"),b);
   let requests=0;const r=await run(root,{now:()=>at,client:async()=>new Response(JSON.stringify(responses[requests++]))});
   a.equal(r.games,0);a.deepEqual(r.failures,{shift_pagination:1});a.deepEqual(r.paginationDiagnostics,{[expected]:1});
   a.equal(requests,responses.length);
   const again=await run(root,{now:()=>at,client:async()=>{throw Error("unexpected retry");}});
   a.equal(again.requests,0);a.equal(again.selectedTargets,0);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
 }
});

test("complete multi-page source retains and re-reads unchanged exact regulation evidence",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{sha}=require("../scripts/morning-board-identity-join.cjs"),{run,load}=require("../scripts/independent-nhl-regulation-toi.cjs");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nhl-shift-success-"));
 try{
  const dir=path.join(root,"research/pickfinder-public-identity-v1/nhl-final-stat-facts");fs.mkdirSync(dir,{recursive:true});
  const b=Buffer.from(JSON.stringify({kind:"nhl_official_recent_final_stats_v1",observedAt:at,games:[{...g,event:{...g.event,namespace:"nhl:official",completed:true,status:"post"},observedAt:at,sourceDigest:"a".repeat(64)}]}));
  fs.writeFileSync(path.join(dir,sha(b)+".json"),b);
  const calls=[],r=await run(root,{now:()=>at,client:async url=>{calls.push(Number(new URL(url).searchParams.get("start")));return new Response(JSON.stringify({total:4,data:calls.length===1?rows.slice(0,2):rows.slice(2)}));}});
  a.deepEqual(calls,[0,2]);a.equal(r.games,1);a.equal(r.rows,1);a.deepEqual(r.paginationDiagnostics,{});a.equal(r.selectedTargets,1);a.equal(r.paidRequests,0);
  const [v]=load(root,at);a.equal(v.regulationSeconds,120);a.equal(v.value,200);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
