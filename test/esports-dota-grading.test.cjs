"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {settle}=require("../scripts/esports-dota-forecasts.cjs");
const P=(id,k,lh=100,teamId=1)=>({accountId:id,teamId,kills:k,deaths:2,assists:5,lastHits:lh});
const M=(id,series,iso,players,league=7,teams=[1,2])=>({matchId:id,seriesId:series,leagueId:league,startTime:iso,durationSeconds:2000,radiantTeamId:teams[0],direTeamId:teams[1],players:[...players,...Array.from({length:5-players.length},(_,i)=>P(100+i,1)),...Array.from({length:5},(_,i)=>P(200+i,1,100,2))]});
const proofFor=(r,ms,{terminal=true}={})=>({proof:{kind:"restricted_dota_organizer_order_v1",providerEventId:r.providerEventId,startAt:r.startAt,teamId:r.teamId,opponentTeamId:r.opponentTeamId,seriesId:ms[0].seriesId,leagueId:ms[0].leagueId,organizerEventId:"fixture-event",sourceUrl:"https://blast.tv/dota/fixture",observedAt:"2026-12-09T20:00:00Z",terminal,maps:ms.map((m,i)=>({ordinal:i+1,matchId:m.matchId,startAt:m.startTime,endAt:new Date(Date.parse(m.startTime)+m.durationSeconds*1000).toISOString()}))},proofDigest:"a".repeat(64),receiptDigest:"b".repeat(64),readbackAt:"2026-12-09T20:01:00Z"});

const row={offerId:"o",providerEventId:"event-A",market:"kills",maps:[1,2],line:9.5,startAt:"2026-12-09T15:00:00Z",accountId:11,teamId:1,opponentTeamId:2};
const now=Date.parse("2026-12-10T12:00:00Z");
test("one independently ordered series, exact listed maps; kills and fantasy",()=>{
 const ms=[M(2,50,"2026-12-09T15:55:00Z",[P(11,4)]),M(1,50,"2026-12-09T15:05:00Z",[P(11,7)]),M(3,50,"2026-12-09T16:50:00Z",[P(11,9)])];
 const order=proofFor(row,[ms[1],ms[0],ms[2]]);const g=settle(row,ms,{now,order});a.equal(g.status,"graded");a.equal(g.actual,11);a.equal(g.outcome,"higher");a.deepEqual(g.matchIds,[1,2]);
 const f=settle({...row,market:"underdogFantasyPoints",line:60.5},ms,{now,order});a.equal(f.actual,(7*3+10-2+2)+(4*3+10-2+2));
});
test("duplicates, time ties, missing order, missing maps and terminal proof fail closed",()=>{
 const a1=M(1,50,"2026-12-09T15:05:00Z",[P(11,7)]),a2=M(2,50,"2026-12-09T15:55:00Z",[P(11,4)]),a3=M(3,50,"2026-12-09T16:50:00Z",[P(11,9)]),ms=[a1,a2],order=proofFor(row,ms);
 a.equal(settle(row,[a1,a2,M(5,60,"2026-12-09T17:00:00Z",[P(11,1)])],{now,order}).reason,"ambiguous_series");
 a.equal(settle(row,[a1,a1],{now,order}).reason,"duplicate_or_invalid_match_id");
 a.equal(settle(row,[a1,{...a2,startTime:a1.startTime}],{now,order}).reason,"ambiguous_map_start");
 a.equal(settle(row,ms,{now}).reason,"ordered_map_evidence_missing");
 a.equal(settle(row,[a2,a3],{now,order:proofFor(row,[a1,a2,a3])}).reason,"listed_map_statistics_missing");
 a.equal(settle(row,[a1],{now,order:proofFor(row,[a1],{terminal:false})}).reason,"series_terminal_unverified");
 a.equal(settle(row,[a1],{now,order:proofFor(row,[a1])}).reason,"listed_map_not_played_verified_terminal");
 a.equal(settle(row,[a1,M(2,50,a2.startTime,[P(12,4)])],{now,order}).reason,"player_not_on_verified_listed_map");
 a.equal(settle({...row,market:"underdogFantasyPoints"},[M(1,50,a1.startTime,[P(11,7,null)]),a2],{now,order}).reason,"incomplete_statistics");
 a.equal(settle(row,[{...a1,seriesId:null}],{now,order}).reason,"series_id_missing");
 a.equal(settle(row,[a1,{...a2,leagueId:8}],{now,order}).reason,"mixed_league");
 a.equal(settle(row,[],{now:Date.parse("2026-12-11T00:00:00Z")}).reason,"no_series_found_after_24h");
 a.equal(settle(row,[a1,{...a2,players:a2.players.slice(0,9)}],{now,order}).reason,"incomplete_map_roster");
 a.equal(settle(row,ms,{now,order:{...order,proof:{...order.proof,providerEventId:"relisted"}}}).reason,"ordered_map_evidence_missing");
});
test("reviewed organizer receipt requires exact source and normalized bytes, event clock, and checked digest",async()=>{
 const {readOrderedProof,orderPath}=require("../scripts/esports-dota-forecasts.cjs"),{createHash}=require("node:crypto");
 const hash=b=>createHash("sha256").update(b).digest("hex");
 const doc=proofFor(row,[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)]),M(2,50,"2026-12-09T15:55:00Z",[P(11,4)])]);
 const raw=Buffer.from("organizer fixture"),sourceDigest=hash(raw),pb=Buffer.from(JSON.stringify({...doc.proof,sourceDigest})),proofDigest=hash(pb);
 const rb=Buffer.from(JSON.stringify({kind:"restricted_dota_organizer_order_receipt_v1",sourceDigest,proofDigest,readbackAt:doc.readbackAt})),path=orderPath(row.providerEventId);
 const store=new Map([[path+"/receipt.json",rb],[path+"/proofs/"+proofDigest+".json",pb],[path+"/sources/"+sourceDigest,raw]]),a1={read:async k=>store.get(k)??null},reviewed={[hash(row.providerEventId)]:hash(rb)};
 a.equal(await readOrderedProof(a1,row,now),null);
 a.equal((await readOrderedProof(a1,row,now,{reviewed})).proofDigest,proofDigest);
 await a.rejects(readOrderedProof(a1,{...row,startAt:"2026-12-09T15:01:00Z"},now,{reviewed}),/ordered_proof_identity_invalid/);
 store.set(path+"/sources/"+sourceDigest,Buffer.from("modified"));
 await a.rejects(readOrderedProof(a1,row,now,{reviewed}),/ordered_proof_digest_invalid/);
});
const {createHash}=require("node:crypto"),hashBytes=b=>createHash("sha256").update(b).digest("hex");
const BASE="morning/esports-forecast-v1",HIST="morning/esports-opendota-pro-v1",gradeAt="2026-12-10T12:00:00Z";
function gradeFixture(rows){
 const raw=Buffer.from(JSON.stringify({kind:"restricted_esports_pregame_forecast_v1",sport:"DOTA2",platform:"Underdog",modelRevision:"a".repeat(16),forecastAt:"2026-12-09T09:59:00Z",rows:rows.map(x=>({...x,observedAt:"2026-12-09T09:58:00Z"}))})+"\n");
 const key=BASE+"/2026-12-09/DOTA2-"+hashBytes(raw).slice(0,24)+".json",m=new Map([[key,raw],[BASE+"/index/1.json",Buffer.from(JSON.stringify({key,at:"2026-12-09T10:00:00Z"}))]]);
 return {m,key,raw,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};
}
function archiveMap(arc,map){
 const b=Buffer.from(JSON.stringify({...map,kind:"opendota_pro_match_v1",source:"https://api.opendota.com/api",observedAt:"2026-12-09T20:00:00Z",radiantWin:true})+"\n");
 const key=HIST+"/matches/2026-12/"+map.matchId+"-"+hashBytes(b).slice(0,16)+".json";
 arc.m.set(key,b);arc.m.set(HIST+"/done/"+map.matchId+".json",Buffer.from(JSON.stringify({matchId:map.matchId,key})));return key;
}
const fixtureMaps=()=>[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)]),M(2,50,"2026-12-09T15:55:00Z",[P(11,4)])];
test("grade uses exact digest-verified existing map archives, not team/player rediscovery",async()=>{
 const {grade}=require("../scripts/esports-dota-forecasts.cjs"),r={...row,pHigher:.6,pLower:.4},arc=gradeFixture([r]),maps=fixtureMaps();
 maps.forEach(m=>archiveMap(arc,m));
 const out=await grade(arc,{readOrder:async(_a,x)=>proofFor(x,maps),now:()=>new Date(gradeAt)});
 a.equal(out.graded.higher,1);a.equal(out.written,1);a.equal(out.requests,0);a.equal(out.archiveMatched,2);
});
test("grade persists decided row while another stays pending; no repeat archival statistics reads",async()=>{
 const {grade}=require("../scripts/esports-dota-forecasts.cjs"),receipts=require("../scripts/esports-grade-row-receipts.cjs");
 const good={...row,pHigher:.6,pLower:.4},pending={...row,offerId:"o2",providerEventId:"event-B",teamId:8,opponentTeamId:9,accountId:81,pHigher:.6,pLower:.4};
 const arc=gradeFixture([good,pending]),maps=fixtureMaps();maps.forEach(m=>archiveMap(arc,m));
 const opts={readOrder:async(_a,r)=>r.offerId===good.offerId?proofFor(r,maps):null,now:()=>new Date(gradeAt)};
 let out=await grade(arc,opts);a.equal(out.graded.higher,1);a.equal(out.partialWritten,1);a.equal(out.pending.ordered_map_evidence_missing,1);a.equal(out.written,0);
 a.ok(arc.m.has(receipts.key(BASE,arc.key,good.offerId)));a.ok(!arc.m.has(receipts.key(BASE,arc.key,pending.offerId)));
 out=await grade(arc,opts);a.equal(out.partialRead,1);a.equal(out.partialWritten,0);a.equal(out.graded.higher,1);a.equal(out.archiveMatched,0);
 const held=await grade(arc,{now:()=>new Date(gradeAt)});a.equal(held.graded.higher,0);a.equal(held.pending.legacy_grade_order_unverified,1);
});
test("missing archive and corrupted digest are distinct, never substitute a stat zero",async()=>{
 const {grade}=require("../scripts/esports-dota-forecasts.cjs"),arc=gradeFixture([{...row,pHigher:.6,pLower:.4}]),maps=fixtureMaps(),opts={readOrder:async(_a,r)=>proofFor(r,maps),now:()=>new Date(gradeAt)};
 let x=await grade(arc,opts);a.equal(x.pending.listed_map_statistics_missing,1);a.equal(x.archiveMissing,2);a.equal(x.written,0);
 const k=archiveMap(arc,maps[0]);arc.m.set(k,Buffer.from("tampered"));
 x=await grade(arc,opts);a.equal(x.pending.map_archive_invalid,1);a.equal(x.archiveInvalid,1);a.equal(x.written,0);
});
test("no reviewed source means no repeated OpenDota request or grade write",async()=>{
 const {grade}=require("../scripts/esports-dota-forecasts.cjs"),arc=gradeFixture([{...row,pHigher:.6,pLower:.4}]);
 const out=await grade(arc,{now:()=>new Date(gradeAt)});
 a.equal(out.requests,0);a.equal(out.pending.ordered_map_evidence_missing,1);a.equal(out.written,0);
 a.equal(arc.m.size,2);
});
