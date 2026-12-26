"use strict";
const t=require("node:test"),a=require("node:assert/strict"),{verifiedSchedule,run}=require("../scripts/collect-independent-nba-injury-morning.cjs");
const at="2026-11-29T17:00:00Z",startAt="2026-11-29T23:30:00Z",digest="a".repeat(64);
const evt={sport:"NBA",eventId:"22600306",observedAt:at,startAt,teams:[{code:"CHI"},{code:"BOS"}]};
const g={gameId:22600306,home:"BOS",away:"CHI",startAt,status:1,sourceResponseSha256:digest};
const receipt={digest,first:at,doc:{kind:"nba_official_schedule_v1",capturedAt:at,games:[g]}};
t("doubly verified schedule requires exact game clock, sides and an unambiguous orientation",()=>{
 a.equal(verifiedSchedule([evt],[receipt],at).games[0].away,"CHI");
 a.equal(verifiedSchedule([evt],[{...receipt,first:startAt}],at).games.length,0);
 a.equal(verifiedSchedule([{...evt,startAt:"2026-11-29T23:32:00Z"}],[receipt],at).games.length,0);
 a.equal(verifiedSchedule([evt],[receipt,{...receipt,doc:{...receipt.doc,games:[{...g,home:"CHI",away:"BOS"}]}}],at).games.length,0);
});
t("missing official report remains unknown while later same-day games may be queried",async()=>{
 let calls=0;const mem={read:async()=>null,putIfAbsent:async()=>{throw Error("unexpected write");}};
 const r=await run(mem,{clock:()=>at,sources:()=>({events:[evt],docs:[receipt]}),get:async()=>{calls++;return {ok:true,body:[Buffer.from("no reports")]};}});
 a.equal(calls,1);a.equal(r.status,"no_recent_official_report");a.equal(r.verifiedEvents,1);
});
t("static official proof only exposes successfully fetched PDF bytes and never redownloads",async()=>{
 const {sourceClient,recentPdfUrls}=require("../scripts/collect-independent-nba-injury-morning.cjs");
 const at="2026-11-29T21:59:00Z",urls=recentPdfUrls(at);
 a.match(urls[0],/2026-11-29_04_45PM\.pdf$/);
 let reads=0;const client=sourceClient(at,async url=>{reads++;return url===urls[1]?Buffer.from("%PDF-1.4 verified-test") : Buffer.from("not a PDF");});
 const h=await client.get("https://www.nba.com/players/injury-report"),body=[];
 for await(const chunk of h.body)body.push(chunk);
 a.ok(Buffer.concat(body).toString().includes(urls[1]));
 await client.get(urls[1]);a.equal(reads,2);a.equal(client.requests(),2);
 await a.rejects(client.get(urls[0]),/no_observed_pdf/);
});

t("fresh preview fallback requires official and independent schedule proof and retains pregame clock",async()=>{
 const {freshPreviewSchedule}=require("../scripts/collect-independent-nba-injury-morning.cjs");
 const packet={kind:"nba_official_schedule_v1",scope:"dated_preview_crosscheck",capturedAt:at,source:"NBA public preview plus ESPN explicit pregame",sourceResponseSha256:digest,independentResponseSha256:"b".repeat(64),games:[g]};
 const valid=await freshPreviewSchedule(at,()=>at,async()=>packet);
 a.equal(valid.games.length,1);a.equal(valid.games[0].eventId,evt.eventId);
 await a.rejects(freshPreviewSchedule(at,()=>at,async()=>({...packet,independentResponseSha256:null})),/preview_evidence_unverified/);
 await a.rejects(freshPreviewSchedule(at,()=>at,async()=>({...packet,games:[{...g,startAt:at}]})),/preview_scope_unverified/);
 const mem={read:async()=>null},r=await run(mem,{clock:()=>at,sources:()=>({events:[],docs:[]}),fresh:async()=>valid,get:async()=>({ok:true,body:[Buffer.from("no reports")]})});
 a.equal(r.verifiedEvents,1);a.equal(r.scheduleRecovery,"verified");a.equal(r.status,"no_recent_official_report");
});


t("next Eastern date fallback uses retained verified upcoming scope without another provider call",async()=>{
 const clockAt="2026-12-24T23:30:00Z",start="2026-12-25T17:00:00Z";
 const tomorrow={...evt,observedAt:clockAt,startAt:start,identityProofs:[digest,"b".repeat(64)]};
 const proof={...g,startAt:start};
 let dates=[],calls=0;
 const mem={read:async()=>null};
 const r=await run(mem,{clock:()=>clockAt,sources:()=>({events:[],docs:[]}),
  currentIdentity:async()=>({events:[tomorrow]}),
  fresh:async(_at,_clock,_collector,date)=>{dates.push(date);if(date!=="2026-12-25")throw Error("wrong date");return {games:[{...proof,eventId:tomorrow.eventId}]};},
  get:async()=>{calls++;return {ok:true,body:[Buffer.from("no reports")]};}});
 a.deepEqual(dates,["2026-12-25"]);a.equal(calls,1);a.equal(r.verifiedEvents,1);a.equal(r.scheduleRecovery,"verified");a.equal(r.status,"no_recent_official_report");
});

t("explicit date fallback rejects a cross-date packet and retains exact clocks",async()=>{
 const {freshPreviewSchedule}=require("../scripts/collect-independent-nba-injury-morning.cjs");
 const clockAt="2026-12-24T23:30:00Z",start="2026-12-25T17:00:00Z";
 const packet={kind:"nba_official_schedule_v1",scope:"dated_preview_crosscheck",capturedAt:clockAt,source:"NBA public preview plus ESPN explicit pregame",sourceResponseSha256:digest,independentResponseSha256:"b".repeat(64),games:[{...g,startAt:start}]};
 await a.rejects(freshPreviewSchedule(clockAt,()=>clockAt,async()=>packet,"2026-12-24"),/preview_scope_unverified/);
 let dates=[];const ok=await freshPreviewSchedule(clockAt,()=>clockAt,async(date)=>{dates.push(date);return packet;},"2026-12-25");
 a.deepEqual(dates,["2026-12-25"]);a.equal(ok.games[0].startAt,start);
});

t("fallback date routing is bounded by existing 18h, 15-minute cutoff and exact receipt clocks",()=>{
 const {previewDate}=require("../scripts/collect-independent-nba-injury-morning.cjs");
 const now="2026-12-24T23:30:00Z",event={...evt,observedAt:now,startAt:"2026-12-25T17:00:00Z",identityProofs:[digest,"b".repeat(64)]};
 a.equal(previewDate([event],now),"2026-12-25");
 for(const bad of [
  {...event,startAt:"2026-12-25T18:00:00Z"},
  {...event,startAt:"2026-12-24T23:40:00Z"},
  {...event,observedAt:"2026-12-25T00:00:00Z"},
  {...event,observedAt:"2026-12-23T10:00:00Z"},
  {...event,identityProofs:[digest,digest]},
  {...event,sport:"NFL"}
 ])a.equal(previewDate([bad],now),"2026-12-24");
 a.equal(previewDate([event,{...event,eventId:"22600307",startAt:"2026-12-25T01:00:00Z"}],now),"2026-12-24");
});

t("far-future retained games do not suppress the one existing near-horizon preview recovery",async()=>{
 const clockAt="2026-12-24T23:30:00Z",near="2026-12-25T17:00:00Z",far="2026-12-26T18:00:00Z";
 const tomorrow={...evt,observedAt:clockAt,startAt:near,identityProofs:[digest,"b".repeat(64)]};
 const distant={...evt,eventId:"22600307",observedAt:clockAt,startAt:far};
 const distantProof={...receipt,first:clockAt,doc:{...receipt.doc,capturedAt:clockAt,games:[{...g,gameId:22600307,startAt:far}]}};
 let previews=0,reports=0;
 const r=await run({read:async()=>null},{clock:()=>clockAt,
  sources:()=>({events:[distant],docs:[distantProof]}),currentIdentity:async()=>({events:[tomorrow]}),
  fresh:async(_at,_clock,_collector,date)=>{previews++;a.equal(date,"2026-12-25");return {games:[{...g,startAt:near,eventId:tomorrow.eventId}]};},
  get:async()=>{reports++;return {ok:true,body:[Buffer.from("no reports")]};}});
 a.equal(previews,1);a.equal(reports,1);a.equal(r.verifiedEvents,1);a.equal(r.scheduleRecovery,"verified");
});

t("retained schedule eligibility uses the same exact 18-hour window as collection",()=>{
 const make=(hours,offset=0)=>{
  const start=new Date(Date.parse(at)+hours*3600000+offset).toISOString();
  return verifiedSchedule([{...evt,startAt:start}],[{...receipt,doc:{...receipt.doc,games:[{...g,startAt:start}]}}],at).games.length;
 };
 a.equal(make(18),1);
 a.equal(make(18,1),0);
 a.equal(make(0,900000),0);
 a.equal(make(0,900001),1);
});
