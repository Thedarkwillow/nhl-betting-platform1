"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const b=require("../scripts/esports-dota-bindings.cjs");
const pros=[{account_id:11,name:"Yatoro",team_tag:"Spirit",team_name:"Team Spirit",team_id:1},{account_id:12,name:"Collapse",team_tag:"Spirit",team_id:1},
 {account_id:13,name:"Ace",team_tag:"AAA",team_id:2},{account_id:14,name:"ace",team_tag:"BBB",team_id:3},{account_id:15,name:"Ghost",team_tag:"X",team_id:4},{account_id:16,name:"Ghost",team_tag:"X",team_id:5}];
test("binding requires exact normalized name and team, uniquely",()=>{
 const ix=b.indexPros(pros);
 a.equal(b.bind({player:"Yatoro",team:"SPIRIT"},ix).accountId,"11");
 a.equal(b.bind({player:"yatoro",team:"Team Spirit"},ix).accountId,"11");
 a.equal(b.bind({player:"Yatoro",team:"OG"},ix).reason,"name_match_team_mismatch");
 a.equal(b.bind({player:"Yat0ro",team:"Spirit"},ix).reason,"no_pro_player_with_exact_name");
 a.equal(b.bind({player:"Ace",team:"CCC"},ix).reason,"ambiguous_name_team_mismatch");
 a.equal(b.bind({player:"Ace",team:"BBB"},ix).accountId,"14");
 a.equal(b.bind({player:"Ghost",team:"X"},ix).reason,"ambiguous_name_and_team");
});
test("map history uses only tournament maps finished before capture",()=>{
 const mk=(i,lg,k)=>({match_id:i,leagueid:lg,start_time:1764000000+i*3600,duration:2400,kills:k,deaths:3,assists:9,last_hits:200,hero_id:1});
 const ms=[...Array.from({length:12},(_,i)=>mk(i+1,15000,5+i%3)),mk(50,0,30),mk(99,15000,40)];
 const h=b.mapHistory(ms,new Date((1764000000+60*3600)*1000).toISOString());
 a.equal(h.maps,12);a.ok(h.kills.mean>5&&h.kills.mean<7);
 const e=b.researchEstimate(h,"kills",[1,2],12.5);a.ok(e.higher>0.25&&e.higher<0.75);a.equal(b.researchEstimate({...h,maps:9},"kills",[1,2],12.5),null);
});
test("map history needs a positive duration, a real start and a unique match id",()=>{
 const base={leagueid:1,start_time:1764000000,duration:2000,kills:5,deaths:2,assists:8,last_hits:100},n=x=>b.mapHistory(x,"2026-12-30T00:00:00Z").maps;
 a.equal(n([{...base,match_id:1},{...base,match_id:2,duration:undefined},{...base,match_id:3,duration:0},{...base,match_id:4,duration:-5},{...base,match_id:5,start_time:0},{...base,match_id:0}]),1);
 a.equal(n([{...base,match_id:1},{...base,match_id:1}]),1);
 a.equal(n([{...base,match_id:1},{...base,match_id:1,kills:9},{...base,match_id:1}]),0);
});
test("run binds, fetches paced histories and writes one immutable object without logging names",async()=>{
 const m=new Map();const cap={kind:"restricted_partner_esports_offer_capture_v1",title:"DOTA2",capturedAt:"2026-12-07T03:00:00Z",
  rows:[{projectionId:"p1",player:"Yatoro",team:"Spirit",stat:"kills",maps:[1,2],line:12.5,tier:"standard",eventStartsAt:"2026-12-07T10:00:00Z"},{projectionId:"p2",player:"Nobody",team:"Z",stat:"kills",maps:[1,2],line:9.5}]};
 const key="morning/esports-partner-offers-v1/2026-12-06/1900-DOTA2.json";m.set(key,Buffer.from(JSON.stringify(cap)));
 const arc={putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,Buffer.from(v));return true;},read:async k=>m.get(k)??null};
 const hist=Array.from({length:15},(_,i)=>({match_id:i+1,leagueid:1,start_time:1764900000+i*3600,duration:2000,kills:4+i%5,deaths:2,assists:10,last_hits:300,hero_id:1}));
 const client=async u=>({ok:true,json:async()=>u.endsWith("/proPlayers")?pros:hist});
 let given;const r=await b.run(arc,key,{client,pause:async()=>{},freezePartner:async(_,x)=>{given=x;return {status:"nothing_to_freeze"};}});
 a.equal(given.captureKey,key);a.equal(given.pros,pros);a.equal(r.requests,2);a.equal(r.partnerEstimates.status,"nothing_to_freeze");
 a.equal(r.status,"bindings_immutable_readback_verified");a.equal(r.reasons.bound_exact_name_and_team,1);a.equal(r.reasons.no_pro_player_with_exact_name,1);
 a.equal(r.historiesFetched,1);a.equal(r.withResearchEstimate,1);a.ok(!JSON.stringify(r).includes("Yatoro"));
 a.ok(m.has(key.replace("esports-partner-offers-v1","esports-bindings-v1")));
 await a.rejects(b.run(arc,"morning/other/x.json"),/invalid_capture_key/);
});
test("lobby type counts as tournament evidence only when league id is absent",()=>{
 const base={start_time:1764000000,duration:2000,kills:5,deaths:2,assists:8,last_hits:100,hero_id:1};
 const ms=[...Array.from({length:10},(_,i)=>({...base,match_id:i+1,start_time:base.start_time+i*3600,lobby_type:1})),{...base,match_id:99,leagueid:0,lobby_type:1}];
 a.equal(b.mapHistory(ms,"2026-12-30T00:00:00Z").maps,10);
});
test("a team alias needs two corroborating players on one OpenDota team and a label found in its name",()=>{
 const pros=[{account_id:1,name:"A1",team_id:9,team_tag:"PV",team_name:"PARIVISION"},{account_id:2,name:"A2",team_id:9,team_tag:"PV",team_name:"PARIVISION"},
  {account_id:3,name:"B1",team_id:7,team_tag:"LGD",team_name:"LGD Gaming"},{account_id:4,name:"C1",team_id:5,team_tag:"XG",team_name:"Xtreme Gaming"},{account_id:5,name:"C2",team_id:6,team_tag:"GM",team_name:"Game Master"}];
 const ix=b.indexPros(pros);
 const offers=[{player:"A1",team:"PARI"},{player:"A2",team:"PARI"},{player:"B1",team:"Liquid"},{player:"C1",team:"Tidebd"},{player:"C2",team:"Tidebd"}];
 const al=b.corroboratedTeamAliases(offers,ix);
 a.deepEqual([...al.keys()],["pari"]);
 a.equal(b.bind(offers[0],ix,al).reason,"bound_exact_name_corroborated_team_alias");
 a.equal(b.bind(offers[2],ix,al).reason,"name_match_team_mismatch");
 a.equal(b.bind(offers[3],ix,al).reason,"name_match_team_mismatch");
});
