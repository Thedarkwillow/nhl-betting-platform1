"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const F=require("../src/esports-dota-forecast.cjs");
function docs(n=300,shock=0.6){let s=9;const r=()=>{s=(s*69069+1)>>>0;return s/4294967296;};const out=[];
 for(let g=0;g<n;g++){const series=Math.floor(g/2)+1,day=Date.UTC(2026,0,1)+Math.floor(g/2)*3600000*6+(g%2)*3600000;const sh=((series*2654435761)>>>0)%2?shock:-shock;r();const players=[];
  for(let p=0;p<10;p++){const base=4+(p%5);const k=Math.max(0,Math.round(base*(1+sh*0.5)+(r()-0.5)*3));players.push({accountId:100+p,teamId:p<5?1:2,opponentTeamId:p<5?2:1,heroId:1,kills:k,deaths:3,assists:6,lastHits:150});}
  out.push({kind:"opendota_pro_match_v1",matchId:g+1,startTime:new Date(day).toISOString(),seriesId:series,durationSeconds:2400,players});}
 return out;}
test("rows use only maps before the clock; fantasy is the joint per-map score; missing last hits never zero",()=>{
 const d=docs(20);const rows=F.mapRows(d,Date.parse(d[10].startTime));a.ok(rows.every(r=>r.t<Date.parse(d[10].startTime)));
 a.equal(rows[0].fantasy,rows[0].kills*3+12-3+3);a.equal(rows[0].mapNo,1);
 d[0].players[0].lastHits=null;a.equal(F.mapRows(d).find(r=>r.matchId===1&&r.player===100).fantasy,null);
});
test("series correlation is estimated and widens the listed-maps total; probabilities partition",()=>{
 const rows=F.mapRows(docs());const K=F.fit(rows,"kills");a.ok(K.rho>0.1,"rho "+K.rho);
 const f=F.forecast(K,100,{maps:[1,2],line:8.5,beforeMs:Infinity}),g=F.forecast(K,100,{maps:[1,2],line:8.5,beforeMs:Infinity,rho:0});
 a.ok(f.sd>g.sd);a.ok(Math.abs(f.pHigher+f.pLower+f.pPush-1)<1e-6);
 const ff=F.forecast(F.fit(rows,"fantasy"),100,{maps:[1,2],line:60.5,beforeMs:Infinity});a.ok(ff.pHigher>0&&ff.pHigher<1);
 a.equal(F.forecast(K,999,{maps:[1,2],line:5.5,beforeMs:Infinity}),null);
 const b=F.backtest(docs(),"kills");a.ok(b.model.n>0&&b.simpleAverage.n===b.model.n);
});
test("historical-frequency baseline counts only earlier series with every listed map, and abstains on thin history",()=>{
 const d=docs(),rows=F.mapRows(d),K=F.fit(rows,"kills"),cut=Date.parse(d[100].startTime);
 const exp=new Map();for(const r of rows)if(r.player===100&&r.t<cut&&r.mapNo<=2)exp.set(r.seriesId,(exp.get(r.seriesId)??0)+r.kills);
 const ys=[...exp.values()],n=ys.length,over=ys.filter(y=>y>8.5).length;
 const h=F.historicalFrequency(K,100,{maps:[1,2],line:8.5,beforeMs:cut});a.equal(h.n,n);a.equal(h.pHigher,Math.round((over+1)/(n+2)*1e4)/1e4);
 a.equal(F.historicalFrequency(K,100,{maps:[1,2],line:8.5,beforeMs:Date.parse(d[6].startTime)}),null);
 a.equal(F.historicalFrequency(K,100,{maps:[3],line:4.5,beforeMs:cut}),null);
});
