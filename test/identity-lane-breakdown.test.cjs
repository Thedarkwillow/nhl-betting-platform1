"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {createHash}=require("node:crypto");
const D=require("../scripts/diagnose-native-identity-misses.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const at="2026-12-22T14:05:00Z",start="2026-12-23T01:00:00Z";
const team=(code,players)=>players.map(([playerId,name,position,jersey])=>({playerId,name,team:code,position,jersey,matchRoster:true}));
const event=(eventId,x,y,roster,startAt=start)=>({sport:"NFL",source:"Independent event roster test",eventId,startAt,observedAt:"2026-12-22T13:25:00Z",teams:[{code:x},{code:y}],roster});
const events=[
 event("e1","BUF","NYJ",[...team("BUF",[["1","Alpha One","WR","11"],["2","Bravo Two Jr.","RB","22"],["3","Christopher Three","TE","33"],["4","Delta Four","LB","44"]]),...team("NYJ",[["5","Echo Five","QB","5"]])]),
 event("e2","MIA","NE",[...team("MIA",[["6","Foxtrot Six","WR","6"]]),...team("NE",[["7","Golf Seven","WR","7"]])])];
const offer=(player,x={})=>({sport:"NFL",player,team:"BUF",opponent:"NYJ",startAt:start,observedAt:at,...x});
test("every unmatched offer gets one reason and near names are reported, never matched",()=>{
 const offers=[offer("Alpha One",{position:"WR",jersey:"11"}),offer("Bravo Two"),offer("Chris Three"),offer("Foxtrot Six"),offer("Nobody Here"),offer("Nobody Here"),
  offer("Delta Four",{position:"WR",jersey:"44"}),offer("Alpha One",{position:"WR",jersey:"12"}),offer("Alpha One",{startAt:"2026-12-23T02:00:00Z"}),offer("Alpha One",{opponent:"MIA"}),null];
 const c=D.laneCounts("NFL",offers,events,at),n=Object.fromEntries(Object.entries(c.reasons).map(([k,r])=>[k,r.offers]));
 a.deepEqual({offers:c.offers,without:c.withoutIdentityFields,matched:c.matched,unmatched:c.unmatched},{offers:11,without:1,matched:1,unmatched:9});
 a.deepEqual(n,{"player: same name apart from a suffix":1,"player: same initial and surname on the team":1,"player: listed on another team":1,"player: not listed on any roster":2,
  "fields: position differs":1,"fields: jersey differs":1,"event: same pair, different start":1,"event: no identity event for the team pair":1});
 a.equal(c.reasons["player: not listed on any roster"].players,1);
 a.deepEqual(c.reasons["fields: position differs"].positions,{"wr->lb":1});
 a.equal(Object.values(n).reduce((s,x)=>s+x,0)+c.matched+c.withoutIdentityFields,c.offers);
 a.doesNotMatch(JSON.stringify(c),/Alpha|Bravo|Three|Foxtrot|Nobody|Delta/i);
});
test("a missing game reports its distance from the identity horizon and the signed start gap",()=>{
 const c=D.laneCounts("NFL",[offer("Alpha One",{startAt:"2026-12-23T01:10:00Z"}),offer("Alpha One",{startAt:"2026-12-23T00:30:00Z"}),offer("Alpha One",{opponent:"MIA"}),offer("Alpha One",{opponent:"MIA",startAt:"2026-12-30T01:00:00Z"})],events,at);
 a.deepEqual(c.reasons["event: same pair, different start"].startGapMinutes,{"10":1,"-30":1});
 a.deepEqual(c.reasons["event: same pair, different start"].startsAhead,{"inside identity horizon":2});
 const none=c.reasons["event: no identity event for the team pair"];
 a.deepEqual(none.startsAhead,{"inside identity horizon":1,"beyond identity horizon":1});a.equal(none.startGapMinutes,undefined);
 a.equal(c.matched,0);
 const both=D.laneCounts("NFL",[offer("Alpha One"),offer("Alpha One",{startAt:"2026-12-23T01:10:00Z",boardMarket:"Receptions"}),offer("Foxtrot Six",{team:"MIA",opponent:"NE",startAt:"2026-12-23T01:10:00Z"})],events,at).reasons["event: same pair, different start"];
 a.deepEqual(both.sameGameAlsoMatched,{yes:1,no:1});a.deepEqual(both.markets,{Receptions:1});
});
test("partner rows: combos and started games are left out, unmapped markets are kept",()=>{
 const row=x=>COLUMNS.map(k=>({player:"Alpha One",team:"BUF",opponent:"NYJ",position:"WR",eventStartsAt:start,status:"pre_game",combo:false,market:"Some new market",...x})[k]??null);
 const {offers,skipped}=D.partnerOffers("NFL",[row({}),row({combo:true}),row({status:"live"}),row({eventStartsAt:"2026-12-22T13:00:00Z"}),row({team:null})],at);
 a.deepEqual(skipped,{combo:1,notPregame:2});a.equal(offers.length,2);a.equal(offers[1],null);
 a.equal(D.laneCounts("NFL",offers,events,at).matched,1);
});
test("lanes reads archived boards only, checks the partner digest and writes nothing",async()=>{
 const store=new Map(),root="morning/2026-12-22/06",sha=b=>createHash("sha256").update(b).digest("hex");
 const board=JSON.stringify({kind:"original_partner_projection_snapshot_v1",columns:COLUMNS,observedAt:at,rows:[]});
 store.set(root+"/partner-prizepicks/NHL.json",board);store.set(root+"/partner-prizepicks/NHL-scheduled-receipt.json",JSON.stringify({sha256:sha(board)}));
 store.set(root+"/partner-prizepicks/NFL.json",board);store.set(root+"/partner-prizepicks/NFL-scheduled-receipt.json",JSON.stringify({sha256:"0"}));
 const ar={read:async(k,o)=>store.has(k)?Buffer.from(store.get(k)):(o?.missingOk?null:(()=>{throw Error("missing")})()),putIfAbsent:()=>{throw Error("no writes")}};
 const r=await D.lanes(ar,{date:"2026-12-22",slot:"06"});
 a.equal(r.sports.NHL.prizePicksPartner.offers,0);a.equal(r.sports.NFL.prizePicksPartner.status,"board_digest_mismatch");
 a.equal(r.sports.NBA.underdogNative.status,"no_receipt");a.equal(r.oddsApi.status,"no_receipt");
});
