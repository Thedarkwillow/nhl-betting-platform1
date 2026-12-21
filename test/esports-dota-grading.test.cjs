"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {settle}=require("../scripts/esports-dota-forecasts.cjs");
const P=(id,k,lh=100)=>({accountId:id,kills:k,deaths:2,assists:5,lastHits:lh});
const M=(id,series,iso,players,league=7,teams=[1,2])=>({matchId:id,seriesId:series,leagueId:league,startTime:iso,radiantTeamId:teams[0],direTeamId:teams[1],players});
const row={offerId:"o",market:"kills",maps:[1,2],line:9.5,startAt:"2026-12-09T15:00:00Z",accountId:11,teamId:1,opponentTeamId:2};
const now=Date.parse("2026-12-10T12:00:00Z");
test("one series, map order by start, exact listed maps; kills and fantasy",()=>{
 const ms=[M(2,50,"2026-12-09T15:55:00Z",[P(11,4)]),M(1,50,"2026-12-09T15:05:00Z",[P(11,7)]),M(3,50,"2026-12-09T16:50:00Z",[P(11,9)])];
 const g=settle(row,ms,{now});a.equal(g.status,"graded");a.equal(g.actual,11);a.equal(g.outcome,"higher");a.deepEqual(g.matchIds,[1,2]);
 const f=settle({...row,market:"underdogFantasyPoints",line:60.5},ms,{now});a.equal(f.actual,(7*3+10-2+2)+(4*3+10-2+2));
});
test("ambiguity, missing participation, missing maps and incomplete stats are never guessed",()=>{
 const two=[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)]),M(2,50,"2026-12-09T15:55:00Z",[P(11,4)]),M(5,60,"2026-12-09T17:00:00Z",[P(11,1)])];
 a.equal(settle(row,two,{now}).reason,"ambiguous_series");
 a.equal(settle(row,[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)]),M(2,50,"2026-12-09T15:55:00Z",[P(12,4)])],{now}).reason,"player_not_on_every_listed_map");
 a.equal(settle(row,[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)])],{now}).reason,"listed_map_not_played");
 a.equal(settle(row,[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)])],{now:Date.parse("2026-12-09T16:00:00Z")}).reason,"series_in_progress");
 a.equal(settle({...row,market:"underdogFantasyPoints"},[M(1,50,"2026-12-09T15:05:00Z",[P(11,7,null)]),M(2,50,"2026-12-09T15:55:00Z",[P(11,4)])],{now}).reason,"incomplete_statistics");
 a.equal(settle(row,[M(1,null,"2026-12-09T15:05:00Z",[P(11,7)])],{now}).reason,"series_id_missing");
 a.equal(settle(row,[M(1,50,"2026-12-09T15:05:00Z",[P(11,7)],7),M(2,50,"2026-12-09T15:55:00Z",[P(11,4)],8)],{now}).reason,"mixed_league");
 a.equal(settle(row,[],{now:Date.parse("2026-12-11T00:00:00Z")}).reason,"no_series_found_after_24h");
});
test("grade falls back to the bound player's own match list when the team list shows nothing",async()=>{
 const {grade}=require("../scripts/esports-dota-forecasts.cjs");
 const s=new Map(),arc={read:async(k,{missingOk}={})=>s.has(k)?s.get(k):(missingOk?null:(()=>{throw Error("missing");})()),putIfAbsent:async(k,b)=>{if(s.has(k))return false;s.set(k,Buffer.from(b));return true;}};
 const key="morning/esports-forecast-v1/2026-12-09/DOTA2-x.json";
 s.set(key,Buffer.from(JSON.stringify({rows:[{...row,pHigher:0.6,pLower:0.4}]})));
 s.set("morning/esports-forecast-v1/index/1.json",Buffer.from(JSON.stringify({key,at:"2026-12-09T10:00:00Z"})));
 const pl=(acc,slot,k)=>({account_id:acc,player_slot:slot,isRadiant:slot<128,hero_id:1,kills:k,deaths:1,assists:2,last_hits:100,denies:1,gold_per_min:400,xp_per_min:500});
 const od=(id,iso,k)=>({match_id:id,start_time:Date.parse(iso)/1000,duration:2000,radiant_win:true,radiant_team_id:1,dire_team_id:2,series_id:50,leagueid:7,
  players:[pl(11,0,k),pl(12,1,1),pl(13,2,1),pl(14,3,1),pl(15,4,1),pl(21,128,1),pl(22,129,1),pl(23,130,1),pl(24,131,1),pl(25,132,1)]});
 const client=async url=>{const body=url.includes("/teams/")?[]:url.includes("/players/11/matches")?[{match_id:1,start_time:Date.parse("2026-12-09T15:05:00Z")/1000},{match_id:2,start_time:Date.parse("2026-12-09T15:55:00Z")/1000}]
  :url.endsWith("/matches/1")?od(1,"2026-12-09T15:05:00Z",7):url.endsWith("/matches/2")?od(2,"2026-12-09T15:55:00Z",4):null;
  return {status:body?200:404,text:async()=>JSON.stringify(body)};};
 const out=await grade(arc,{client,pause:async()=>{},now:()=>new Date("2026-12-10T12:00:00Z")});
 a.equal(out.graded.higher,1);a.equal(out.written,1);a.equal(out.noSeriesDiagnostics.withBothTeams,2);
});
test("grade persists a decided row while another row stays pending and avoids refetching it",async()=>{
 const {grade,BASE}=require("../scripts/esports-dota-forecasts.cjs"),P=require("../scripts/esports-grade-row-receipts.cjs"),{createHash}=require("node:crypto");
 const s=new Map(),arc={read:async(k,{missingOk}={})=>s.has(k)?s.get(k):missingOk?null:(()=>{throw Error("missing");})(),putIfAbsent:async(k,b)=>{if(s.has(k))return false;s.set(k,Buffer.from(b));return true;}};
 const good={...row,providerEventId:"event-A",pHigher:.6,pLower:.4},pending={...row,offerId:"o2",providerEventId:"event-B",teamId:8,opponentTeamId:9,accountId:81,pHigher:.6,pLower:.4};
 const raw=Buffer.from(JSON.stringify({rows:[good,pending]})+"\n"),key=BASE+"/2026-12-09/DOTA2-"+createHash("sha256").update(raw).digest("hex").slice(0,24)+".json";
 s.set(key,raw);s.set(BASE+"/index/1.json",Buffer.from(JSON.stringify({key,at:"2026-12-09T10:00:00Z"})));
 const pl=(acc,slot,k)=>({account_id:acc,player_slot:slot,isRadiant:slot<128,hero_id:1,kills:k,deaths:1,assists:2,last_hits:100,denies:1,gold_per_min:400,xp_per_min:500});
 const od=(id,iso,k)=>({match_id:id,start_time:Date.parse(iso)/1000,duration:2000,radiant_win:true,radiant_team_id:1,dire_team_id:2,series_id:50,leagueid:7,players:[pl(11,0,k),pl(12,1,1),pl(13,2,1),pl(14,3,1),pl(15,4,1),pl(21,128,1),pl(22,129,1),pl(23,130,1),pl(24,131,1),pl(25,132,1)]});
 const calls=[];const client=async url=>{calls.push(url);const body=url.endsWith("/teams/1/matches")?[{match_id:1,opposing_team_id:2,start_time:Date.parse("2026-12-09T15:05:00Z")/1000},{match_id:2,opposing_team_id:2,start_time:Date.parse("2026-12-09T15:55:00Z")/1000}]:url.endsWith("/matches/1")?od(1,"2026-12-09T15:05:00Z",7):url.endsWith("/matches/2")?od(2,"2026-12-09T15:55:00Z",4):[];return {status:200,text:async()=>JSON.stringify(body)};};
 const opts={client,pause:async()=>{},now:()=>new Date("2026-12-11T12:00:00Z")};
 let out=await grade(arc,opts);a.equal(out.graded.higher,1);a.equal(out.partialWritten,1);a.equal(out.pending.no_series_found_after_24h,1);a.equal(out.written,0);
 a.ok(s.has(P.key(BASE,key,good.offerId)));a.ok(!s.has(P.key(BASE,key,pending.offerId)));
 calls.length=0;out=await grade(arc,opts);a.equal(out.partialRead,1);a.equal(out.partialWritten,0);a.equal(out.graded.higher,1);a.ok(!calls.some(x=>x.endsWith("/teams/1/matches")||x.endsWith("/matches/1")||x.endsWith("/matches/2")));
});
