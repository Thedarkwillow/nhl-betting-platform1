"use strict";
// Role-shape challenger (research only, never a qualification input). It repairs two faults measured in frozen V1/V2, which
// stay untouched: for an expected value above 15 they put the midpoint of a symmetric curve at the average, although NFL
// yardage is skewed (average above the midpoint), and NFL fits learn from every player with any offensive touch, so most
// passing and rushing training rows are zeros from players without that role.
//  1. expected value: V1's own features and ridge, with NFL fits limited to player-games where the player held the role;
//  2. P(Higher): the observed share of comparable training games (nearest expected values, scaled to this one) above the
//     line. No curve is assumed.
//  3. anchor: the offered line is itself a forecast. anchorFit shrinks the log-odds toward 50% by a slope learned only from
//     earlier graded slates; with too little evidence the slope is 0 and the model abstains.
const D=require("./full-context-distribution.cjs");
const finite=Number.isFinite;
// Smallest last-10 average that counts as holding the role. Set by hand before any offered line was read.
const ROLE={passing_yards:150,passing_attempts:20,passing_completions:12,rushing_yards:20,rushing_attempts:5,
 receiving_yards:20,receptions:2,receiving_targets:3,kicking_points:3};
const NEIGHBOURS=600,MIN_ROWS=400;
const holdsRole=(sport,market,f)=>sport!=="NFL"||!(market in ROLE)||f.m10>=ROLE[market];
// Share of the nearest training games above and below the line; an integer line can push and the push mass is excluded.
function shape(rows,model){
 const a=rows.map(r=>({mu:D.predictMean(model,r.f),y:r.y})).sort((x,y)=>x.mu-y.mu),k=Math.min(NEIGHBOURS,a.length);
 return (mu,line)=>{
  let lo=0,hi=a.length;while(lo<hi){const q=(lo+hi)>>1;if(a[q].mu<mu)lo=q+1;else hi=q;}
  const s=Math.max(0,Math.min(a.length-k,lo-(k>>1)));let above=2,below=2;
  for(let i=s;i<s+k;i++){const v=a[i].y*mu/a[i].mu;if(v>line)above++;else if(v<line)below++;}
  return above/(above+below);
 };
}
// One model per sport|market, fitted on games that started before cutMs.
function fit(finals,{cutMs,markets}){
 const t=D.trainingRows(finals,{cutMs,markets}),models=new Map();
 for(const mk of markets){
  const [sport,market]=mk.split("|"),rows=(t.rows.get(mk)??[]).filter(r=>holdsRole(sport,market,r.f));
  if(rows.length<MIN_ROWS)continue;
  const mean=D.fitMarket(rows);if(mean)models.set(mk,{mean,pHigher:shape(rows,mean),rows:rows.length});
 }
 return {models,teamSeries:t.teamSeries,tKey:t.tKey};
}
// r: {sport,market,playerId,eventId,asOf,startAt,team,opponent,venue,line}. Null means the model abstains.
function score(M,r,idx,opponentFactor){
 const m=M.models.get(r.sport+"|"+r.market);if(!m||!finite(r.line))return null;
 const f=D.forecastFeatures(r,idx,{opponentFactor:opponentFactor(idx,r).factor,teamSeries:M.teamSeries,tKey:M.tKey});
 if(!f||!holdsRole(r.sport,r.market,f))return null;
 const mu=D.predictMean(m.mean,f);return {mu,p:m.pHigher(mu,r.line)};
}
const logit=p=>Math.log(p/(1-p)),sigmoid=z=>1/(1+Math.exp(-z)),clip=p=>Math.min(0.99,Math.max(0.01,p));
// Slope only (no intercept, so it can never invent a side), ridge-shrunk toward 0 and kept within 0 to 1.
function anchorFit(rows,{minRows=150,minSlates=3,ridge=25}={}){
 if(rows.length<minRows||new Set(rows.map(r=>r.slate)).size<minSlates)return {b:0,rows:rows.length,status:"insufficient_evidence"};
 let b=0;for(let i=0;i<50;i++){let g=ridge*b,h=ridge;for(const r of rows){const z=logit(clip(r.p)),q=sigmoid(b*z);g+=(q-r.y)*z;h+=q*(1-q)*z*z;}const s=g/h;b-=s;if(Math.abs(s)<1e-9)break;}
 return {b:Math.min(1,Math.max(0,b)),rows:rows.length,status:"fitted"};
}
const anchor=(a,p)=>sigmoid(a.b*logit(clip(p)));
module.exports={ROLE,NEIGHBOURS,holdsRole,shape,fit,score,anchorFit,anchor};
