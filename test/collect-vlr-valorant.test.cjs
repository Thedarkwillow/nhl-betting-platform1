"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const V=require("../scripts/collect-vlr-valorant.cjs");
const sq=v=>`<span class="stats-sq"><span class="side mod-both">${v}</span><span class="side mod-t">&nbsp;</span><span class="side mod-ct">&nbsp;</span></span>`;
const row=(id,k,d,a,acs)=>`<div class="ovw-row"><div class="ovw-cell mod-player"><div class="ovw-player"><i class="flag mod-br"></i><a href="/player/${id}/p${id}"><div class="ovw-player-name text-of">P${id}</div><div class="ovw-player-tag ge-text-light">TAG</div></a></div></div><div class="ovw-cell mod-agents"><div class="ovw-agents"><span class="stats-sq mod-agent small"><img src="/x.png" alt="jett" title="Jett"></span></div></div><div class="ovw-cell">${sq("&nbsp;")}</div><div class="ovw-cell">${sq(acs)}</div><div class="ovw-cell mod-kda"><span class="stats-sq mod-kda"><span class="ovw-kda-stat"><span class="side mod-both">${k}</span></span><span class="num-space">/</span><span class="ovw-kda-stat"><span class="side mod-both">${d}</span></span><span class="num-space">/</span><span class="ovw-kda-stat"><span class="side mod-both">${a}</span></span></span></div><div class="ovw-cell">${sq("+3")}</div></div>`;
const table=(base,k,zero)=>`<div class="ovw-table"><div class="ovw-row mod-head"><div class="ovw-th mod-player"></div></div>${[0,1,2,3,4].map(i=>zero?row(base+i,0,0,0,0):row(base+i,k+i,10,3,200+i)).join("")}</div>`;
const game=(gid,s1,s2,k=15,zero=false)=>`<div class="vm-stats-game" data-game-id="${gid}"><div class="vm-stats-game-header"><div class="team"><div class="score mod-win">${s1}</div><div><div class="team-name">A</div></div></div><div class="map"><div class="map-name"><span>Ascent<span class="picked">PICK</span></span></div></div><div class="team mod-right"><div class="score">${s2}</div></div></div><div class="vlr-rounds"></div><div class="ovw-scroll-wrap">${table(100,k,zero)}${table(200,k-3,zero)}</div></div>`;
const page=(games)=>`<div class="match-header"><a class="match-header-event" href="/event/55/x"></a><div class="moment-tz-convert" data-utc-ts="2026-12-09 18:00:00">x</div><div class="match-header-vs"><a class="match-header-link wf-link-hover mod-1" href="/team/7/a"></a><a class="match-header-link mod-2" href="/team/8/b"></a></div><div class="match-header-vs-note">final</div><div class="match-header-note"></div></div><div class="vm-stats"><div class="vm-stats-container">${games}</div></div>`;

test("results page lists completed match ids once, in order",()=>{
 const h=`<a href="/797972/a-vs-b" class="wf-module-item match-item mod-color">x</a><a href="/797972/a-vs-b" class="wf-module-item match-item">x</a><a href="/797971/c-vs-d" class="match-item">y</a><a href="/news/1/x" class="match-item">z</a><a href="/797970/e-vs-f">no class</a>`;
 assert.deepEqual(V.resultIds(h),[797972,797971]);
});
test("match pages yield per-map rows for played maps only, skipping the all-maps block and placeholders",()=>{
 const x=V.parseMatch(page(game("all",2,1)+game("9001",13,11)+game("9002",9,13)+game("9003",13,0,0,true)),797972);
 assert.equal(x.match.datetime,"2026-12-09T23:00:00Z");assert.equal(x.match.team1Id,7);assert.equal(x.match.team2Id,8);assert.equal(x.match.eventId,55);
 assert.equal(x.games.length,2);assert.deepEqual(x.games.map(g=>[g.gameNum,g.team1Score+g.team2Score,g.vlrGameId]),[[1,24,9001],[2,22,9002]]);
 assert.equal(x.players.length,20);assert.equal(x.excluded.allMaps,1);assert.equal(x.excluded.incompleteRows,1);
 const p=x.players.find(r=>r.playerId===100&&r.gameNum===1);assert.deepEqual([p.kills,p.deaths,p.assists,p.acs,p.agent,p.teamId],[15,10,3,200,"Jett",7]);
 assert.equal(x.players.find(r=>r.playerId===200).teamId,8);
});
test("vlr documents feed the per-round kill model like CS2",()=>{
 const KM=require("../src/esports-kill-model.cjs");
 const docs=[];for(let i=0;i<40;i++){const x=V.parseMatch(page(game(String(i*10+1),13,9+i%3,14+i%5)+game(String(i*10+2),11,13,12+i%4)),1000+i);x.match.datetime=new Date(Date.parse("2026-10-01T00:00:00Z")+i*86400000).toISOString();docs.push(x);}
 const ms=KM.normalize(docs,"VALORANT");assert.equal(ms.length,40);assert.ok(ms[0].games.every(g=>g.units>20&&g.mode==="valorant"));
 const r=KM.backtest(ms,"VALORANT");assert.ok(r.models.model.n>100);
});
test("collector stops on 403, skips done matches and archives immutably",async()=>{
 const m=new Map(),a={putIfAbsent:async(k,b)=>{if(!m.has(k))m.set(k,Buffer.from(b));},read:async(k,{missingOk}={})=>m.get(k)??(missingOk?null:null)};
 const res=(st,b)=>({status:st,arrayBuffer:async()=>Buffer.from(b)});
 const html=page(game("1",13,5));
 const client=async u=>new URL(u).pathname==="/matches/results"?res(200,`<a href="/5/a" class="match-item">x</a><a href="/6/b" class="match-item">x</a>`):res(200,html);
 const r=await V.collect(a,{client,pause:async()=>{},now:()=>new Date("2026-12-10T16:00:00Z")});
 assert.equal(r.archived,2);assert.equal(r.playerGames,20);assert.ok(!JSON.stringify(r).includes("P100"));
 const again=await V.collect(a,{client,pause:async()=>{},now:()=>new Date("2026-12-10T17:00:00Z")});assert.equal(again.alreadyDone,2);assert.equal(again.requests,1);
 assert.equal((await V.readAll(a)).length,2);
 const blocked=await V.collect(memless(),{client:async()=>res(403,""),pause:async()=>{}});assert.equal(blocked.stopped,"http_403");
 function memless(){return {putIfAbsent:async()=>{},read:async()=>null};}
});
test("index slot lookup is logarithmic and exact",async()=>{
 const m=new Set(),a={read:async k=>{a.n++;return m.has(k)?Buffer.from("1"):null;},n:0};
 assert.equal(await V.nextIndex(a,"p/"),1);
 for(let i=1;i<=1000;i++)m.add("p/"+i+".json");a.n=0;
 assert.equal(await V.nextIndex(a,"p/"),1001);assert.ok(a.n<30);
});
test("a live series (no final note) is not completed even with per-map rows",()=>{
 const live=page(game("1",13,5)).replace('<div class="match-header-vs-note">final</div>','<div class="match-header-vs-note">live</div>');
 const x=V.parseMatch(live,9);assert.equal(x.games.length,1);assert.equal(x.match.completed,false);
 assert.equal(V.parseMatch(page(game("1",13,5)),9).match.completed,true);
});
test("collection stops cleanly at the time budget",async()=>{
 const V=require("../scripts/collect-vlr-valorant.cjs");let t=0;
 const client=async()=>({status:200,arrayBuffer:async()=>Buffer.from('<a href="/1/a" class="match-item">x</a>')});
 const a={read:async()=>null,putIfAbsent:async()=>{}};
 const r=await V.collect(a,{client,pause:async()=>{t+=60000;},now:()=>new Date(t),pages:[1,2,3],budgetMs:90000,dry:true});
 assert.equal(r.stopped,"time_budget");assert.ok(r.requests<=3);
});
test("VLR.gg data-utc-ts is Eastern wall time: EST and EDT convert to UTC; old archive documents are normalized once",()=>{
 const V=require("../scripts/collect-vlr-valorant.cjs");
 assert.equal(V.easternToUtc("2026-12-11 19:40:00"),"2026-12-12T00:40:00Z");
 assert.equal(V.easternToUtc("2026-07-01 12:00:00"),"2026-07-01T16:00:00Z");
 const old={kind:"vlr_valorant_match_games_v1",match:{matchId:1,datetime:"2026-12-11T19:40:00Z"}};
 const n=V.normalizeClock(old);assert.equal(n.match.datetime,"2026-12-12T00:40:00Z");assert.equal(V.normalizeClock(n).match.datetime,"2026-12-12T00:40:00Z");
 const fresh={matchClock:"utc_from_eastern",match:{matchId:2,datetime:"2026-12-12T00:40:00Z"}};assert.equal(V.normalizeClock(fresh),fresh);
});
