"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const m=require("../scripts/collect-opendota-pro-history.cjs");
const match=(id,{bad=false}={})=>({match_id:id,start_time:1765000000+id,duration:2400,radiant_win:id%2===0,radiant_team_id:10,dire_team_id:20,leagueid:7,series_id:99,series_type:1,
 players:Array.from({length:10},(_,i)=>({account_id:bad&&i===0?0:100+i,player_slot:i<5?i:128+i-5,hero_id:i+1,kills:i,deaths:2,assists:5,last_hits:200,gold_per_min:500,xp_per_min:600,lane:1,lane_role:1}))});
test("match document carries per-player map stats with team and opponent; incomplete matches are rejected",()=>{
 const d=m.matchDoc(match(1001),"2026-12-08T22:00:00Z");a.equal(d.players.length,10);a.equal(d.players[0].teamId,10);a.equal(d.players[9].opponentTeamId,10);
 a.throws(()=>m.matchDoc(match(1002,{bad:true}),"x"),/player_incomplete/);a.throws(()=>m.matchDoc({...match(1003),dire_team_id:10},"x"),/teams_missing/);
});
test("collect advances below its checkpoint, never refetches, and indexes what it archived",async()=>{
 const store=new Map(),arc={read:async(k,{missingOk}={})=>store.has(k)?store.get(k):(missingOk?null:(()=>{throw Error("missing")})()),putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);}};
 const pages={"":[3000,2999,2998],"2998":[2997,2996],"2996":[]};let details=0;
 const client=async url=>{const u=String(url);let body;
  if(u.includes("/proMatches")){const below=(/less_than_match_id=(\d+)/.exec(u)||[])[1]??"";body=(pages[below]??[]).map(id=>({match_id:id}));}
  else{details++;body=match(Number(u.split("/").pop()));}
  return {status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(body))};};
 const r=await m.collect(arc,{client,pause:async()=>{},gap:0});
 a.equal(r.archived,5);a.equal(r.cursorTo,2996);a.equal(r.indexPart,1);
 const r2=await m.collect(arc,{client,pause:async()=>{},gap:0});a.equal(r2.archived,0);a.equal(r2.cursorFrom,2996);a.equal(details,5);
 const docs=await m.readAll(arc);a.equal(docs.length,5);
});
test("readAll keeps index order and skips missing documents while reading concurrently",async()=>{
 const store=new Map();let inFlight=0,peak=0;
 const keys=Array.from({length:40},(_,i)=>m.BASE+"/matches/2026-12/"+i+".json");
 store.set(m.BASE+"/index/1.json",Buffer.from(JSON.stringify({keys:keys.slice(0,25)})));
 store.set(m.BASE+"/index/2.json",Buffer.from(JSON.stringify({keys:keys.slice(25)})));
 keys.forEach((k,i)=>{if(i!==7)store.set(k,Buffer.from(JSON.stringify({matchId:i})));});
 const arc={read:async(k,{missingOk}={})=>{inFlight++;peak=Math.max(peak,inFlight);await new Promise(r=>setTimeout(r,(k.length*7)%5));inFlight--;
  return store.has(k)?store.get(k):(missingOk?null:(()=>{throw Error("missing")})());}};
 const docs=await m.readAll(arc,{concurrency:8});
 a.deepEqual(docs.map(d=>d.matchId),Array.from({length:40},(_,i)=>i).filter(i=>i!==7));
 a.ok(peak>1&&peak<=8);
});
test("a run stopped inside a page leaves the rest of that page for the next run",async()=>{
 const ids=Array.from({length:12},(_,i)=>3000-i);
 const setup=()=>{const store=new Map(),got=[];
  const arc={read:async(k,{missingOk}={})=>store.has(k)?store.get(k):(missingOk?null:(()=>{throw Error("missing")})()),putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);}};
  const client=async url=>{const u=String(url);let body;
   if(u.includes("/proMatches")){const below=Number((/less_than_match_id=(\d+)/.exec(u)||[])[1]??Infinity);body=ids.filter(i=>i<below).slice(0,5).map(id=>({match_id:id}));}
   else{const id=Number(u.split("/").pop());got.push(id);body=match(id);}
   return {status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(body))};};
  return {store,got,run:()=>m.collect(arc,{client,pause:async()=>{},gap:0,maxRequests:5})};};
 const x=setup(),first=await x.run();
 a.equal(first.stopped,"request_cap");a.equal(first.archived,4);a.equal(first.leftForNextRun,1);a.equal(first.cursorTo,2997);
 for(let i=0;i<8;i++)await x.run();
 a.deepEqual(x.got,ids);// every match once, none skipped
 // Matches skipped under the first checkpoint chain are fetched; archived ones are not requested again.
 const y=setup();y.store.set(m.BASE+"/cursor/1.json",Buffer.from(JSON.stringify({lowestMatchId:2989})));
 for(const id of ids.filter(i=>i!==2996&&i!==2991))y.store.set(m.BASE+"/done/"+id+".json",Buffer.from("{}"));
 for(let i=0;i<4;i++)await y.run();
 a.deepEqual(y.got,[2996,2991]);
});
test("a match without teams is counted by what the list page said about them",async()=>{
 const store=new Map(),arc={read:async(k,{missingOk}={})=>store.has(k)?store.get(k):(missingOk?null:(()=>{throw Error("missing")})()),putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);}};
 const list=[{match_id:3000,radiant_team_id:1,dire_team_id:2},{match_id:2999,radiant_team_id:1,dire_team_id:null},{match_id:2998}];
 const client=async url=>{const u=String(url),body=u.includes("/proMatches")?(u.includes("less_than")?[]:list):{...match(Number(u.split("/").pop())),radiant_team_id:null};
  return {status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(body))};};
 const r=await m.collect(arc,{client,pause:async()=>{},gap:0});
 a.equal(r.archived,0);a.equal(r.rejected.teams_missing,3);a.deepEqual(r.teamsMissingInList,{both:1,one:1,none:1});
});
test("the receipt keeps the first and last rate-limit headers, also from a refused request",async()=>{
 const store=new Map(),arc={read:async(k,{missingOk}={})=>store.has(k)?store.get(k):(missingOk?null:(()=>{throw Error("missing")})()),putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);}};
 let left=3;const client=async url=>{left--;const headers=new Headers({"X-Rate-Limit-Remaining-Day":String(left),"x-rate-limit-note":"text","x-other":"5"});
  if(left===0)return {status:429,headers};
  const body=String(url).includes("/proMatches")?[{match_id:3000},{match_id:2999}]:match(Number(String(url).split("/").pop()));
  return {status:200,headers,arrayBuffer:async()=>Buffer.from(JSON.stringify(body))};};
 const r=await m.collect(arc,{client,pause:async()=>{},gap:0});
 a.equal(r.stopped,"http_429");a.equal(r.archived,1);
 a.deepEqual(r.rateLimitFirst,{"x-rate-limit-remaining-day":2});a.deepEqual(r.rateLimitLast,{"x-rate-limit-remaining-day":0});
 a.deepEqual(m.rateLimits(undefined),{});
});
