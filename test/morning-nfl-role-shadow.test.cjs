"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {ROOT}=require("../scripts/build-current-prop-nfl-rush-context.cjs");
const {build}=require("../scripts/build-current-prop-identity-context.cjs");
const {makeRoleShadow}=require("../scripts/morning-nfl-role-shadow.cjs");
const {evaluate}=require("../src/morning-paper-calibration.cjs");
const at="2026-11-29T17:23:43.921Z";
const o={sport:"NFL",market:"rushing_yards",period:"full_game",playerId:"00-0038597",eventId:"2026_12_NO_CIN",team:"CIN",opponent:"NO",line:60.5,startAt:"2026-11-29T18:00:00Z"};
test("existing dated archive produces NFL running-back vs defense shadow without claiming rank",()=>{
 const e=build(ROOT,at).events, f=makeRoleShadow(ROOT,at,e),r=f(o);
 a.equal(r.position,"RB");a.equal(f({...o,market:"receiving_yards",line:20.5})?.position,"RB");a.ok(r.opponentAllowances.season.games>=4);
 a.ok(r.averageRecentOpportunities>0);a.equal(r.approved,false);
 a.equal(r.probability.tie,0);a.ok(Math.abs(Object.values(r.probability).reduce((x,y)=>x+y,0)-1)<1e-12);
 a.equal(f({...o,opponent:"BUF"}),null);
 a.equal(f({...o,period:"1H"}),null);
 a.equal(makeRoleShadow(ROOT,"2026-11-28T20:00:00Z",e)(o),null);
 a.equal(makeRoleShadow(ROOT,at,[])(o),null);
});
test("grade prior-only shadow against incumbent and historical rate without training or promotion",()=>{
 const positionShadow={revision:"nfl_verified_position_workload_shadow_v1",knownThrough:at,probability:{higher:.65,lower:.35}};
 const r={...o,asOf:at,outcome:"higher",officialFinalAt:"2026-11-29T22:00:00Z",
  probability:{higher:.52,lower:.48},baseline:{higher:.50,lower:.50},positionShadow};
 const x=evaluate([r],null);
 a.equal(x.positionShadow.againstIncumbent.decisionCount,1);
 a.equal(x.positionShadow.approved,false);
 a.equal(evaluate([{...r,positionShadow:{...positionShadow,knownThrough:r.officialFinalAt}}],null).positionShadow,null);
});

test("cross-season player samples do not contaminate current defense or pre-receipt forecasts",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nfl-role-multi-"));
 const currentAt="2026-12-02T02:00:00Z",previousAt="2026-12-01T23:00:00Z",startAt="2026-12-04T01:00:00Z";
 const pid="00-0038597",game="2026_13_NO_CIN";
 const save=(dir,d)=>{const b=Buffer.from(JSON.stringify(d)),h=createHash("sha256").update(b).digest("hex");fs.mkdirSync(path.join(root,dir),{recursive:true});fs.writeFileSync(path.join(root,dir,h+".json"),b);return h;};
 try{
  for(const year of [2025,2026]){
   const games=[],playerRows=[],groups=new Map();
   const add=(week,team,opp,player,value,day)=>{
    const gameId=year+"_"+String(week).padStart(2,"0")+"_"+opp+"_"+team,startAt=year+"-11-"+String(day).padStart(2,"0")+"T18:00:00Z";
    games.push({gameId,week,home:team,away:opp,startAt,completedScoreObserved:true});
    playerRows.push({gameId,week,team,opponent:opp,gameStartAt:startAt,playerId:player,stats:{carries:10,rushing_yards:value}});
    const k=JSON.stringify([player,team,"RB"]),a=groups.get(k)??[];a.push(week);groups.set(k,a);
   };
   for(let w=1;w<=4;w++)add(w,"CIN","NO",pid,year===2025?40:60,w);
   if(year===2026){for(let i=0;i<32;i++){const team="T"+String.fromCharCode(65+Math.floor(i/26))+String.fromCharCode(65+i%26);add(5+i%7,team,"ZZ",String(i+100),50,5+i%7);}games.push({gameId:game,week:13,home:"CIN",away:"NO",startAt,completedScoreObserved:false});}
   const native={kind:"nflverse_public_native_history_v1",season:year,observedAt:previousAt,completeHistoricalSeason:year===2025,games,playerRows};
   const nativeDigest=save("research/pickfinder-public-nfl-v1/season",native),doc={kind:"independent_nfl_weekly_positions_v1",season:year,observedAt:previousAt,upstreamPublishedAt:previousAt,nativeDigest,sourceDigest:"a".repeat(64),sourceUrl:"https://github.com/nflverse/nflverse-data",licenseUrl:"https://creativecommons.org/licenses/by/4.0/",groups:[...groups].map(([k,v])=>[...JSON.parse(k),v])};
   save("research/independent-native/nfl-weekly-position-history",doc);
   if(year===2026)fs.writeFileSync(path.join(root,"research/independent-native/nfl-weekly-positions-2026.json"),JSON.stringify(doc));
  }
  const e=[{sport:"NFL",eventId:game,startAt,observedAt:previousAt,roster:[{playerId:pid,team:"CIN",position:"RB"}]}],offer={...o,eventId:game,startAt};
  const r=makeRoleShadow(root,currentAt,e)(offer);
  a.equal(r.priorAppearances,8);a.equal(r.opponentAllowances.season.games,4);a.equal(r.historicalPositionPackets.length,2);a.equal(r.approved,false);
  a.equal(makeRoleShadow(root,"2026-12-01T22:00:00Z",e)(offer),null);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
