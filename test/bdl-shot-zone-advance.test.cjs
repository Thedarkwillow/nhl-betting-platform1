"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),path=require("node:path");
// Replace the archive planner with two complete shot scopes whose games have no box rows (data-intrinsic
// rejection), so each scope is marked done; the point is that a later run skips marked scopes and advances.
const hist=require.resolve("../scripts/bdl-history-archive.cjs");
const parts=[{kind:"shots",season:2026,ids:[1],id:"shots-A"},{kind:"shots",season:2026,ids:[2],id:"shots-B"}];
require.cache[hist]={id:hist,filename:hist,loaded:true,exports:{
 plan:async()=>parts,
 partition:(kind,season,ids)=>({kind,season,ids,id:kind+"-"+season+"-"+(ids??[]).join(",")}),
 pageKey:(p,i)=>"page/"+p.id+"/"+i,
 scan:async(archive,p,{visit}={})=>{
  const g=id=>({id,season:2026,status_state:"final",postseason:false,postponed:false,home_team:{id:10},visitor_team:{id:20},home_team_score:100,visitor_team_score:90});
  visit?.({data:p.kind==="games"?(withSchedule?[g(1),g(2)]:[]):[]},{observedAt:"2026-12-07T00:00:00Z"},Buffer.from(p.id));return {complete:true};}}};
let withSchedule=true;
const {archiveResearch}=require("../scripts/bdl-shot-zone-research.cjs");
function store(){const m=new Map();return {m,read:async(k)=>k.startsWith("page/")?Buffer.from("x"):(m.get(k)??null),putIfAbsent:async(k,b)=>{if(!m.has(k))m.set(k,b);}};}

test("scopes already reconciled are skipped without using the cap, so runs advance",async()=>{
 const s=store();
 const r1=await archiveResearch(s,{cap:1});
 a.equal(r1.scopesChecked,1);a.equal(r1.scopesAlreadyPacketed,0);
 const r2=await archiveResearch(s,{cap:1});
 a.equal(r2.scopesAlreadyPacketed,1);a.equal(r2.scopesChecked,1);
 const r3=await archiveResearch(s,{cap:1});
 a.equal(r3.scopesAlreadyPacketed,2);a.equal(r3.scopesChecked,0);a.equal(r3.status,"all_available_scopes_packeted");
 a.equal([...s.m.keys()].filter(k=>k.includes("/scope/")).length,2);
 a.equal(r3.providerRequests,0);
});

test("a scope whose schedule is not archived yet is not marked done",async()=>{
 withSchedule=false;const s=store();
 await archiveResearch(s,{cap:2});
 a.equal([...s.m.keys()].filter(k=>k.includes("/scope/")).length,0);
 withSchedule=true;
});
