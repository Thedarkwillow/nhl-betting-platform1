"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const L=require("../scripts/report-lineup-correlations.cjs");
test("relations, recovered correlation sign, and identifier-free output",()=>{
 a.equal(L.relation({playerId:"1",eventId:"e"},{playerId:"1",eventId:"e"}),"samePlayer");
 a.equal(L.relation({playerId:"1",eventId:"e",team:"A"},{playerId:"2",eventId:"e",team:"A"}),"sameTeamSameGame");
 a.equal(L.relation({playerId:"1",eventId:"e",team:"A"},{playerId:"2",eventId:"f",team:"A"}),"differentGame");
 let s=3;const rnd=()=>{s=(s*69069+1)>>>0;return s/4294967296;};const rows=[];
 for(let d=0;d<10;d++)for(let g=0;g<20;g++){const shock=rnd()<0.5;for(let p=0;p<4;p++){const y=rnd()<(shock?0.75:0.25)?1:0;rows.push({sport:"NBA",market:"points",eventId:d+"-"+g,playerId:String(p),team:p<2?"A":"B",slate:"d"+d,y,probability:0.5,z:L.resid({y,probability:0.5})});}}
 const r=L.analyze(rows);a.ok(r.relations.sameTeamSameGame.phi>0.1);a.ok(Math.abs(r.relations.differentGame.phi)<0.1);
 a.ok(L.validatePublic({kind:L.KIND,modelApproved:false,paidRequests:0,...r}));
});

test("cluster moments reproduce the rounded legacy output for all relation and top-market groups",()=>{
 let seed=3;const rnd=()=>{seed=(seed*69069+1)>>>0;return seed/4294967296};const rows=[];
 for(let d=0;d<7;d++)for(let g=0;g<9;g++)for(let p=0;p<6;p++)for(let m=0;m<2;m++){const probability=.1+.8*rnd(),y=Number(rnd()<probability);rows.push({sport:"NBA",market:m?"assists":"points",eventId:d+"-"+g,playerId:String(p),team:p<3?"A":"B",slate:"d"+d,y,probability,z:L.resid({y,probability})});}
 // Exact frozen aggregate from the pre-repair array/bootstrap implementation; synthetic rows only.
 a.deepEqual(L.analyze(rows,{reps:100,maxDiff:400}),{"relations":{"samePlayer":{"pairs":378,"slates":7,"phi":-0.056,"phi95":[-0.155,0.009],"latent":-0.088,"latent95":[-0.241,0.014]},"sameTeamSameGame":{"pairs":1512,"slates":7,"phi":0.005,"phi95":[-0.034,0.047],"latent":0.008,"latent95":[-0.054,0.074]},"opponentsSameGame":{"pairs":2268,"slates":7,"phi":0.026,"phi95":[-0.002,0.061],"latent":0.041,"latent95":[-0.004,0.096]},"differentGame":{"pairs":2477,"slates":7,"phi":-0.006,"phi95":[-0.039,0.034],"latent":-0.009,"latent95":[-0.062,0.053]}},"samePlayerMarketPairs":{"NBA|assists~points":{"pairs":378,"slates":1,"phi":-0.056,"phi95":null,"latent":-0.088,"latent95":null}}});
});
test("wide slate cluster completes all bootstraps without dropping pairs; empty/zero variance abstain",()=>{
 const rows=Array.from({length:1100},(_,i)=>({sport:"NBA",market:"points",eventId:"game"+Math.floor(i/550),playerId:String(i),team:"T",slate:"day"+Math.floor(i/550),z:i%2?1:-1}));
 const result=L.analyze(rows,{reps:400,maxDiff:0}).relations.sameTeamSameGame;
 a.deepEqual(result,{pairs:301950,slates:2,phi:-0.002,phi95:[-0.002,-0.002],latent:-0.003,latent95:[-0.003,-0.003]});
 a.deepEqual(L.analyze([]).relations.samePlayer,{pairs:0,slates:0,status:"insufficient_pairs"});
 a.equal(L.corr(Array.from({length:40},()=>[1,1])),null);
});
