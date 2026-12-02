"use strict";
const t=require("node:test"),a=require("node:assert/strict"),{targets,bind,run}=require("../scripts/collect-independent-nfl-status.cjs");
const at="2026-11-29T22:00:00Z",startAt="2026-11-30T01:20:00Z",eventId="2026_12_LV_CLE";
const e={sport:"NFL",eventId,startAt,observedAt:at,teams:[{code:"CLE"},{code:"LV"}],roster:[{team:"CLE",playerId:"00-0000001",name:"Test Name"}]};
const status={week:12,season:2026,modifiedAt:at,team:"CLE",gsisId:"00-0000001",status:"questionable"};
t("event and player checks fail closed without implying a confirmed starter",()=>{
 const [g]=targets([e],at);a.equal(bind(g,[status],at)[0].eventId,eventId);
 for(const q of [{...status,status:"active"},{...status,gsisId:"other"},{...status,week:11},{...status,modifiedAt:startAt}])
  a.equal(bind(g,[q],at).length,0);
 a.equal(bind(g,[status,status],at).length,0);
 a.equal(targets([{...e,observedAt:startAt}],at).length,0);
});
t("archived official status reports use immutable restricted proof and exclude duplicate pulls",async()=>{
 const x=new Map(),mem={read:async k=>x.get(k),putIfAbsent:async(k,b)=>!x.has(k)&&!!x.set(k,b)};let requests=0;
 const opt={clock:()=>at,events:()=>[e],sourceRead:async()=>{requests++;return Buffer.from("official test fixture");},decode:async()=>[[status]]};
 const r=await run(mem,opt);a.equal(r.reportedStatuses,1);a.equal(r.lineupsConfirmed,false);a.equal(r.rawRowsPublished,0);
 a.doesNotMatch(JSON.stringify(r),/00-0000001/);
 a.equal((await run(mem,opt)).status,"already_archived");a.equal(requests,1);
 const y=[...x.values()].map(b=>JSON.parse(b)).find(o=>o.rows);
 a.equal(y.missingIsActive,false);a.equal(y.rows[0].status,"questionable");
});

t("bounded upcoming report scope reaches Thursday from Tuesday",()=>{a.equal(targets([{...e,startAt:new Date(Date.parse(at)+60*3600000).toISOString()}],at).length,1);a.equal(targets([{...e,startAt:new Date(Date.parse(at)+73*3600000).toISOString()}],at).length,0);});

t("unavailable source and unmatched status are distinguished without implying clearance",async()=>{
 const mem={read:async()=>null},opts={clock:()=>at,events:()=>[e],sourceRead:async()=>Buffer.from("fixture")};
 const missing=await run(mem,{...opts,sourceRead:async()=>{throw Error("source unavailable")}});
 a.equal(missing.failures.report_source_unavailable,1);
 const noMatch=await run(mem,{...opts,decode:async()=>[[{...status,gsisId:"other"}]]});
 a.equal(noMatch.failures.no_exact_game_player_status,1);
 const invalid=await run(mem,{...opts,decode:async()=>{throw Error("official_report_scope_unavailable")}});
 a.equal(invalid.failures.official_report_scope_unavailable,1);
 a.equal(invalid.paidRequests,0);
});
