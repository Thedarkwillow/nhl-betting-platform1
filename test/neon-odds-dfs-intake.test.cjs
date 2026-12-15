"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const {readBatch}=require("../scripts/neon-odds-dfs-intake.cjs");
const now=Date.parse("2026-12-15T20:00:00Z"),obs="2026-12-15T14:06:20.407Z",start="2026-12-16T00:10:00Z";
const sha=b=>createHash("sha256").update(b).digest("hex");
const bytes=d=>Buffer.from(JSON.stringify(d)+"\n");
const P=slot=>"morning/2026-12-15/"+slot+"/odds-dfs-scheduled";
const id=n=>String(n).padStart(32,"a");
const quote=(o={})=>({book:"prizepicks",market:"player_points",player:"Fixture Guard",side:"Over",line:24.5,price:1.83,multiplier:null,sourceUpdatedAt:"2026-12-15T14:00:00Z",...o});
function doc(n,o={}){
 return {kind:"restricted_odds_dfs_event_v1",date:"2026-12-15",targetSlot:"06",observedAt:obs,source:"The Odds API",originalOfferIdsVerified:false,
  requestedMarkets:["player_points","player_rebounds"],quality:{identicalDuplicates:0,conflictingSelections:0},
  event:{id:id(n),sport_key:"basketball_nba",sport_title:"NBA",home_team:"Home Club",away_team:"Away Club",commence_time:start},
  rows:[quote(),quote({side:"Under"}),quote({book:"underdog",multiplier:1.03}),quote({market:"player_rebounds",line:8.5})],...o};
}
function archive(docs,{slot="06",sport="NBA",extra=[],tamper,run={}}={}){
 const m=new Map(),events=[];
 for(const d of docs){
  const b=bytes(d),root=P(slot)+"/"+sport+"/"+d.event.id;m.set(root+".json",b);
  const p={kind:"odds_dfs_event_receipt_v1",date:"2026-12-15",targetSlot:slot,eventId:d.event.id,observedAt:d.observedAt,readbackAt:"2026-12-15T14:06:21Z",
   scheduledCaptureVerified:true,sha256:sha(b),rows:d.rows.length,prizepicks:d.rows.filter(r=>r.book==="prizepicks").length,underdog:d.rows.filter(r=>r.book==="underdog").length};
  m.set(root+"-receipt.json",bytes(p));
  events.push({sport,eventId:d.event.id,eventStartsAt:d.event.commence_time,...p,status:"captured",archiveReadbackVerified:true});
 }
 events.push(...extra);if(tamper)tamper(events,m);
 m.set(P(slot)+"/run-receipt.json",bytes({kind:"odds_api_dfs_scheduled_capture_v1",date:"2026-12-15",targetSlot:slot,archiveLane:"odds-dfs-scheduled",
  scheduledCaptureVerified:true,originalOfferIdsVerified:false,status:"dfs_source_observations_archived",events,...run}));
 const seen=[];return {m,seen,read:async k=>{seen.push(k);return m.get(k)??null;}};
}
test("run-receipt-listed documents only, digest-verified twice, exact quotes with provenance and no native-offer fields",async()=>{
 const a=archive([doc(2),doc(1)],{extra:[{sport:"NBA",eventId:id(9),status:"quota_or_provider_stop"},{sport:"NBA",eventId:id(8),status:"captured",archiveReadbackVerified:false}]});
 const r=await readBatch(a,{date:"2026-12-15",now});
 assert.deepEqual([r.runReceipts,r.archivedInReceipts,r.scanned,r.eligible,r.quoteRows,r.paidRequests],[1,2,2,2,8,0]);
 assert.deepEqual(r.rejected,{});assert.deepEqual(r.bySport,{NBA:{documents:2,quoteRows:8}});
 const x=r.records[0],root=P("06")+"/NBA/"+id(1);
 assert.equal(x.archive_key,root+".json");assert.equal(x.archive_sha256,sha(bytes(doc(1))));assert.equal(x.receipt_key,root+"-receipt.json");
 assert.equal(x.run_receipt_key,P("06")+"/run-receipt.json");assert.equal(x.run_receipt_sha256,sha(a.m.get(P("06")+"/run-receipt.json")));
 assert.deepEqual([x.prizepicks_rows,x.underdog_rows,x.native_offer_verified,x.provider],[3,1,false,"The Odds API"]);
 assert.deepEqual(x.quotes[2],{provider_book:"underdog",market:"player_points",player_name:"Fixture Guard",side:"Over",line:24.5,price:1.83,multiplier:1.03,source_updated_at:"2026-12-15T14:00:00Z"});
 for(const k of ["tier","payout","offerId","platform","originalOfferId"])assert.equal(x[k],undefined);
 assert.ok(a.seen.every(k=>k.startsWith("morning/2026-12-15/")));
 assert.ok(!a.seen.some(k=>k.includes(id(9))||k.includes(id(8))));
});
test("quarantine by code: digests, receipts, clocks, books, sides, markets, prices, lines and duplicates",async()=>{
 for(const [change,code] of [
  [d=>d.rows[0].price=0,"invalid_price"],[d=>d.rows[0].multiplier=-1,"invalid_price"],[d=>d.rows[0].book="draftkings","invalid_book"],
  [d=>d.rows[0].side="Higher","invalid_side"],[d=>d.rows[0].market="player_blocks","invalid_market"],[d=>d.rows[0].player=" Padded","invalid_player"],
  [d=>d.rows[0].line=24.555,"invalid_line"],[d=>d.rows[0].sourceUpdatedAt="2026-12-15T13:00:00Z","quote_clock"],
  [d=>d.rows[0].sourceUpdatedAt="2026-12-15T14:07:00Z","quote_clock"],[d=>d.rows.push(quote()),"duplicate_quote"],
  [d=>d.event.sport_key="icehockey_nhl","event_identity"],[d=>d.event.home_team="Away Club","event_teams"],
  [d=>d.requestedMarkets=["player_points","Rebounds"],"requested_markets"],[d=>d.source="other","source_identity"],
  [d=>d.originalOfferIdsVerified=true,"source_identity"],[d=>d.targetSlot="09","source_identity"],[d=>d.event.commence_time="2026-12-15T14:00:00Z","source_clock"]
 ]){const d=doc(1);change(d);const r=await readBatch(archive([d]),{date:"2026-12-15",now});assert.equal(r.rejected[code],1,code);assert.equal(r.eligible,0);}
 const t=await readBatch(archive([doc(1)],{tamper:(e,m)=>m.set(P("06")+"/NBA/"+id(1)+".json",bytes({...doc(1),rows:[quote()]}))}),{date:"2026-12-15",now});
 assert.equal(t.rejected.archive_digest,1);
 const s=await readBatch(archive([doc(1)],{tamper:e=>e[0].sha256="f".repeat(64)}),{date:"2026-12-15",now});assert.equal(s.rejected.receipt_mismatch,1);
 const n=await readBatch(archive([doc(1)],{tamper:e=>e[0].rows=3}),{date:"2026-12-15",now});assert.equal(n.rejected.receipt_mismatch,1);
 const g=await readBatch(archive([doc(1)],{tamper:(e,m)=>m.delete(P("06")+"/NBA/"+id(1)+"-receipt.json")}),{date:"2026-12-15",now});assert.equal(g.rejected.receipt_missing,1);
 const f=await readBatch(archive([doc(1,{observedAt:"2026-12-15T21:00:00Z"})]),{date:"2026-12-15",now});assert.equal(f.rejected.source_clock,1);
 for(const run of [{scheduledCaptureVerified:false},{status:"no_dfs_archive_verified"},{archiveLane:"odds-dfs"}]){
  const u=await readBatch(archive([doc(1)],{run}),{date:"2026-12-15",now});assert.deepEqual([u.rejected.run_receipt_identity,u.eligible],[1,0]);}
});
test("batch bounds, both slots, esports titles, missing receipts and invalid dates",async()=>{
 const m6=archive([doc(1),doc(3)]),m9=archive([doc(2,{targetSlot:"09",event:{...doc(2).event,sport_key:"esports_cs2"}})],{slot:"09",sport:"CS2"});
 const a={read:async k=>(await m6.read(k))??(await m9.read(k))};
 const r=await readBatch(a,{date:"2026-12-15",offset:1,limit:1,now});
 assert.deepEqual([r.runReceipts,r.archivedInReceipts,r.scanned,r.nextOffset,r.records[0].archive_key],[2,3,1,2,P("06")+"/NBA/"+id(3)+".json"]);
 const all=await readBatch(a,{date:"2026-12-15",now});assert.deepEqual(all.records.map(x=>x.capture_slot+x.sport),["06NBA","06NBA","09CS2"]);
 assert.deepEqual(all.rejected,{});
 const none=await readBatch({read:async()=>null},{date:"2026-12-14",now});assert.deepEqual([none.runReceipts,none.eligible],[0,0]);
 await assert.rejects(readBatch(a,{date:"2026-12-15",limit:101}),/invalid_batch/);
 await assert.rejects(readBatch(a,{date:"2026-02-30"}),/invalid_batch/);
 await assert.rejects(readBatch(a,{date:"2026-12-15",offset:-1}),/invalid_batch/);
});
