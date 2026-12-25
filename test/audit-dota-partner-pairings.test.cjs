"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const A=require("../scripts/audit-dota-partner-pairings.cjs");
const NOW=Date.parse("2026-12-23T12:00:00Z"),H=3600000,key="morning/esports-partner-offers-v1/2026-12-23/0400-DOTA2.json";
const T1=[101,102,103,104,105],T2=[201,202,203,204,205];
const map=(matchId,start,{r=1,d=2,t1=T1,t2=T2}={})=>{const s=Date.parse(start),side=(ids,teamId,opponentTeamId)=>ids.map(accountId=>({accountId,teamId,opponentTeamId,kills:4+matchId%5,deaths:3,assists:6,lastHits:150}));
 return {kind:"opendota_pro_match_v1",matchId,startTime:new Date(s).toISOString(),durationSeconds:2400,observedAt:new Date(s+2*H).toISOString(),leagueId:7,seriesId:matchId,radiantTeamId:r,direTeamId:d,radiantWin:true,players:[...side(t1,r,d),...side(t2,d,r)]};};
const history=Array.from({length:40},(_,g)=>map(g+1,new Date(NOW-30*24*H+g*12*H).toISOString()));
const pros=[...T1,...T2].map(id=>({account_id:id,name:"P"+id}));
const rows=[101,102,103,201,202,203].map(id=>({projectionId:"pp"+id,player:"P"+id,team:id<200?"AAA":"BBB",opponent:id<200?"BBB":"AAA",providerGameId:"g1",eventStartsAt:"2026-12-23T16:00:00Z",market:"MAPS 1-2 Kills",stat:"kills",maps:[1,2],line:10.5,tier:"standard"}));
const raw=Buffer.from(JSON.stringify({kind:"restricted_partner_esports_offer_capture_v1",title:"DOTA2",originalPlatformOffers:true,capturedAt:"2026-12-23T11:59:00Z",rows}));
const store={read:async k=>k===key?raw:null,putIfAbsent:async()=>{throw Error("write_attempted");}};
const run=async(...later)=>(await A.audit(store,[key],pros,{readHistory:async()=>[...history,...later]})).captures[0];
test("a met pair has no reason; every other bound game gets exactly one",async()=>{
 const met=await run(map(500,"2026-12-23T16:10:00Z"));a.equal(met.laterSeries,1);a.deepEqual(met.notMet,{});a.deepEqual(met.otherIds,{});
 const other=[901,902,903,904,905];
 for(const [later,reason] of [
  [[],"archive_ends_before_window_closes"],
  [[map(500,"2026-12-23T21:00:00Z",{r:8,d:9})],"no_archived_map_for_either_team"],
  [[map(500,"2026-12-23T22:00:00Z")],"met_later_within_24h"],
  [[map(500,"2026-12-23T14:00:00Z"),map(501,"2026-12-23T21:00:00Z",{r:8,d:9})],"met_earlier_within_24h"],
  // An earlier series alone does not explain a window the archive has not reached.
  [[map(500,"2026-12-23T14:00:00Z")],"archive_ends_before_window_closes"],
  [[map(500,"2026-12-23T16:10:00Z",{r:8})],"same_lineups_under_other_team_ids"],
  [[map(500,"2026-12-23T16:10:00Z",{r:9,d:8,t1:T2,t2:T1})],"same_lineups_under_other_team_ids"],
  [[map(500,"2026-12-23T16:10:00Z",{d:9,t2:other})],"one_team_met_someone_else"],
 ]){const c=await run(...later);a.equal(c.laterSeries,0);a.deepEqual(c.notMet,{[reason]:1});}
});
test("other team ids are explained per side, from maps before the capture only",async()=>{
 const other=[901,902,903,904,905],slot=map(500,"2026-12-23T16:10:00Z",{r:8});
 const earlier=(over)=>map(400,"2026-12-01T03:00:00Z",over);
 for(const [extra,want] of [
  [[],{id_not_archived_before_capture:1}],
  [[earlier({r:8,d:7,t2:other})],{same_players_used_id_before_capture:1}],
  [[earlier({r:8,d:7,t1:other})],{other_players_used_id_before_capture:1}],
  // A map after the capture clock does not count as known before it.
  [[map(499,"2026-12-23T13:00:00Z",{r:8,d:7,t2:other})],{id_not_archived_before_capture:1}],
 ]){const c=await run(...extra,slot);a.deepEqual(c.notMet,{same_lineups_under_other_team_ids:1});a.deepEqual(c.otherIds,want);}
 a.deepEqual((await run(map(500,"2026-12-23T16:10:00Z",{r:9,d:8,t1:T2,t2:T1}))).otherIds,{id_not_archived_before_capture:2});
});
test("a missing capture stays reported as missing, and no player name is printed",async()=>{
 const r=await A.audit(store,[key.replace("0400","0500"),key],pros,{readHistory:async()=>history});
 a.equal(r.captures[0].status,"capture_missing");a.equal(r.captures[0].notMet,undefined);a.ok(!JSON.stringify(r).includes("P101"));
});
