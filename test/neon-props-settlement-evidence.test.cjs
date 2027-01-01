"use strict";
const test=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto");
const {settlements,buildBatch}=require("../scripts/neon-props-batch.cjs");
const date="2026-12-12",prefix="morning/paper-cal-v1/assessments/",asOf="2026-12-12T14:00:00Z",startAt="2026-12-13T00:00:00Z";
const grade={platform:"PrizePicks",sport:"NHL",offerId:"fixture-1",asOf,startAt,eventId:"event-1",playerId:"player-1",market:"sog",line:2.5,outcome:"higher",actual:4};
const key=JSON.stringify([grade.platform,grade.offerId,grade.asOf]);
const raw=(at,g)=>Buffer.from(JSON.stringify({kind:"restricted_morning_paper_settlement_v1",generatedAt:at,grades:[g]}));
const hash=b=>createHash("sha256").update(b).digest("hex");
const clock="2026-12-13T04:00:00Z";
test("reread original receipt only for the exact same grade identity and value",async()=>{
 const daily=raw("2026-12-13T10:00:00Z",grade),old=raw(clock,grade);
 const store=new Map([[prefix+date+".json",daily],[prefix+date+"-intraday-2000.json",old],
  [prefix+date+"-intraday-2030.json",raw(clock,{...grade,actual:5})],
  [prefix+date+"-intraday-2100.json",raw(clock,{...grade,eventId:"other"})],
  [prefix+date+"-intraday-2130.json",raw(clock,{...grade,outcome:"pending",actual:null})],
  [prefix+date+"-intraday-2200.json",raw(clock,{...grade,line:3.5})]]);
 const {by,docs}=await settlements({read:async k=>store.get(k)},[date]);
 a.equal(docs,6);
 const g=by.get(key);
 a.equal(g.digest,hash(daily));
 a.deepEqual(g.alternates,[{key:prefix+date+"-intraday-2000.json",digest:hash(old),at:clock}]);
 const digest="d".repeat(64);
 const snap={kind:"restricted_challenger_pregame_v1",key:"morning/challenger-pregame-v1/"+date+"/07-"+digest.slice(0,16)+".json",
  indexKey:"morning/challenger-pregame-v1/"+date+"/index/0.json",indexDigest:"c".repeat(64),digest,
  startedAt:"2026-12-12T15:45:00Z",completedAt:"2026-12-12T16:35:00Z",readbackAt:"2026-12-12T16:40:00Z",
  revisions:{v1:"bfc753a139e7ba6e"},rows:[{platform:grade.platform,sport:grade.sport,offerId:grade.offerId,asOf,startAt,market:grade.market,line:grade.line,tier:"goblin",pHigher:{v1:0.6}}]};
 const batch=buildBatch({snaps:[snap],settled:by,generatedAt:"2026-12-13T12:00:00Z"});
 a.equal(batch.counts.grades,1);
 a.deepEqual(batch.documents[0].grades[0].alternate_evidence,[{settlement_r2_key:prefix+date+"-intraday-2000.json",settlement_sha256:hash(old),graded_at:clock}]);
});
test("rows repeated across cumulative documents share one receipt per document and are not duplicated",async()=>{
 const g2={...grade,offerId:"fixture-2"},many=(at,gs)=>Buffer.from(JSON.stringify({kind:"restricted_morning_paper_settlement_v1",generatedAt:at,grades:gs}));
 const store=new Map([[prefix+date+".json",many("2026-12-13T10:00:00Z",[grade,g2])],
  [prefix+date+"-intraday-2000.json",many(clock,[grade,g2,grade])],
  [prefix+date+"-intraday-2030.json",many("2026-12-13T04:30:00Z",[grade,g2])]]);
 const {by}=await settlements({read:async k=>store.get(k)},[date]);
 const x=by.get(key).alternates,y=by.get(JSON.stringify([g2.platform,g2.offerId,g2.asOf])).alternates;
 a.deepEqual(x.map(e=>e.key),[prefix+date+"-intraday-2000.json",prefix+date+"-intraday-2030.json"]);
 a.deepEqual(y,x);
 a.ok(x.every((e,i)=>e===y[i]&&Object.isFrozen(e)));
});
