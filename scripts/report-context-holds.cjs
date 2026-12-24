"use strict";
// Grades the abstention rule: kept vs held frozen Standard forecasts, at the first decision after freeze and at the
// last decision before the game. Aggregates only.
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {load}=require("./publish-paper-grade-performance.cjs");
const {readHolds}=require("./context-holds.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse;
function wilson(k,n){if(!n)return null;const z=1.96,p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return [Math.round((c-h)*1e4)/1e4,Math.round((c+h)*1e4)/1e4];}
function stats(rows){let n=0,hits=0,b=0;for(const r of rows){const p=r.probability,ph=p.higher/(p.higher+p.lower),y=r.outcome==="higher"?1:0;n++;b+=(ph-y)**2;if(ph!==0.5&&(ph>0.5)===(y===1))hits++;}
 return {n,hits,hitRate:n?Math.round(hits/n*1e4)/1e4:null,ci95:wilson(hits,n),brier:n?Math.round(b/n*1e4)/1e4:null};}
function evaluate(graded,docs){
 const by=new Map();
 for(const d of docs)for(const x of d.decisions){const k=JSON.stringify([x.platform,x.offerId,x.asOf]),a=by.get(k)??by.set(k,[]).get(k);a.push({...x,decidedAt:d.readbackAt??d.decidedAt});}
 const out={};
 for(const when of ["firstAfterFreeze","lastBeforeStart"]){
  const kept=[],held=[],reasons={},covered=[],pick=new Map();
  for(const r of graded){if(r.tier!=="standard"||!["higher","lower"].includes(r.outcome))continue;
   const ds=(by.get(JSON.stringify([r.platform,r.offerId,r.asOf]))??[]).filter(x=>dt(x.decidedAt)<dt(r.startAt)-15*60000).sort((a,b)=>dt(a.decidedAt)-dt(b.decidedAt));
   if(!ds.length)continue;const d=when==="firstAfterFreeze"?ds[0]:ds.at(-1);covered.push(r);pick.set(r,d);
   (d.hold?held:kept).push(r);for(const why of d.reasons)(reasons[why]??=[]).push(r);}
  out[when]={covered:covered.length,kept:stats(kept),held:stats(held),byReason:Object.fromEntries(Object.entries(reasons).map(([k,v])=>[k,stats(v)]))};
  // Teammate-absence signal: when a teammate is out and the with/without split moved by 15+ points, does the
  // pick go the way the split points? Also: frozen model vs the without-teammate historical rate as probabilities.
  const sh=[];for(const r of covered){const d=pick.get(r);const ti=d?.teammateImpact;if(!ti?.shift||!["higher","lower"].includes(r.outcome))continue;
   const p=r.probability,m=p.higher/(p.higher+p.lower);sh.push({y:r.outcome==="higher"?1:0,dir:ti.shift,model:m,without:ti.withoutTeammateHigherRate});}
  const hits=sh.filter(x=>(x.dir==="higher")===(x.y===1)).length,br=(f)=>sh.length?Math.round(sh.reduce((s,x)=>s+(f(x)-x.y)**2,0)/sh.length*1e4)/1e4:null;
  out[when].teammateShift={n:sh.length,hits,hitRate:sh.length?Math.round(hits/sh.length*1e4)/1e4:null,ci95:wilson(hits,sh.length),modelBrier:br(x=>x.model),withoutTeammateRateBrier:br(x=>Math.min(0.95,Math.max(0.05,x.without)))};
 }
 return out;
}
// Reduce each verified document while it is still in the day's reader result.
// Same key, strict original cutoff, stable first/last ordering for equal
// readback clocks. Different grade cutoffs for one key are kept separately.
const decisionKey=x=>JSON.stringify([x.platform,x.offerId,x.asOf]);
function selection(graded,kind){
 const isHold=kind==="holds",field=isHold?"decisions":"rows",by=new Map();
 for(const r of graded){
  if(r.tier!=="standard"||isHold&&!["higher","lower"].includes(r.outcome))continue;
  const cutoff=dt(r.startAt)-15*60000;if(!Number.isFinite(cutoff))continue;
  const k=decisionKey(r),target=by.get(k)??by.set(k,new Map()).get(k);
  if(!target.has(cutoff))target.set(cutoff,{cutoff,first:null,last:null});
 }
 let docCount=0,ordinal=0;
 const project=x=>{
  const identity={platform:x.platform,offerId:x.offerId,asOf:x.asOf};
  if(isHold)return {...identity,hold:x.hold,reasons:x.reasons,teammateImpact:x.teammateImpact==null?x.teammateImpact:{shift:x.teammateImpact.shift,withoutTeammateHigherRate:x.teammateImpact.withoutTeammateHigherRate}};
  return {...identity,action:x.action,modelProbability:x.modelProbability,model:x.model,pregameProbability:x.pregameProbability,pregame:x.pregame,marketImpliedProbability:x.marketImpliedProbability,source:x.source,contextStatus:x.contextStatus,lineMoveSignal:x.lineMoveSignal};
 };
 function ingest(docs){
  docCount+=docs.length;
  for(const d of docs){
   const readbackAt=d.readbackAt??d.decidedAt,clock=dt(readbackAt);
   // The batch evaluator rejects invalid times at its strict cutoff too.
   for(const x of d[field]){
    if(!Number.isFinite(clock))continue;
    const target=by.get(decisionKey(x));if(!target)continue;
    const order=ordinal++;let item;
    const retain=()=>item??={order,clock,readbackAt,row:project(x)};
    for(const t of target.values()){
     if(clock>=t.cutoff)continue;
     if(isHold&&(!t.first||clock<t.first.clock))t.first=retain();
     if(!t.last||clock>=t.last.clock)t.last=retain();
    }
   }
  }
 }
 function documents(){
  const picked=new Map();
  for(const target of by.values())for(const t of target.values())for(const item of [t.first,t.last])if(item)picked.set(item.order,item);
  return [...picked.values()].sort((a,b)=>a.order-b.order).map(x=>({readbackAt:x.readbackAt,[field]:[x.row]}));
 }
 return {ingest,documents,get docCount(){return docCount;}};
}
async function evaluateArchive(graded,days,{readHolds,readReforecasts,onDay=()=>{}}){
 const holds=selection(graded,"holds"),forecasts=selection(graded,"reforecast");
 for(const date of days){
  holds.ingest(await readHolds(date));
  forecasts.ingest(await readReforecasts(date));
  onDay({date,decisionDocs:holds.docCount,reforecastDocs:forecasts.docCount});
 }
 return {decisionDocs:holds.docCount,...evaluate(graded,holds.documents()),pregameReforecast:evaluateReforecast(graded,forecasts.documents())};
}
if(require.main===module)(async()=>{const file=process.argv[2];if(file!=="data/context-holds-research.json")throw Error("invalid_output");
 const phase=(phase,fields={})=>console.log(JSON.stringify({status:"context_holds_phase",phase,...fields,heapUsedMiB:Math.round(process.memoryUsage().heapUsed/1048576)}));
 const a=archiveFrom(process.env);phase("load_grades");
 const {rows,t}=await load(a,{lookbackDays:21}).then(({rows,t})=>({rows:rows.filter(r=>r.tier==="standard"),t}));
 phase("grade_load_complete",{standardRows:rows.length});
 const dates=Array.from({length:22},(_,i)=>dayClock(t-i*86400000).date);
 const summary=await evaluateArchive(rows,dates,{readHolds:d=>readHolds(a,d),readReforecasts:d=>require("./pregame-reforecast.cjs").readReforecasts(a,d),onDay:fields=>phase("day_reduced",fields)});
 phase("evaluation_complete");
 const r={kind:"public_context_holds_research_v1",generatedAt:new Date(t).toISOString(),researchOnly:true,modelApproved:false,decisionDocs:summary.decisionDocs,
  rule:"HOLD when the player has an availability-risk status (ESPN: out, doubtful, questionable, day-to-day, game-time), fewer than 10 prior appearances, or the market's graded Brier >= 0.27 with hit rate < 47% over >= 60 earlier rows",firstAfterFreeze:summary.firstAfterFreeze,lastBeforeStart:summary.lastBeforeStart,pregameReforecast:summary.pregameReforecast};
 if(/"(playerId|eventId|offerId|player|team)"/.test(JSON.stringify(r)))throw Error("context_holds_contract");
 fs.writeFileSync(file,JSON.stringify(r)+"\n");console.log(JSON.stringify(r));
})().catch(e=>{console.error(JSON.stringify({status:"context_holds_report_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
// Discrimination (AUC) and calibration (binned reliability) alongside Brier.
function auc(xs,f){const pos=xs.filter(x=>x.y===1).map(f),neg=xs.filter(x=>x.y===0).map(f);if(!pos.length||!neg.length)return null;
 let w=0;for(const p of pos)for(const q of neg)w+=p>q?1:p===q?0.5:0;return Math.round(w/(pos.length*neg.length)*1e4)/1e4;}
function reliability(xs,f){const bins=Array.from({length:10},()=>({n:0,p:0,y:0}));for(const x of xs){const p=f(x),b=bins[Math.min(9,Math.floor(p*10))];b.n++;b.p+=p;b.y+=x.y;}
 const n=xs.length;return n?Math.round(bins.reduce((s,b)=>s+(b.n?b.n*((b.p/b.n)-(b.y/b.n))**2:0),0)/n*1e4)/1e4:null;}
function score(xs,f){let n=0,b=0,h=0;for(const x of xs){const p=f(x);n++;b+=(p-x.y)**2;if(p!==0.5&&(p>0.5)===(x.y===1))h++;}
 return n?{n,brier:Math.round(b/n*1e4)/1e4,sideHitRate:Math.round(h/n*1e4)/1e4,auc:auc(xs,f),reliability:reliability(xs,f)}:null;}
function evaluateReforecast(graded,docs){
 const by=new Map();for(const d of docs)for(const x of d.rows){const k=JSON.stringify([x.platform,x.offerId,x.asOf]),a=by.get(k)??by.set(k,[]).get(k);a.push({...x,readbackAt:d.readbackAt??d.decidedAt});}
 const all=[],mv=[],ab=[];let covered=0;
 for(const r of graded){if(r.tier!=="standard")continue;
  // Only records read back at least 15 minutes before the game count.
  const ds=(by.get(JSON.stringify([r.platform,r.offerId,r.asOf]))??[]).filter(x=>dt(x.readbackAt)<dt(r.startAt)-15*60000).sort((a,b)=>dt(a.readbackAt)-dt(b.readbackAt));
  if(!ds.length)continue;covered++;const d=ds.at(-1);
  if(d.action==="abstain"){ab.push(r.outcome);continue;}
  if(!["higher","lower"].includes(r.outcome))continue;const y=r.outcome==="higher"?1:0;
  const model=d.modelProbability??d.model,pregame=d.pregameProbability??d.pregame,market=d.marketImpliedProbability??(d.source==="underdog_variant_implied"?d.pregame:null);
  if(model==null||pregame==null)continue;
  all.push({y,model,pregame,market,fresh:(d.contextStatus??"fresh")==="fresh"});
  if(d.lineMoveSignal)mv.push({y,dir:d.lineMoveSignal});}
 const withMarket=all.filter(x=>x.market!=null),fresh=all.filter(x=>x.fresh);
 const mh=mv.filter(x=>(x.dir==="higher")===(x.y===1)).length;
 return {covered,
  allPregameRows:{morningFrozenModel:score(all,x=>x.model),pregame:score(all,x=>x.pregame)},
  freshContextOnly:{morningFrozenModel:score(fresh,x=>x.model),pregame:score(fresh,x=>x.pregame)},
  rowsWithUnderdogPrice:{morningFrozenModel:score(withMarket,x=>x.model),underdogImplied:score(withMarket,x=>x.market),blend:score(withMarket,x=>(x.model+x.market)/2)},
  lineMoveSignal:{n:mv.length,hits:mh,hitRate:mv.length?Math.round(mh/mv.length*1e4)/1e4:null,ci95:wilson(mh,mv.length)},
  abstained:{n:ab.length,outcomes:ab.reduce((o,k)=>(o[k]=(o[k]??0)+1,o),{})}};
}
module.exports={evaluate,evaluateReforecast,evaluateArchive,selection,stats,score,auc,reliability};
