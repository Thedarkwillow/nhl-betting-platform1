"use strict";
// One-off read-only check on the real archive: selections with and without exact copies must match. Counts and digests only.
const {createHash}=require("node:crypto"),{archiveFrom}=require("../morning-board-identity-join.cjs");
const {readGrades}=require("../evaluate-model-challengers.cjs"),{buildRows}=require("../../src/challenger-v2-evaluation.cjs");
const {marketIndex}=require("../../src/challenger-v5-evaluation.cjs"),{buildTierRows,TIERS}=require("../../src/tier-challenger-evaluation.cjs");
const dig=xs=>{const h=createHash("sha256");let n=0;for(const x of xs){h.update(JSON.stringify(x)+"\n");n++;}return {n,sha:h.digest("hex")};};
(async()=>{
 const a=archiveFrom(process.env),missing=new Set(),t=Date.now(),out={};
 for(const dropCopies of [false,true]){
  const arch=Object.create(a);arch.read=async(k,o)=>{if(dropCopies&&missing.has(k))return null;const b=await a.read(k,o);if(b===null||b===undefined)missing.add(k);return b;};
  const t0=Date.now();let r=await readGrades(arch,t,45,{dropCopies});global.gc?.();
  const o={docs:r.docs,rows:r.grades.length,copies:r.copies,seconds:Math.round((Date.now()-t0)/1000),heapMiB:Math.round(process.memoryUsage().heapUsed/1048576)};
  o.standard=dig(buildRows(r.grades,[]).rows);for(const x of Object.keys(TIERS))o[x]=dig(buildTierRows(r.grades,[],x).rows);
  o.market=dig(marketIndex(r.grades));
  const day=new Map();for(const g of r.grades){const c=Date.parse(g.asOf);if(!Number.isFinite(c))continue;const d=new Date(c-8*3600000).toISOString().slice(0,10),p=day.get(d);if(!p||c<Date.parse(p))day.set(d,g.asOf);}
  o.freezeClocks=dig(day);
  o.scopes=dig([...new Set(r.grades.map(g=>[g.sport,g.platform,g.tier,g.asOf,g.startAt,g.slot].join("|")))].sort());
  out[dropCopies]=o;console.log(JSON.stringify({dropCopies,...o}));r=null;global.gc?.();
 }
 const keys=["docs","standard",...Object.keys(TIERS),"market","freezeClocks","scopes"];
 const differ=keys.filter(k=>JSON.stringify(out.false[k])!==JSON.stringify(out.true[k]));
 console.log(JSON.stringify({verdict:differ.length?"different":"identical",differ}));if(differ.length)process.exitCode=1;
})().catch(e=>{console.error(JSON.stringify({status:"failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:e?.name}));process.exitCode=1;});
