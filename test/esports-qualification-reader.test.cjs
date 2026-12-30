"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto");
const E=require("../scripts/esports-qualification-reader.cjs");
const hash=x=>createHash("sha256").update(x).digest("hex");
const now=Date.parse("2026-12-12T00:00:00Z"),at="2026-12-11T16:00:00Z",start="2026-12-11T19:00:00Z";
const dotaTeams={teamId:1,opponentTeamId:2};
const dotaGradeProof={seriesId:51,leagueId:7,matchIds:[101,102],orderedProofDigest:"a".repeat(64),orderedReceiptDigest:"b".repeat(64)};
const readDotaOrder=async(_a,r)=>({proof:{kind:"restricted_dota_organizer_order_v1",providerEventId:r.providerEventId,startAt:r.startAt,...dotaTeams,seriesId:51,leagueId:7,sourceUrl:"https://blast.tv/dota/fixture",organizerEventId:"fixture",observedAt:"2026-12-11T22:00:00Z",terminal:true,maps:[{ordinal:1,matchId:101,startAt:"2026-12-11T19:05:00Z",endAt:"2026-12-11T19:40:00Z"},{ordinal:2,matchId:102,startAt:"2026-12-11T20:00:00Z",endAt:"2026-12-11T20:40:00Z"}]},proofDigest:dotaGradeProof.orderedProofDigest,receiptDigest:dotaGradeProof.orderedReceiptDigest,readbackAt:"2026-12-11T22:01:00Z"});
function fixture({sport="COD",row={},doc={},grade={},readback="2026-12-11T16:01:00Z",missing=false,duplicate=false,badDigest=false}={}){
 const base="morning/esports-"+sport.toLowerCase()+"-forecast-v1",store=new Map(),set=(k,x)=>store.set(k,Buffer.from(JSON.stringify(x)+"\n"));
 const offer={offerKey:"offer",tier:"standard",market:"kills",stat:"kills",line:10.5,maps:[1,2],startAt:start,forecast:{model:{pHigher:.6,pLower:.3},historicalFrequency:{pHigher:.5,pLower:.5}},...row,bp:{matchId:"match-1",playerId:"player-1",...(row.bp??{})}};
 const d={kind:"restricted_esports_pregame_forecast_v1",sport,platform:"PrizePicks",source:"partner-api.prizepicks.com",modelRevision:"a".repeat(16),forecastAt:at,rows:[offer],...doc};
 const raw=Buffer.from(JSON.stringify(d)+"\n"),key=base+"/2026-12-11/"+sport+"-"+(badDigest?"0".repeat(24):hash(raw).slice(0,24))+".json";
 store.set(key,raw);set(base+"/index/1.json",{key,at:readback});if(duplicate)set(base+"/index/2.json",{key,at:readback});
 if(!missing)set(base+"/grades/"+hash(key).slice(0,32)+".json",{kind:"restricted_esports_grade_v1",sport,forecastKey:key,gradedAt:"2026-12-11T23:00:00Z",results:[{offerKey:"offer",status:"graded",actual:12,outcome:"higher",source:sport==="COD"?"breakingpoint_match_games":"vlr_match_page",modeMatch:true,...grade}]});
 return {read:async k=>store.get(k)??null};
}
test("COD valid archive grades as a separate research-only model",async()=>{const r=await E.run(fixture(),{now});a.equal(r.coverage.COD.matched,1);a.equal(r.slices.length,1);a.equal(r.slices[0].qualified,false);a.equal(r.slices[0].frozen,false);a.equal(r.slices[0].model,"esports_model");a.equal(r.slices[0].brier,.11111);});
const vlr={doc:{vlrClock:"utc_from_eastern"},row:{bp:{matchStartAt:start}}};
test("Valorant example matches independently",async()=>{const r=await E.run(fixture({sport:"VALORANT",...vlr}),{now});a.equal(r.coverage.VALORANT.matched,1);a.equal(r.slices[0].sport,"VALORANT");});
for(const [name,opts,field] of [["late",{readback:"2026-12-11T18:55:00Z"},"late"],["missing grade",{missing:true},"missingGrade"],["wrong outcome",{grade:{outcome:"lower"}},"invalidEvidence"],["invalid digest",{badDigest:true},"invalidEvidence"],["no historical baseline",{row:{forecast:{model:{pHigher:.6,pLower:.3}}}},"missingBaseline"],["push",{grade:{outcome:"push",status:"graded"}},"nonDecided"]])test(name,async()=>{const r=await E.run(fixture(opts),{now});a.equal(r.coverage.COD[field],1);a.equal(r.slices.length,0);});
test("duplicate archive index is not double counted",async()=>{const r=await E.run(fixture({duplicate:true}),{now});a.equal(r.coverage.COD.matched,1);a.equal(r.coverage.COD.duplicates,1);a.equal(r.slices[0].rows,1);});
test("Dota 2 Underdog archive: offerId keys, opendota source; missing historical baseline is counted, not scored",async()=>{
 const base="morning/esports-forecast-v1",store=new Map(),set=(k,x)=>store.set(k,Buffer.from(JSON.stringify(x)+"\n"));
 const row=(extra)=>({offerId:"u1",providerEventId:"event-1",accountId:1,...dotaTeams,observedAt:"2026-12-11T15:59:00Z",market:"kills",maps:[1,2],line:10.5,startAt:start,tier:"standard",pHigher:.6,pLower:.35,...extra});
 const mk=(rows)=>{const d={kind:"restricted_esports_pregame_forecast_v1",sport:"DOTA2",platform:"Underdog",date:"2026-12-11",forecastAt:at,modelRevision:"b".repeat(16),rows};
  const raw=Buffer.from(JSON.stringify(d)+"\n"),key=base+"/2026-12-11/DOTA2-"+hash(raw).slice(0,24)+".json";store.set(key,raw);return key;};
 const k1=mk([row({historicalFrequency:{pHigher:.5,pLower:.5}})]);set(base+"/index/1.json",{key:k1,at:"2026-12-11T16:01:00Z"});
 set(base+"/grades/"+hash(k1).slice(0,32)+".json",{kind:"restricted_esports_grade_v1",forecastKey:k1,gradedAt:"2026-12-11T23:00:00Z",results:[{offerId:"u1",status:"graded",actual:12,outcome:"higher",source:"opendota",...dotaGradeProof}]});
 const k2=mk([row({offerId:"u2"})]);set(base+"/index/2.json",{key:k2,at:"2026-12-11T16:02:00Z"});
 set(base+"/grades/"+hash(k2).slice(0,32)+".json",{kind:"restricted_esports_grade_v1",forecastKey:k2,gradedAt:"2026-12-11T23:00:00Z",results:[{offerId:"u2",status:"graded",actual:12,outcome:"higher",source:"opendota",...dotaGradeProof}]});
 const legacy=await E.run({read:async k=>store.get(k)??null},{now});a.equal(legacy.coverage.DOTA2.matched,0);a.equal(legacy.coverage.DOTA2.orderUnverified,2);a.equal(legacy.coverage.DOTA2.legacyOrderMissingBaseline,1);
 const r=await E.run({read:async k=>store.get(k)??null},{now,readDotaOrder});
 a.equal(r.coverage.DOTA2.matched,1);a.equal(r.coverage.DOTA2.missingBaseline,1);a.equal(r.slices[0].platform,"Underdog");a.equal(r.slices[0].qualified,false);
 a.equal(r.coverage.CS2.documents,0);a.equal(r.coverage.CS2.rows,0);a.deepEqual(r.coverage.LOL,{status:"no_forecast_archive"});
});

test("COD mode mismatch is counted but never drops the forecast (no hindsight selection)",async()=>{
 const r=await E.run(fixture({grade:{modeMatch:false}}),{now});a.equal(r.coverage.COD.matched,1);a.equal(r.coverage.COD.modeMismatch,1);a.equal(r.coverage.COD.invalidEvidence,0);
});
test("rows without a tier form their own unlabelled_pre_tier group, never Standard",async()=>{
 const base="morning/esports-forecast-v1",store=new Map(),set=(k,x)=>store.set(k,Buffer.from(JSON.stringify(x)+"\n"));
 const d={kind:"restricted_esports_pregame_forecast_v1",sport:"DOTA2",platform:"Underdog",date:"2026-12-11",forecastAt:at,modelRevision:"b".repeat(16),
  rows:[{offerId:"u1",providerEventId:"event-1",accountId:1,...dotaTeams,observedAt:"2026-12-11T15:59:00Z",market:"kills",maps:[1,2],line:10.5,startAt:start,pHigher:.6,pLower:.35,historicalFrequency:{pHigher:.5,pLower:.5}}]};
 const raw=Buffer.from(JSON.stringify(d)+"\n"),key=base+"/2026-12-11/DOTA2-"+hash(raw).slice(0,24)+".json";store.set(key,raw);set(base+"/index/1.json",{key,at:"2026-12-11T16:01:00Z"});
 set(base+"/grades/"+hash(key).slice(0,32)+".json",{kind:"restricted_esports_grade_v1",forecastKey:key,gradedAt:"2026-12-11T23:00:00Z",results:[{offerId:"u1",status:"graded",actual:12,outcome:"higher",source:"opendota",...dotaGradeProof}]});
 const r=await E.run({read:async k=>store.get(k)??null},{now,readDotaOrder});a.equal(r.coverage.DOTA2.unlabelledTier,1);a.equal(r.slices[0].tier,"unlabelled_pre_tier");a.ok(r.slices.every(x=>x.tier!=="standard"));
});
test("Valorant clock gate (#1075): legacy Eastern clocks normalize; outside 90 min excluded before grades; malformed fails closed",async()=>{
 // Legacy document (no vlrClock): 14:00 stored as UTC is 14:00 Eastern = 19:00 UTC = offer start -> matched.
 let r=await E.run(fixture({sport:"VALORANT",row:{bp:{matchStartAt:"2026-12-11T14:00:00Z"}}}),{now});a.equal(r.coverage.VALORANT.matched,1);a.equal(r.coverage.VALORANT.clockExcluded,0);
 // Normalized document whose binding is 5 h off: excluded, and its prior graded result is never counted.
 r=await E.run(fixture({sport:"VALORANT",doc:{vlrClock:"utc_from_eastern"},row:{bp:{matchStartAt:"2026-12-11T14:00:00Z"}}}),{now});
 a.equal(r.coverage.VALORANT.clockExcluded,1);a.equal(r.coverage.VALORANT.matched,0);a.equal(r.slices.length,0);
 // Excluded rows are not missing grades.
 r=await E.run(fixture({sport:"VALORANT",missing:true,doc:{vlrClock:"utc_from_eastern"},row:{bp:{matchStartAt:"2026-12-11T09:00:00Z"}}}),{now});
 a.equal(r.coverage.VALORANT.missingGrade,0);a.equal(r.coverage.VALORANT.clockExcluded,1);
 // Malformed or missing clock fails closed.
 for(const bp of [{matchStartAt:"not a time"},{},undefined]){r=await E.run(fixture({sport:"VALORANT",row:{bp}}),{now});a.equal(r.coverage.VALORANT.clockInvalid,1);a.equal(r.coverage.VALORANT.matched,0);}
 // COD is unaffected by the Valorant clock rule.
 r=await E.run(fixture(),{now});a.equal(r.coverage.COD.clockExcluded,undefined);a.equal(r.coverage.COD.matched,1);
});

test("CS2 native archive is counted, and exact result remains research-only",async()=>{
 const r=await E.run(fixture({sport:"CS2",row:{providerGameId:"p-event",bp:{rule:"recent_team_rosters_exact_name",playerId:"123"}},grade:{source:"kaggle:ektarr/counter-strike-pro-matches",matchId:99,datasetVersion:16}}),{now});
 a.equal(r.coverage.CS2.documents,1);a.equal(r.coverage.CS2.matched,1);
 a.equal(r.slices[0].sport,"CS2");a.equal(r.slices[0].qualified,false);
 const pending=await E.run(fixture({sport:"CS2",missing:true}),{now});a.equal(pending.coverage.CS2.missingGrade,1);a.equal(pending.slices.length,0);
});
test("partial Dota receipts recover decided rows without settling pending siblings, and reject tampering",async()=>{
 const P=require("../scripts/esports-grade-row-receipts.cjs"),base="morning/esports-forecast-v1",store=new Map(),set=(k,x)=>store.set(k,Buffer.from(JSON.stringify(x)+"\n"));
 const q={offerId:"u1",providerEventId:"evt",accountId:1,...dotaTeams,observedAt:"2026-12-11T15:59:00Z",market:"kills",maps:[1,2],line:10.5,startAt:start,pHigher:.6,pLower:.35,historicalFrequency:{pHigher:.5,pLower:.5}};
 const d={kind:"restricted_esports_pregame_forecast_v1",sport:"DOTA2",platform:"Underdog",date:"2026-12-11",forecastAt:at,modelRevision:"b".repeat(16),rows:[q,{...q,offerId:"u2"}]};
 const raw=Buffer.from(JSON.stringify(d)+"\n"),key=base+"/2026-12-11/DOTA2-"+hash(raw).slice(0,24)+".json",arc={read:async k=>store.get(k)??null,putIfAbsent:async(k,b)=>{if(store.has(k))return false;store.set(k,b);return true;}};
 store.set(key,raw);set(base+"/index/1.json",{key,at:"2026-12-11T16:01:00Z"});
 const gradedAt="2026-12-11T23:00:00Z",result={offerId:"u1",status:"graded",actual:12,outcome:"higher",source:"opendota",...dotaGradeProof,resolvedAt:gradedAt};
 a.equal(await P.write(arc,{base,sport:"DOTA2",forecastKey:key,raw,row:q,result,gradedAt}),true);
 a.equal(await P.write(arc,{base,sport:"DOTA2",forecastKey:key,raw,row:q,result,gradedAt}),false);
 let r=await E.run(arc,{now,readDotaOrder});a.equal(r.coverage.DOTA2.matched,1);a.equal(r.coverage.DOTA2.missingGrade,1);a.equal(r.slices[0].tier,"unlabelled_pre_tier");
 const k=P.key(base,key,q.offerId),tampered=JSON.parse(store.get(k));tampered.identity.line=11.5;set(k,tampered);
 r=await E.run(arc,{now,readDotaOrder});a.equal(r.coverage.DOTA2.matched,0);a.equal(r.coverage.DOTA2.invalidEvidence,1);a.equal(r.slices.length,0);
});

test("native Dota Standard and alternate display tiers remain separate; one-sided and unpriced are excluded",async()=>{
 const base="morning/esports-forecast-v1",store=new Map(),set=(k,x)=>store.set(k,Buffer.from(JSON.stringify(x)+"\n"));
 const q={providerEventId:"evt",accountId:1,...dotaTeams,observedAt:"2026-12-11T15:59:00Z",market:"kills",maps:[1,2],line:10.5,startAt:start,pHigher:.6,pLower:.35,historicalFrequency:{pHigher:.5,pLower:.5}};
 const labels=["Standard","Underdog alternate","Underdog one-sided","Underdog unpriced"];
 const rows=labels.map((tier,i)=>({...q,offerId:"u"+i,tier}));
 const d={kind:"restricted_esports_pregame_forecast_v1",sport:"DOTA2",platform:"Underdog",date:"2026-12-11",forecastAt:at,modelRevision:"b".repeat(16),rows};
 const raw=Buffer.from(JSON.stringify(d)+"\n"),key=base+"/2026-12-11/DOTA2-"+hash(raw).slice(0,24)+".json";
 store.set(key,raw);set(base+"/index/1.json",{key,at:"2026-12-11T16:01:00Z"});
 set(base+"/grades/"+hash(key).slice(0,32)+".json",{kind:"restricted_esports_grade_v1",sport:"DOTA2",forecastKey:key,gradedAt:"2026-12-11T23:00:00Z",results:rows.map(x=>({offerId:x.offerId,status:"graded",actual:12,outcome:"higher",source:"opendota",...dotaGradeProof}))});
 const r=await E.run({read:async k=>store.get(k)??null},{now,readDotaOrder});
 a.equal(r.coverage.DOTA2.matched,2);a.equal(r.coverage.DOTA2.invalidEvidence,2);
 a.deepEqual(r.slices.map(x=>x.tier).sort(),["native_variant","standard"]);a.ok(r.slices.every(x=>!x.qualified));
});
test("CS2 results matched under a changed team id are held from full and partial grades",async()=>{
 const P=require("../scripts/esports-grade-row-receipts.cjs"),source="kaggle:ektarr/counter-strike-pro-matches";
 const row={providerGameId:"p-event",bp:{rule:"recent_team_rosters_exact_name",playerId:"123"}},grade={source,matchId:99,datasetVersion:16};
 const full=identity=>E.run(fixture({sport:"CS2",row,grade:{...grade,...(identity===undefined?{}:{teamIdentity:identity})}}),{now});
 for(const identity of [{rule:"r",changedTeamId:true},{rule:"r"},{rule:"r",changedTeamId:"no"}]){
  const r=await full(identity);a.deepEqual([r.coverage.CS2.changedTeamIdHeld,r.coverage.CS2.matched,r.coverage.CS2.invalidEvidence,r.slices.length],[1,0,0,0]);}
 for(const identity of [undefined,{rule:"r",changedTeamId:false}]){const r=await full(identity);a.deepEqual([r.coverage.CS2.changedTeamIdHeld,r.coverage.CS2.matched],[0,1]);}
 const partial=async changedTeamId=>{
  const base="morning/esports-cs2-forecast-v1",store=new Map(),arc={read:async k=>store.get(k)??null,putIfAbsent:async(k,b)=>{if(store.has(k))return false;store.set(k,b);return true;}};
  const seed=fixture({sport:"CS2",row,missing:true}),ix=await seed.read(base+"/index/1.json"),key=JSON.parse(ix).key,raw=await seed.read(key),offer=JSON.parse(raw).rows[0],gradedAt="2026-12-11T23:00:00Z";
  store.set(base+"/index/1.json",ix);store.set(key,raw);
  await P.write(arc,{base,sport:"CS2",forecastKey:key,raw,row:offer,gradedAt,result:{offerKey:"offer",status:"graded",actual:12,outcome:"higher",...grade,resolvedAt:gradedAt,teamIdentity:{rule:"r",changedTeamId}}});
  const {CS2:c}=(await E.run(arc,{now})).coverage;return [c.changedTeamIdHeld,c.matched,c.missingGrade];};
 a.deepEqual(await partial(true),[1,0,0]);a.deepEqual(await partial(false),[0,1,0]);
});

function lolFixture({offer={},row={},doc={},grade={},readback="2026-12-11T16:01:00Z",missingCapture=false,tamperedCapture=false,missingGrade=false,duplicateCapture=false,sport="LOL"}={}){
 const base="morning/esports-lol-forecast-v1",captureKey="morning/esports-partner-offers-v1/2026-12-11/0800-LOL.json",store=new Map();
 const set=(k,x)=>store.set(k,Buffer.from(JSON.stringify(x)+"\n"));
 const o={projectionId:"pj1",providerGameId:"game1",providerPlayerId:"player1",tier:"standard",market:"MAPS 1-2 Kills",stat:"kills",maps:[1,2],line:5.5,eventStartsAt:start,lineUpdatedAt:"2026-12-11T15:57:00Z",...offer};
 const cap={kind:"restricted_partner_esports_offer_capture_v1",title:"LOL",capturedAt:"2026-12-11T15:59:00Z",rows:duplicateCapture?[o,o]:[o]};
 const bytes=Buffer.from(JSON.stringify(cap)+"\n");
 if(!missingCapture)store.set(captureKey,tamperedCapture?Buffer.concat([bytes,Buffer.from(" ")]):bytes);
 const offerKey=hash(["LOL",o.projectionId,o.line,o.tier??""].join("|")).slice(0,32);
 const q={offerKey,projectionId:o.projectionId,providerGameId:o.providerGameId,providerPlayerId:o.providerPlayerId,tier:o.tier,market:o.market,stat:o.stat,maps:o.maps,line:o.line,startAt:o.eventStartsAt,lineUpdatedAt:o.lineUpdatedAt,capturedAt:cap.capturedAt,
 bp:{source:"grid",rule:"grid_fixture_current_rosters_exact_name",matchId:900,matchStartAt:start,playerId:11,teamId:1,opponentId:2,golggPlayerId:111},forecast:{model:{pHigher:.6,pLower:.3},historicalFrequency:{pHigher:.5,pLower:.5}},...row};
 const d={kind:"restricted_esports_pregame_forecast_v1",sport:"LOL",platform:"PrizePicks",source:"partner-api.prizepicks.com",captureKey,captureSha256:hash(bytes),modelRevision:"a".repeat(16),forecastAt:at,rows:[q],...doc};
 const raw=Buffer.from(JSON.stringify(d)+"\n"),key=base+"/2026-12-11/LOL-"+hash(raw).slice(0,24)+".json";
 store.set(key,raw);set(base+"/index/1.json",{key,at:readback});
 if(!missingGrade)set(base+"/grades/"+hash(key).slice(0,32)+".json",{kind:"restricted_esports_grade_v1",sport,forecastKey:key,gradedAt:"2026-12-11T23:00:00Z",results:[{offerKey,status:"graded",actual:7,outcome:"higher",source:"grid_series_state",resolvedAt:"2026-12-11T23:00:00Z",...grade}]});
 return {read:async k=>store.get(k)??null};
}
test("LoL prospectively frozen exact original offer and GRID final join into research-only slices",async()=>{
 const r=await E.run(lolFixture(),{now});a.equal(r.coverage.LOL.matched,1);const s=r.slices.find(s=>s.sport==="LOL");a.equal(s.qualified,false);a.equal(s.frozen,false);a.equal(s.tier,"standard");
});
for(const [name,options,field] of [
 ["absent original capture",{missingCapture:true},"originalOfferUnverified"],
 ["tampered original capture",{tamperedCapture:true},"originalOfferUnverified"],
 ["duplicated original offer",{duplicateCapture:true},"originalOfferUnverified"],
 ["changed original line",{row:{line:6.5}},"originalOfferUnverified"],
 ["changed original player",{row:{providerPlayerId:"other"}},"originalOfferUnverified"],
 ["changed ordered map scope",{row:{maps:[2,1]}},"originalOfferUnverified"],
 ["unproved GRID roster binding",{row:{bp:{source:"grid",rule:"guessed",matchId:900,matchStartAt:start,playerId:11,teamId:1,opponentId:2,golggPlayerId:111}}},"invalidEvidence"],
 ["late readback against actual GRID start",{readback:"2026-12-11T18:20:00Z",row:{bp:{source:"grid",rule:"grid_fixture_current_rosters_exact_name",matchId:900,matchStartAt:"2026-12-11T18:30:00Z",playerId:11,teamId:1,opponentId:2,golggPlayerId:111}}},"clockExcluded"],
 ["grade with wrong title",{sport:"CS2"},"invalidEvidence"],
 ["wrong final source",{grade:{source:"vlr_match_page"}},"invalidEvidence"],
 ["grade clock conflict",{grade:{resolvedAt:"2026-12-11T18:00:00Z"}},"invalidEvidence"],
 ["without a final grade",{missingGrade:true},"missingGrade"],
 ["without comparator",{row:{forecast:{model:{pHigher:.6,pLower:.3}}}},"missingBaseline"]
])test("LoL holds "+name,async()=>{const r=await E.run(lolFixture(options),{now});a.equal(r.coverage.LOL[field],1);a.equal(r.coverage.LOL.matched,0);a.ok(r.slices.every(s=>s.sport!=="LOL"));});

function cs2UdFixture({row={},doc={},grade=null,missingBoard=false,badBoard=false,readback="2026-12-11T16:01:00Z",duplicate=false,badDigest=false}={}){
 const base="morning/esports-cs2-underdog-forecast-v1",boardBase="morning/2026-12-11/06/underdog-native/scheduled",store=new Map(),bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),set=(k,x)=>store.set(k,bytes(x));
 const observedAt="2026-12-11T14:07:00Z",sourceDigest="b".repeat(64),source="https://api.underdogfantasy.com/v1/over_under_lines";
 const native={offerId:"offer-1",providerGameId:"event-1",providerEventId:"event-1",providerPlayerId:"player-1",native:{sourceMarket:"kills_on_maps_1_2",displayMarket:"Kills on Maps 1+2",player:"fixture",startAt:start,threshold:"10.5",lineType:"balanced",updatedAt:"2026-12-11T14:00:00Z",matchup:{sides:["Fixture A","Fixture B"]},sides:[{id:"h",side:"higher",payoutMultiplier:1},{id:"l",side:"lower",payoutMultiplier:1}]}};
 const b={kind:"restricted_underdog_native_research_v1",sport:"CS2",platform:"Underdog",source,date:"2026-12-11",slot:"06",trigger:"schedule",at:observedAt,httpDate:observedAt,sourceDigest,researchOnly:true,appAvailabilityVerified:false,rows:[native]};
 const rawBoard=bytes(b),boardSha256=hash(rawBoard);
 if(!missingBoard){set(boardBase+"/CS2-receipt.json",{kind:"underdog_scheduled_esports_observation_v1",sport:"CS2",date:"2026-12-11",slot:"06",at:observedAt,readbackAt:"2026-12-11T14:07:05Z",rows:1,archiveDigest:boardSha256,sourceDigest});store.set(boardBase+"/CS2-"+boardSha256+".json",badBoard?Buffer.concat([rawBoard,Buffer.from(" ")]):rawBoard);}
 const offerKey=hash(["CS2","Underdog",native.offerId,10.5].join("|")).slice(0,32),offer={offerKey,offerId:native.offerId,providerGameId:native.providerEventId,providerPlayerId:native.providerPlayerId,tier:"Standard",variant:{lineType:"balanced",multipliers:{higher:1,lower:1}},market:"kills",stat:"kills",maps:[1,2],line:10.5,startAt:start,lineUpdatedAt:native.native.updatedAt,capturedAt:observedAt,bp:{source:"kaggle:ektarr/counter-strike-pro-matches",rule:"underdog_two_team_rosters_exact_name_2_per_side",labelsMatched:2,playerId:"11",teamId:"1",opponentId:"2",datasetVersion:17},forecast:{model:{pHigher:.6,pLower:.3},historicalFrequency:{pHigher:.5,pLower:.5}},...row};
 const d={kind:"restricted_esports_pregame_forecast_v1",sport:"CS2",platform:"Underdog",source,boardSha256,boardObservedAt:observedAt,forecastAt:at,modelRevision:"c".repeat(64),rows:[offer],...doc},raw=bytes(d),key=base+"/2026-12-11/CS2-"+(badDigest?"0".repeat(24):hash(raw).slice(0,24))+".json";
 store.set(key,raw);set(base+"/index/1.json",{key,at:readback});if(duplicate)set(base+"/index/2.json",{key,at:readback});
 if(grade)set(base+"/grades/"+hash(key).slice(0,32)+".json",{kind:"restricted_esports_grade_v1",sport:"CS2",forecastKey:key,gradedAt:"2026-12-11T23:00:00Z",results:[{offerKey,status:"graded",source:"kaggle:ektarr/counter-strike-pro-matches",matchId:9,datasetVersion:18,resolvedAt:"2026-12-11T23:00:00Z",actual:12,outcome:"higher",teamIdentity:{changedTeamId:false},...grade}]});
 return {read:async k=>store.get(k)??null};
}
test("CS2 Underdog immutable original lane is reported separately but roster-only binding never becomes a scored exact event",async()=>{
 const r=await E.run(cs2UdFixture({grade:{},duplicate:true}),{now}),c=r.coverage.CS2.underdog;
 a.equal(r.coverage.CS2.rows,0);a.equal(c.documents,1);a.equal(c.rows,1);a.equal(c.duplicateDocuments,1);a.equal(c.originalOfferVerified,1);a.equal(c.unverifiedDecidedGrade,1);a.equal(c.eventAndOrderedMapProofMissing,1);a.equal(c.byTier.Standard,1);a.equal(c.matched,0);a.equal(r.slices.length,0);
});
test("CS2 Underdog distinguishes missing final receipt from unverified original source and late forecast",async()=>{
 const r=await E.run(cs2UdFixture(),{now}),c=r.coverage.CS2.underdog;a.equal(c.originalOfferVerified,1);a.equal(c.missingGrade,1);a.equal(c.eventAndOrderedMapProofMissing,1);
 for(const opts of [{missingBoard:true},{badBoard:true},{row:{line:11.5}},{row:{tier:"Underdog alternate"}},{row:{providerPlayerId:"wrong"}},{row:{maps:[2,1]}},{row:{startAt:"2026-12-11T19:01:00Z"}},{row:{variant:{lineType:"balanced",multipliers:{higher:1}}}}]){
  const x=await E.run(cs2UdFixture(opts),{now});a.equal(x.coverage.CS2.underdog.originalOfferUnverified,1);a.equal(x.coverage.CS2.underdog.eventAndOrderedMapProofMissing,0);a.equal(x.slices.length,0);
 }
 const late=await E.run(cs2UdFixture({readback:"2026-12-11T18:55:00Z"}),{now});a.equal(late.coverage.CS2.underdog.late,1);a.equal(late.coverage.CS2.underdog.originalOfferVerified,0);
});
test("CS2 Underdog rejects malformed archive or full revision and invalid grade evidence without touching PrizePicks",async()=>{
 for(const opts of [{badDigest:true},{doc:{modelRevision:"c".repeat(16)}}]){const r=await E.run(cs2UdFixture(opts),{now});a.equal(r.coverage.CS2.underdog.invalidEvidence,1);a.equal(r.slices.length,0);}
 const r=await E.run(cs2UdFixture({grade:{outcome:"lower"}}),{now});a.equal(r.coverage.CS2.underdog.invalidGradeEvidence,1);a.equal(r.coverage.CS2.underdog.unverifiedDecidedGrade,0);a.equal(r.slices.length,0);
});

test("CS2 Underdog malformed immutable entries are isolated from later valid documents and all scored slices",async()=>{
 const arc=cs2UdFixture(),base="morning/esports-cs2-underdog-forecast-v1",orig=await arc.read(base+"/index/1.json"),bytes=Buffer.from("null"),key=base+"/2026-12-11/CS2-"+hash(bytes).slice(0,24)+".json";
 const malformed=new Map([[base+"/index/1.json",Buffer.from("null")],[base+"/index/2.json",Buffer.from(JSON.stringify({key,at:"2026-12-11T16:01:00Z"}))],[key,bytes],[base+"/index/3.json",orig]]);
 const r=await E.run({read:async k=>malformed.has(k)?malformed.get(k):arc.read(k)},{now});
 a.equal(r.coverage.CS2.underdog.invalidEvidence,2);a.equal(r.coverage.CS2.underdog.originalOfferVerified,1);a.equal(r.slices.length,0);
 const gradeArc=cs2UdFixture({grade:{}}),ix=JSON.parse(await gradeArc.read(base+"/index/1.json")),gk=base+"/grades/"+hash(ix.key).slice(0,32)+".json",g=JSON.parse(await gradeArc.read(gk));g.results.push(null);
 const x=await E.run({read:async k=>k===gk?Buffer.from(JSON.stringify(g)):gradeArc.read(k)},{now});a.equal(x.coverage.CS2.underdog.invalidGradeEvidence,1);a.equal(x.coverage.CS2.underdog.unverifiedDecidedGrade,0);a.equal(x.slices.length,0);
});
