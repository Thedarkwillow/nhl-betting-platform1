"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {eligible,retain}=require("../scripts/odds-dfs-prospective-ledger.cjs");
const clock="2026-12-07T14:18:00Z",obs="2026-12-07T14:06:00Z",startAt="2026-12-08T02:00:00Z",sourceDigest="a".repeat(64);
const d={kind:"restricted_odds_dfs_event_v1",source:"The Odds API",date:"2026-12-07",targetSlot:"06",event:{id:"b".repeat(32),commence_time:startAt},observedAt:obs};
const row={sport:"NBA",book:"prizepicks",period:"full_game",originalOfferId:null,tierVerified:false,identityEvidenceAfterCapture:false,identityProofs:["c".repeat(64),"d".repeat(64)],observedAt:obs,identityEvidenceAt:"2026-12-07T13:00:00Z",sourceUpdatedAt:obs,startAt,side:"Over",statLine:20.5,line:20.5,nativeEventId:"event",nativePlayerId:"player",shadowProbability:{higher:.6,lower:.4,tie:0}};
const options={clock:()=>clock,revision:"a".repeat(40),sourceReceipt:{sha256:sourceDigest,observedAt:obs,readbackAt:"2026-12-07T14:07:00Z"}};
function archive(){const m=new Map();return {m,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}};}
test("strict original-clock identities and genuine current pregame cutoff",()=>{
 a.equal(eligible(row,d,clock),true);
 for(const r of [{...row,identityEvidenceAfterCapture:true},{...row,identityProofs:["c".repeat(64),"c".repeat(64)]},{...row,identityEvidenceAt:clock},{...row,originalOfferId:"invented"},{...row,tierVerified:true},{...row,shadowProbability:{higher:.7,lower:.7,tie:0}}])a.equal(eligible(r,d,clock),false);
 a.equal(eligible(row,d,"2026-12-07T14:40:00Z"),false);
});
test("immutable secondary threshold freeze, no native offer or tier invention, repeat is read-only",async()=>{
 const v=archive(),first=await retain(v,d,[row],sourceDigest,options);
 a.equal(first.status,"immutable_threshold_freeze_verified");a.equal(first.rows,1);
 const frame=JSON.parse([...v.m].find(([k])=>k.includes("/frames/"))[1]);
 a.equal(frame.operatorOfferVerified,false);a.equal(frame.rows[0].originalOfferId,null);a.equal(frame.rows[0].tier,"unclassified");a.equal(frame.rows[0].asOf,clock);
 const before=v.m.size;
 a.equal((await retain(v,d,[{...row,line:100}],sourceDigest,options)).status,"immutable_threshold_freeze_already_exists");a.equal(v.m.size,before);
});
test("late or bad source receipt never creates a certified freeze",async()=>{
 const v=archive();
 a.equal((await retain(v,d,[row],sourceDigest,{...options,clock:()=>"2026-12-07T17:00:00Z"})).rows,0);
 a.equal((await retain(v,d,[row],sourceDigest,{...options,sourceReceipt:{...options.sourceReceipt,sha256:"f".repeat(64)}})).rows,0);
 a.equal(v.m.size,0);
});

test("native NBA corroboration requires original ID, exact identity, threshold, direction and observation clock",()=>{
 const {compare,verify}=require("../scripts/nba-native-offer-corroboration.cjs");
 const n={platform:"PrizePicks",sport:"NBA",offerId:"original",eventId:"event",playerId:"player",market:"points",period:"full_game",tier:"goblin",line:20.5,sides:["Higher"]};
 const q={...row,market:"points"};
 a.deepEqual(compare([n],[q,{...q,side:"Under"},{...q,nativePlayerId:"other"},{...q,line:21.5},{...q,identityEvidenceAfterCapture:true}],obs),{eligible:4,matched:1,ambiguous:0});
 a.equal(compare([n,{...n,offerId:"other"}],[q],obs).ambiguous,1);
 return verify({},"2026-12-07","06",clock,[q],{load:async()=>null}).then(x=>{a.equal(x.status,"no_verified_partner_nba_receipt");a.equal(x.oddsOriginalIdsAssigned,false);});
});
