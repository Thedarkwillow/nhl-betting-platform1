"use strict";
const t=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto"),S=require("../scripts/nhl-pp-final-schedule.cjs");
const at="2026-12-25T20:00:00Z",started="2026-12-19T17:00:00Z",eventId="2026020567",
 events=[{sport:"NHL",observedAt:at,startAt:"2026-12-25T23:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
const game=(patch={})=>({id:Number(eventId),gameState:"OFF",startTimeUTC:started,awayTeam:{abbrev:"AAA"},homeTeam:{abbrev:"BBB"},...patch});
const doc=(...games)=>({gameWeek:[{games}]});
function archive(...docs){
 const m=new Map(),ds=S.anchors(at);
 for(const [i,d] of docs.entries()){
  const raw=Buffer.from(JSON.stringify(d)),digest=createHash("sha256").update(raw).digest("hex"),k="morning/nhl-pp-workload-v1/schedules/"+ds[i];
  m.set(k+"/receipt.json",Buffer.from(JSON.stringify({kind:"nhl_pp_official_schedule_receipt_v1",digest,observedAt:at,readbackAt:at})));
  m.set(k+"/"+digest+".json",raw);
 }
 return {read:async k=>m.get(k)??null};
}
t("same exact instant and team pair survives equivalent clock format in both retained schedule paths",async()=>{
 const alternate=game({startTimeUTC:"2026-12-19T17:00:00.000Z"});
 a.equal(S.parse(doc(game(),alternate),at).length,1);
 const rows=await S.read(archive(doc(game()),doc(alternate)),events,at);
 a.equal(rows.length,1);a.equal(rows[0].eventId,eventId);a.deepEqual(rows[0].teams,["AAA","BBB"]);
 a.match(rows[0].scheduleDigest,/^[a-f0-9]{64}$/);
});
t("same event with conflicting team pair is quarantined irrespective of upcoming club scope or anchor order",async()=>{
 const irrelevant=game({awayTeam:{abbrev:"DDD"},homeTeam:{abbrev:"EEE"}});
 const relevant=game({homeTeam:{abbrev:"FFF"}});
 for(const other of [irrelevant,relevant])for(const order of [[doc(game()),doc(other)],[doc(other),doc(game())]])
  a.deepEqual(await S.read(archive(...order,doc(game())),events,at),[]);
});
t("local duplicated conflict cannot disappear and be resurrected by another retained anchor",async()=>{
 const conflicting=game({homeTeam:{abbrev:"FFF"}});
 a.deepEqual(S.parse(doc(game(),conflicting,game()),at),[]);
 for(const order of [[doc(game(),conflicting),doc(game())],[doc(game()),doc(game(),conflicting)]])
  a.deepEqual(await S.read(archive(...order,doc(game())),events,at),[]);
});
t("different exact start clock remains quarantined, clean separate IDs retain verified receipt",async()=>{
 const other=game({id:2026020568});
 const rows=await S.read(archive(doc(game(),other),doc(game({startTimeUTC:"2026-12-19T17:01:00Z"})),doc(game())),events,at);
 a.deepEqual(rows.map(x=>x.eventId),["2026020568"]);a.equal(rows[0].scheduleAnchor,S.anchors(at)[0]);
});

function acquisition(at,firstDoc){
 const anchors=S.anchors(at),prefix="morning/nhl-pp-workload-v1/schedules/",m=new Map(),
  requested=[],claimed=[],first=anchors[1];
 // The newest prior calendar week is missing; all older weeks already have
 // markers. These collector fixtures never read or modify their payloads.
 for(const d of anchors.slice(2))m.set(prefix+d+"/receipt.json",Buffer.from("existing"));
 const a={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{claimed.push(k);if(m.has(k))return false;m.set(k,b);return true;}};
 const run=clock=>S.collect(a,clock(),{clock,protectedWindow:()=>false,
  client:async url=>{requested.push(url);return {ok:true,arrayBuffer:async()=>Buffer.from(JSON.stringify(firstDoc))};},
  store:async(_,k,b)=>{if(m.has(k))throw Error("duplicate immutable write");m.set(k,b);}});
 return {run,requested,claimed,m,first,key:prefix+first+"/receipt.json"};
}
t("Sunday UTC rollover does not freeze a still-relevant prior local Saturday before its final evidence can mature",async()=>{
 const early="2026-12-27T01:00:00Z",safe="2026-12-27T12:00:00Z",late=game({id:2026020568,startTimeUTC:"2026-12-26T23:30:00Z"});
 const x=acquisition(early,doc(game(),late));
 const held=await x.run(()=>early);
 a.equal(held.requests,0);a.equal(held.failures.nhl_pp_schedule_week_open,1);
 a.equal(x.claimed.length,0);a.equal(x.m.has(x.key),false);
 const later=await x.run(()=>safe);
 a.equal(later.requests,1);a.equal(x.claimed.length,1);a.equal(x.m.has(x.key),true);
 a.equal((await x.run(()=>safe)).requests,0);
});
t("even after the nominal close, an actual live regular-season game holds the immutable week rather than freezing a partial final list",async()=>{
 const after="2026-12-27T12:15:00Z",live=game({id:2026020568,gameState:"LIVE",startTimeUTC:"2026-12-27T06:00:00Z"});
 const x=acquisition(after,doc(game(),live));
 const held=await x.run(()=>after);
 a.equal(held.requests,1);a.equal(held.failures.nhl_pp_schedule_in_progress,1);a.equal(x.m.has(x.key),false);
 a.equal((await x.run(()=>after)).requests,0); // do not repeat this UTC-day attempt
});
t("closure hold for the newest prior week does not block existing bounded older-week acquisition",async()=>{
 const at="2026-12-27T01:00:00Z",prefix="morning/nhl-pp-workload-v1/schedules/";
 const x=acquisition(at,doc(game({startTimeUTC:"2026-12-12T17:00:00Z"})));
 for(const d of S.anchors(at).slice(2))x.m.delete(prefix+d+"/receipt.json");
 const result=await x.run(()=>at);
 a.equal(result.requests,2);a.equal(result.failures.nhl_pp_schedule_week_open,1);
 a.equal(x.claimed.length,2);a.equal(x.m.has(x.key),false);
 a.ok(x.requested.every(url=>!url.endsWith(x.first)));
});
