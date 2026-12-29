"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {MAX_TRAIN,memoFactor,reuseRows,withReuse}=require("../src/evaluation-reuse.cjs");
const frozen=require("../src/model-challenger-evaluation.cjs"),M={v3:require("../src/full-context-v3.cjs"),v4:require("../src/full-context-v4.cjs")};
const V={v3:require("../scripts/evaluate-challenger-v3.cjs"),v4:require("../scripts/evaluate-challenger-v4.cjs")};
const {evaluateV2}=require("../src/challenger-v2-evaluation.cjs");
// Synthetic NHL league with standard offers over the last weeks, so both splits hold fitted, scored rows.
function league(){
 let s=11;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;},pois=mu=>{let L=Math.exp(-mu),k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const T=["BOS","TBL","NJD","LAK","SJS","TOR","MTL","UTA"],finals=[],grades=[],start=Date.parse("2026-10-20T20:00:00Z");
 for(let p=0;p<10;p++){const mu=1.5+p%5,team=T[p%8];
  for(let g=0;g<60;g++){const t=start+g*86400000,startAt=new Date(t).toISOString(),home=(g+p)%2===0,opponent=T[(p+1+g)%8]===team?T[(p+2+g)%8]:T[(p+1+g)%8];
   for(const [market,scale] of [["sog",1],["hits",0.8]]){const v=pois(mu*scale*(home?1.35:0.7)),base={sport:"NHL",market,eventId:"e"+g+"_"+p,playerId:"p"+p,startAt,team,opponent};
    finals.push({...base,availableAt:new Date(t+4*3600000).toISOString(),value:v,officialFinal:true,workload:{unit:"ice_minutes",value:18},venueV2:home?"home":"away"});
    if(g<25)continue;const line=Math.max(0.5,Math.round(mu*scale)-0.5);
    for(const platform of ["PrizePicks","Underdog"])grades.push({...base,platform,tier:"standard",line,period:"full_game",asOf:new Date(t-3*3600000).toISOString(),outcome:v>line?"higher":"lower",probability:{higher:0.5,lower:0.5},baseline:{higher:0.5,lower:0.5}});}}}
 return {finals,grades};
}
const L=league(),input={header:{generatedAt:"2026-12-20T00:00:00.000Z",nbaArchive:{candidates:0,archived:0,unreadable:0},nflArchive:{seasons:[],requests:0},sources:{settlementDocuments:3,lookbackDays:45,officialFinals:L.finals.length}},grades:L.grades,finals:L.finals,espn:[],nflSnaps:[],nflRosters:[]};
for(const v of ["v3","v4"])test(v+" report is byte-identical with reuse, and training rows are built twice instead of once per group",()=>{
 const was=M[v].trainingRows,count=fn=>{let n=0;M[v].trainingRows=(...x)=>{const o=was(...x),f=o.rowsFor;return {...o,rowsFor:mk=>{n++;return f(mk);}};};try{return [JSON.stringify(fn()),n];}finally{M[v].trainingRows=was;}};
 const opts={phase:"reserve"},[plain,before]=count(()=>V[v].evaluateInputs(input,{...opts,reuse:false})),[fast,after]=count(()=>V[v].evaluateInputs(input,opts));
 a.equal(fast,plain);const out=JSON.parse(fast);a.ok(out.reserve.rows.tripleScored>50);a.ok(Object.values(out.reserve[v].ablation).filter(x=>x?.rows>0).length>=8);
 // Two markets: calibration once, holdout fit once and the first refit once.
 a.equal(after,6);a.ok(before>=20,"before "+before);
});
test("v2 report is identical with reuse, and the exports come back afterwards, also after an error",()=>{
 const o={generatedAt:input.header.generatedAt,reserve:{opensFrom:"2026-12-10",frozenRevision:"x",currentRevision:"x"}},was=[frozen.opponentFactor,M.v3.trainingRows,M.v4.trainingRows];
 a.equal(JSON.stringify(withReuse(()=>evaluateV2(L.grades,L.finals,o))),JSON.stringify(evaluateV2(L.grades,L.finals,o)));
 a.throws(()=>withReuse(()=>{a.notEqual(frozen.opponentFactor,was[0]);throw Error("x");}),/^Error: x$/);
 a.deepEqual([frozen.opponentFactor,M.v3.trainingRows,M.v4.trainingRows],was);
});
test("a factor is reused only for the same index, sport, market, opponent, clock and mode",()=>{
 let n=0;const f=memoFactor(()=>({factor:++n})),i={},r={sport:"NBA",market:"points",opponent:"BOS",asOf:"2026-12-20T00:00:00Z"};
 a.equal(f(i,r).factor,1);a.equal(f(i,{...r,playerId:"other"}).factor,1);
 for(const x of [{sport:"NHL"},{market:"assists"},{opponent:"NYK"},{asOf:"2026-12-21T00:00:00Z"},{opponent:undefined}])f(i,{...r,...x});
 a.equal(n,6);f({},r);f(i,r,"raw");a.equal(n,8);
});
test("the first request keeps every row; later ones return the newest rows the fit can use",()=>{
 const all=Array.from({length:MAX_TRAIN+5},(_,t)=>({t}));let n=0;const o=reuseRows(()=>({rowsFor:()=>{n++;return all;},tix:1}))();
 a.equal(o.tix,1);a.equal(o.rowsFor("x").length,MAX_TRAIN+5);const second=o.rowsFor("x");a.equal(second.length,MAX_TRAIN);a.equal(second[0].t,5);a.equal(o.rowsFor("x"),second);a.equal(n,2);
 // The frozen fits sort by start time and cut at the same number.
 for(const v of ["v3","v4"]){const s=fs.readFileSync(path.join(__dirname,"../src/full-context-"+v+".cjs"),"utf8");a.match(s,/MAX_TRAIN=30000[,;]/);a.match(s,/\[\.\.\.rows\]\.sort\(\(a,b\)=>a\.t-b\.t\)\.slice\(-MAX_TRAIN\)/);}
});
