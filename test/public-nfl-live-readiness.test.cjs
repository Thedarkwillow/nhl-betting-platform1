"use strict";
const t=require("node:test"),a=require("node:assert/strict");
const {audit,guard}=require("../scripts/report-public-nfl-live-readiness.cjs");
const {sha}=require("../scripts/morning-board-identity-join.cjs");
const {build}=require("../scripts/report-nfl-live-prop-readiness.cjs");
const at="2026-11-29T19:00:00Z",date="2026-11-29",raw=x=>Buffer.from(JSON.stringify(x));
const vault=entries=>({read:async key=>entries.get(key)??null});
t("no input is explicitly not ready and preserves no-release invariant",async()=>{
 const r=await audit(vault(new Map()),at);
 a.equal(r.status,"not_ready_unverified_live_inputs");a.equal(r.rowsAudited,0);a.equal(r.bookableApproved,0);
 a.ok(r.boards.every(x=>x.status==="no_scheduled_partner_receipt"));
 a.ok(r.injuryReports.every(x=>x.status==="no_official_injury_receipt"));
 a.throws(()=>guard({...build({now:at}),bookableApproved:1}),/unsafe/);
 a.throws(()=>guard({...build({now:at}),rowsAudited:1}),/unsafe/);
});
t("digest-matched partner and negative injury evidence are counts only, never active or app proof",async()=>{
 const slot="09",runId="99",cron="3 9 * * *",observedAt="2026-11-29T17:08:00Z",readbackAt="2026-11-29T17:09:00Z",
  prefix="morning/"+date+"/"+slot+"/partner-prizepicks/NFL";
 const b=raw({kind:"original_partner_projection_snapshot_v1",source:"partner-api.prizepicks.com",sport:"NFL",
  observedAt,schedule:{runId,cron},rows:Array(1000).fill(["restricted"])});
 const inj=raw({kind:"restricted_nfl_official_pregame_status_v1",missingIsActive:false,lineupsConfirmed:false,
  sources:[{url:"https://www.nfl.com/news/nfl-week-12-injury-report-2026-season",capturedAt:observedAt,sha256:"a".repeat(64)}],
  rows:[{eventId:"2026_12_ARI_KC",playerId:"00-0034567",reportedAt:observedAt,status:"questionable",startAt:"2026-11-29T22:00:00Z"}]});
 const p="morning/nfl-official-availability-v1/"+date+"/8";
 const m=new Map([[prefix+".json",b],[prefix+"-scheduled-receipt.json",raw({kind:"scheduled_direct_partner_scope_receipt_v1",
  runId,cron,observedAt,readbackAt,slot,date,sport:"NFL",count:1000,sha256:sha(b)})],[p+"/"+sha(inj)+".json",inj],
  [p+"/receipt.json",raw({kind:"nfl_official_availability_archive_receipt_v1",readbackAt,sha256:sha(inj)})]]);
 const r=await audit(vault(m),at);
 a.equal(r.boards[1].partnerRows,1000);a.equal(r.injuryReports[1].upcomingInjuryRows,1);
 a.equal(r.verifiedFullActiveRoster,false);a.equal(r.authenticatedAppOffers,0);a.equal(r.payoutExpectedValue,null);
 a.ok(!JSON.stringify(r).includes("0034567"));a.ok(!JSON.stringify(r).includes('"restricted"'));
 m.set(prefix+".json",raw({}));a.equal((await audit(vault(m),at)).boards[1].status,"receipt_unverified");
});
