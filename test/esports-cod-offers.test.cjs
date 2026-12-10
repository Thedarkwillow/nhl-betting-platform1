"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const C=require("../src/esports-cod-offers.cjs");
const S=require("../scripts/esports-cod-offers.cjs");

// Synthetic league: 8 teams x 4 players, three maps per match (modes 1,2,3), deterministic Poisson kills.
function league(n=90,start="2026-10-01T00:00:00Z"){
 let s=11;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const pois=mu=>{let L=Math.exp(-mu),k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const docs=[];
 for(let i=0;i<n;i++){const t1=1+i%8,t2=1+(i*3+1)%8===t1?1+(i+1)%8:1+(i*3+1)%8;const games=[],players=[];
  for(let g=1;g<=3;g++){games.push({gameNum:g,modeId:g,team1Id:t1,team2Id:t2,team1Score:250,team2Score:200,playerStatsStatus:"populated"});
   for(const tm of [t1,t2])for(let k=0;k<4;k++)players.push({gameNum:g,teamId:tm,playerId:tm*10+k,playerTag:"p"+(tm*10+k),kills:pois([24,8,20][g-1]*(0.8+0.05*tm)),deaths:1});}
  docs.push({match:{matchId:5000+i,datetime:new Date(Date.parse(start)+i*12*3600000).toISOString(),winnerId:t1},games,players});}
 return docs;
}
const offer=(player,team,o)=>({projectionId:"pj-"+player+(o?.tier??""),providerPlayerId:"pp-"+player,player,team,providerGameId:"g1",eventStartsAt:"2026-12-12T20:00:00Z",
 market:"MAPS 1-3 Kills",stat:"kills",maps:[1,2,3],line:50.5,tier:"standard",...o});
const pageFor=(id,t1,t2,picks=[])=>({match:{matchId:id,team1Id:t1,team2Id:t2},maps:picks,
 rows:[t1,t2].flatMap(tm=>[0,1,2,3].map(k=>({matchId:1,matchDatetime:"2026-11-01T00:00:00Z",playerId:tm*10+k,playerTag:"P"+(tm*10+k),teamId:tm,gameNum:1,modeId:1,kills:20,matchTeam1Id:t1,matchTeam2Id:t2})))});

test("only explicit kills map scopes with a line and start are supported",()=>{
 const r=C.supportedOffers([offer("a","X"),offer("b","X",{stat:null,maps:null}),offer("c","X",{line:null}),offer("d","X",{eventStartsAt:"x"})]);
 assert.deepEqual(r.counts,{rows:4,unsupportedScope:1,noLine:1,noStart:1,supported:1});
});

test("a partner game binds to exactly one match by exact tags with consistent sides; conflicts and ambiguity stay unbound",()=>{
 const pages=new Map([[7,pageFor(7,1,2)],[8,pageFor(8,3,4)]]),cands=[{matchId:7,datetime:"x"},{matchId:8,datetime:"x"}];
 const os=["P10","P11","P12","P20","P21"].map(p=>offer(p,p.startsWith("P1")?"AAA":"BBB"));
 const b=C.bindGame(os,cands,pages);
 assert.equal(b.status,"bound");assert.equal(b.match.matchId,7);assert.equal(b.hit.get("p20").side,2);
 // A team label whose players sit on both sides is rejected.
 assert.equal(C.bindGame(os.map((o,i)=>({...o,team:i<3?"AAA":"AAA"})),cands,pages).status,"team_side_conflict");
 // Too few exact names: no binding.
 assert.equal(C.bindGame([offer("P10","AAA"),offer("Nobody","AAA"),offer("Else","BBB")],cands,pages).status,"no_roster_match");
 assert.equal(C.bindGame(os,[],pages).status,"no_event_within_90_minutes");
 // The same tags on two candidate matches: ambiguous.
 const dup=new Map([[7,pageFor(7,1,2)],[9,pageFor(9,1,2)]]);
 assert.equal(C.bindGame(os,[{matchId:7},{matchId:9}],dup).status,"ambiguous_event");
});

test("history excludes anything at or after the clock and page rows never duplicate full documents",()=>{
 const docs=league(20),clock=Date.parse(docs[10].match.datetime);
 const ms=C.historyMatches(docs,[{matchId:5001,matchDatetime:docs[1].match.datetime,playerId:10,teamId:1,gameNum:1,modeId:1,kills:99,matchTeam1Id:1,matchTeam2Id:2},
  {matchId:42,matchDatetime:"2026-10-02T01:00:00Z",playerId:10,teamId:1,gameNum:1,modeId:1,kills:30,matchTeam1Id:1,matchTeam2Id:3},
  {matchId:43,matchDatetime:"2030-01-01T00:00:00Z",playerId:10,teamId:1,gameNum:1,modeId:1,kills:30,matchTeam1Id:1,matchTeam2Id:3}],clock);
 assert.equal(ms.filter(m=>!m.partial).length,10);assert.ok(ms.every(m=>m.t<clock));
 assert.deepEqual(ms.filter(m=>m.partial).map(m=>m.matchId),[42]);
 assert.ok(!ms.find(m=>m.matchId===5001).rows.some(r=>r.kills===99));
});

test("modes come from picks, else from a unanimous recent sequence; otherwise abstain",()=>{
 const docs=league(30),ms=C.historyMatches(docs,[],Date.parse("2026-12-01T00:00:00Z")),clock=Date.parse(docs[29].match.datetime)+3600000;
 assert.deepEqual(C.modesFor([1,2,3],[{mapNumber:1,modeId:4},{mapNumber:2,modeId:5},{mapNumber:3,modeId:6}],ms,clock).modes,["4","5","6"]);
 assert.deepEqual(C.modesFor([1,2,3],[],ms,clock),{status:"ok",source:"recent_matches",modes:["1","2","3"],recentMatches:10});
 assert.equal(C.modesFor([1,2,3],[],ms,clock+90*86400000,{allowStale:false}).status,"mode_sequence_unverified");
 const stale=C.modesFor([1,2,3],[],ms,clock+90*86400000);assert.equal(stale.source,"latest_completed_sequence_stale");assert.deepEqual(stale.modes,["1","2","3"]);
 const mixed=ms.map((m,i)=>i===ms.length-1?{...m,games:m.games.map(g=>g.gameNum===3?{...g,mode:"9"}:g)}:m);
 assert.equal(C.modesFor([1,2,3],[],mixed,clock).status,"mode_sequence_varies");
});

test("forecast probabilities are coherent and pushes appear only on integer lines",()=>{
 const docs=league(90),clock=Date.parse(docs[89].match.datetime)+3600000,ms=C.historyMatches(docs,[],clock),fit=C.fitState(ms);
 const f=C.forecastOffer(fit,ms,{playerId:10,opponentId:2,maps:[1,2,3],modes:["1","2","3"],line:40.5});
 assert.equal(f.status,"forecast");
 for(const k of ["model","recentAverage","leagueAverage"]){const x=f[k];assert.ok(Math.abs(x.pHigher+x.pLower+x.pPush-1)<1e-3);assert.equal(x.pPush,0);}
 assert.ok(f.historicalFrequency.n>=5);
 const g=C.forecastOffer(fit,ms,{playerId:10,opponentId:2,maps:[1,2,3],modes:["1","2","3"],line:40});assert.ok(g.model.pPush>0);
 assert.equal(C.forecastOffer(fit,ms,{playerId:999,opponentId:2,maps:[1,2,3],modes:["1","2","3"],line:40}).status,"insufficient_history");
});

test("settlement uses only the listed maps of the bound match and voids absent players or unplayed maps",()=>{
 const row={line:40.5,maps:[1,2,3],startAt:"2026-12-12T20:00:00Z",bp:{matchId:7,playerId:10,teamId:1}};
 const g={match:{matchId:7,winnerId:1},games:[1,2,3,4].map(n=>({gameNum:n,playerStatsStatus:"populated"})),
  players:[1,2,3,4].map(n=>({gameNum:n,playerId:10,teamId:1,kills:[20,8,15,30][n-1]}))};
 const now=Date.parse("2026-12-13T00:00:00Z");
 assert.deepEqual(C.settle(row,g,{now}),{status:"graded",actual:43,outcome:"higher",modesPlayed:["undefined","undefined","undefined"],modeMatch:null});
 const m=C.settle({...row,modes:["1","2","3"]},{...g,games:g.games.map(x=>({...x,modeId:x.gameNum}))},{now});assert.equal(m.modeMatch,true);
 assert.equal(C.settle({...row,modes:["1","2","9"]},{...g,games:g.games.map(x=>({...x,modeId:x.gameNum}))},{now}).modeMatch,false);
 assert.equal(C.settle({...row,line:43},g,{now}).outcome,"push");
 assert.equal(C.settle(row,{...g,players:g.players.filter(p=>p.gameNum!==2)},{now}).reason,"player_not_on_every_listed_map");
 assert.equal(C.settle(row,{...g,games:g.games.filter(x=>x.gameNum!==3)},{now}).reason,"listed_map_not_played");
 assert.equal(C.settle(row,{...g,match:{matchId:7}},{now}).status,"pending");
 assert.equal(C.settle(row,{...g,games:g.games.map(x=>({...x,playerStatsStatus:"not_populated_by_source"}))},{now}).reason,"map_statistics_not_populated");
 assert.equal(C.settle(row,null,{now:now+5*86400000}).reason,"match_unavailable_after_48h");
});

test("scores group by tier and skip pushes",()=>{
 const f=p=>({model:{pHigher:p,pLower:1-p},recentAverage:{pHigher:0.5,pLower:0.5}});
 const s=C.score([{group:"prospective:standard",result:{status:"graded",outcome:"higher"},forecast:f(0.8)},{group:"prospective:standard",result:{status:"graded",outcome:"lower"},forecast:f(0.3)},
  {group:"prospective:goblin",result:{status:"graded",outcome:"push"},forecast:f(0.9)}]);
 assert.deepEqual(Object.keys(s),["prospective:standard"]);assert.equal(s["prospective:standard"].model.hitRate,1);assert.equal(s["prospective:standard"].recentAverage.brier,0.25);
});

// End-to-end with an in-memory archive and a fake BreakingPoint.
function memArchive(){const m=new Map();return {m,putIfAbsent:async(k,b)=>{if(!m.has(k))m.set(k,Buffer.from(b));},read:async(k,{missingOk}={})=>m.get(k)??(missingOk?null:(()=>{throw Error("missing");})())};}
const nd=pp=>'<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify({props:{pageProps:pp}})+"</script>";
function fakeBp({upcomingAt,completed}){
 return async u=>{const url=new URL(u),res=(st,b)=>({status:st,arrayBuffer:async()=>Buffer.from(b)});
  if(url.pathname==="/matches")return res(200,nd({trpcState:{json:{queries:[{queryKey:[["cached","matches","fetchUpcomingMatches"],{}],state:{data:[{id:7,datetime:upcomingAt,team_1_id:1,team_2_id:2}]}}]}}}));
  if(url.pathname==="/match/7")return res(200,nd({initialMatchState:{id:7,team_1_id:1,team_2_id:2},trpcState:{json:{queries:[]}},
   playersLastFiveMatchStats:[1,2].flatMap(tm=>[0,1,2,3].map(k=>({match_id:4999,player_id:tm*10+k,player_tag:"p"+(tm*10+k),team_id:tm,mode_id:1,kills:20,deaths:20,games:{game_num:1},matches:{datetime:"2026-11-20T00:00:00Z",team_1_id:1,team_2_id:2}})))}));
  if(url.pathname.endsWith("fetchMatchPageMatch"))return completed?res(200,JSON.stringify({result:{data:{json:completed}}})):res(404,"");
  return res(404,"");};
}
test("freeze writes once per offer with readback and index; grading settles and dedupes",async()=>{
 const a=memArchive(),docs=league(90,"2026-09-15T00:00:00Z"),key="morning/esports-partner-offers-v1/2026-12-10/0323-COD.json";
 const start="2026-12-12T20:00:00Z",rows=["p10","p11","p12","p13","p20","p21"].map(p=>offer(p,p.startsWith("p1")?"AAA":"BBB",{eventStartsAt:start}));
 rows.push(offer("p10","AAA",{eventStartsAt:start,tier:"goblin",line:35.5,projectionId:"pj-g"}),offer("p20","BBB",{eventStartsAt:start,stat:null,maps:null}));
 await a.putIfAbsent(key,Buffer.from(JSON.stringify({kind:"restricted_partner_esports_offer_capture_v1",title:"COD",capturedAt:"2026-12-10T11:23:00.000Z",rows})));
 const opts={client:fakeBp({upcomingAt:start}),pause:async()=>{},now:()=>new Date("2026-12-10T12:00:00Z"),historyDocs:docs};
 const dry=await S.freeze(a,key,{...opts,dry:true});assert.equal(dry.status,"dry_run");assert.equal(dry.written,0);assert.equal(dry.forecasts.forecast,7);
 const r=await S.freeze(a,key,opts);
 assert.equal(r.status,"frozen_immutable_readback_verified");assert.equal(r.binding.boundOffers,7);assert.equal(r.prospective,7);assert.equal(r.capture.unsupportedScope,1);
 assert.ok(!JSON.stringify(r).includes("p10"));
 const again=await S.freeze(a,key,opts);assert.equal(again.forecasts.alreadyFrozen,7);assert.equal(again.status,"nothing_to_freeze");
 await assert.rejects(S.freeze(a,"other/key.json",opts),/invalid_capture_key/);
 // Before the start: pending. After completion: graded from the match's own maps 1-3.
 const pend=await S.grade(a,{client:fakeBp({upcomingAt:start}),pause:async()=>{},now:()=>new Date("2026-12-11T00:00:00Z")});
 assert.equal(pend.pending.not_started,7);assert.equal(pend.written,0);
 const completed={id:7,team_1_id:1,team_2_id:2,winner_id:1,completed_at:"2026-12-12T23:00:00Z",games:[1,2,3,4].map(n=>({game_num:n,mode_id:n<4?n:1,team_1_score:250,team_2_score:100,
  player_stats:[1,2].flatMap(tm=>[0,1,2,3].map(k=>({player_id:tm*10+k,team_id:tm,player_tag:"x",kills:n===4?50:15+k,deaths:10})))}))};
 const g=await S.grade(a,{client:fakeBp({upcomingAt:start,completed}),pause:async()=>{},now:()=>new Date("2026-12-13T00:00:00Z")});
 assert.equal(g.graded.higher+g.graded.lower+g.graded.push,7);assert.equal(g.written,1);assert.ok(g.scores["prospective:standard"].model.n>=1);assert.ok(g.scores["prospective:goblin"]);
 const g2=await S.grade(a,{client:async()=>{throw Error("no network");},pause:async()=>{},now:()=>new Date("2026-12-14T00:00:00Z")});
 assert.equal(g2.alreadyGraded,1);assert.equal(g2.requests,0);assert.equal(g2.graded.higher+g2.graded.lower+g2.graded.push,7);
});
test("latest capture walks back minute keys in Pacific time",async()=>{
 const a=memArchive();await a.putIfAbsent("morning/esports-partner-offers-v1/2026-12-10/0147-COD.json",Buffer.from("{}"));
 assert.equal(await S.latestCapture(a,{now:()=>new Date("2026-12-10T11:30:00Z")}),"morning/esports-partner-offers-v1/2026-12-10/0147-COD.json");
 assert.equal(await S.latestCapture(a,{now:()=>new Date("2026-12-10T09:00:00Z"),hours:1}),null);
});

test("the official match roster is authoritative: departed players do not bind, new signings do, changes are counted",()=>{
 const page=pageFor(7,1,2);page.officialRoster={team1:[{id:10,tag:"P10"},{id:11,tag:"P11"},{id:12,tag:"P12"},{id:99,tag:"NewGuy",role:"SMG"}],team2:[{id:20,tag:"P20"},{id:21,tag:"P21"},{id:22,tag:"P22"},{id:13,tag:"P13"}]};
 const r=C.rosterOf(page);assert.equal(r.length,8);assert.equal(r.find(p=>p.key==="newguy").role,"SMG");assert.equal(r.find(p=>p.key==="p13").side,2);
 assert.deepEqual(C.rosterChanges(page),{officialPlayers:8,movedIn:1,noRecentRows:1,departed:1});
 const os=["P10","P11","NewGuy","P23","P20","P21"].map(p=>offer(p,["P10","P11","NewGuy"].includes(p)?"AAA":"BBB"));
 const b=C.bindGame(os,[{matchId:7}],new Map([[7,page]]));assert.equal(b.status,"bound");assert.equal(b.hit.get("newguy").playerId,99);assert.ok(!b.hit.has("p23"));
 assert.equal(C.rosterChanges(pageFor(7,1,2)),null);
});
