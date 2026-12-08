"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const D=require("../src/full-context-distribution.cjs");
const {sides,indexHistory,opponentFactor}=require("../src/model-challenger-evaluation.cjs");

test("ridge recovers weights",()=>{
 const X=[],y=[];for(let i=0;i<500;i++){const a=i%17,b=(i*7)%13;X.push([1,a,b]);y.push(2+0.5*a+1.5*b);}
 const w=D.ridge(X,y,1e-9);assert.ok(Math.abs(w[1]-0.5)<1e-6&&Math.abs(w[2]-1.5)<1e-6);
});

test("features need five prior games and use recent windows",()=>{
 assert.equal(D.features("NBA",[{value:1}],{}),null);
 const f=D.features("NBA",[10,8,6,4,2,0].map(value=>({value})),{opponentFactor:1.2,restDays:1,venue:"home"});
 assert.equal(f.m3,8);assert.equal(f.m5,6);assert.ok(f.opponent>0);assert.equal(f.restB2B,f.season);assert.equal(f.venue,f.season);
});

// Synthetic league: values depend on the opponent; the model should learn it and ablation should credit it.
function league(){
 const finals=[],teams=["LAL","BOS","MIA","DEN"],effect={LAL:0.6,BOS:0.9,MIA:1.1,DEN:1.4};
 let s=11;const rnd=()=>{s=(s*1103515245+12345)%2147483648;return s/2147483648;};
 for(let g=0;g<240;g++){const day=new Date(Date.UTC(2026,0,1)+g*86400000).toISOString();
  for(let p=0;p<12;p++){const opp=teams[(p+g)%4],lam=10*effect[opp];let k=0,L=Math.exp(-lam),q=1;do{k++;q*=rnd();}while(q>L);
   finals.push({sport:"NBA",market:"points",playerId:"p"+p,eventId:"e"+g+"-"+p,startAt:day,availableAt:day,value:k-1,officialFinal:true,team:["NYK","PHI","CHI"][p%3],opponent:opp});}}
 return finals;
}
test("learns opponent effects, scores only holdout rows with available finals, and ablation credits the opponent",()=>{
 const finals=league(),idx=indexHistory(finals),cut=Date.UTC(2026,0,1)+200*86400000;
 const holdout=[];
 for(const v of finals.filter(v=>Date.parse(v.startAt)>=cut&&v.playerId<"p6")){
  const g={sport:"NBA",market:"points",playerId:v.playerId,eventId:v.eventId,startAt:v.startAt,asOf:new Date(Date.parse(v.startAt)-3600000).toISOString(),opponent:v.opponent,team:v.team,line:9.5};
  holdout.push({sport:"NBA",market:"points",g,y:v.value>9.5?1:0,c:{}});}
 const out=D.applyDistribution(holdout,holdout,finals,idx,{cutMs:cut,sides,opponentFactor});
 assert.equal(out.scoredHoldout,holdout.length);
 assert.ok(out.holdoutBrier<0.24,String(out.holdoutBrier));
 assert.ok(out.ablation.opponentDefense.helpsBy>0,JSON.stringify(out.ablation.opponentDefense));
});

test("venue comes from NFL event ids and a missing venue does not change the mean",()=>{
 assert.equal(D.venueOf({sport:"NFL",eventId:"2026_13_DAL_SEA",team:"SEA"}),"home");
 assert.equal(D.venueOf({sport:"NFL",eventId:"2026_13_DAL_SEA",team:"DAL"}),"away");
 assert.equal(D.venueOf({sport:"NBA",eventId:"0022601210",team:"DEN"}),null);
 const prior=[10,8,6,4,2].map(value=>({value}));
 const a=D.features("NFL",prior,{venue:"home"}),b=D.features("NFL",prior,{});
 assert.equal(a.venue,a.season);assert.equal(b.venue,0);assert.equal(a.season,b.season);
});

test("a feature populated in training but absent at prediction is neutralized and reported",()=>{
 const finals=league().map(v=>({...v,venue:Number(v.playerId.slice(1))%2?"home":"away"})),idx=indexHistory(finals),cut=Date.UTC(2026,0,1)+200*86400000;
 const holdout=finals.filter(v=>Date.parse(v.startAt)>=cut&&v.playerId<"p6").map(v=>({sport:"NBA",market:"points",y:v.value>9.5?1:0,c:{},
  g:{sport:"NBA",market:"points",playerId:v.playerId,eventId:v.eventId,startAt:v.startAt,asOf:new Date(Date.parse(v.startAt)-3600000).toISOString(),opponent:v.opponent,team:v.team,line:9.5}}));
 const out=D.applyDistribution(holdout,holdout,finals,idx,{cutMs:cut,sides,opponentFactor});
 assert.deepEqual(out.neutralizedForCoverageMismatch,["venue"]);assert.equal(out.featureCoverage.venue.holdout,0);
 assert.equal(out.ablation.homeAway,null);assert.equal(out.scoredHoldout,holdout.length);
});

test("calibration map shrinks overconfident probabilities",()=>{
 const pairs=[];for(let i=0;i<400;i++){const p=i%2?0.85:0.15;pairs.push({p,y:(i%10)<6?(i%2):1-(i%2)});}
 const c=D.fitCalibration(pairs);assert.ok(c.b<1,String(c.b));assert.ok(Math.abs(c.apply(0.85)-0.6)<0.05,String(c.apply(0.85)));
});

test("calibration is not applied from a small or signal-free sample",()=>{
 const finals=league(),idx=indexHistory(finals),cut=Date.UTC(2026,0,1)+200*86400000;
 const mk=v=>({sport:"NBA",market:"points",slate:v.startAt.slice(0,10),y:v.value>9.5?1:0,c:{},g:{sport:"NBA",market:"points",playerId:v.playerId,eventId:v.eventId,startAt:v.startAt,asOf:new Date(Date.parse(v.startAt)-3600000).toISOString(),opponent:v.opponent,team:v.team,line:9.5}});
 const holdout=finals.filter(v=>Date.parse(v.startAt)>=cut&&v.playerId<"p6").map(mk),cal=finals.filter(v=>Date.parse(v.startAt)<cut&&Date.parse(v.startAt)>=cut-2*86400000).map(mk);
 const out=D.applyDistribution(holdout,holdout,finals,idx,{cutMs:cut,sides,opponentFactor,calibrationRows:cal,calibrationCutMs:cut-2*86400000});
 assert.equal(out.calibration.status,"insufficient_calibration_rows");
 assert.ok(holdout.every(r=>r.c.fullContextDistribution===r.c.fullContextDistributionRaw));
});

test("anchoring pulls the mean toward the line and inflates variance when outcomes demand it",()=>{
 const rows=[];for(let i=0;i<200;i++){const line=10,mu=i%2?16:4,actual=i%2?11:9;rows.push({r:{g:{line}},mu,alpha:0.01,actual:actual+(i%4<2?2:-2)});}
 const a=D.fitAnchoring(rows);assert.ok(a.k<0.5,String(a.k));assert.ok(a.v>=0.5);
 assert.equal(D.fitAnchoring(rows.slice(0,50)),null);
});
