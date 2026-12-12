"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const S=require("../scripts/esports-valorant-offers.cjs");
// Synthetic VLR history: teams 7 and 8 (players 70-74, 80-84) plus others, 40 matches.
function history(n=40){
 let s=5;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};const docs=[];
 for(let i=0;i<n;i++){const t1=i%2?7:9,t2=i%2?8:10;const games=[],players=[];
  for(let g=1;g<=2;g++){const r1=13,r2=5+Math.floor(rnd()*8);games.push({matchId:i+1,gameNum:g,modeId:"Ascent",team1Id:t1,team2Id:t2,team1Score:r1,team2Score:r2,playerStatsStatus:"populated"});
   for(const tm of [t1,t2])for(let k=0;k<5;k++)players.push({matchId:i+1,gameNum:g,teamId:tm,playerId:tm*10+k,playerTag:"P"+(tm*10+k),kills:10+Math.floor(rnd()*12),deaths:12});}
  docs.push({kind:"vlr_valorant_match_games_v1",match:{matchId:i+1,datetime:new Date(Date.parse("2026-10-20T00:00:00Z")+i*86400000).toISOString(),team1Id:t1,team2Id:t2,final:true,completed:true},games,players});}
 return docs;
}
const nd=(id,utc,t1,t2,{final=false,games=""}={})=>`<div class="match-header"><div class="moment-tz-convert" data-utc-ts="${utc}">x</div><div class="match-header-vs"><a class="match-header-link" href="/team/${t1}/a"></a><a class="match-header-link" href="/team/${t2}/b"></a></div>${final?'<div class="match-header-vs-note">final</div>':""}<div class="match-header-note"></div></div><div class="vm-stats">${games}</div>`;
const sq=v=>`<span class="stats-sq"><span class="side mod-both">${v}</span></span>`;
const row=(id,k)=>`<div class="ovw-row"><div class="ovw-cell mod-player"><div class="ovw-player"><a href="/player/${id}/x"><div class="ovw-player-name text-of">P${id}</div></a></div></div><div class="ovw-cell mod-agents"><img title="Jett"></div><div class="ovw-cell">${sq(200)}</div><div class="ovw-cell mod-kda"><span class="ovw-kda-stat"><span class="side mod-both">${k}</span></span><span class="ovw-kda-stat"><span class="side mod-both">10</span></span><span class="ovw-kda-stat"><span class="side mod-both">2</span></span></div></div>`;
const game=(gid,k)=>`<div class="vm-stats-game" data-game-id="${gid}"><div class="vm-stats-game-header"><div class="score">13</div><div class="map-name"><span>Bind</span></div><div class="score">7</div></div><div class="ovw-table"><div class="ovw-row mod-head"></div>${[70,71,72,73,74].map(i=>row(i,k)).join("")}</div><div class="ovw-table"><div class="ovw-row mod-head"></div>${[80,81,82,83,84].map(i=>row(i,k-2)).join("")}</div></div>`;
function fake({final}){const res=(st,b)=>({status:st,arrayBuffer:async()=>Buffer.from(b)});
 return async u=>{const p=new URL(u).pathname;if(p==="/matches")return res(200,'<a href="/500/a-vs-b" class="match-item">x</a><a href="/501/c-vs-d" class="match-item">y</a>');
  if(p==="/500/")return res(200,nd(500,"2026-12-12 13:00:00",7,8,final?{final:true,games:game("1",20)+game("2",14)}:{}));
  if(p==="/501/")return res(200,nd(501,"2026-12-14 18:00:00",9,10));return res(404,"");};}
function mem(){const m=new Map();return {m,putIfAbsent:async(k,b)=>{if(!m.has(k))m.set(k,Buffer.from(b));},read:async(k,{missingOk}={})=>m.get(k)??(missingOk?null:(()=>{throw Error("missing "+k);})())};}
const offer=(p,team,o)=>({projectionId:"v-"+p,providerPlayerId:"pp"+p,player:p,team,providerGameId:"g9",eventStartsAt:"2026-12-12T18:00:00Z",market:"MAPS 1-2 Kills",stat:"kills",maps:[1,2],line:30.5,tier:"standard",...o});
test("Valorant offers bind to one VLR match, freeze once, and grade only when the series is final",async()=>{
 const a=mem(),key="morning/esports-partner-offers-v1/2026-12-10/0323-VALORANT.json";
 const rows=["P70","P71","P72","P80","P81"].map(p=>offer(p,p<"P8"?"AAA":"BBB"));rows.push(offer("Unknown","AAA"));
 await a.putIfAbsent(key,Buffer.from(JSON.stringify({kind:"restricted_partner_esports_offer_capture_v1",title:"VALORANT",capturedAt:"2026-12-10T11:23:00Z",rows})));
 const base={pause:async()=>{},now:()=>new Date("2026-12-11T00:00:00Z"),historyDocs:history()};
 // freeze() stamps its readback with the real clock (production behaviour); pin it to the fixture day so the
 // prospective/retrospective split does not depend on when the test runs.
 const realNow=Date.now;Date.now=()=>Date.parse("2026-12-11T00:00:00Z");
 let r;try{r=await S.freeze(a,key,{...base,client:fake({final:false})});
 assert.equal(r.status,"frozen_immutable_readback_verified");assert.equal(r.binding.bound,1);assert.equal(r.binding.boundOffers,5);assert.equal(r.forecasts.forecast,5);
 assert.ok(!JSON.stringify(r).includes("P70"));
 assert.equal((await S.freeze(a,key,{...base,client:fake({final:false})})).forecasts.alreadyFrozen,5);
 }finally{Date.now=realNow;}
 const live=await S.grade(a,{client:fake({final:false}),pause:async()=>{},now:()=>new Date("2026-12-12T20:00:00Z")});assert.equal(live.pending.not_final,5);assert.equal(live.written,0);
 const g=await S.grade(a,{client:fake({final:true}),pause:async()=>{},now:()=>new Date("2026-12-13T00:00:00Z")});
 assert.equal(g.graded.higher,3);assert.equal(g.graded.lower,2);assert.equal(g.written,1);assert.ok(g.scores["prospective:standard"].model.n===5);
});
test("roster rows keep each player's latest team only",()=>{
 const rr=S.rosterRows(history(),{team1Id:7,team2Id:8},Date.parse("2026-12-11T00:00:00Z"));
 assert.deepEqual([...new Set(rr.map(r=>r.teamId))].sort(),[7,8]);assert.equal(rr.length,10);
});
const teamPage=(ids,{staff=[],inactive=[]}={})=>`<div class="wf-card"><div class="wf-module-label">players</div>${ids.map(i=>`<div class="team-roster-item"><a href="/player/${i}/x"><div class="team-roster-item-name"><div class="team-roster-item-name-alias"><i class="flag mod-us"></i> P${i}</div><div class="team-roster-item-name-real">R</div>${inactive.includes(i)?'<div class="wf-tag team-roster-item-name-role">inactive</div>':""}</div></a></div>`).join("")}<div class="wf-module-label">staff</div>${staff.map(i=>`<div class="team-roster-item"><a href="/player/${i}/x"><div class="team-roster-item-name"><div class="team-roster-item-name-alias">P${i}</div><div class="wf-tag team-roster-item-name-role">head coach</div></div></a></div>`).join("")}</div>`;
test("team-page roster keeps players, drops staff and inactive",()=>{
 assert.deepEqual(S.teamRoster(teamPage([70,71,72,73,74,75],{staff:[99],inactive:[75]})).map(p=>p.id),[70,71,72,73,74]);
 assert.equal(S.teamRoster(teamPage([1])).at(0).tag,"P1");assert.deepEqual(S.teamRoster("<html></html>"),[]);
});
test("current team-page rosters bind players with no archived history",async()=>{
 const a=mem(),key="morning/esports-partner-offers-v1/2026-12-10/0323-VALORANT.json";
 // Player 76 joined team 7 recently: no archived rows, present on the team page.
 const rows=["P70","P71","P76","P80","P81"].map(p=>offer(p,p<"P8"?"AAA":"BBB"));
 await a.putIfAbsent(key,Buffer.from(JSON.stringify({kind:"restricted_partner_esports_offer_capture_v1",title:"VALORANT",capturedAt:"2026-12-10T11:23:00Z",rows})));
 const base=fake({final:false}),res=(st,b)=>({status:st,arrayBuffer:async()=>Buffer.from(b)});
 const client=async u=>{const p=new URL(u).pathname;if(p==="/team/7/")return res(200,teamPage([70,71,72,73,76]));if(p==="/team/8/")return res(200,teamPage([80,81,82,83,84]));return base(u);};
 const r=await S.freeze(a,key,{pause:async()=>{},now:()=>new Date("2026-12-11T00:00:00Z"),historyDocs:history(),client,dry:true});
 assert.equal(r.vlr.teamRosters,1);assert.equal(r.binding.bound,1);assert.equal(r.binding.boundOffers,5);
 assert.equal(r.rosterChanges.noRecentRows,1);assert.equal(r.rosterChanges.departed,1);
});
