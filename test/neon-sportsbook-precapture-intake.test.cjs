"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {readBatch}=require("../scripts/neon-sportsbook-precapture-intake.cjs");
const P="morning/sportsbook-precapture-v1",now=Date.parse("2026-12-15T20:00:00Z");
const sha=b=>createHash("sha256").update(b).digest("hex");
const bytes=d=>Buffer.from(JSON.stringify(d)+"\n");
const quote=(o={})=>({book:"draftkings",market:"player_points",player:"Fixture Guard",line:24.5,overPrice:1.87,underPrice:1.952,sourceUpdatedAt:"2026-12-15T13:30:00Z",...o});
function doc(id,o={}){
 return {kind:"restricted_sportsbook_precapture_v1",date:"2026-12-15",slot:"06",sport:"NBA",observedAt:"2026-12-15T13:36:00Z",source:"The Odds API",
  requestedMarkets:["player_points","player_rebounds"],books:["draftkings","fanduel","betmgm","caesars","espnbet","fanatics","betrivers"],
  event:{id,sport_key:"basketball_nba",home_team:"Home Club",away_team:"Away Club",commence_time:"2026-12-16T00:00:00Z"},
  rows:[quote(),quote({book:"fanduel",underPrice:1.9}),quote({market:"player_rebounds",line:8.5})],...o};
}
function archive(docs,{slot="06",extra=[],tamper}={}){
 const m=new Map(),entries=[];
 for(const d of docs){const b=bytes(d),key=P+"/2026-12-15/"+slot+"/"+d.sport+"-"+d.event.id+".json";m.set(key,b);
  entries.push({sport:d.sport,eventId:d.event.id,key,sha256:sha(b),rows:d.rows.length,observedAt:d.observedAt,status:"captured"});}
 entries.push(...extra);if(tamper)tamper(entries,m);
 m.set(P+"/2026-12-15/"+slot+"/manifest.json",bytes({kind:"restricted_sportsbook_precapture_manifest_v1",date:"2026-12-15",slot,budget:40,creditsUsed:12,remainingCredits:11000,entries}));
 const seen=[];return {seen,read:async k=>{seen.push(k);return m.get(k)??null;}};
}
test("manifest-listed documents only, digest-verified, exact quotes with provenance and no native-offer fields",async()=>{
 const a=archive([doc("evt00000002"),doc("evt00000001")],{extra:[{sport:"NHL",eventId:"evt00000009",status:"no_priced_props",skipped:3}]});
 const r=await readBatch(a,{date:"2026-12-15",now});
 assert.deepEqual([r.manifests,r.capturedInManifests,r.scanned,r.eligible,r.quoteRows,r.paidRequests],[1,2,2,2,6,0]);
 assert.deepEqual(r.rejected,{});assert.deepEqual(r.bySport,{NBA:{documents:2,quoteRows:6}});
 const x=r.records[0];
 assert.equal(x.archive_key,P+"/2026-12-15/06/NBA-evt00000001.json");assert.equal(x.archive_sha256,sha(bytes(doc("evt00000001"))));
 assert.equal(x.manifest_key,P+"/2026-12-15/06/manifest.json");assert.equal(x.provider,"The Odds API");
 assert.deepEqual(x.quotes[1],{bookmaker:"fanduel",market:"player_points",player_name:"Fixture Guard",line:24.5,over_price:1.87,under_price:1.9,source_updated_at:"2026-12-15T13:30:00Z"});
 for(const k of ["tier","payout","multiplier","offerId","platform"])assert.equal(x[k],undefined);
 assert.ok(a.seen.every(k=>k.startsWith(P+"/2026-12-15/")));
 assert.ok(!a.seen.includes(P+"/2026-12-15/06/NHL-evt00000009.json"));
});
test("quarantine by code: digest, manifest mismatch, clocks, books, markets, prices, lines and duplicates",async()=>{
 for(const [change,code] of [
  [d=>d.rows[0].overPrice=-110,"invalid_price"],[d=>d.rows[0].underPrice=1,"invalid_price"],[d=>d.rows[0].book="offshore","invalid_book"],
  [d=>d.rows[0].market="player_blocks","invalid_market"],[d=>d.rows[0].player=" Padded","invalid_player"],[d=>d.rows[0].line=24.555,"invalid_line"],
  [d=>d.rows[0].sourceUpdatedAt="2026-12-15T07:00:00Z","quote_clock"],[d=>d.rows[0].sourceUpdatedAt="2026-12-15T13:37:00Z","quote_clock"],
  [d=>d.rows.push(quote()),"duplicate_quote"],[d=>d.observedAt="2026-12-16T00:00:00Z","source_clock"],
  [d=>d.event.sport_key="icehockey_nhl","event_identity"],[d=>d.event.home_team="Away Club","event_teams"],
  [d=>d.requestedMarkets=["player_points","player_threes_made"],"requested_markets"],[d=>d.source="other","source_identity"],
  [d=>d.slot="09","source_identity"]
 ]){const d=doc("evt00000001");change(d);const r=await readBatch(archive([d]),{date:"2026-12-15",now});assert.equal(r.rejected[code],1,code);assert.equal(r.eligible,0);}
 const t=await readBatch(archive([doc("evt00000001")],{tamper:(e,m)=>m.set(e[0].key,bytes({...doc("evt00000001"),rows:[quote()]}))}),{date:"2026-12-15",now});
 assert.equal(t.rejected.archive_digest,1);
 const n=await readBatch(archive([doc("evt00000001")],{tamper:e=>e[0].rows=2}),{date:"2026-12-15",now});assert.equal(n.rejected.row_count,1);
 const k=await readBatch(archive([doc("evt00000001")],{tamper:e=>e[0].key=P+"/2026-12-14/06/NBA-evt00000001.json"}),{date:"2026-12-15",now});assert.equal(k.rejected.manifest_mismatch,1);
 const f=await readBatch(archive([doc("evt00000001",{observedAt:"2026-12-15T21:00:00Z"})]),{date:"2026-12-15",now});assert.equal(f.rejected.source_clock,1);
});
test("batch bounds, both slots, missing manifests and invalid dates",async()=>{
 const m6=archive([doc("evt00000001"),doc("evt00000003")]),m9=archive([doc("evt00000002",{slot:"09"})],{slot:"09"});
 const a={read:async k=>(await m6.read(k))??(await m9.read(k))};
 const r=await readBatch(a,{date:"2026-12-15",offset:1,limit:1,now});
 assert.deepEqual([r.manifests,r.capturedInManifests,r.scanned,r.nextOffset,r.records[0].archive_key],[2,3,1,2,P+"/2026-12-15/06/NBA-evt00000003.json"]);
 const all=await readBatch(a,{date:"2026-12-15",now});assert.deepEqual(all.records.map(x=>x.capture_slot),["06","06","09"]);
 const none=await readBatch({read:async()=>null},{date:"2026-12-14",now});assert.deepEqual([none.manifests,none.eligible],[0,0]);
 await assert.rejects(readBatch(a,{date:"2026-12-15",limit:101}),/invalid_batch/);
 await assert.rejects(readBatch(a,{date:"2026-02-30"}),/invalid_batch/);
 await assert.rejects(readBatch(a,{date:"2026-12-15",offset:-1}),/invalid_batch/);
});
