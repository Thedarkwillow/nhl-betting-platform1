"use strict";
// Esports edge challenger evaluation (research only). Reads the restricted archive (no external requests):
//  1) rolling-origin ablation per title (COD, CS2, Valorant, Dota 2, LoL): current model vs each edge feature vs all;
//  2) graded offer replay (COD, Valorant, CS2): every prospective graded row of the frozen forecast archives is re-forecast
//     by each challenger variant from history that started at least 6 hours before the frozen forecast time, and
//     scored against the same outcome as the frozen model. Frozen forecasts and grades are read, never written.
// Writes one aggregate JSON (no identifiers) to the path given; the workflow keeps it as a run artifact.
const fs=require("node:fs");
const {archiveFrom,sha}=require("./morning-board-identity-join.cjs");
const E=require("../src/esports-edge-challenger.cjs");
const TEAMS=require("../src/esports-cs2-team-identity.cjs"),PARTIAL=require("./esports-grade-row-receipts.cjs");
const {normalizeClock}=require("./collect-vlr-valorant.cjs");
const MIN_LEAD=15*60000,BINDING_WINDOW=90*60000;
const FORECASTS={COD:"morning/esports-cod-forecast-v1",VALORANT:"morning/esports-valorant-forecast-v1",CS2:"morning/esports-cs2-forecast-v1"};

// Prospective graded rows of one title's frozen forecast archive, as replay queries.
async function gradedQueries(a,title,{maxIndex=5000,canon=x=>x,now=Date.now()}={}){
 const base=FORECASTS[title],out=[],seen=new Set(),report={forecastDocs:0,rows:0,graded:0,retrospective:0,notGradedYet:0,duplicates:0,bindingClockExcluded:0};
 for(let k=1;k<=maxIndex;k++){const p=await a.read(base+"/index/"+k+".json",{missingOk:true});if(!p)break;const ix=JSON.parse(p.toString());
  const raw=await a.read(ix.key,{missingOk:true});if(!raw)continue;const doc=JSON.parse(raw.toString());report.forecastDocs++;
  const g=await a.read(base+"/grades/"+sha(Buffer.from(ix.key)).slice(0,32)+".json",{missingOk:true});
  const res=g?new Map(JSON.parse(g.toString()).results.map(r=>[r.offerKey,r])):new Map();
  const t=Date.parse(doc.forecastAt??ix.at);
  for(const row of doc.rows??[]){report.rows++;
   if(seen.has(row.offerKey)){report.duplicates++;continue;}seen.add(row.offerKey);
   if(Date.parse(row.startAt)-Date.parse(ix.at)<MIN_LEAD){report.retrospective++;continue;}
   // Valorant rows bound before the VLR.gg clock fix are re-checked against the corrected start, as the grader does.
   if(title==="VALORANT"&&row.bp?.matchStartAt){const s=doc.vlrClock==="utc_from_eastern"?row.bp.matchStartAt:normalizeClock({match:{datetime:row.bp.matchStartAt}}).match.datetime;
    if(!(Math.abs(Date.parse(s)-Date.parse(row.startAt))<=BINDING_WINDOW)){report.bindingClockExcluded++;continue;}}
   let r=res.get(row.offerKey);
   // A CS2 row can be graded while other rows of its document are still pending; that grade is in its own receipt.
   if(!g&&title==="CS2"){r=(await PARTIAL.read(a,{base,sport:title,forecastKey:ix.key,raw,row,now}))?.result;if(r)report.gradedFromRowReceipt=(report.gradedFromRowReceipt??0)+1;}
   if(r?.status!=="graded"){report.notGradedYet++;continue;}report.graded++;
   const num=x=>{const n=Number(x);return Number.isSafeInteger(n)?n:x;};
   out.push({t,player:"id:"+num(row.bp.playerId),teamId:num(canon(row.bp.teamId)),oppId:num(canon(row.bp.opponentId)),
    modes:title==="COD"?row.modes:row.maps.map(()=>title==="CS2"?"cs2":"valorant"),line:row.line,tier:row.tier??"unknown",
    outcome:r.outcome,actual:r.actual,startMs:Date.parse(row.startAt),matchId:row.bp.matchId??null,maps:row.maps,history:doc.history??null,modelRevision:doc.modelRevision??null,forecast:row.forecast??null,frozen:row.forecast?.model??null});}}
 return {queries:out,report};
}
async function history(a){
 const K=require("./evaluate-esports-kill-models.cjs");
 const cod=await K.codDocs(a),lol=await K.lolDocs(a);
 const vlr=await require("./collect-vlr-valorant.cjs").readAll(a).catch(()=>[]);
 const dota=await require("./collect-opendota-pro-history.cjs").readAll(a).catch(()=>[]);
 // Kaggle v16 gives almost every CS2 match its own team ids. Resolve them to one id per team (label and earlier lineups
 // only; no results), otherwise opponent, pace, team and map features see almost no history.
 const teamLabels=new Map(),cs2=await require("./collect-kaggle-cs2.cjs").readLatest(a,{teamLabels}).catch(()=>null),teams=cs2?TEAMS.resolve(cs2.records,teamLabels):null;
 return {
  COD:{matches:E.fromKillModelDocs(cod.docs,"COD"),source:"BreakingPoint"},
  CS2:{matches:cs2?E.fromKillModelDocs(E.cs2DocsFromRecords(TEAMS.apply(cs2.records,teams)),"CS2"):[],source:"Kaggle ektarr/counter-strike-pro-matches",datasetVersion:cs2?.manifest?.datasetVersion??null,...(teams?{canon:teams.canon,teamIdentity:{rule:TEAMS.RULE,...teams.counts}}:{})},
  VALORANT:{matches:E.fromKillModelDocs(vlr,"VALORANT"),source:"VLR.gg"},
  DOTA2:{matches:E.fromOpenDota(dota),source:"OpenDota"},
  LOL:{matches:E.fromGolgg(lol.docs),source:"gol.gg"}};
}
async function run(a,{now=()=>new Date()}={}){
 const h=await history(a),results={};
 for(const [title,x] of Object.entries(h)){
  if(x.matches.length<50){results[title]={status:"insufficient_history",matches:x.matches.length,source:x.source};continue;}
  const g=FORECASTS[title]?await gradedQueries(a,title,x.canon?{canon:x.canon}:{}):null;
  const r=E.backtest(x.matches,title,{queries:g?.queries??[]});
  const replay=g?{report:g.report,overall:E.scoreReplay(r.answers),byTier:Object.fromEntries([...new Set(g.queries.map(q=>q.tier))].map(t=>[t,E.scoreReplay(r.answers.filter(z=>z.q.tier===t))]))}:{status:"no_offer_archive_for_title"};
  delete r.answers;
  results[title]={source:x.source,...(x.datasetVersion?{datasetVersion:x.datasetVersion}:{}),...(x.teamIdentity?{teamIdentity:x.teamIdentity}:{}),...r,verdicts:E.verdicts(r),gradedOfferReplay:replay};
 }
 const out={kind:E.KIND,generatedAt:now().toISOString(),researchOnly:true,modelApproved:false,promotionEligible:false,paidRequests:0,
  method:{split:"rolling origin; first 30% of matches only build history; date-only sources predicted a whole date at a time",
   current:"COD/CS2/Valorant: published esports kill model (listed-map totals); Dota 2/LoL: published per-map model",
   features:E.FEATURES,fixedHyperparameters:E.FIXED,
   promotionRule:"candidate only when the match-clustered 95% interval of log-score gain over the current model is above zero and proxy-line Brier is not worse; graded offer replay must also not be worse before any promotion, which stays an owner decision",
   replay:"prospective graded offer rows only; history started at least 6 hours before the frozen forecast time; frozen forecasts are not modified",
   proxyLine:"floor of the current model mean plus 0.5 (not a market line)"},
  results};
 E.validatePublic(out);return out;
}
if(require.main===module)(async()=>{
 const target=process.argv[2];if(!/^[\w./-]+\.json$/.test(target??""))throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));fs.writeFileSync(target,JSON.stringify(out,null,1)+"\n");
 const brief={};for(const [t,r] of Object.entries(out.results))brief[t]=r.status?r:{evaluated:r.metrics?.base?.n,verdicts:r.verdicts,
  logScore:Object.fromEntries(Object.entries(r.metrics).map(([k,v])=>[k,v.meanLogScore])),replay:r.gradedOfferReplay?.overall??r.gradedOfferReplay};
 console.log(JSON.stringify(brief));
})().catch(e=>{console.error(JSON.stringify({status:"esports_edge_challenger_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run,gradedQueries,history};
