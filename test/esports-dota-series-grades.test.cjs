"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const S=require("../scripts/esports-dota-series-grades.cjs"),D=require("../scripts/esports-dota-forecasts.cjs");
const hash=b=>createHash("sha256").update(b).digest("hex");
const row={offerId:"o1",providerEventId:"e1",market:"kills",maps:[1,2],line:9.5,startAt:"2026-12-09T15:00:00Z",observedAt:"2026-12-09T09:00:00Z",accountId:11,teamId:1,opponentTeamId:2,tier:"Standard",pHigher:.6,pLower:.4};
const team=(t,k,first)=>Array.from({length:5},(_,i)=>({accountId:t*10+(first??1)+i,teamId:t,kills:k,deaths:2,assists:5,lastHits:100}));
// win: team id that wins the map.
const M=(id,iso,win,o={})=>({matchId:id,seriesId:50,seriesType:1,leagueId:7,startTime:iso,durationSeconds:2400,radiantTeamId:1,direTeamId:2,radiantWin:win===1,players:[...team(1,o.k??5),...team(2,3)],...o.m});
const T1="2026-12-09T15:05:00Z",T2="2026-12-09T16:05:00Z",T3="2026-12-09T17:05:00Z";
const list=ms=>ms.map(m=>({matchId:m.matchId,startMs:Date.parse(m.startTime),opponentTeamId:2}));
const go=(r,ms,l=list(ms))=>S.settle(r,ms,l);
test("a decided series gives map order, totals, fantasy points and voids",()=>{
 const two=[M(2,T2,1,{k:6}),M(1,T1,1)],three=[M(1,T1,1),M(2,T2,2,{k:6}),M(3,T3,1)];
 const g=go(row,two);assert.equal(g.status,"graded");assert.equal(g.actual,11);assert.equal(g.outcome,"higher");assert.deepEqual(g.matchIds,[1,2]);assert.equal(g.rule,S.RULE);
 assert.equal(go({...row,maps:[3]},three).actual,5);assert.equal(go({...row,maps:[1,2,3]},two).reason,"listed_map_not_played");
 assert.equal(go({...row,market:"underdogFantasyPoints",line:50},two).actual,(15+10-2+2)+(18+10-2+2));
 const absent=[M(1,T1,1),M(2,T2,1,{m:{players:[...team(1,5,2),...team(2,3)]}})];assert.equal(go(row,absent).reason,"player_not_on_listed_map");
});
test("anything short of a complete, unambiguous series stays pending",()=>{
 const why=(ms,l,r=row)=>go(r,ms,l??list(ms)).reason;
 assert.equal(why([M(1,T1,1)]),"series_not_decided_in_archive");assert.equal(why([M(1,T1,1),M(2,T2,2)]),"series_not_decided_in_archive");
 assert.equal(why([M(1,T1,1),M(2,T2,1),M(3,T3,2)]),"maps_after_decision");
 // The archive holds maps 1 and 3 of a 2-1 series: it looks like a 2-0, but the team list names the missing map.
 const gap=[M(1,T1,1),M(3,T3,1)];assert.equal(why(gap,[...list(gap),{matchId:2,startMs:Date.parse(T2),opponentTeamId:2}]),"team_match_list_differs");
 assert.equal(S.settle(row,gap,null).reason,"team_match_list_unavailable");assert.equal(why(gap,[]),"team_match_list_differs");
 assert.equal(why([M(1,T1,1),M(2,"2026-12-09T15:20:00Z",1)]),"maps_overlap");
 assert.equal(why([M(1,T1,1),M(2,T2,1,{m:{seriesId:60}})]),"ambiguous_series");
 assert.equal(why([M(1,T1,1),M(2,T2,1,{m:{leagueId:8}})]),"mixed_series");
 assert.equal(why([M(1,T1,1,{m:{seriesType:3}}),M(2,T2,1,{m:{seriesType:3}})]),"series_format_unsupported");
 assert.equal(why([M(1,T1,1,{m:{seriesId:0}})]),"series_record_incomplete");
 assert.equal(why([]),"no_series_between_bound_teams");assert.equal(why([M(1,"2026-12-09T20:00:00Z",1)]),"no_series_near_offered_start");
 const swapped=[M(1,T1,1),M(2,T2,1,{m:{players:[...team(2,3).map(p=>({...p,teamId:1})),...team(1,5).map(p=>({...p,teamId:2}))]}})];assert.equal(why(swapped),"player_team_conflict");
 const blank=[M(1,T1,1),M(2,T2,1,{m:{players:team(1,null).concat(team(2,3))}})];assert.equal(why(blank),"incomplete_statistics");
});
function fixture(rows){
 const raw=Buffer.from(JSON.stringify({kind:"restricted_esports_pregame_forecast_v1",sport:"DOTA2",platform:"Underdog",modelRevision:"a".repeat(16),forecastAt:"2026-12-09T09:59:00Z",rows})+"\n"),key=D.BASE+"/2026-12-09/DOTA2-"+hash(raw).slice(0,24)+".json";
 const m=new Map([[key,raw],[D.BASE+"/index/1.json",Buffer.from(JSON.stringify({key,at:"2026-12-09T10:00:00Z"}))]]);
 return {m,key,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};
}
test("run saves its own research rows, never the strict grader's paths, and is repeatable",async()=>{
 const other={...row,offerId:"o2",providerEventId:"e2",teamId:8,opponentTeamId:9},a=fixture([row,other]),maps=[M(1,T1,1),M(2,T2,1,{k:6}),M(9,"2026-12-09T22:00:00Z",1,{m:{seriesId:70,direTeamId:5}})];let calls=0;
 const client=async()=>{calls++;return {status:200,text:async()=>JSON.stringify(maps.map(m=>({match_id:m.matchId,start_time:Date.parse(m.startTime)/1000,opposing_team_id:m.direTeamId})))};};
 const opts={now:()=>new Date("2026-12-10T12:00:00Z"),client,pause:async()=>{},readMaps:async()=>maps},before=[...a.m.keys()];
 const dry=await S.run(a,{...opts,dry:true});assert.equal(dry.graded.higher,1);assert.equal(a.m.size,before.length);
 const r=await S.run(a,opts);assert.equal(r.written,1);assert.equal(r.pending.no_series_between_bound_teams,1);assert.equal(r.noSeriesButPlayerPlayed,1);assert.equal(r.unmatchedSides.length,1);assert.equal(r.unmatchedSides[0].playerPlayed,1);assert.ok(r.unmatchedSides[0].mapsInWindow>=1);assert.equal(r.performance["Standard:kills"].model.n,1);
 const added=[...a.m.keys()].filter(k=>!before.includes(k));assert.equal(added.length,1);assert.ok(added[0].startsWith(S.OUT+"/"));assert.equal(JSON.parse(a.m.get(added[0]).toString()).qualificationEvidence,false);
 const early=await S.run(a,{...opts,dry:true,readMaps:async()=>maps.slice(0,2)});assert.equal(early.pending.matches_not_collected_yet,1);
 calls=0;const again=await S.run(a,opts);assert.equal(again.alreadySaved,1);assert.equal(again.written,0);assert.equal(calls,0);assert.equal(again.graded.higher,1);
 const strict=await D.grade(a,{now:opts.now});assert.equal(strict.graded.higher,0);assert.equal(strict.pending.ordered_map_evidence_missing,2);
});
test("a refused team list leaves rows pending and stops further requests",async()=>{
 const a=fixture([row,{...row,offerId:"o3",teamId:2,opponentTeamId:1,accountId:21}]);let calls=0;
 const r=await S.run(a,{now:()=>new Date("2026-12-10T12:00:00Z"),client:async()=>{calls++;return {status:429};},pause:async()=>{},readMaps:async()=>[M(1,T1,1),M(2,T2,1)]});
 assert.equal(calls,1);assert.equal(r.pending.team_match_list_unavailable,2);assert.equal(r.written,0);
});
