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
