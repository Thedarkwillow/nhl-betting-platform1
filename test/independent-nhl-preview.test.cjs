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
 a.equal(lookup(packets,offer,at).projectedRole,"G1");a.equal(lookup(packets,{...offer,startAt:"2026-12-02T03:00:00.000Z"},at).projectedRole,"G1");a.equal(lookup(packets,offer,at).confirmedPregameWorkload,false);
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
