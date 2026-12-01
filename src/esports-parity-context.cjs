"use strict";
const REV="verified_esports_context_pool_v1";
const dt=x=>typeof x==="string"&&/(Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const keys=["higher","lower","push"];
const valid=p=>p&&keys.every(k=>Number.isFinite(p[k])&&p[k]>=0&&p[k]<=1)&&Math.abs(keys.reduce((s,k)=>s+p[k],0)-1)<1e-8;
function candidate(o,p,sourceDigest,packetDigest=sourceDigest){
 if(!valid(p?.baseline)||!Number.isSafeInteger(p.priorSeries)||p.priorSeries<12)return null;
 const c=o.context??{},independent=c.independentEvidenceVerified===true&&hash(c.sourceDocumentSha256)&&
  hash(sourceDigest)&&c.sourceDocumentSha256!==sourceDigest&&c.sourceDocumentSha256!==packetDigest&&c.sourceDocumentSha256!==o.sourceDocumentSha256&&
  typeof c.sourceUrl==="string"&&/^https:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?$/.test(c.sourceUrl)&&dt(c.knownAt)<=dt(o.capturedAt);
 const parts=[{name:"baseline",probability:p.baseline}],missing=[];
 const add=(name,x,ok)=>{if(ok&&Number.isSafeInteger(x?.n)&&x.n>=12&&valid(x.probabilities))parts.push({name,probability:x.probabilities,n:x.n});else missing.push(name);};
 add("opponent",p.contextChallengers?.opponent,true);
 for(const k of ["mapPool","rolePatch","lanTier"])add(k,p.contextChallengers?.[k],independent);
 add("exposure",p.exposureChallenger,independent);
 if(parts.length===1)return null;
 const probability=Object.fromEntries(keys.map(k=>[k,parts.reduce((s,x)=>s+x.probability[k],0)/parts.length]));
 return {revision:REV,knownThrough:o.capturedAt,signature:parts.map(x=>x.name).join("+"),probability,components:parts,missing,
   independentContextDigest:independent?c.sourceDocumentSha256:null,researchOnly:true,approved:false};
}
function evaluate(frame,grades){
 const by=new Map(grades.map(r=>[r.key,r])),groups=new Map();
 for(const r of frame.rows){
  const x=r.parityContextShadow,g=by.get(r.key),o=r.offer;
  if(x?.revision!==REV||!valid(x.probability)||!valid(r.forecast?.baseline)||!(dt(x.knownThrough)<=dt(frame.generatedAt))||
   !["correct","incorrect","push"].includes(g?.outcome))continue;
  const y=g.outcome==="push"?"push":g.outcome==="correct"?r.frozenDirection.toLowerCase():r.frozenDirection==="Higher"?"lower":"higher";
  const k=JSON.stringify([o.title,o.platform,o.market,o.maps,o.ruleset,o.ruleVersion,o.edition??null,o.mode??null,x.signature]);
  const a=groups.get(k)??new Map(),s=a.get(o.seriesId)??{n:0,cb:0,cl:0,bb:0,bl:0};s.n++;
  const brier=p=>keys.reduce((n,k)=>n+(p[k]-Number(k===y))**2,0),log=p=>-Math.log(Math.max(1e-15,p[y]));
  s.cb+=brier(x.probability);s.cl+=log(x.probability);s.bb+=brier(r.forecast.baseline);s.bl+=log(r.forecast.baseline);
  a.set(o.seriesId,s);groups.set(k,a);
 }
 return [...groups].map(([scope,g])=>{const a=[...g.values()],mean=k=>a.reduce((s,v)=>s+v[k]/v.n,0)/a.length;
  return {scope:JSON.parse(scope),rows:a.reduce((s,v)=>s+v.n,0),distinctSeries:a.length,
   candidate:{brier:mean("cb"),logLoss:mean("cl")},baseline:{brier:mean("bb"),logLoss:mean("bl")},approved:false};});
}
module.exports={REV,candidate,evaluate};
