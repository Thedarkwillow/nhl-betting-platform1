"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const E=require("../src/esports-edge-challenger.cjs");
// Synthetic league where map choice and team strength drive kills, so mapPool and winProb have real signal.
function league(title,{n=260,seed=5}={}){
 let s=seed;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const pois=mu=>{let L=Math.exp(-mu),k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const teams=[1,2,3,4,5,6,7,8],str=t=>t/8,maps=["ascent","bind","haven","split"],pref=t=>maps[t%4];
 const docs=[];
 for(let i=0;i<n;i++){const t1=teams[i%8];let t2=teams[Math.floor(rnd()*8)];if(t2===t1)t2=teams[(i+3)%8];
  const games=[],players=[];
  for(let g=1;g<=2;g++){const map=rnd()<0.85?pref(g===1?t1:t2):maps[Math.floor(rnd()*4)];const p1=0.5+0.6*(str(t1)-str(t2));const w1=rnd()<p1;
   const close=1-Math.abs(p1-0.5);const rounds=13+Math.round(5+8*close*rnd());const s1=w1?13:rounds-13,s2=w1?rounds-13:13;
   games.push({gameNum:g,map,team1Id:t1,team2Id:t2,team1Score:s1,team2Score:s2});
   for(const [team,won] of [[t1,w1],[t2,!w1]])for(let k=0;k<5;k++){const mapBoost=map===maps[k%4]?1.5:0.85;
    players.push({gameNum:g,teamId:team,playerId:team*10+k,playerTag:"p",agent:k===0?"jett":"sova",kills:pois(rounds*0.68*mapBoost*(won?1.12:0.9)*(1+0.08*k)/1.2)});}}
  docs.push({match:{matchId:5000+i,datetime:new Date(Date.parse("2026-01-01T00:00:00Z")+i*3600000*20).toISOString(),eventId:1},games,players});}
 return docs;
}
test("edge challenger is rolling-origin, aggregate-only, and finds planted map/strength signal",()=>{
 const ms=E.fromKillModelDocs(league("VALORANT"),"VALORANT");
 a.equal(ms.length,260);a.ok(ms[0].games[0].map);a.equal(ms[0].rows.find(r=>r.player==="id:10").role,"duelist");
 const r=E.backtest(ms,"VALORANT");
 a.ok(r.metrics.base.n>500);
 a.ok(r.metrics["+mapPool"].meanLogScore>r.metrics.base.meanLogScore,"planted map effect");
 const out={kind:E.KIND,researchOnly:true,modelApproved:false,promotionEligible:false,paidRequests:0,results:{VALORANT:{...r,answers:undefined,verdicts:E.verdicts(r)}}};
 a.ok(E.validatePublic(JSON.parse(JSON.stringify(out))));
});
test("no leakage: changing a future match does not change earlier predictions",()=>{
 const docs=league("VALORANT",{n:120});const ms=E.fromKillModelDocs(docs,"VALORANT");
 const q=[{t:ms[80].t,player:"id:10",teamId:1,oppId:2,modes:["valorant","valorant"],line:30.5,outcome:"higher",frozen:{pHigher:0.5,pLower:0.5}}];
 const r1=E.backtest(ms,"VALORANT",{queries:q});
 const docs2=JSON.parse(JSON.stringify(docs));for(const p of docs2[119].players)p.kills=99;
 const r2=E.backtest(E.fromKillModelDocs(docs2,"VALORANT"),"VALORANT",{queries:q});
 a.deepEqual(r1.answers[0].r,r2.answers[0].r);
 const s=E.scoreReplay(r1.answers);a.equal(s.gradedNonPushRows,1);a.ok(s.scores.all.n===1&&s.scores.frozenModel.n===1);
});
test("Dota series grouping and LoL date batches",()=>{
 const od=[];for(let i=0;i<40;i++)for(let g=0;g<2;g++)od.push({kind:"opendota_pro_match_v1",matchId:100+i*2+g,seriesId:900+i,startTime:new Date(Date.parse("2026-02-01T00:00:00Z")+i*86400000+g*3600000).toISOString(),durationSeconds:2000+g*100,patch:58,leagueId:1,radiantTeamId:1,direTeamId:2,radiantWin:g===0,
  players:Array.from({length:10},(_,k)=>({accountId:k+1,teamId:k<5?1:2,opponentTeamId:k<5?2:1,kills:3+k%4,laneRole:1+k%3}))});
 const dm=E.fromOpenDota(od);a.equal(dm.length,40);a.equal(dm[0].games.length,2);
 const r=E.backtest(dm,"DOTA2");a.ok(r.metrics.base.n>0);
 const gl=[{kind:"golgg_lol_player_matchlist_v1",playerId:7,rows:Array.from({length:30},(_,k)=>({gameId:k+1,date:"2026-03-"+String(1+Math.floor(k/2)).padStart(2,"0"),kills:k%6,duration:"31:00",tournament:k%2?"LCK 2026":"Regional"}))}];
 const lm=E.fromGolgg(gl);a.ok(lm.every(m=>m.batchByDate));const lr=E.backtest(lm,"LOL");a.ok(lr.metrics.base.n>0);
});
test("graded offer replay reads only prospective graded rows and never writes",async()=>{
 const {gradedQueries}=require("../scripts/evaluate-esports-edge-challenger.cjs");const {sha}=require("../scripts/morning-board-identity-join.cjs");
 const store=new Map(),B="morning/esports-valorant-forecast-v1",key=B+"/2026-12-10/VALORANT-x.json";
 const row=(k,start)=>({offerKey:k,startAt:start,line:30.5,maps:[1,2],tier:"Standard",bp:{playerId:5,teamId:1,opponentId:2},forecast:{model:{pHigher:0.6,pLower:0.4}}});
 store.set(B+"/index/1.json",JSON.stringify({key,at:"2026-12-10T10:00:00Z"}));
 store.set(key,JSON.stringify({forecastAt:"2026-12-10T10:00:00Z",rows:[row("a","2026-12-10T12:00:00Z"),row("b","2026-12-10T10:05:00Z"),row("c","2026-12-10T12:00:00Z"),row("a","2026-12-10T12:00:00Z")]}));
 store.set(B+"/grades/"+sha(Buffer.from(key)).slice(0,32)+".json",JSON.stringify({results:[{offerKey:"a",status:"graded",outcome:"higher"},{offerKey:"b",status:"graded",outcome:"lower"},{offerKey:"c",status:"void"}]}));
 const a={read:async(k,o)=>store.has(k)?Buffer.from(store.get(k)):(o?.missingOk?null:(()=>{throw Error("missing")})()),write:()=>{throw Error("no writes")}};
 const {queries,report}=await gradedQueries(a,"VALORANT");

 require("node:assert/strict").equal(queries.length,1);require("node:assert/strict").deepEqual(queries[0].modes,["valorant","valorant"]);
 require("node:assert/strict").deepEqual({graded:report.graded,retro:report.retrospective,dup:report.duplicates,notGraded:report.notGradedYet},{graded:1,retro:1,dup:1,notGraded:1});
});
test("CS2 replay uses team-resolved ids and grades kept in row receipts",async()=>{
 const {gradedQueries}=require("../scripts/evaluate-esports-edge-challenger.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs"),P=require("../scripts/esports-grade-row-receipts.cjs");
 const store=new Map(),B="morning/esports-cs2-forecast-v1",start="2026-12-15T12:00:00Z",source="kaggle:ektarr/counter-strike-pro-matches",gradedAt="2026-12-22T00:00:00.000Z";
 const row=k=>({offerKey:k,projectionId:k,providerGameId:"g",market:"MAPS 1-2 Kills",startAt:start,line:30.5,maps:[1,2],tier:"standard",bp:{playerId:"5",teamId:"901",opponentId:"902"},forecast:{model:{pHigher:0.6,pLower:0.4}}});
 const raw=Buffer.from(JSON.stringify({forecastAt:"2026-12-15T10:00:00Z",rows:[row("a"),row("b")]})),key=B+"/2026-12-15/CS2-"+sha(raw).slice(0,24)+".json";
 store.set(B+"/index/1.json",Buffer.from(JSON.stringify({key,at:"2026-12-15T10:00:00Z"})));store.set(key,raw);
 const ar={read:async(k,o)=>store.has(k)?store.get(k):(o?.missingOk?null:(()=>{throw Error("missing")})()),putIfAbsent:async(k,b)=>{store.set(k,b);return true;}};
 await P.write(ar,{base:B,sport:"CS2",forecastKey:key,raw,row:row("a"),gradedAt,result:{offerKey:"a",status:"graded",actual:33,outcome:"higher",source,resolvedAt:gradedAt}});
 const {queries,report}=await gradedQueries({read:ar.read},"CS2",{canon:id=>({901:"1",902:"2"})[id]??id,now:Date.parse("2026-12-22T01:00:00Z")});
 a.deepEqual(queries.map(q=>[q.teamId,q.oppId,q.outcome]),[[1,2,"higher"]]);
 a.deepEqual({graded:report.graded,fromReceipt:report.gradedFromRowReceipt,open:report.notGradedYet},{graded:1,fromReceipt:1,open:1});
});
