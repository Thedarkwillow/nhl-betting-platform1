"use strict";
// Esports qualification reader (counts only). Reads the immutable title-specific pregame forecast chains and their
// independent terminal grade documents, verifies digests, clocks, exact offer keys and settlement consistency, and
// evaluates each (title model revision, platform, tier, sport, market) slice with the unchanged qualification
// evaluator and gates. Title-specific esports models are not V1-V4: no frozen revision with an untouched reserve has
// been approved, so every esports slice is research-only (qualified:false); gatesMet reports whether the unchanged
// gates would pass, for the owner's decision. Based on the COD/Valorant reader proposed in PR #1052.
// Rules: a row counts only if its forecast was read back 15+ minutes before the event (same as V1-V5), every forecast
// is counted whatever happened afterwards (no hindsight selection: COD mode mismatches are graded and counted, then
// reported separately), duplicates and conflicts are excluded, and partial grade results are never read (graders
// archive a grade document only once every row is terminal).
const {createHash}=require("node:crypto");
const Q=require("./model-qualification.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex"),dt=Date.parse,LEAD=15*60000;
const TITLES={
 COD:{base:"morning/esports-cod-forecast-v1",platform:"PrizePicks",docSource:"partner-api.prizepicks.com",gradeSource:"breakingpoint_match_games",key:"offerKey",
  model:x=>x.forecast?.model,baseline:x=>x.forecast?.historicalFrequency},
 VALORANT:{base:"morning/esports-valorant-forecast-v1",platform:"PrizePicks",docSource:"partner-api.prizepicks.com",gradeSource:"vlr_match_page",key:"offerKey",
  model:x=>x.forecast?.model,baseline:x=>x.forecast?.historicalFrequency},
 // Dota 2 (Underdog) rows carry the model probability at row level; no archived historical-frequency baseline yet.
 DOTA2:{base:"morning/esports-forecast-v1",platform:"Underdog",docSource:null,gradeSource:"opendota",key:"offerId",
  model:x=>x,baseline:x=>x.historicalFrequency??x.forecast?.historicalFrequency}};
// Titles with no offered-line forecast chain yet; listed so the report states the gap explicitly.
const NOT_INTEGRATED={CS2:"no_offered_line_forecast_or_grader (BreakingPoint CS2 statistics are placeholders; HLTV and bo3.gg refuse runners)",
 LOL:"no_offered_line_forecast_or_grader (kill-model evaluation only)"};
function probability(f){const h=f?.pHigher,l=f?.pLower;
 return Number.isFinite(h)&&Number.isFinite(l)&&h>=0&&l>=0&&h<=1&&l<=1&&h+l>0&&h+l<=1.001?h/(h+l):null;}
const keyRe=sport=>new RegExp("^\\d{4}-\\d\\d-\\d\\d/"+sport+"-[a-f0-9]{24}\\.json$");
async function read(a,key){const b=await a.read(key,{missingOk:true});return b?Buffer.from(b):null;}
async function readTitle(a,sport,t,{now,maxIndex}){
 const c={documents:0,rows:0,matched:0,late:0,missingGrade:0,nonDecided:0,push:0,void:0,missingBaseline:0,duplicates:0,invalidEvidence:0,modeMismatch:0,byTier:{}};
 const snapshots=[],grades=[],seen=new Set();
 for(let i=1;i<=maxIndex;i++){
  const ib=await read(a,t.base+"/index/"+i+".json");if(!ib)break;
  let ix;try{ix=JSON.parse(ib);}catch{c.invalidEvidence++;continue;}
  if(typeof ix?.key!=="string"||!ix.key.startsWith(t.base+"/")||!keyRe(sport).test(ix.key.slice(t.base.length+1))||!(dt(ix.at)<=now)){c.invalidEvidence++;continue;}
  const raw=await read(a,ix.key);if(!raw||!ix.key.endsWith("-"+sha(raw).slice(0,24)+".json")){c.invalidEvidence++;continue;}
  let d;try{d=JSON.parse(raw);}catch{c.invalidEvidence++;continue;}
  if(d?.kind!=="restricted_esports_pregame_forecast_v1"||d.sport!==sport||d.platform!==t.platform||(t.docSource&&d.source!==t.docSource)||!/^[a-f0-9]{16}$/.test(String(d.modelRevision))
   ||!(dt(d.forecastAt)<=dt(ix.at))||!Array.isArray(d.rows)){c.invalidEvidence++;continue;}
  c.documents++;c.rows+=d.rows.length;
  const gb=await read(a,t.base+"/grades/"+sha(Buffer.from(ix.key)).slice(0,32)+".json");
  let g=null;if(gb){try{g=JSON.parse(gb);}catch{c.invalidEvidence+=d.rows.length;continue;}
   if(g?.kind!=="restricted_esports_grade_v1"||(g.sport!=null&&g.sport!==sport)||g.forecastKey!==ix.key||!(dt(g.gradedAt)<=now)||!Array.isArray(g.results)){c.invalidEvidence+=d.rows.length;continue;}}
  const by=new Map(),conflicts=new Set();for(const r of g?.results??[]){const k=r?.[t.key];if(by.has(k))conflicts.add(k);else by.set(k,r);}
  const rows=[];
  for(const x of d.rows){
   const k=x?.[t.key];
   if(!(dt(ix.at)<dt(x?.startAt)-LEAD)){c.late++;continue;}
   if(!g){c.missingGrade++;continue;}
   const y=by.get(k);if(!y){c.missingGrade++;continue;}
   if(y.status==="duplicate_excluded"){c.duplicates++;continue;}
   if(typeof k!=="string"||!k||conflicts.has(k)||typeof x.market!=="string"||!Number.isFinite(x.line)||!Array.isArray(x.maps)||!x.maps.length
    ||!x.maps.every(n=>Number.isSafeInteger(n)&&n>0)||new Set(x.maps).size!==x.maps.length||(x.tier!=null&&typeof x.tier!=="string")){c.invalidEvidence++;continue;}
   if(y.status==="void"){c.void++;continue;}
   if(y.status!=="graded"){c.nonDecided++;continue;}
   if(y.source!==t.gradeSource||!(dt(g.gradedAt)>dt(x.startAt))||!Number.isFinite(y.actual)||(y.actual>x.line?"higher":y.actual<x.line?"lower":"push")!==y.outcome){c.invalidEvidence++;continue;}
   if(y.outcome==="push"){c.push++;continue;}
   const p=probability(t.model(x)),h=probability(t.baseline(x));if(p===null||h===null){c.missingBaseline++;continue;}
   const offerId=sport+":"+k;if(seen.has(offerId)){c.duplicates++;continue;}seen.add(offerId);
   if(y.modeMatch===false)c.modeMismatch++;
   const tier=x.tier??"unlabelled_pre_tier",row={platform:d.platform,sport,tier,market:x.market,offerId,asOf:d.forecastAt,startAt:x.startAt};
   rows.push({...row,pHigher:{["esports_"+sport.toLowerCase()]:p}});grades.push({...row,outcome:y.outcome,baseline:{higher:h,lower:1-h}});
   c.matched++;c.byTier[tier]=(c.byTier[tier]??0)+1;}
  if(rows.length)snapshots.push({rows,readbackAt:ix.at,revisions:{["esports_"+sport.toLowerCase()]:d.modelRevision}});
 }
 return {coverage:c,snapshots,grades};
}
async function run(a,{now=Date.now(),maxIndex=5000,titles=TITLES}={}){
 const coverage={},snapshots=[],grades=[];
 for(const [sport,t] of Object.entries(titles)){const r=await readTitle(a,sport,t,{now,maxIndex});coverage[sport]=r.coverage;snapshots.push(...r.snapshots);grades.push(...r.grades);}
 const slices=Q.evaluate(snapshots,grades).map(s=>({...s,frozen:false,gatesMet:s.qualified,qualified:false}));
 return {researchOnly:true,rule:"Title-specific esports models, evaluated per (model revision, platform, tier, sport, market) with the unchanged gates; never qualified until the owner approves a frozen esports revision with an untouched reserve.",
  coverage,notIntegrated:NOT_INTEGRATED,slices};
}
module.exports={run,probability,TITLES,NOT_INTEGRATED};
