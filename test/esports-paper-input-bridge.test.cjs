"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {sha}=require("../scripts/morning-board-identity-join.cjs");
const {bindNative,bridge,historicalPackets}=require("../scripts/esports-paper-input-bridge.cjs");
const {offerRows}=require("../scripts/esports-public-paper.cjs");
const now="2026-11-30T17:36:00Z",clock=()=>now,h="a".repeat(64),b="b".repeat(64),c="c".repeat(64);
const row={offerId:"original",providerPlayerId:"operator-player",providerEventId:"operator-event",native:{sourceMarket:"kills_on_maps_1",displayMarket:"Kills on Maps 1",threshold:18.5,startAt:"2026-11-30T18:30:00Z",updatedAt:"2026-11-30T17:30:00Z",expiresAt:null,lineType:"balanced",sides:[{id:"higher-id",side:"higher",payoutMultiplier:1},{id:"lower-id",side:"lower",payoutMultiplier:1}]}};
const doc={sport:"CS2",source:"https://api.underdogfantasy.com/v1/over_under_lines",sourceDigest:b,at:"2026-11-30T17:30:00Z",rows:[row]};
const binding={platform:"Underdog",title:"CS2",offerId:row.offerId,operatorPlayerId:row.providerPlayerId,operatorEventId:row.providerEventId,offerArchiveDigest:h,line:18.5,startAt:row.native.startAt,maps:[1],market:"kills",sideIds:["higher-id","lower-id"],bindingDigest:c,rosterEvidenceSha256:c,eventEvidenceSha256:c,scopeEvidenceSha256:c,rulesEvidenceSha256:c,independentIdentityVerified:true,independentScopeVerified:true,rulesVerified:true,reviewedAt:now,playerId:"canonical-player",teamId:"canonical-team",opponentId:"canonical-opponent",seriesId:"canonical-series",ruleset:"cs2-test",ruleVersion:"test"};
function storage(){const m=new Map();return {m,read:async k=>m.get(k),putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,v);return true;}};}
test("native original offer joins only independently exact bound archived ID and sides",()=>{
 const x=bindNative(doc,h,[binding],now);a.equal(x.rows.length,1);
 a.equal(x.rows[0].authorizedExportVerified,false);a.equal(x.rows[0].nativeOriginalVerified,true);
 const p={doc:{kind:"reviewed_native_esports_offer_packet_v1",platform:"Underdog",sourceResponseSha256:b,archiveDigest:h,capturedAt:doc.at,receivedAt:now,rows:x.rows},digest:c,knownAt:now};
 a.equal(offerRows([p]).length,1);
 for(const wrong of [{...binding,offerArchiveDigest:b},{...binding,sideIds:["different","lower-id"]},{...binding,maps:[2]},{...binding,independentIdentityVerified:false},{...binding,rosterEvidenceSha256:h}])a.equal(bindNative(doc,h,[wrong],now).rows.length,0);
 a.equal(bindNative(doc,h,[binding,binding],now).rows.length,0);
 a.equal(bindNative(doc,h,[],now).rows.length,0);
});
test("missing authorized inputs fail closed without provider calls",async()=>{
 const s=storage(),x=await bridge(s,{clock,env:{},date:"2026-11-30",slot:"09",mode:"grade",fetcher:async()=>{throw Error("unexpected request");}});
 a.equal(x.packets.length,0);a.equal(x.mapPackets.length,0);a.equal(x.report.bindings,"missing_independent_binding_manifest");
 a.equal(x.report.history.status,"no_authorized_final_batches");
 a.equal(x.report.native.length,5);
});
test("connect only independently reviewed historical envelopes from digest-verified final batches",async()=>{
 const s=storage(),base="esports/authorized-finals/v1",envelope={kind:"authorized_esports_map_statistics_v1",sourceAuthorized:true,independentReviewVerified:true,sourceDocumentSha256:h,rows:[]};
 const doc={kind:"authorized_esports_final_result_batch_v1",sourceAuthorized:true,offers:[],finals:[],mapStatistics:[envelope,{...envelope,independentReviewVerified:false}]};
 const raw=Buffer.from(JSON.stringify(doc)),k=sha(raw);
 s.m.set(base+"/latest.json",Buffer.from(JSON.stringify({kind:"restricted_esports_authorized_final_index_v1",sha256:[k]})));
 s.m.set(base+"/batches/"+k+".json",raw);
 const x=await historicalPackets(s,clock);a.equal(x.packets.length,1);a.equal(x.packets[0].knownAt,now);
 a.equal((await historicalPackets(s,()=>"2026-11-30T18:00:00Z")).packets[0].knownAt,now);
 s.m.set(base+"/batches/"+k+".json",Buffer.from("{}"));await a.rejects(()=>historicalPackets(s,clock),/final_batch_digest/);
});
test("authorized export connection requires genuine no-charge opt-in",async()=>{
 const s=storage(),env={PP_ESPORTS_EXPORT_URL:"https://example.test",PP_ESPORTS_EXPORT_TOKEN:"not-a-real-token"};
 let calls=0;const fetcher=async()=>{calls++;return {report:{status:"no_eligible_rows"},packet:null};};
 await bridge(s,{clock,env,date:"2026-11-30",slot:"09",mode:"freeze",fetcher});a.equal(calls,0);
 await bridge(s,{clock,env:{...env,ESPORTS_NO_METERED_EXPORT_APPROVED:"1"},date:"2026-11-30",slot:"09",mode:"grade",fetcher});a.equal(calls,0);
 await bridge(s,{clock,env:{...env,ESPORTS_NO_METERED_EXPORT_APPROVED:"1"},date:"2026-11-30",slot:"09",mode:"freeze",fetcher});a.equal(calls,1);
});

test("explicit native esports map and game labels require compatible title, exact display and independent binding",()=>{
 const {originalScope}=require("../src/underdog-original-market-scope.cjs");
 a.deepEqual(originalScope("DOTA2","kills_on_games_1_2","Kills on Games 1+2").maps,[1,2]);
 a.equal(originalScope("LOL","creep_score_on_game_1","Creep Score on Game 1").market,"creepScore");
 a.equal(originalScope("VALORANT","assists_on_map_1","Assists on Map 1").market,"assists");
 a.equal(originalScope("CS2","kills_on_games_1_2","Kills on Games 1+2"),null);
 a.equal(originalScope("DOTA2","kills_on_games_1_2","Kills on Games 2+3"),null);
 a.equal(originalScope("COD","kills_on_maps_1","Kills on Maps 1"),null);
 const o={...row,native:{...row.native,sourceMarket:"kills_on_games_1",displayMarket:"Kills on Games 1"}};
 a.equal(bindNative({...doc,sport:"DOTA2",rows:[o]},h,[],now).excluded.missing_or_ambiguous_independent_binding,1);
});
