"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{sha}=require("../scripts/morning-board-identity-join.cjs");
const {inputs,mapRows,offerRows,plan,freeze,readFrame,gradeFrame,summarize,run}=require("../scripts/esports-public-paper.cjs");
const {TITLES}=require("../src/esports-research-v1.cjs");
const h="a".repeat(64),rev="b".repeat(40),clock="2026-11-30T17:36:00Z",captured="2026-11-30T17:30:00Z",start="2026-11-30T18:00:00Z";
function offer(title,platform){return {platform,title,offerId:"o",playerId:"p",teamId:"t",opponentId:"opp",seriesId:"future",market:"kills",maps:[1],line:3.5,tier:"Standard",ruleset:"r",ruleVersion:"v",sourceId:"s",sourceUrl:"https://example.test",sides:["Higher","Lower"],identityVerified:true,scopeVerified:true,originalPlatformOfferVerified:true,authorizedExportVerified:true,capturedAt:captured,seriesStartAt:start,edition:"BO7",mode:"Hardpoint"};}
function row(title,i){return {title,playerId:"p",teamId:"t",opponentId:"opp",seriesId:"past"+i,mapId:"m"+i,mapIndex:1,sourceId:"s",sourceUrl:"https://example.test",ruleset:"r",startAt:"2026-11-01T00:00:00Z",endAt:"2026-11-01T01:00:00Z",observedAt:"2026-11-01T02:00:00Z",exposure:30,exposureUnit:TITLES[title].unit,stats:{kills:4},final:true,participationVerified:true,professional:true,identityVerified:true,sourceAuthorized:true,officialFinalVerified:true,scoringContractVerified:true,sourceDocumentSha256:h,scheduleDispositionVerified:true,chronobreakResolved:true,forfeit:false,playedFullMap:true,overtimeIncluded:true,participationThresholdVerified:true,edition:"BO7",mode:"Hardpoint"};}
const packet=(rows,knownAt="2026-11-29T00:00:00Z")=>({doc:{kind:"authorized_esports_map_statistics_v1",sourceAuthorized:true,independentReviewVerified:true,sourceDocumentSha256:h,rows},digest:h,knownAt});
function store(){const m=new Map();return {m,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)};}
test("all five titles and both platforms freeze with exact authorized earlier history only",async()=>{
 for(const title of Object.keys(TITLES))for(const platform of ["PrizePicks","Underdog"]){
  const o=offer(title,platform),obs={offer:o,digest:h,knownAt:"2026-11-30T17:31:00Z"};
  const p=packet(Array.from({length:12},(_,i)=>row(title,i))),maps=mapRows([p]);
  const f=plan([obs],maps,[],clock,rev);a.equal(f.rows.length,1);a.equal(f.rows[0].frozenDirection,"Higher");
  a.equal(plan([obs],mapRows([{...p,knownAt:clock}]),[],clock,rev).rows.length,0);
  a.equal(plan([obs],maps,f.rows,clock,rev).rows.length,0);
  a.equal(plan([obs],maps,[],"2026-11-30T17:46:00Z",rev).rows.length,0);
  const s=store();a.equal(await freeze(s,f,"2026-11-30","09",()=>clock),"immutable_pregame_freeze_verified");
  const loaded=await readFrame(s,"2026-11-30","09");
  a.equal(gradeFrame(loaded.frame,loaded.receipt,maps,clock)[0].outcome,"pending");
  const final={...row(title,13),seriesId:"future",startAt:start,endAt:"2026-11-30T19:00:00Z",observedAt:"2026-11-30T19:01:00Z"};
  const end="2026-11-30T20:00:00Z";
  const results=mapRows([packet([final],end)]);
  a.equal(gradeFrame(f,loaded.receipt,results,end)[0].outcome,"correct");
  a.equal(gradeFrame(f,loaded.receipt,mapRows([packet([{...final,mapIndex:2}],end)]),end)[0].outcome,"pending");
  a.equal(gradeFrame(f,loaded.receipt,mapRows([packet([{...final,startAt:"2026-11-30T17:40:00Z"}],end)]),end)[0].outcome,"invalid_chronology");
  a.equal(summarize(gradeFrame(f,loaded.receipt,results,end)).find(x=>x.title===title&&x.platform===platform).correct,1);
 }
});
test("digest input readback and missing input are explicit; never infer no games",async()=>{
 const s=store(),p=await inputs(s,"maps",()=>clock);a.equal(p.status,"missing_authorized_manifest");
 const prefix="morning/esports-paper/v1/inputs/maps/",b=Buffer.from(JSON.stringify(packet([]).doc)),k=sha(b);
 s.m.set(prefix+k+".json",b);s.m.set(prefix+"latest.json",Buffer.from(JSON.stringify({kind:"restricted_esports_paper_input_index_v1",type:"maps",sha256:[k]})));
 const v=await inputs(s,"maps",()=>clock);a.equal(v.packets[0].knownAt,clock);
 a.equal((await inputs(s,"maps",()=>start)).packets[0].knownAt,clock);
 s.m.set(prefix+k+".json",Buffer.from("{}"));await a.rejects(()=>inputs(s,"maps",()=>start),/invalid_input_digest/);
 const x=await run(store(),{clock:()=>clock,mode:"grade"});a.equal(x.authorizedOffers,0);a.equal(x.daily.length,0);a.equal(x.noVerifiedFreezeScopesAreNotEmptyBoards,true);
});
test("original authorized export and exact map contract remain mandatory",()=>{
 const o=offer("CS2","PrizePicks"),doc={kind:"authorized_esports_original_offer_export_v1",authenticatedExportTransport:true,isDemo:false,sourceResponseSha256:h,platform:o.platform,capturedAt:captured,receivedAt:captured,rows:[o]};
 a.equal(offerRows([{doc,digest:h,knownAt:clock}]).length,1);
 a.equal(offerRows([{doc:{...doc,authenticatedExportTransport:false},digest:h,knownAt:clock}]).length,0);
 a.equal(mapRows([packet([{...row("CS2",0),participationThresholdVerified:false}])]).length,0);
});

test("authorized esports final manifest is read-only and exact-path scoped",async()=>{
 const {makeArchive}=require("../src/morning-r2-archive.cjs");
 const calls=[],client=async(url,opts)=>{calls.push([url,opts.method]);return new Response(null,{status:404});};
 const s=makeArchive({account:"a".repeat(32),bucket:"sample-bucket",access:"a".repeat(16),secret:"b".repeat(32)},{client});
 a.equal(await s.read("esports/authorized-finals/v1/latest.json",{missingOk:true}),null);
 a.equal(await s.read("esports/authorized-finals/v1/batches/"+h+".json",{missingOk:true}),null);
 await a.rejects(()=>s.putIfAbsent("esports/authorized-finals/v1/latest.json",Buffer.from("{}")),/r2_invalid_key/);
 await a.rejects(()=>s.read("esports/authorized-finals/v1/other.json"),/r2_invalid_key/);
 a.equal(calls.length,2);
});
