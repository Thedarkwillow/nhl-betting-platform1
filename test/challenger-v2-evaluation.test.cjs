"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const ev=require("../src/challenger-v2-evaluation.cjs"),v1=require("../src/full-context-distribution.cjs"),frozen=require("../src/model-challenger-evaluation.cjs");
// NHL league with a real home effect; venueV2 marks each player's home/away role in every game.
function league({withVenue=true,seed=11,withPosition=false}={}){
 let s=seed;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const pois=mu=>{let L=Math.exp(-mu),k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const T=["BOS","TBL","NJD","LAK","SJS","TOR","MTL","UTA"];const finals=[],grades=[];const start=Date.parse("2026-10-01T00:00:00Z");
 for(let p=0;p<40;p++){const mu=1.5+p%5,team=T[p%8];
  for(let g=0;g<60;g++){
   const t=start+g*86400000,startAt=new Date(t).toISOString(),availableAt=new Date(t+4*3600000).toISOString(),home=(g+p)%2===0,opp=T[(p+1+g)%8]===team?T[(p+2+g)%8]:T[(p+1+g)%8];
   const v=pois(mu*(home?1.35:0.7)),eventId="e"+g+"_"+p;
   finals.push({sport:"NHL",market:"sog",playerId:"p"+p,eventId,startAt,availableAt,value:v,officialFinal:true,team,opponent:opp,workload:{unit:"ice_minutes",value:18},...(withVenue?{venueV2:home?"home":"away"}:{}),...(withPosition?{positionV2:"F"}:{})});
   if(g>=25){const line=mu-0.5;grades.push({platform:"PrizePicks",sport:"NHL",market:"sog",period:"full_game",eventId,playerId:"p"+p,line,tier:"standard",team,opponent:opp,
    asOf:new Date(t-3*3600000).toISOString(),startAt,outcome:v>line?"higher":"lower",probability:{higher:0.5,lower:0.5},baseline:{higher:0.5,lower:0.5}});}
  }}
 return {finals,grades};
}
test("frozen v1 predictions are identical whether or not venueV2 exists in history",()=>{
 const run=withVenue=>{const {finals,grades}=league({withVenue});const {rows,idx}=ev.buildRows(grades,finals);const holdout=rows.filter(r=>r.slate>="2026-11-15");
  v1.applyDistribution(rows,holdout,finals,idx,{cutMs:Date.parse("2026-11-15T08:00:00Z"),sides:frozen.sides,opponentFactor:frozen.opponentFactor,calibrationRows:[],calibrationCutMs:NaN});
  return holdout.map(r=>r.c.fullContextDistribution);};
 const x=run(true),y=run(false);a.ok(x.filter(Number.isFinite).length>100);a.deepEqual(x,y);
});
test("v2 uses home/away in training and forecasts, beats the frozen revision on a home-effect league, and reports a reserve",()=>{
 const {finals,grades}=league();
 const out=ev.evaluateV2(grades,finals,{generatedAt:"2026-12-08T00:00:00Z",reserve:{opensFrom:"2026-11-20",frozenRevision:"abc",currentRevision:"abc"}});
 a.equal(ev.validatePublic(out),true);
 const d=out.development;a.ok(d.rows.pairedScored>100);
 a.ok(d.v2.featureCoverage.venue.training>0.9&&d.v2.featureCoverage.venue.holdout>0.9,JSON.stringify(d.v2.featureCoverage.venue));
 a.equal(d.frozen.featureCoverage.venue.training,0);
 a.ok(d.v2VsFrozen.brierDiff<0,JSON.stringify(d.v2VsFrozen));a.ok(d.v2VsFrozen.ci95[1]<0);
 a.equal(out.reserve.untouched,true);a.equal(out.reserve.cut,"2026-11-20");a.equal(out.reserve.status,"collecting_untouched_slates");
 const changed=ev.evaluateV2(grades,finals,{generatedAt:"2026-12-08T00:00:00Z",reserve:{opensFrom:"2026-11-20",frozenRevision:"abc",currentRevision:"xyz"}});
 a.match(changed.reserve.status,/development_evidence_only/);
});
test("committed v2 reserve is frozen to the v2 source and opens after the frozen revision's reserve",()=>{
 const fs=require("node:fs"),path=require("node:path"),root=path.join(__dirname,"..");
 const reg=JSON.parse(fs.readFileSync(path.join(root,"config/challenger-v2-reserve.json"),"utf8"));
 const sha=require("node:crypto").createHash("sha256").update(Buffer.concat(ev.V2_FILES.map(f=>fs.readFileSync(path.join(root,f))))).digest("hex").slice(0,16);
 a.equal(reg.frozenRevision,sha,"v2 source changed: open a new v2 reserve on a later unseen slate");
 a.ok(reg.opensFrom>"2026-12-08");
});
test("defense versus position is populated in training and forecasts when positions are explicit, neutral otherwise",()=>{
 const run=withPosition=>{const {finals,grades}=league({withPosition});return ev.evaluateV2(grades,finals,{generatedAt:"2026-12-08T00:00:00Z"}).development.v2.featureCoverage.dvp;};
 const on=run(true),off=run(false);
 a.ok(on.training>0.5&&on.holdout>0.5,JSON.stringify(on));a.equal(off.training,0);a.equal(off.holdout,0);
});
