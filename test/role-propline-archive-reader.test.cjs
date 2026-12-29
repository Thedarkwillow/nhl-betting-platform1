"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const R=require("../scripts/role-propline-archive-reader.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex"),json=x=>Buffer.from(JSON.stringify(x));
const at="2026-12-23T19:35:00Z",obs="2026-12-23T19:32:00Z",retainedAt="2026-12-23T19:33:00Z",startAt="2026-12-23T23:30:00Z";
const lineup="morning/propline-lineups-v1/NBA/2026-12-23/19/30",injury=lineup.replace("lineups","injuries");
const row={sport:"NBA",eventId:"22600123",playerId:"1",team:"AAA",observedAt:obs,reportedAt:obs,startAt,identityDigests:["a".repeat(64),"b".repeat(64)]};
function fixture(){
 const m=new Map(),put=(k,lane,rows)=>{
  const raw=json({fixture:lane}),sourceDigest=sha(raw);
  const packet=json({kind:"restricted_propline_"+lane+"s_v1",sport:"NBA",sourceUrl:"https://api.prop-line.com/v1/sports/basketball_nba/"+lane+"s",sourceDigest,positiveParticipationVerified:false,observedAt:obs,rows}),digest=sha(packet);
  m.set(k+"/raw-"+sourceDigest+".json",raw);m.set(k+"/"+digest+".json",packet);
  m.set(k+"/receipt.json",json({kind:"restricted_propline_"+lane+"_receipt_v1",digest,retainedAt}));
  return {packet:k+"/"+digest+".json",raw:k+"/raw-"+sourceDigest+".json"};
 };
 // The production names use plural injuries and singular injury receipt.
 const l=put(lineup,"lineup",[{...row,providerStatus:"confirmed",kind:"nba_published_starter"}]);
 const raw=json({fixture:"injury"}),sourceDigest=sha(raw),packet=json({kind:"restricted_propline_injuries_v1",sport:"NBA",sourceUrl:"https://api.prop-line.com/v1/sports/basketball_nba/injuries",sourceDigest,positiveParticipationVerified:false,observedAt:obs,rows:[{...row,playerId:"2",providerStatus:"reported",kind:"out",reportScope:"nba_official_game_injury_report"}]}),digest=sha(packet);
 const i={packet:injury+"/"+digest+".json",raw:injury+"/raw-"+sourceDigest+".json"};
 m.set(i.packet,packet);m.set(i.raw,raw);m.set(injury+"/receipt.json",json({kind:"restricted_propline_injury_receipt_v1",digest,retainedAt}));
 return {m,l,i,a:{read:async k=>m.get(k)??null}};
}
test("both independent verified archives remain available",async()=>{
 const {a}=fixture();assert.deepEqual((await R.read(a,"NBA",at)).map(x=>x.kind),["nba_published_starter","out"]);
});
test("a corrupt lineup archive cannot erase an independently verified adverse injury",async()=>{
 const {m,l,a}=fixture();m.set(l.packet,Buffer.from("corrupt"));
 const rows=await R.read(a,"NBA",at);
 assert.deepEqual(rows.map(x=>[x.playerId,x.kind]),[["2","out"]]);
});
test("a corrupt lineup raw receipt cannot erase an independently verified adverse injury",async()=>{
 const {m,l,a}=fixture();m.set(l.raw,Buffer.from("corrupt"));
 assert.deepEqual((await R.read(a,"NBA",at)).map(x=>x.kind),["out"]);
});
test("a corrupt injury archive still withholds positive lineup evidence",async()=>{
 const {m,i,a}=fixture();m.set(i.packet,Buffer.from("corrupt"));
 await assert.rejects(R.read(a,"NBA",at),/propline_injury_digest/);
});
test("a later source receipt is never used for an earlier fresh offer",async()=>{
 const {a}=fixture();assert.deepEqual(await R.read(a,"NBA","2026-12-23T19:30:00Z"),[]);
});


test("counts separate late receipt from missing slot and accepted source rows",async()=>{
 const {a}=fixture(),d={};
 assert.deepEqual(await R.read(a,"NBA","2026-12-23T19:30:00Z",{diagnostics:d}),[]);
 assert.equal(d.propLineLineupReceiptLate,1);assert.equal(d.propLineInjuryReceiptLate,1);
 assert.equal(d.propLineLineupReceiptMissing,6);assert.equal(d.propLineInjuryReceiptMissing,6);
 const good={};const rows=await R.read(a,"NBA",at,{diagnostics:good});
 assert.equal(rows.length,2);assert.equal(good.propLineLineupReceiptVerified,1);assert.equal(good.propLineInjuryReceiptVerified,1);
 assert.equal(good.propLineLineupSourceRows,1);assert.equal(good.propLineLineupConfirmedRows,1);
 assert.equal(good.propLineLineupAdmittedRows,1);assert.equal(good.propLineInjurySourceRows,1);
 assert.equal(good.propLineInjuryAdmittedRows,1);assert.equal(good.propLineInjuryOfficialGameRows,1);
 assert.equal(good.propLineLineupExplicitPregameRosterRows,0);
});
test("expected lineup rows are counted but never promoted",async()=>{
 const {a,m,l}=fixture(),d={};
 const p=JSON.parse(m.get(l.packet));p.rows[0].providerStatus="expected";
 const packet=json(p),digest=sha(packet);m.set(lineup+"/"+digest+".json",packet);m.set(lineup+"/receipt.json",json({kind:"restricted_propline_lineup_receipt_v1",digest,retainedAt}));
 assert.deepEqual((await R.read(a,"NBA",at,{diagnostics:d})).map(x=>x.kind),["out"]);
 assert.equal(d.propLineLineupExpectedRows,1);assert.equal(d.propLineLineupConfirmedRows,0);
 assert.equal(d.propLineLineupAdmittedRows,0);assert.equal(d.propLineLineupReceiptVerified,1);
});
test("digest and transport failures stay distinct; adverse archive independent",async()=>{
 const {a,m,l,i}=fixture(),d={};m.set(l.raw,Buffer.from("corrupt"));
 assert.deepEqual((await R.read(a,"NBA",at,{diagnostics:d})).map(x=>x.kind),["out"]);
 assert.equal(d.propLineLineupRawDigestInvalid,1);assert.equal(d.propLineLineupReadFailed,1);assert.equal(d.propLineInjuryAdmittedRows,1);
 const e={},transport={read:async k=>{if(k===i.packet)throw Error("secret internal");return a.read(k);}};
 await assert.rejects(R.read(transport,"NBA",at,{diagnostics:e}),/secret internal/);
 assert.equal(e.propLineInjuryArchiveReadFailed,1);assert.equal(e.propLineCombinedWithheld,1);assert.ok(!JSON.stringify(e).includes("secret"));
});

test("invalid and stale receipt metadata remain excluded with separate counts",async()=>{
 const {a,m}=fixture(),d={};
 const l=JSON.parse(m.get(lineup+"/receipt.json"));l.retainedAt="2026-12-23T18:00:00Z";m.set(lineup+"/receipt.json",json(l));
 const i=JSON.parse(m.get(injury+"/receipt.json"));i.digest="invalid";m.set(injury+"/receipt.json",json(i));
 assert.deepEqual(await R.readPrimaryLineups(a,"NBA",at,{diagnostics:d}),[]);
 await assert.rejects(R.readInjuries(a,"NBA",at,{diagnostics:d}),/propline_injury_receipt_invalid/);
 assert.equal(d.propLineLineupReceiptStale,1);assert.equal(d.propLineInjuryReceiptInvalid,1);
 assert.equal(d.propLineLineupReceiptMissing,6);assert.equal(d.propLineInjuryReceiptMissing,undefined);
 await assert.rejects(R.read(a,"NBA",at),/propline_injury_receipt_invalid/);
});

test("verified expected starters remain a detached projection input, withheld on corrupt injury",async()=>{
 const {a,m,l,i}=fixture(),projectedRows=[];
 const p=JSON.parse(m.get(l.packet));
 p.rows=[{...row,providerStatus:"expected",providerRole:"starter",kind:null,role:null,positivePregameRosterVerified:false,positiveParticipationVerified:false}];
 const packet=json(p),digest=sha(packet);m.set(lineup+"/"+digest+".json",packet);m.set(lineup+"/receipt.json",json({kind:"restricted_propline_lineup_receipt_v1",digest,retainedAt}));
 assert.deepEqual((await R.read(a,"NBA",at,{projectedRows})).map(x=>x.kind),["out"]);
 assert.equal(projectedRows.length,1);assert.equal(projectedRows[0].positiveParticipationVerified,false);assert.equal(projectedRows[0].digest,digest);
 const late=[];await R.read(a,"NBA","2026-12-23T19:30:00Z",{projectedRows:late});assert.deepEqual(late,[]);
 m.set(i.packet,Buffer.from("corrupt"));
 const blocked=[];await assert.rejects(R.read(a,"NBA",at,{projectedRows:blocked}),/propline_injury_digest/);assert.deepEqual(blocked,[]);
});

test("verified receipt reports exact first row rejection stages for confirmed lineup and adverse injury",async()=>{
 const {a,m,l,i}=fixture(),d={};
 function rewrite(k,old,extra){
  const p=JSON.parse(m.get(old.packet));const good=p.rows[0];
  p.rows=[good,...extra.map(x=>({...good,...x}))];
  const b=json(p),digest=sha(b);m.set(k+"/"+digest+".json",b);
  const r=JSON.parse(m.get(k+"/receipt.json"));m.set(k+"/receipt.json",json({...r,digest}));
 }
 const invalid=[
  {sport:"NHL"},{providerStatus:"expected"},{kind:"unknown"},
  {identityDigests:["a".repeat(64),"a".repeat(64)]},
  {observedAt:"2026-12-23T19:31:00Z"},{reportedAt:"2026-12-23T19:33:00Z"},
  {startAt:"invalid"},{startAt:"2026-12-23T19:47:00Z"},{startAt:"2026-12-23T19:49:00Z"}
 ];
 rewrite(lineup,l,invalid);
 rewrite(injury,i,[...invalid,{reportScope:"unknown"}]);
 const rows=await R.read(a,"NBA",at,{diagnostics:d});
 assert.deepEqual(rows.map(x=>x.kind),["nba_published_starter","out"]);
 for(const lane of ["Lineup","Injury"]){
  for(const reason of ["SportMismatch","StatusExcluded","KindExcluded","IdentityUnverified","ObservationMismatch","ReportClockUnverified","GameClockInvalid","ReceiptCutoff","AsOfCutoff"])
   assert.equal(d["propLine"+lane+"Row"+reason],1,reason);
  assert.equal(d["propLine"+lane+"AdmittedRows"],1);
 }
 assert.equal(d.propLineInjuryRowScopeExcluded,1);
 assert.equal(d.propLineLineupSourceRows,10);
 assert.equal(d.propLineInjurySourceRows,11);
});

test("NFL verified packets retain the separate NFL identity requirement before any clock check",async()=>{
 const {a,m,l,i}=fixture(),d={};
 for(const [k,old] of [[lineup,l],[injury,i]]){
  const p=JSON.parse(m.get(old.packet));const raw=m.get(old.raw);
  const key=k.replace("/NBA/","/NFL/");
  p.sport="NFL";p.sourceUrl=p.sourceUrl.replace("basketball_nba","football_nfl");
  const good={...p.rows[0],sport:"NFL",kind:k===lineup?"announced_starter":"out",nflIdentityDigest:"c".repeat(64)};
  p.rows=[good,{...good,nflIdentityDigest:null,startAt:"invalid"}];
  const b=json(p),digest=sha(b);m.set(key+"/"+digest+".json",b);m.set(key+"/raw-"+p.sourceDigest+".json",raw);
  const r=JSON.parse(m.get(k+"/receipt.json"));m.set(key+"/receipt.json",json({...r,digest}));
 }
 assert.deepEqual((await R.read(a,"NFL",at,{diagnostics:d})).map(r=>r.kind),["announced_starter","out"]);
 assert.equal(d.propLineLineupRowNFLIdentityUnverified,1);
 assert.equal(d.propLineInjuryRowNFLIdentityUnverified,1);
 assert.equal(d.propLineLineupRowGameClockInvalid,undefined);
});

function crossBoundary(asOf="2026-12-23T20:45:00Z",{observed="2026-12-23T19:30:01Z",retained="2026-12-23T19:30:03Z"}={}){
 const {m,a,l,i}=fixture();
 for(const [k,old] of [[lineup,l],[injury,i]]){
  const dest=k.replace("/19/30","/19/15"),p=JSON.parse(m.get(old.packet)),raw=m.get(old.raw),r=JSON.parse(m.get(k+"/receipt.json"));
  p.observedAt=observed;p.rows=p.rows.map(x=>({...x,observedAt:observed,reportedAt:observed}));
  const b=json(p),digest=sha(b);m.delete(k+"/receipt.json");
  m.set(dest+"/"+digest+".json",b);m.set(dest+"/raw-"+p.sourceDigest+".json",raw);
  m.set(dest+"/receipt.json",json({...r,digest,retainedAt:retained}));
 }
 return {a,m,asOf};
}
test("fresh lineup and injury receipts that crossed their capture slot boundary stay discoverable within the existing 75-minute clock",async()=>{
 const {a,asOf}=crossBoundary(),d={};
 assert.deepEqual((await R.read(a,"NBA",asOf,{diagnostics:d})).map(x=>x.kind),["nba_published_starter","out"]);
 assert.equal(d.propLineLineupReceiptVerified,1);assert.equal(d.propLineInjuryReceiptVerified,1);
 const legacy=require("../scripts/collect-propline-lineups.cjs");
 assert.deepEqual((await legacy.read(a,"NBA",asOf)).map(x=>x.kind),["nba_published_starter"]);
});
test("an extra boundary slot must not revive a receipt or source observation older than 75 minutes",async()=>{
 for(const options of [
  {observed:"2026-12-23T19:29:58Z",retained:"2026-12-23T19:29:59Z"},
  {observed:"2026-12-23T19:29:59Z",retained:"2026-12-23T19:30:03Z"}
 ]){
  const {a,asOf}=crossBoundary(undefined,options);
  assert.deepEqual(await R.read(a,"NBA",asOf),[]);
  assert.deepEqual(await require("../scripts/collect-propline-lineups.cjs").read(a,"NBA",asOf),[]);
 }
});

test("a valid newer empty lineup or injury receipt supersedes the boundary observation",async()=>{
 const {a,m,asOf}=crossBoundary();
 for(const k of [lineup,injury]){
  const old=k.replace("/19/30","/19/15"),r=JSON.parse(m.get(old+"/receipt.json")),p=JSON.parse(m.get(old+"/"+r.digest+".json")),latest=k.replace("/19/30","/20/45");
  p.rows=[];p.observedAt=asOf;const b=json(p),digest=sha(b);
  m.set(latest+"/"+digest+".json",b);m.set(latest+"/raw-"+p.sourceDigest+".json",m.get(old+"/raw-"+p.sourceDigest+".json"));
  m.set(latest+"/receipt.json",json({...r,digest,retainedAt:asOf}));
 }
 assert.deepEqual(await R.read(a,"NBA",asOf),[]);
 assert.deepEqual(await require("../scripts/collect-propline-lineups.cjs").read(a,"NBA",asOf),[]);
});

test("boundary discovery cannot admit a legacy lineup with damaged raw source evidence",async()=>{
 const {a,m,asOf}=crossBoundary(),k=lineup.replace("/19/30","/19/15"),r=JSON.parse(m.get(k+"/receipt.json")),p=JSON.parse(m.get(k+"/"+r.digest+".json"));
 m.set(k+"/raw-"+p.sourceDigest+".json",Buffer.from("corrupted"));
 assert.deepEqual((await R.read(a,"NBA",asOf)).map(x=>x.kind),["out"]);
 await assert.rejects(require("../scripts/collect-propline-lineups.cjs").read(a,"NBA",asOf),/propline_raw_digest/);
});

test("an invalid newer lineup receipt cannot revive an older starter or erase independent adverse injury",async()=>{
 const {a,m}=fixture(),d={},latest=lineup.replace("/19/30","/19/45");
 const receipt=JSON.parse(m.get(lineup+"/receipt.json"));m.set(latest+"/receipt.json",json({...receipt,digest:"invalid",retainedAt:"2026-12-23T19:46:00Z"}));
 const cutoff="2026-12-23T19:50:00Z";
 assert.deepEqual((await R.read(a,"NBA",cutoff,{diagnostics:d})).map(x=>x.kind),["out"]);
 assert.equal(d.propLineLineupReceiptInvalid,1);assert.equal(d.propLineLineupReadFailed,1);
 await assert.rejects(require("../scripts/collect-propline-lineups.cjs").read(a,"NBA",cutoff),/propline_lineup_receipt_invalid/);
});
test("an invalid newer injury receipt withholds the combined positive evidence rather than reviving older reports",async()=>{
 const {a,m}=fixture(),d={},latest=injury.replace("/19/30","/19/45"),receipt=JSON.parse(m.get(injury+"/receipt.json"));
 m.set(latest+"/receipt.json",json({...receipt,digest:"invalid",retainedAt:"2026-12-23T19:46:00Z"}));
 await assert.rejects(R.read(a,"NBA","2026-12-23T19:50:00Z",{diagnostics:d}),/propline_injury_receipt_invalid/);
 assert.equal(d.propLineInjuryReceiptInvalid,1);assert.equal(d.propLineCombinedWithheld,1);
});
test("a valid newer receipt retained after the original cutoff still permits the earlier as-issued receipt",async()=>{
 const {a,m}=fixture(),d={},cutoff="2026-12-23T19:50:00Z";
 for(const k of [lineup,injury]){
  const receipt=JSON.parse(m.get(k+"/receipt.json"));
  m.set(k.replace("/19/30","/19/45")+"/receipt.json",json({...receipt,retainedAt:"2026-12-23T19:51:00Z"}));
 }
 assert.deepEqual((await R.read(a,"NBA",cutoff,{diagnostics:d})).map(x=>x.kind),["nba_published_starter","out"]);
 assert.equal(d.propLineLineupReceiptLate,1);assert.equal(d.propLineInjuryReceiptLate,1);
 assert.equal((await require("../scripts/collect-propline-lineups.cjs").read(a,"NBA",cutoff)).length,1);
});
