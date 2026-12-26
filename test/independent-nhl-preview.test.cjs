"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{run,read,lookup,targets,decode,url}=require("../scripts/collect-independent-nhl-preview.cjs");
const at="2026-12-02T00:42:04Z",startAt="2026-12-02T03:00:00Z";
const team=(t)=>Array.from({length:21},(_,i)=>({playerId:String((t==="DAL"?1000:2000)+i),name:(t==="DAL"?"Dallas":"Seattle")+" Player "+String.fromCharCode(65+i),team:t,position:i<12?"F":i<18?"D":i<20?"G":"F"}));
const e={sport:"NHL",eventId:"2026020331",startAt,observedAt:at,teams:[{code:"DAL",homeAway:"away"},{code:"SEA",homeAway:"home"}],roster:[...team("DAL"),...team("SEA")]};
const section=(t,n)=>{const p=team(t);return "<p>"+n+" projected lineup</p>"+[...Array.from({length:4},(_,i)=>p.slice(i*3,i*3+3)),...Array.from({length:3},(_,i)=>p.slice(12+i*2,14+i*2)),[p[18]],[p[19]]].map(xs=>"<p>"+xs.map(x=>x.name).join(" -- ")+"</p>").join("")+"<p>Scratched: "+p[20].name+"</p><p>Injured: None</p>";};
const html='<meta property="article:published_time" content="2026-12-02T00:00:00Z"><h1>Stars at Kraken projected lineups</h1>'+section("DAL","Stars")+section("SEA","Kraken");
test("dated official preview reuses existing status parser and exact projected roster roles",async()=>{
 const d=await decode({html,game:{id:Number(e.eventId),away:"DAL",home:"SEA",startTimeUTC:startAt},roster:e.roster.map(p=>({...p,playerId:Number(p.playerId)})),at});
 a.equal(d.rows.length,2);a.equal(d.projectedRoles.length,40);a.equal(d.projectedRoles.find(p=>p.playerId===1018).role,"G1");
 a.equal(targets([e],at).length,1);a.equal(targets([{...e,startAt:at}],at).length,0);a.match(url(targets([e],at)[0]),/dallas-stars-seattle-kraken-game-preview-december-1-2026$/);
 const m=new Map(),mem={read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>!m.has(k)&&!!m.set(k,v)};
 const result=await run(mem,{now:()=>at,events:()=>[e],sourceRead:async()=>Buffer.from(html)});
 a.equal(result.projectedRoles,40);a.equal(result.positiveParticipationVerified,false);a.equal(result.confirmedPregameWorkload,false);
 const packets=await read(mem,at),offer={eventId:e.eventId,startAt,team:"DAL",opponent:"SEA",playerId:"1018"};
 a.equal(lookup(packets,offer,at).projectedRole,"G1");a.equal(lookup(packets,offer,at).confirmedPregameWorkload,false);
 a.equal(lookup(packets,{...offer,playerId:"1020"},at).status,"scratched");
 a.equal(lookup(packets,{...offer,startAt:"2026-12-02T03:01:00Z"},at),null);
 a.equal((await read(mem,"2026-12-02T00:41:00Z")).length,0);
 a.equal((await run(mem,{now:()=>at,events:()=>[e],sourceRead:async()=>{throw Error("duplicate");}})).status,"already_archived");
});
test("projected players are not accepted without complete unique roster and official report clock",async()=>{
 const x={html,game:{id:Number(e.eventId),away:"DAL",home:"SEA",startTimeUTC:startAt},roster:e.roster.map(p=>({...p,playerId:Number(p.playerId)})),at};
 const d=await decode({...x,roster:x.roster.filter(p=>p.playerId!==1000)});a.equal(d.projectedRoles.length,20);
 await a.rejects(decode({...x,html:html.replace("2026-12-02T00:00:00Z","2026-12-03T00:00:00Z")}),/preview_scope_unverified/);
});

test("bounded repair preview can refresh an expired manual archive without overwriting it",async()=>{
 const m=new Map(),mem={read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>!m.has(k)&&!!m.set(k,v)};
 const options={now:()=>at,events:()=>[e],sourceRead:async()=>Buffer.from(html)};
 await run(mem,options);const original=[...m.entries()].find(([k])=>k.includes("/manual/receipt.json"));
 const q=await run(mem,{...options,slot:"repair"});a.equal(q.status,"nhl_preview_readback_verified");a.equal((await read(mem,at)).length,2);a.equal(m.get(original[0]),original[1]);
 a.equal((await run(mem,{...options,slot:"repair"})).status,"already_archived");
});

test("fresh verified preview remains usable across Pacific midnight, but not beyond its two-hour window",async()=>{
 const m=new Map(),mem={read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>!m.has(k)&&!!m.set(k,v)};
 const before="2026-12-26T07:45:00Z",after="2026-12-26T08:15:00Z",start="2026-12-26T20:00:00Z";
 const game={...e,observedAt:before,startAt:start};
 const sourceHtml=html.replace("2026-12-02T00:00:00Z","2026-12-26T07:30:00Z");
 a.equal((await run(mem,{now:()=>before,events:()=>[game],sourceRead:async()=>Buffer.from(sourceHtml)})).status,"nhl_preview_readback_verified");
 const packets=await read(mem,after);
 const offer={eventId:e.eventId,startAt:start,team:"DAL",opponent:"SEA",playerId:"1018"};
 a.equal(packets.length,1);
 a.equal(lookup(packets,offer,after).projectedRole,"G1");
 a.equal(lookup(packets,offer,after).positiveParticipationVerified,false);
 a.equal((await read(mem,"2026-12-26T09:46:00Z")).length,0);
 a.equal((await read(mem,"2026-12-26T07:44:00Z")).length,0);
});

test("bounded preview slots prioritize uncovered exact games instead of repeating the earliest eight",async()=>{
 const m=new Map(),mem={read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>!m.has(k)&&!!m.set(k,v)};
 const events=Array.from({length:10},(_,i)=>({...e,eventId:String(2026020331+i),startAt:new Date(Date.parse(startAt)+i*60000).toISOString()}));
 const seen=[];
 const parse=async({game,at})=>{
  seen.push(game.id);
  return {reportedAt:at,rows:[],projectedRoles:[{gameId:game.id,playerId:1018,team:"DAL",eventStartsAt:game.startTimeUTC,reportedAt:at,role:"G1"}],unmatchedNames:0};
 };
 const options={now:()=>at,events:()=>events,sourceRead:async()=>Buffer.from(html),parse};
 const first=await run(mem,options);a.equal(first.sourceRequests,8);
 a.deepEqual(seen,events.slice(0,8).map(e=>Number(e.eventId)));
 seen.length=0;
 const second=await run(mem,{...options,slot:"repair"});
 a.equal(second.sourceRequests,8);
 a.deepEqual(seen.slice(0,2),events.slice(8).map(e=>Number(e.eventId)));
 const packets=await read(mem,at);
 a.equal(new Set(packets.flatMap(p=>p.sources.map(s=>s.gameId))).size,10);
 a.equal(lookup(packets,{eventId:events[9].eventId,startAt:events[9].startAt,team:"DAL",opponent:"SEA",playerId:1018},at).confirmedPregameWorkload,false);
});

test("rotation cannot override disputed game identity or skip an event with no retained status or role",()=>{
 const events=Array.from({length:9},(_,i)=>({...e,eventId:String(2026020331+i),startAt:new Date(Date.parse(startAt)+i*60000).toISOString()}));
 const packets=[{readbackAt:at,sources:[{gameId:Number(events[0].eventId),startAt:events[0].startAt,home:"SEA",away:"DAL"}],rows:[],projectedRoles:[]}];
 a.equal(targets(events,at,packets)[0].eventId,events[0].eventId);
 a.equal(targets([...events,{...events[0],startAt:"2026-12-02T04:00:00Z"}],at,packets).some(g=>g.eventId===events[0].eventId),false);
});
