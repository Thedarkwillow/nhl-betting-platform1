"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const m=require("../src/esports-kill-model.cjs");
function league(sport,{n=120,seed=3}={}){
 let s=seed;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const pois=mu=>{let L=Math.exp(-mu),k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const teams=[1,2,3,4,5,6,7,8],skill=t=>0.8+0.05*t;const docs=[];
 for(let i=0;i<n;i++){
  const t1=teams[i%8],t2=teams[(i*3+1)%8]===t1?teams[(i+1)%8]:teams[(i*3+1)%8];
  const games=[],players=[];
  for(let g=1;g<=3;g++){const mode=sport==="CS2"?1:[1,2,3][g-1],rounds=sport==="CS2"?18+Math.floor(rnd()*8):null;
   games.push({gameNum:g,modeId:mode,team1Id:t1,team2Id:t2,team1Score:sport==="CS2"?13:250,team2Score:sport==="CS2"?rounds-13:200});
   for(const [team,opp] of [[t1,t2],[t2,t1]])for(let k=0;k<4;k++){
    const base=sport==="CS2"?0.7*rounds:[24,8,20][g-1];
    players.push({gameNum:g,teamId:team,playerId:team*10+k,playerTag:"x",kills:pois(base*skill(team)*(1+0.1*k)/1.2),deaths:1});}}
  const doc={match:{matchId:1000+i,datetime:new Date(Date.parse("2026-01-01T00:00:00Z")+i*86400000).toISOString()},games,players};
  docs.push(doc);if(i%10===0)docs.push(JSON.parse(JSON.stringify(doc)));// embedded duplicate
 }
 return docs;
}
test("COD and CS2 backtests are leakage-free, deduplicated and beat a no-player baseline on a skill-structured league",()=>{
 for(const sport of ["COD","CS2"]){
  const docs=league(sport),ms=m.normalize(docs,sport);
  a.equal(ms.length,120);
  const r=m.backtest(ms,sport);
  a.equal(r.warmupMatches,36);a.ok(r.models.model.n>300);
  a.ok(r.models.model.meanLogScore>r.models.leagueAverage.meanLogScore,sport+" model should beat league average");
  a.ok(r.models.model.mae<r.models.leagueAverage.mae);
  a.ok(r.models.model.coverage80>0.6&&r.models.model.coverage80<0.97);
 }
});
test("a later match never changes an earlier prediction",()=>{
 const ms=m.normalize(league("COD"),"COD");
 const full=m.backtest(ms,"COD",{warmupShare:0.3,keepPredictions:true}).predictions.model;
 const prefix=m.backtest(ms.slice(0,90),"COD",{warmupShare:36/90,keepPredictions:true}).predictions.model;
 a.ok(prefix.length>100&&full.length>prefix.length);
 for(let i=0;i<prefix.length;i++){a.equal(full[i].matchId,prefix[i].matchId);a.equal(full[i].mu,prefix[i].mu);a.equal(full[i].alpha,prefix[i].alpha);}
});
test("published evaluation carries no identifiers and is never qualified",()=>{
 const r=m.evaluate({COD:league("COD"),CS2:league("CS2")},{generatedAt:"2026-12-08T00:00:00Z"});
 a.equal(m.validatePublic(r),true);a.equal(r.promotionEligible,false);
 a.throws(()=>m.validatePublic({...r,leak:{playerId:1}}));
});
test("distribution helpers are coherent",()=>{
 let s=0;for(let k=0;k<200;k++)s+=Math.exp(m.logPmf(k,20,0.1));a.ok(Math.abs(s-1)<1e-9);
 a.ok(Math.abs(m.cdf(19,20,0)-0.4703)<0.001);a.ok(m.quantile(0.5,20,0)>=19&&m.quantile(0.5,20,0)<=20);
});
test("evaluator reads manifests and markers from the archive and publishes aggregates only",async()=>{
 const {run}=require("../scripts/evaluate-esports-kill-models.cjs");
 const store=new Map(),B="morning/esports-breakingpoint-cod-v1";
 const docs=league("COD",{n:60}).filter((d,i,all)=>all.findIndex(x=>x.match.matchId===d.match.matchId)===i);
 store.set(B+"/history/season-2026-cdl-manifest-v2.json",JSON.stringify({matchIds:docs.map(d=>d.match.matchId).concat([99999])}));
 for(const d of docs){const k=B+"/2026-01-01/"+d.match.matchId+".json";store.set(k,JSON.stringify(d));store.set(B+"/history/done-v2/"+d.match.matchId+".json",JSON.stringify({key:k}));}
 const cs=league("CS2",{n:40}).filter((d,i,all)=>all.findIndex(x=>x.match.matchId===d.match.matchId)===i).map(d=>({...d,match:{...d.match,matchId:d.match.matchId+5000}}));
 for(const d of cs){const k="morning/esports-breakingpoint-cs2-v1/x/"+d.match.matchId+".json";store.set(k,JSON.stringify(d));store.set("morning/esports-breakingpoint-cs2-v1/done/"+d.match.matchId+".json",JSON.stringify({key:k}));}
 const arc={read:async(k,{missingOk}={})=>store.has(k)?Buffer.from(store.get(k)):(missingOk?null:(()=>{throw Error("missing")})())};
 const client=async()=>({status:200,text:async()=>JSON.stringify({result:{data:{json:cs.map(d=>({id:d.match.matchId}))}}})});
 const out=await run(arc,{now:()=>new Date("2026-12-08T16:00:00Z"),client});
 a.equal(out.sources.COD.matchIds,61);a.equal(out.sources.COD.documents,60);a.equal(out.sources.COD.notArchived,1);
 a.equal(out.sources.CS2.documents,40);a.equal(out.results.COD.matches,60);a.equal(out.results.CS2.matches,40);
 a.ok(!/"matchId"|"playerId"/.test(JSON.stringify(out)));
});
test("LoL per-game backtest: dedupes, predicts each date from earlier dates only, beats league average with skill",()=>{
 let s=5;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};const pois=mu=>{let L=Math.exp(-mu),k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const docs=[];for(let p=0;p<30;p++){const rows=[];for(let g=0;g<40;g++){const day=new Date(Date.parse("2026-01-01")+Math.floor(g/2)*86400000).toISOString().slice(0,10);
  rows.push({gameId:1000*p+g,date:day,kills:pois(1+0.25*p),deaths:2,assists:4});}
  docs.push({kind:"golgg_lol_player_matchlist_v1",playerId:p,rows});if(p<3)docs.push({kind:"golgg_lol_player_matchlist_v1",playerId:p,rows});}
 const rows=m.lolRows(docs);a.equal(rows.length,1200);
 const r=m.lolBacktest(rows,{keepPredictions:true});
 a.ok(r.models.model.n>500);a.ok(r.models.model.meanLogScore>r.models.leagueAverage.meanLogScore);
 // Changing a later game's kills on the same date never changes predictions made for that date.
 const mod=rows.map(x=>x.date==="2026-01-15"&&x.gameId%2===1?{...x,kills:x.kills+20}:x);
 const r2=m.lolBacktest(mod,{keepPredictions:true});
 const first=r.predictions.model.findIndex(x=>x.matchId==="2026-01-15");
 const sameDay=r.predictions.model.filter(x=>x.matchId==="2026-01-15").map(x=>x.mu),sameDay2=r2.predictions.model.filter(x=>x.matchId==="2026-01-15").map(x=>x.mu);
 a.ok(first>=0);a.deepEqual(sameDay,sameDay2);
 const out=m.evaluate({LOL:docs},{generatedAt:"2026-12-08T00:00:00Z"});a.equal(m.validatePublic(out),true);a.equal(out.results.LOL.players,30);
});
test("archived placeholder maps are quarantined by the evaluator and reported",()=>{
 const doc=(id,zero)=>({match:{matchId:id,datetime:new Date(Date.parse("2026-11-01")+id*864e5).toISOString()},
  games:[{gameNum:1,modeId:1000,team1Id:1,team2Id:2,team1Score:13,team2Score:9}],
  players:Array.from({length:10},(_,i)=>({gameNum:1,teamId:i<5?1:2,playerId:null,playerTag:"p"+i,kills:zero?0:10+i,deaths:zero?0:9}))});
 const ms=m.normalize([doc(1,true),doc(2,false),doc(3,true)],"CS2");a.equal(ms.length,1);
 const out=m.evaluate({CS2:[doc(1,true),doc(2,false),doc(3,true)]},{generatedAt:"2026-12-08T00:00:00Z"});
 a.equal(out.results.CS2.quarantinedPlaceholderMaps,2);a.equal(out.results.CS2.matches,1);
});
test("Dota 2 rows from OpenDota matches run the date-chronological per-map backtest",()=>{
 let s=9;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};const pois=mu=>{let L=Math.exp(-mu),k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const docs=[];for(let g=0;g<200;g++){const day=new Date(Date.parse("2026-06-01")+Math.floor(g/4)*864e5).toISOString();
  docs.push({kind:"opendota_pro_match_v1",matchId:5000+g,startTime:day,players:Array.from({length:10},(_,i)=>({accountId:(g%5)*10+i,kills:pois(2+0.6*i)}))});}
 const out=m.evaluate({DOTA2:docs},{generatedAt:"2026-12-08T00:00:00Z"});const r=out.results.DOTA2;
 a.equal(r.sport,"DOTA2");a.equal(r.playerGames,2000);a.ok(r.models.model.n>500);a.ok(r.models.model.meanLogScore>r.models.leagueAverage.meanLogScore);a.equal(m.validatePublic(out),true);
});
