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
 for(const d of docs)for(const x of d.decisions){const k=JSON.stringify([x.platform,x.offerId,x.asOf]),a=by.get(k)??by.set(k,[]).get(k);a.push({...x,decidedAt:d.decidedAt});}
 const out={};
 for(const when of ["firstAfterFreeze","lastBeforeStart"]){
  const kept=[],held=[],reasons={},covered=[];
  for(const r of graded){if(r.tier!=="standard"||!["higher","lower"].includes(r.outcome))continue;
   const ds=(by.get(JSON.stringify([r.platform,r.offerId,r.asOf]))??[]).filter(x=>dt(x.decidedAt)<dt(r.startAt)-30*60000).sort((a,b)=>dt(a.decidedAt)-dt(b.decidedAt));
   if(!ds.length)continue;const d=when==="firstAfterFreeze"?ds[0]:ds.at(-1);covered.push(r);
   (d.hold?held:kept).push(r);for(const why of d.reasons)(reasons[why]??=[]).push(r);}
  out[when]={covered:covered.length,kept:stats(kept),held:stats(held),byReason:Object.fromEntries(Object.entries(reasons).map(([k,v])=>[k,stats(v)]))};
 }
 return out;
}
if(require.main===module)(async()=>{const file=process.argv[2];if(file!=="data/context-holds-research.json")throw Error("invalid_output");
 const a=archiveFrom(process.env),{rows,t}=await load(a,{lookbackDays:21}),docs=[],rdocs=[];
 for(let i=0;i<=21;i++){const d=dayClock(t-i*86400000).date;docs.push(...await readHolds(a,d));rdocs.push(...await require("./pregame-reforecast.cjs").readReforecasts(a,d));}
 const r={kind:"public_context_holds_research_v1",generatedAt:new Date(t).toISOString(),researchOnly:true,modelApproved:false,decisionDocs:docs.length,
  rule:"HOLD when the player has an availability-risk status (ESPN: out, doubtful, questionable, day-to-day, game-time), fewer than 10 prior appearances, or the market's graded Brier >= 0.27 with hit rate < 47% over >= 60 earlier rows",...evaluate(rows,docs),pregameReforecast:evaluateReforecast(rows,rdocs)};
 if(/"(playerId|eventId|offerId|player|team)"/.test(JSON.stringify(r)))throw Error("context_holds_contract");
 fs.writeFileSync(file,JSON.stringify(r)+"\n");console.log(JSON.stringify(r));
})().catch(e=>{console.error(JSON.stringify({status:"context_holds_report_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
function evaluateReforecast(graded,docs){
 const by=new Map();for(const d of docs)for(const x of d.rows){const k=JSON.stringify([x.platform,x.offerId,x.asOf]),a=by.get(k)??by.set(k,[]).get(k);a.push({...x,decidedAt:d.decidedAt});}
 const rf=[],mv=[],ab=[];let covered=0;
 for(const r of graded){if(r.tier!=="standard")continue;
  const ds=(by.get(JSON.stringify([r.platform,r.offerId,r.asOf]))??[]).filter(x=>dt(x.decidedAt)<dt(r.startAt)-30*60000).sort((a,b)=>dt(a.decidedAt)-dt(b.decidedAt));
  if(!ds.length)continue;covered++;const d=ds.at(-1);
  if(d.action==="abstain"){ab.push(r.outcome);continue;}
  if(!["higher","lower"].includes(r.outcome))continue;const y=r.outcome==="higher"?1:0;
  if(d.action==="reforecast")rf.push({y,model:d.model,pregame:d.pregame});
  if(d.lineMoveSignal)mv.push({y,dir:d.lineMoveSignal});}
 const m=(xs,f)=>{let n=0,b=0,h=0;for(const x of xs){const p=f(x);n++;b+=(p-x.y)**2;if(p!==0.5&&(p>0.5)===(x.y===1))h++;}return n?{n,brier:Math.round(b/n*1e4)/1e4,sideHitRate:Math.round(h/n*1e4)/1e4}:null;};
 const mh=mv.filter(x=>(x.dir==="higher")===(x.y===1)).length;
 return {covered,reforecastRows:rf.length,frozenModel:m(rf,x=>x.model),pregameReforecast:m(rf,x=>x.pregame),
  lineMoveSignal:{n:mv.length,hits:mh,hitRate:mv.length?Math.round(mh/mv.length*1e4)/1e4:null,ci95:wilson(mh,mv.length)},
  abstained:{n:ab.length,outcomes:ab.reduce((o,k)=>(o[k]=(o[k]??0)+1,o),{})}};
}
module.exports={evaluate,evaluateReforecast,stats};
