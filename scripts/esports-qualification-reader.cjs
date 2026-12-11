"use strict";
// Counts-only research bridge: archived title-specific model outputs are not V1–V5.
const {createHash}=require("node:crypto");
const Q=require("../src/model-qualification.cjs");
const hash=x=>createHash("sha256").update(x).digest("hex");
const dt=Date.parse;
const titles={COD:{base:"morning/esports-cod-forecast-v1",source:"breakingpoint_match_games"},VALORANT:{base:"morning/esports-valorant-forecast-v1",source:"vlr_match_page"}};
const tiers=new Set(["standard","goblin","demon"]);
function probability(f){const h=f?.pHigher,l=f?.pLower;return Number.isFinite(h)&&Number.isFinite(l)&&h>=0&&l>=0&&h<=1&&l<=1&&h+l>0&&h+l<=1.001?h/(h+l):null;}
async function read(a,key){const b=await a.read(key,{missingOk:true});return b?Buffer.from(b):null;}
async function run(a,{now=Date.now(),maxIndex=5000}={}){
 const snapshots=[],grades=[],coverage={};
 for(const [sport,{base,source}] of Object.entries(titles)){
  const c=coverage[sport]={documents:0,rows:0,matched:0,missingGrade:0,invalidEvidence:0,late:0,nonDecided:0,missingBaseline:0,duplicates:0};
  const seen=new Set();
  for(let i=1;i<=maxIndex;i++){
   const ib=await read(a,base+"/index/"+i+".json");if(!ib)break;
   let ix;try{ix=JSON.parse(ib);}catch{c.invalidEvidence++;continue;}
   if(typeof ix.key!=="string"||!ix.key.startsWith(base+"/")||!/^\d{4}-\d\d-\d\d\/[A-Z]+-[a-f0-9]{24}\.json$/.test(ix.key.slice(base.length+1))||!(dt(ix.at)<=now)){c.invalidEvidence++;continue;}
   const raw=await read(a,ix.key);if(!raw||!ix.key.endsWith("-"+hash(raw).slice(0,24)+".json")){c.invalidEvidence++;continue;}
   let d;try{d=JSON.parse(raw);}catch{c.invalidEvidence++;continue;}
   if(d.kind!=="restricted_esports_pregame_forecast_v1"||d.sport!==sport||d.platform!=="PrizePicks"||d.source!=="partner-api.prizepicks.com"||! /^[a-f0-9]{16}$/.test(d.modelRevision)||!(dt(d.forecastAt)<=dt(ix.at))||!Array.isArray(d.rows)){c.invalidEvidence++;continue;}
   c.documents++;c.rows+=d.rows.length;
   const gb=await read(a,base+"/grades/"+hash(ix.key).slice(0,32)+".json");if(!gb){c.missingGrade+=d.rows.length;continue;}
   let g;try{g=JSON.parse(gb);}catch{c.invalidEvidence++;continue;}
   if(g.kind!=="restricted_esports_grade_v1"||g.sport!==sport||g.forecastKey!==ix.key||!(dt(g.gradedAt)<=now)||!Array.isArray(g.results)){c.invalidEvidence++;continue;}
   const by=new Map(),conflicts=new Set();
   for(const r of g.results){if(by.has(r.offerKey))conflicts.add(r.offerKey);else by.set(r.offerKey,r);}
   const rs=[];
   for(const x of d.rows){
    const y=by.get(x.offerKey);
    if(!(dt(ix.at)<dt(x.startAt)-900000)){c.late++;continue;}
    if(!y){c.missingGrade++;continue;}
    if(conflicts.has(x.offerKey)||typeof x.offerKey!=="string"||!tiers.has(x.tier)||x.stat!=="kills"||typeof x.market!=="string"||!Number.isFinite(x.line)||!Array.isArray(x.maps)||!x.maps.length||!x.maps.every(n=>Number.isSafeInteger(n)&&n>0)||new Set(x.maps).size!==x.maps.length||y.source!==source||!(dt(g.gradedAt)>dt(x.startAt))){c.invalidEvidence++;continue;}
    if(y.status!=="graded"||!["higher","lower"].includes(y.outcome)){c.nonDecided++;continue;}
    if(!Number.isFinite(y.actual)||(y.actual>x.line?"higher":y.actual<x.line?"lower":"push")!==y.outcome||(sport==="COD"&&y.modeMatch!==true)){c.invalidEvidence++;continue;}
    const p=probability(x.forecast?.model),h=probability(x.forecast?.historicalFrequency);if(p===null||h===null){c.missingBaseline++;continue;}
    const offerId=sport+":"+x.offerKey;if(seen.has(offerId)){c.duplicates++;continue;}seen.add(offerId);
    const row={platform:d.platform,sport,tier:x.tier,market:x.market,offerId,asOf:d.forecastAt,startAt:x.startAt};
    rs.push({...row,pHigher:{esports_model:p}});grades.push({...row,outcome:y.outcome,baseline:{higher:h,lower:1-h}});c.matched++;
   }
   if(rs.length)snapshots.push({rows:rs,readbackAt:ix.at,revisions:{esports_model:d.modelRevision}});
  }
 }
 // No frozen esports revision/reserve has been approved; keep the historical gate result informational only.
 const slices=Q.evaluate(snapshots,grades).map(s=>({...s,frozen:false,qualified:false}));
 return {researchOnly:true,coverage,slices};
}
module.exports={run};
