"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {collect,archive,matchList,mapRows}=require("../scripts/collect-breakingpoint-cod.cjs");
const page=pp=>'<html><script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props:{pageProps:pp}})+'</script></html>';
const q=(name,data)=>({queryKey:[["cached","matches",name],{}],state:{data}});
const listPP={trpcState:{json:{queries:[
 q("fetchUpcomingMatches",[{id:2,datetime:"2026-12-08T20:00:00Z",team_1_id:10,team_2_id:20,status:"upcoming"},{id:3,datetime:"2026-12-20T20:00:00Z",team_1_id:10,team_2_id:30}]),
 q("fetchCompletedMatches",[{id:1,datetime:"2026-12-07T20:00:00Z",team_1_id:10,team_2_id:20,team_1_score:3,team_2_score:1}]),
 {queryKey:[["cached","modes","fetchModes"],{}],state:{data:{data:[{id:1,name:"Hardpoint",short_name:"HP"}]}}}]}}};
const row=(o)=>({match_id:1,player_id:100,team_id:10,player_tag:"Shotzzy",mode_id:1,kills:25,deaths:20,games:{game_num:1},matches:{datetime:"2026-12-07T20:00:00Z",team_1_id:10,team_2_id:20,winner_id:10},...o});
const matchPP=id=>({initialMatchState:{id,team_1_id:10,team_2_id:20,status:"completed",winner_id:10},team1Name:"A",team2Name:"B",
 playersLastFiveMatchStats:[row({}),row({games:{game_num:2},mode_id:2,kills:9}),row({}),row({kills:-1,games:{game_num:3}}),row({match_id:0})],
 trpcState:{json:{queries:[{queryKey:[["matches","fetchGameBans"],{}],state:{data:[{map_number:1,mode_id:1,map_id:5}]}}]}}});

test("match list keeps valid upcoming and completed matches and mode names",()=>{
 const l=matchList({props:{pageProps:listPP}});
 assert.deepEqual(l.upcoming.map(m=>m.matchId),[2,3]);
 assert.deepEqual(l.completed.map(m=>m.matchId),[1]);
 assert.deepEqual(l.modes,{1:"HP"});
});

test("map rows require complete per-map fields and drop duplicates",()=>{
 const x=mapRows({props:{pageProps:matchPP(1)}});
 assert.equal(x.rows.length,2);
 assert.deepEqual(x.rows.map(r=>[r.gameNum,r.modeId,r.kills]),[[1,1,25],[2,2,9]]);
 assert.deepEqual(x.maps,[{mapNumber:1,modeId:1,mapId:5}]);
});

test("collect fetches completed then upcoming-in-horizon pages, paced, and stops on 429",async()=>{
 const calls=[],pauses=[];
 const res=(status,html)=>({status,arrayBuffer:async()=>Buffer.from(html)});
 const client=async u=>{calls.push(new URL(u).pathname);if(u.endsWith("/matches"))return res(200,page(listPP));const id=Number(u.split("/").pop());return res(200,page(matchPP(id)));};
 const {report,docs}=await collect({client,pause:async ms=>pauses.push(ms),now:()=>new Date("2026-12-08T02:00:00Z")});
 assert.deepEqual(calls,["/matches","/match/1","/match/2"]);
 assert.deepEqual(pauses,[3000,3000]);
 assert.deepEqual(docs.map(d=>d.role),["result","history"]);
 assert.equal(report.matches,2);
 const stop=await collect({client:async u=>u.endsWith("/matches")?res(200,page(listPP)):res(429,""),pause:async()=>{},now:()=>new Date("2026-12-08T02:00:00Z")});
 assert.equal(stop.report.stopped,"http_429");assert.equal(stop.docs.length,0);
});

test("archive writes immutable keyed documents",async()=>{
 const m=new Map(),a={putIfAbsent:async(k,b)=>{if(!m.has(k))m.set(k,b);},read:async k=>m.get(k)??null};
 const keys=await archive(a,[{role:"result",observedAt:"2026-12-08T02:00:00Z",match:{matchId:1},rows:[]}]);
 assert.match(keys[0],/^morning\/esports-breakingpoint-cod-v1\/2026-12-08\/1-result-[0-9a-f]{16}\.json$/);
});

test("historical backfill checkpoints: finished seasons are listed once, archived matches are never refetched",async()=>{
 const {historical}=require("../scripts/collect-breakingpoint-cod.cjs");
 const store=new Map(),a={putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);},read:async k=>store.get(k)??null};
 const listing={...listPP,allSeasons:[{id:2026,league_id:1,end_date:"2026-10-29",title:{name_short:"BO7"}},{id:2019,league_id:2,end_date:"2019-10-25"}],
  trpcState:{json:{queries:[...listPP.trpcState.json.queries,{queryKey:[["cached","matches","fetchMatchesPage"],{input:{seasonId:2027,status:"upcoming_live",cdlOnly:true,teamIds:[]}}],state:{data:{}}}]}}};
 const calls=[];const res=(st,body,type="text/html")=>({status:st,arrayBuffer:async()=>Buffer.from(body)});
 const client=async u=>{const url=new URL(u);calls.push(url.pathname+(url.pathname.endsWith("fetchMatchesPage")?"?"+JSON.parse(url.searchParams.get("input")).json.cursor?.id:""));
  if(url.pathname==="/matches")return res(200,page(listing));
  if(url.pathname.endsWith("fetchMatchesPage")){const inp=JSON.parse(url.searchParams.get("input")).json;assert.equal(inp.status,"completed");assert.equal(inp.seasonId,2026);
   return res(200,JSON.stringify({result:{data:{json:inp.cursor?{data:[{id:1,status:"complete",completed_at:"2026-05-01T00:00:00Z"},{id:9,status:"upcoming"}],nextCursor:null}:{data:[{id:2,status:"finished",winner_id:10}],nextCursor:{id:2,datetime:"x"}}}}}));}
  if(url.pathname.endsWith("fetchMatchPageMatch")){const inp=JSON.parse(url.searchParams.get("input")).json;assert.equal(inp.slug,"cod");
   return res(200,JSON.stringify({result:{data:{json:{id:inp.matchId,team_1_id:10,team_2_id:20,games:[{game_num:1,mode_id:1,map_id:5,maps:{name:"Rewind"},modes:{name:"Hardpoint"},winner_id:10,gametime_min:10,gametime_sec:5,
    player_stats:[{player_id:100,team_id:10,player_tag:"X",kills:30,deaths:22,assists:5,damage:4000,bp_rating:1.2,hill_time:90}]}]}}}}));}
  const id=Number(url.pathname.split("/").pop());return res(200,page(matchPP(id)));};
 const opts={client,pause:async()=>{},now:()=>new Date("2026-12-08T03:00:00Z")};
 const r1=await historical(a,opts);
 assert.equal(r1.matchesArchived,2);assert.equal(r1.playerGames,2);assert.equal(r1.games,2);assert.deepEqual(r1.seasons.map(x=>x.seasonId),[2026]);
 calls.length=0;
 const r2=await historical(a,opts);
 assert.deepEqual(calls,["/matches"]);assert.equal(r2.matchesAlreadyDone,2);assert.equal(r2.matchesArchived,0);
});

test("match games keep the match's own per-map player statistics and reject duplicates",()=>{
 const {matchGames}=require("../scripts/collect-breakingpoint-cod.cjs");
 const m={id:7,team_1_id:1,team_2_id:2,games:[{game_num:2,mode_id:3,map_id:9,player_stats:[{player_id:5,team_id:1,kills:12,deaths:8,assists:2,plant_count:2},{player_id:6,team_id:2,kills:-1,deaths:3}]}]};
 const x=matchGames(m);assert.equal(x.players.length,1);assert.deepEqual(x.players[0].objective,{plant_count:2});assert.equal(x.games[0].gameNum,2);
 m.games[0].player_stats.push({player_id:5,team_id:1,kills:1,deaths:1});assert.throws(()=>matchGames(m),/duplicate_player_game/);
});

test("CS2 rows without numeric player ids use the tag within the team, flagged; runs are incremental",async()=>{
 const {cs2,matchGames}=require("../scripts/collect-breakingpoint-cod.cjs");
 const m={id:9,team_1_id:1,team_2_id:2,games:[{game_num:1,mode_id:4,map_id:3,player_stats:[{player_id:null,player_tag:"s1mple",team_id:1,kills:22,deaths:15,first_blood_count:3},{player_id:null,player_tag:"",team_id:1,kills:5,deaths:5}]}]};
 const g=matchGames(m,"cs2");assert.equal(g.players.length,1);assert.equal(g.players[0].identity,"tag_within_team");assert.equal(g.players[0].firstBloods,3);
 assert.equal(matchGames(m,"cod").players.length,0);
 const store=new Map(),a={putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);},read:async k=>store.get(k)??null};
 const res=(st,body)=>({status:st,arrayBuffer:async()=>Buffer.from(body)});let calls=0;
 const client=async u=>{calls++;if(u.includes("fetchCompletedMatches"))return res(200,JSON.stringify({result:{data:{json:[{id:9}]}}}));return res(200,JSON.stringify({result:{data:{json:m}}}));};
 const r1=await cs2(a,{client,pause:async()=>{}});assert.equal(r1.matchesArchived,1);assert.equal(r1.playerGames,1);
 calls=0;const r2=await cs2(a,{client,pause:async()=>{}});assert.equal(r2.matchesAlreadyDone,1);assert.equal(calls,1);
});
test("CS2 placeholder player stats (all zero on scored maps) are dropped, never stored as zeros",()=>{
 const {matchGames}=require("../scripts/collect-breakingpoint-cod.cjs");const a=require("node:assert/strict");
 const ps=(team,zero)=>Array.from({length:5},(_,i)=>({player_id:null,player_tag:"t"+team+i,team_id:team,kills:zero?0:10+i,deaths:zero?0:8,assists:0,damage:0,bp_rating:0,first_blood_count:null}));
 const m={id:360959,status:"complete",team_1_id:1114,team_2_id:1128,games:[
  {game_num:1,mode_id:1000,map_id:1002,team_1_id:1114,team_2_id:1128,team_1_score:13,team_2_score:9,player_stats:[...ps(1114,true),...ps(1128,true)]},
  {game_num:2,mode_id:1000,map_id:1004,team_1_id:1114,team_2_id:1128,team_1_score:11,team_2_score:13,player_stats:[...ps(1114,false),...ps(1128,false)]}]};
 const g=matchGames(m,"cs2");
 a.equal(g.games[0].playerStatsStatus,"not_populated_by_source");a.equal(g.games[1].playerStatsStatus,"populated");
 a.equal(g.players.filter(r=>r.gameNum===1).length,0);a.equal(g.players.filter(r=>r.gameNum===2).length,10);a.ok(g.players.every(r=>r.kills>0));
});

test("a season still being played is listed append-only, and the model history reads its matches",async()=>{
 const {historical}=require("../scripts/collect-breakingpoint-cod.cjs"),{codDocs}=require("../scripts/evaluate-esports-kill-models.cjs");
 const store=new Map(),a={putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);},read:async k=>store.get(k)??null};
 const listing={...listPP,allSeasons:[{id:2027,league_id:1,end_date:"2027-08-01",title:{name_short:"MW4"}}],
  trpcState:{json:{queries:[...listPP.trpcState.json.queries,{queryKey:[["cached","matches","fetchMatchesPage"],{input:{seasonId:2027,status:"upcoming_live",cdlOnly:true,teamIds:[]}}],state:{data:{}}}]}}};
 let completed=[1,2],broken=false;const res=(st,body)=>({status:st,arrayBuffer:async()=>Buffer.from(body)});
 const client=async u=>{const url=new URL(u);
  if(url.pathname==="/matches")return res(200,page(listing));
  if(url.pathname.endsWith("fetchMatchesPage"))return broken?res(500,""):res(200,JSON.stringify({result:{data:{json:{data:completed.map(id=>({id,status:"complete",winner_id:10})),nextCursor:null}}}}));
  const id=JSON.parse(url.searchParams.get("input")).json.matchId;
  return res(200,JSON.stringify({result:{data:{json:{id,team_1_id:10,team_2_id:20,games:[{game_num:1,mode_id:1,map_id:5,player_stats:[{player_id:100,team_id:10,player_tag:"X",kills:30,deaths:22}]}]}}}}));};
 const opts={client,pause:async()=>{},now:()=>new Date("2026-12-14T03:00:00Z")},lists=()=>[...store.keys()].filter(k=>k.includes("-running/")).length;
 const r=await historical(a,opts);assert.equal(r.runningSeasonAdded,2);assert.equal(lists(),1);
 assert.equal([...store.keys()].some(k=>k.includes("manifest")),false);
 let h=await codDocs(a);assert.deepEqual([h.docs.map(d=>d.match.matchId).sort(),h.report.runningSeasons,h.report.seasonsWithManifest],[[1,2],1,0]);
 await historical(a,opts);assert.equal(lists(),1,"unchanged list is not written again");
 broken=true;await historical(a,opts);assert.equal(lists(),1,"an incomplete listing writes nothing");
 broken=false;completed=[2,3];await historical(a,opts);assert.equal(lists(),2);
 h=await codDocs(a);assert.deepEqual(h.docs.map(d=>d.match.matchId).sort(),[1,2,3]);
});
