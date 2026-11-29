"use strict";
const test=require("node:test"),a=require("node:assert/strict"),{persist,joinKill}=require("../scripts/archive-dota-kills-shadow.cjs");
const sha="a".repeat(64),bSha="b".repeat(64);
const doc={kind:"restricted_opendota_kills_sample_v1",source:"https://api.opendota.com/api",observedAt:6100,
 games:[{sourceGameId:"45",competitionId:"56",startsAt:5000,endsAt:6000,teamIds:["1","2"],
 players:Array.from({length:10},(_,i)=>({playerId:String(i+100),teamId:i<5?"1":"2",kills:i}))}]};
const offer={platform:"Underdog",offerId:"original",playerId:"operator-player",eventId:"operator-event",sourceDigest:sha,market:"kills",threshold:4.5,observedAt:4800,eventStartAt:5000,scope:"game_1"};
const binding={platform:"Underdog",offerId:"original",offerDigest:sha,operatorPlayerId:"operator-player",operatorEventId:"operator-event",sourceGameId:"45",competitionId:"56",teamId:"2",opponentId:"1",sourcePlayerId:"105",eventStartAt:5000,ordinal:1,ordinalEvidenceSha256:bSha,rosterEvidenceSha256:bSha,eventEvidenceSha256:bSha};
test("create-only digest readback returns counts not player data",async()=>{
 const raw=Buffer.from(JSON.stringify(doc));let written;
 const r=await persist(raw,{putIfAbsent:async(k,b)=>{a.match(k,/^morning\/esports-shadow\/dota2\/kills\/[0-9a-f]{64}\.json$/);written=b;},read:async()=>written});
 a.equal(r.playerKillsRows,10);a.equal(r.originalOffersMatched,0);a.equal(r.rawRowsPublished,0);
 await a.rejects(persist(raw,{putIfAbsent:async()=>{},read:async()=>Buffer.from("wrong")}),/readback_mismatch/);
});
test("rejects mixed or duplicate participant evidence",async()=>{
 const bad=structuredClone(doc);bad.games[0].players[5].teamId="1";
 await a.rejects(persist(Buffer.from(JSON.stringify(bad)),{}),/invalid_dota_game/);
});
test("only a reviewed exact original offer, roster, team, event and game order can match",()=>{
 a.equal(joinKill(offer,[binding],doc).kills,5);
 a.equal(joinKill(offer,[binding,binding],doc).status,"missing_or_ambiguous_reviewed_binding");
 a.equal(joinKill(offer,[{...binding,ordinal:2}],doc).status,"independent_ordinal_missing");
 a.equal(joinKill(offer,[{...binding,sourcePlayerId:"100"}],doc).status,"verified_final_player_missing");
 a.equal(joinKill({...offer,scope:"games_1_2"},[binding],doc).status,"offer_scope_unverified");
});
