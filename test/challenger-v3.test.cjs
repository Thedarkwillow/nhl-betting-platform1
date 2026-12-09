"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const v3=require("../src/full-context-v3.cjs"),ev=require("../src/challenger-v3-evaluation.cjs");
test("every family is a proper distribution with the requested mean; thresholds partition the mass",()=>{
 for(const [f,p] of [["poisson",{}],["negbin",{alpha:0.3}],["zinb",{alpha:0.2,pi:0.2}],["dnorm",{c:1.5,d:0.01}]]){
  let s=0,mu=0;for(let k=0;k<300;k++){const q=Math.exp(v3.logPmf(f,k,7,p));s+=q;mu+=k*q;}
  a.ok(Math.abs(s-1)<1e-3,f);if(f!=="dnorm")a.ok(Math.abs(mu-7)<1e-2,f);
  for(const L of [6,6.5]){const t=v3.thresholds(f,[{m:7,w:0.5},{m:5,w:0.5}],p,L);a.ok(Math.abs(t.higher+t.lower+t.push-1)<1e-6);if(L===6.5)a.equal(t.push,0);}
 }
 // negative support (yardage) only for the discretized normal
 a.equal(v3.logPmf("negbin",-2,5,{alpha:0.2,pi:0}),-Infinity);
 let s=0;for(let k=-60;k<80;k++)s+=Math.exp(v3.logPmf("dnorm",k,4,{c:30,d:0,neg:true}));a.ok(Math.abs(s-1)<1e-3);
});
test("availability uses only earlier team events available by the forecast clock",()=>{
 const ev=(id,d,players)=>players.map(([p,w])=>({sport:"NBA",market:"points",team:"BOS",playerId:p,eventId:id,startAt:d+"T00:00:00Z",availableAt:d+"T06:00:00Z",value:1,officialFinal:true,workload:{unit:"minutes",value:w}}));
 const f=[];for(let i=1;i<=6;i++)f.push(...ev("e"+i,"2026-11-0"+i,[["A",30],["B",30],["C",20]]));
 f.push(...ev("e7","2026-11-07",[["A",30],["C",20]]));// B missing from the latest game
 const tix=v3.teamIndex(f);
 const r=v3.availability(tix,"NBA","BOS","A",Date.parse("2026-11-08T00:00:00Z"));
 a.equal(r.partRate,1);a.ok(Math.abs(r.missingLoad-30/50)<1e-9);
 // At a clock before game 7's final was available, game 7 is not used.
 const early=v3.availability(tix,"NBA","BOS","A",Date.parse("2026-11-08T00:00:00Z"),Date.parse("2026-11-07T03:00:00Z"));a.equal(early.missingLoad,0);
});
test("head-to-head v3 ignores games for a previous team and shrinks small samples",()=>{
 const g=(opp,team,d,v)=>({sport:"NBA",opponent:opp,team,startAt:d,value:v});
 const prior=[g("NYK","BOS","2026-11-01T00:00:00Z",30),g("NYK","LAL","2026-10-01T00:00:00Z",50)];
 const h=v3.h2hTerm("NBA",prior,"NYK","BOS",Date.parse("2026-11-10T00:00:00Z"),20);
 a.ok(h>0&&h<10*(1/6)+1e-6);// one same-team game, weight <1, shrunk by 5 pseudo-games
 a.equal(v3.h2hTerm("NBA",prior,"MIA","BOS",Date.parse("2026-11-10T00:00:00Z"),20),0);
});
test("market fit chooses a structure and family on validation and predicts exact-threshold probabilities",()=>{
 let s=1;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const rows=[];for(let i=0;i<1500;i++){const lvl=5+10*rnd(),W=20+15*rnd(),y=Math.round(lvl*W/30+(rnd()-0.5)*4);
  const f=Object.fromEntries(v3.DIRECT.map(k=>[k,0]));Object.assign(f,{m3:lvl,m5:lvl,m10:lvl,m20:lvl,season:lvl,long:lvl});
  const w=Object.fromEntries(v3.WORK.map(k=>[k,0]));Object.assign(w,{wM3:W,wM5:W,wM10:W,wLong:W,unit:"minutes"});
  const r=Object.fromEntries(v3.RATE.map(k=>[k,0]));Object.assign(r,{rDecay:lvl/30,rLong:lvl/30});
  rows.push({f,w,r,W,y:Math.max(0,y),t:i});}
 const M=v3.fitMarket3(rows);a.ok(M);a.ok(["direct","twoStage"].includes(M.structure));a.ok(v3.FAMILIES.includes(M.family));
 const p=v3.predict(M,rows[10],7.5);a.ok(p.pHigher>0&&p.pHigher<1);a.ok(p.sd>0);
});
test("public contract pins both frozen revisions and rejects identifiers",()=>{
 const ok={kind:ev.KIND,modelApproved:false,promotionEligible:false,paidRequests:0,frozenRevisions:{v1:"bfc753a139e7ba6e",v2:"137b7706d58d6b6d"}};
 a.ok(ev.validatePublic(ok));a.throws(()=>ev.validatePublic({...ok,x:{playerId:"1"}}));a.throws(()=>ev.validatePublic({...ok,frozenRevisions:{v1:"x",v2:"137b7706d58d6b6d"}}));
 a.deepEqual(ev.V3_FILES.slice(0,2),["src/full-context-v3.cjs","src/challenger-v3-evaluation.cjs"]);
});

test("markets with negative outcomes only use the discretized normal",()=>{
 const rows=[];for(let i=0;i<900;i++){const f=Object.fromEntries(v3.DIRECT.map(k=>[k,0]));Object.assign(f,{m3:40,m5:40,m10:40,m20:40,season:40,long:40});rows.push({f,w:null,r:null,W:null,y:i%97===0?-3:40+(i%21)-10,t:i});}
 const M=v3.fitMarket3(rows);a.equal(M.family,"dnorm");
});
test("challenger v3 source matches its frozen revision",()=>{
 const reg=JSON.parse(require("node:fs").readFileSync("config/challenger-v3-reserve.json","utf8"));
 a.equal(reg.opensFrom,"2026-12-10");
 a.equal(reg.frozenRevision,require("../scripts/evaluate-challenger-v3.cjs").revision(),"v3 source changed: open a new v3 reserve on a later unseen slate");
});
