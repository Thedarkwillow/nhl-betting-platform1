"use strict";
const t=require("node:test"),a=require("node:assert/strict");
const r=require("../scripts/morning-nfl-rush-forward.cjs"),{evaluate}=require("../src/morning-paper-calibration.cjs");
const at="2026-11-29T16:00:00Z",known="2026-11-29T15:00:00Z",issuedAt="2026-11-29T13:00:00Z",startAt="2026-11-30T01:20:00Z",
 playerId="00-0000100",eventId="2026_12_LV_CLE",digest="a".repeat(64);
const game={sport:"NFL",eventId,startAt,observedAt:known,teams:[{code:"CLE"},{code:"LV"}],roster:[{playerId,team:"CLE",position:"RB"}]};
const wx={gameId:eventId,eventStartsAt:startAt,team:"CLE",opponent:"LV",roofExposure:"outdoor",isForecast:true,venueVerified:true,forecastDigest:digest,
 observedAt:known,issuedAt,hourStart:"2026-11-30T01:00:00Z",hourEnd:"2026-11-30T02:00:00Z",windMinMph:21,windMaxMph:25,
 temperatureF:29,precipitationProbabilityPct:80,precipitationType:"rain"};
const o={sport:"NFL",team:"CLE",opponent:"LV",eventId,startAt,playerId,period:"full_game",market:"rushing_yards",line:65.5};
const script={receipt:digest,readbackAt:known,rows:[{eventId,startAt,teamA:"CLE",teamB:"LV",sampleA:8,sampleB:8,priorMargin:4}]};
function fixture(){
 const teamGames=[],players=[],hist=[];
 const past=i=>new Date(Date.parse(at)-(i+2)*86400000).toISOString();
 for(let i=0;i<46;i++){
  const date=past(i),id="prior"+i,tm=i<8?"CLE":i<16?"BUF":"SEA",opp=i<16?"LV":"DAL",y=i<16?144:110;
  teamGames.push([id,date,[[tm,[210,y]],[opp,[210,110]]],known]);
  players.push({id,team:tm,opp,start:date,pass:35,run:26,rush:[[playerId,i<8?14:10,4],["other",12,2]]});
  if(i<8)for(const [market,value] of [["rushing_yards",60+i],["rushing_attempts",14]])hist.push({sport:"NFL",eventId:id,officialFinal:true,
   playerId,market,value,startAt:date,availableAt:new Date(Date.parse(date)+3*3600000).toISOString()});
 }
 return [{receipt:digest,readbackAt:known,data:{teamGames,players}},hist];
}
t("same carry volume isolates YPC, while weather changes volume only",()=>{
 const [team,hist]=fixture(),p={hash:digest,readbackAt:known,rows:[wx]};
 const q=r.prepare(team,script,[p],hist,[game],at);
 const y=q(o),n=q({...o,market:"rushing_attempts",line:14.5});
 a.ok(y&&n);a.ok(y.context.scriptYpc>y.context.playerYpc);a.ok(y.probability.higher>y.base.higher+.02);a.deepEqual(n.base,n.probability);
 a.equal(y.context.expectedCarries,n.context.expectedCarries);a.equal(y.context.scriptYpc,n.context.scriptYpc);
 a.equal(y.weather.severe,true);a.ok(y.weather.expectedCarries>y.context.expectedCarries);
 a.ok(n.weather.probability.higher>n.probability.higher+.02);
 a.equal(q({...o,eventId:"other"}),null);
 a.equal(r.prepare(team,script,[p],hist,[{...game,roster:[{...game.roster[0],position:"QB"}]}],at)(o),null);
});
t("no late or stale weather, and severe predictions are evaluated separately",()=>{
 const [team,hist]=fixture(),p={hash:digest,readbackAt:known,rows:[wx]};
 const forecast=r.prepare(team,script,[p],hist,[game],at)(o);
 a.equal(r.prepare(team,script,[{...p,readbackAt:startAt}],hist,[game],at)(o).weather,null);
 a.equal(r.findWeather([{...p,rows:[{...wx,windMinMph:4,windMaxMph:4,precipitationType:null}]}],o,at).severe,false);
 a.equal(r.prepare(team,{...script,readbackAt:startAt},[p],hist,[game],at)(o),null);
 const q={...o,asOf:at,officialFinalAt:"2026-11-30T05:00:00Z",outcome:"higher",
  probability:{higher:.5,tie:0,lower:.5},baseline:{higher:.5,tie:0,lower:.5},rushEfficiencyShadow:forecast};
 const x=evaluate([q],null).rushEfficiencyShadow;
 a.equal(x.ypcAgainstHistoryOnly.distinctGames,1);
 a.equal(x.severeAgainstNoWeather.distinctGames,1);
 a.equal(x.approved,false);
 a.equal(evaluate([{...q,rushEfficiencyShadow:{...forecast,knownThrough:startAt}}],null).rushEfficiencyShadow,null);
});
t("script refuses current-week finals, stale and unverified game scopes",()=>{
 const hdr="season,game_type,week,game_id,gameday,gametime,home_team,away_team,home_score,away_score,a,b,c,d,e,f,g,h,i,j\n";
 const doc={observedAt:known,games:[]},rows=[];
 for(let i=0;i<6;i++){
  const day="2026-11-"+String(10+i).padStart(2,"0"),id="p"+i,week=i===5?12:i+1;
  rows.push([2026,"REG",week,id,day,"15:00","CLE","LV",i===5?80:14,7,...Array(10).fill("")].join(","));
  doc.games.push({gameId:id,season:2026,week,startAt:day+"T20:00:00Z",home:"CLE",away:"LV",completedScoreObserved:true});
 }
 const b=Buffer.from(hdr+rows.join("\n"));
 const s=r.scriptRows(b,[{doc}],[game],at);
 a.equal(s[0].sampleA,5);a.equal(s[0].sampleB,5);a.ok(s[0].priorMargin<9);
 a.equal(r.scriptRows(Buffer.from((hdr+rows.join("\n")).replace("2026,REG,5,","2026,WC,5,")),[{doc}],[game],at)[0].sampleA,5);
 a.equal(r.scriptRows(Buffer.from((hdr+rows.join("\n")).replace("2026,REG,5,","2026,PRE,5,")),[{doc}],[game],at).length,0);
 a.equal(r.scriptRows(b,[{doc:{...doc,observedAt:startAt}}],[game],at).length,0);
 a.equal(r.scriptRows(b,[{doc}],[{...game,observedAt:startAt}],at).length,0);
});
