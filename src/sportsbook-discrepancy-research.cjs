"use strict";
// Sportsbook-versus-platform discrepancy research on identical original platform offers (research only).
// Every probability is P(Higher) excluding pushes. Sources compared on the same graded rows:
//   historical  - the frozen historical-frequency baseline
//   model       - the frozen platform model probability
//   calibrated  - model shrunk toward 0.5 with a factor fitted only on earlier dates (prequential)
//   sportsbook  - margin-removed consensus of books quoting the exact same line, observed at or before the freeze
//   blend       - mean of model and sportsbook
//   underdogImplied - Underdog native variant payout multipliers (1/m normalised), on variant rows
// Prices observed after a row's freeze time are never used. Aggregates only.
const dt=Date.parse;
const pH=p=>{if(!p)return null;const h=+p.higher,l=+p.lower;return Number.isFinite(h)&&Number.isFinite(l)&&h+l>0?h/(h+l):null;};
const devig=(o,u)=>{const a=1/o,b=1/u;return a/(a+b);};
function consensus(quotes,line){
 const exact=quotes.filter(q=>q.line===line);
 if(!exact.length)return null;
 const byBook=new Map();for(const q of exact){const o=byBook.get(q.book);if(!o||dt(q.observedAt)>dt(o.observedAt))byBook.set(q.book,q);}
 const ps=[...byBook.values()].map(q=>devig(q.overPrice,q.underPrice));
 return {p:ps.reduce((s,x)=>s+x,0)/ps.length,books:ps.length};
}
// Nearest book line when no book quotes the platform line: a direction-only signal.
function lineSignal(quotes,line){
 const ls=[...new Set(quotes.map(q=>q.line))];if(!ls.length||ls.includes(line))return null;
 const med=ls.sort((a,b)=>a-b)[Math.floor(ls.length/2)];return med>line?"higher":"lower";
}
function underdogImplied(r){
 const s=r.nativeOffer?.selections;if(r.platform!=="Underdog"||!Array.isArray(s)||s.length!==2)return null;
 const h=s.find(x=>x.side==="higher"),l=s.find(x=>x.side==="lower");
 if(!(h?.payoutMultiplier>0&&l?.payoutMultiplier>0)||h.payoutMultiplier===l.payoutMultiplier)return null;
 return (1/h.payoutMultiplier)/((1/h.payoutMultiplier)+(1/l.payoutMultiplier));
}
function shrinkFit(rows){
 let best=1,bs=Infinity;for(let k=0;k<=1.0001;k+=0.05){let s=0;for(const r of rows){const p=0.5+k*(r.model-0.5);s+=(p-r.y)**2;}if(s<bs){bs=s;best=k;}}
 return rows.length>=100?Math.round(best*100)/100:null;
}
function metric(rows,f){
 let n=0,b=0,hits=0,picks=0;
 for(const r of rows){const p=f(r);if(p==null||!Number.isFinite(p))continue;n++;b+=(p-r.y)**2;if(p!==0.5){picks++;if((p>0.5)===(r.y===1))hits++;}}
 return n?{n,brier:Math.round(b/n*1e4)/1e4,sideHitRate:picks?Math.round(hits/picks*1e4)/1e4:null,picks}:null;
}
function wilson(k,n){if(!n)return null;const z=1.96,p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return [Math.round((c-h)*1e4)/1e4,Math.round((c+h)*1e4)/1e4];}
const gk=r=>JSON.stringify([r.sport,r.market,r.eventId,r.playerId]);
function study(grades,quotes){
 // quotes: [{sport,market,eventId,playerId,book,line,overPrice,underPrice,observedAt}] already identity-resolved
 const q=new Map();for(const x of quotes){const k=gk(x);(q.get(k)??q.set(k,[]).get(k)).push(x);}
 const rows=[];
 for(const r of grades){
  if(!["higher","lower"].includes(r.outcome))continue;
  const model=pH(r.probability);if(model==null)continue;
  const avail=(q.get(gk(r))??[]).filter(x=>dt(x.observedAt)<=dt(r.asOf)&&dt(r.asOf)-dt(x.observedAt)<=4*3600000);
  const c=consensus(avail,r.line);
  rows.push({date:String(r.asOf).slice(0,10),sport:r.sport,tier:r.tier,platform:r.platform,y:r.outcome==="higher"?1:0,model,historical:pH(r.baseline),
   book:c?.p??null,books:c?.books??0,signal:lineSignal(avail,r.line),ud:underdogImplied(r),quoted:avail.length>0});
 }
 // Prequential shrinkage: fit on strictly earlier dates only.
 const dates=[...new Set(rows.map(r=>r.date))].sort();const k={};
 for(const d of dates)k[d]=shrinkFit(rows.filter(r=>r.date<d&&r.tier==="standard"));
 for(const r of rows){const f=k[r.date];r.calibrated=f==null?null:0.5+f*(r.model-0.5);}
 const cmp=set=>({rows:set.length,historical:metric(set,r=>r.historical),model:metric(set,r=>r.model),calibrated:metric(set,r=>r.calibrated),
  sportsbook:metric(set,r=>r.book),blend:metric(set,r=>r.book==null?null:(r.model+r.book)/2)});
 const priced=rows.filter(r=>r.tier==="standard"&&r.book!=null);
 const out={standardRows:rows.filter(r=>r.tier==="standard").length,rowsWithAnyQuote:rows.filter(r=>r.quoted).length,rowsWithExactLineQuote:priced.length,
  identicalRowComparison:{all:cmp(priced),...Object.fromEntries(["NBA","NHL","NFL"].map(s=>[s,cmp(priced.filter(r=>r.sport===s))]))}};
 // The edge question: when the books disagree with the platform line, does following the books win?
 const edge={};
 for(const th of [0.03,0.05,0.08]){const s=priced.filter(r=>Math.abs(r.book-0.5)>=th);const h=s.filter(r=>(r.book>0.5)===(r.y===1)).length;
  edge["bookLean>="+th]={n:s.length,hits:h,hitRate:s.length?Math.round(h/s.length*1e4)/1e4:null,ci95:wilson(h,s.length)};}
 const sig=rows.filter(r=>r.tier==="standard"&&r.book==null&&r.signal);const sh=sig.filter(r=>(r.signal==="higher")===(r.y===1)).length;
 edge.bookLineDiffersFromPlatformLine={n:sig.length,hits:sh,hitRate:sig.length?Math.round(sh/sig.length*1e4)/1e4:null,ci95:wilson(sh,sig.length)};
 out.followTheBooks=edge;
 const v=rows.filter(r=>r.ud!=null);
 out.underdogVariantImplied={rows:v.length,underdogImplied:metric(v,r=>r.ud),model:metric(v,r=>r.model),historical:metric(v,r=>r.historical),
  blend:metric(v,r=>(r.model+r.ud)/2),bySport:Object.fromEntries(["NBA","NHL","NFL"].map(s=>{const x=v.filter(r=>r.sport===s);return [s,{rows:x.length,underdogImplied:metric(x,r=>r.ud),model:metric(x,r=>r.model)}];}))};
 // Does the Underdog variant price inform OTHER offers? PrizePicks Standard rows with an Underdog variant on the
 // same player, market, event and exact line, frozen in the same slot (never later).
 const vk=r=>JSON.stringify([r.sport,r.market,r.eventId,r.playerId,r.line,r.slot,r.asOf.slice(0,10)]),vmap=new Map();
 for(const r of grades)if(["higher","lower"].includes(r.outcome)){const p=underdogImplied(r);if(p!=null){const o=vmap.get(vk(r));if(!o||Date.parse(r.asOf)<Date.parse(o.asOf))vmap.set(vk(r),{p,asOf:r.asOf});}}
 const pp=[];for(const r of grades){if(r.platform!=="PrizePicks"||r.tier!=="standard"||!["higher","lower"].includes(r.outcome))continue;const v=vmap.get(vk(r));const m=pH(r.probability);
  if(v&&m!=null&&Date.parse(v.asOf)<=Date.parse(r.asOf)+30*60000)pp.push({sport:r.sport,y:r.outcome==="higher"?1:0,model:m,ud:v.p});}
 const lean=pp.filter(r=>Math.abs(r.ud-0.5)>=0.05),lh=lean.filter(r=>(r.ud>0.5)===(r.y===1)).length;
 out.underdogVariantOnPrizePicksStandard={rows:pp.length,model:metric(pp,r=>r.model),underdogImplied:metric(pp,r=>r.ud),blend:metric(pp,r=>(r.model+r.ud)/2),
  followUnderdogLean05:{n:lean.length,hits:lh,hitRate:lean.length?Math.round(lh/lean.length*1e4)/1e4:null,ci95:wilson(lh,lean.length)},
  bySport:Object.fromEntries(["NBA","NHL","NFL"].map(s=>{const x=pp.filter(r=>r.sport===s);return [s,{rows:x.length,model:metric(x,r=>r.model),underdogImplied:metric(x,r=>r.ud)}];}))};
 out.shrinkageByDate=k;
 return out;
}
function report(grades,quotes,{generatedAt,quoteSources}){
 return {kind:"public_sportsbook_discrepancy_research_v1",generatedAt,researchOnly:true,modelApproved:false,
  method:"P(Higher) without pushes on identical graded platform offers; sportsbook = mean margin-removed probability across books quoting the exact platform line, newest quote per book observed at or before freeze (max 4 h earlier); calibrated = prequential shrinkage toward 0.5 fitted on earlier dates; blend = mean of model and sportsbook; Underdog implied = normalised inverse payout multipliers on native variant rows",
  notIncluded:"news-adjusted forecasts (no licensed news feed); challenger v1-v3 probabilities live in their own chains",
  caution:"Research only; small samples; no wagers.",quoteSources,...study(grades,quotes)};
}
function validatePublic(x){if(x?.kind!=="public_sportsbook_discrepancy_research_v1"||x.modelApproved!==false||/"(playerId|eventId|offerId|player|team|overPrice|underPrice)"/.test(JSON.stringify(x)))throw Error("sportsbook_discrepancy_contract");return true;}
module.exports={study,report,validatePublic,consensus,devig,underdogImplied,lineSignal};
