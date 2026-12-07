"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {probe,classify,protectedWindow}=require("../scripts/probe-partner-esports-leagues.cjs");
test("classifies esports leagues only",()=>{
 const c=classify([{id:"8",attributes:{name:"NHL"}},{id:"265",attributes:{name:"CS2"}},{id:"121",attributes:{name:"LoL"}},{id:"159",attributes:{name:"VAL"}},{id:"174",attributes:{name:"Dota2"}},{id:"145",attributes:{name:"COD"}}]);
 a.deepEqual(c.map(x=>x.title),["CS2","League of Legends","Valorant","Dota 2","Call of Duty"]);
});
test("counts only and respects protected windows",async()=>{
 a.equal(protectedWindow(new Date("2026-12-07T14:30:00Z")),true);
 a.equal((await probe({now:()=>new Date("2026-12-07T17:30:00Z")})).status,"skipped_protected_morning_window");
 const client=async u=>({status:200,ok:true,json:async()=>u.endsWith("/leagues")?{data:[{id:"265",attributes:{name:"CS2"}}]}:
  {data:[{attributes:{status:"pre_game",stat_type:"Kills",name_secret:"Player X"}},{attributes:{status:"in_game",stat_type:"Headshots"}}]}});
 const r=await probe({client,now:()=>new Date("2026-12-07T00:30:00Z"),pause:async()=>{}});
 a.equal(r.esports[0].projectionRows,2);a.equal(r.esports[0].preGameRows,1);a.deepEqual(r.esports[0].statTypes,["Headshots","Kills"]);
 a.ok(!JSON.stringify(r).includes("Player X"));a.equal(r.requests,2);
});
