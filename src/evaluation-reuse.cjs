"use strict";
// Report-only reuse for the frozen evaluators (RP-EVAL-RUNTIME-TIMEOUTS). Two results were computed again for every
// ablation group although no input changes between groups:
//  - the opponent factor of a forecast, which scans the whole market history (about 36 ms a row on NBA points);
//  - v3's and v4's training rows of a market (11 to 15 s for the largest markets, against about 2.5 s for the fit).
// The frozen files are unchanged and still do every calculation. While fn runs, their exports are replaced by versions
// that return the earlier result for the same inputs; they are always restored. Synchronous only.
const frozen=require("./model-challenger-evaluation.cjs"),v3=require("./full-context-v3.cjs"),v4=require("./full-context-v4.cjs");
// fitMarket3 of v3 and v4 sorts by start time and keeps the last 30,000 rows, so older rows are never read again.
const MAX_TRAIN=30000;
function memoFactor(fn){
 const by=new WeakMap();
 return (idx,r,...mode)=>{
  const memo=by.get(idx)??by.set(idx,new Map()).get(idx),k=JSON.stringify([r.sport,r.market,r.opponent,r.asOf,...mode]);
  if(!memo.has(k))memo.set(k,Object.freeze(fn(idx,r,...mode)));
  return memo.get(k);
 };
}
// The first request of a market returns every row and keeps nothing: the calibration fit asks once and coverage needs
// all rows. The second request is the first ablation refit; what it can use is kept for the refits after it.
function reuseRows(fn){
 return (...args)=>{
  const out=fn(...args),asked=new Set(),kept=new Map(),rowsFor=out.rowsFor;
  return {...out,rowsFor:mk=>{
   if(kept.has(mk))return kept.get(mk);
   const rows=rowsFor(mk);if(!asked.has(mk)){asked.add(mk);return rows;}
   const last=rows.slice(-MAX_TRAIN);kept.set(mk,last);return last;
  }};
 };
}
function withReuse(fn){
 const swaps=[[frozen,"opponentFactor",memoFactor],[v3,"trainingRows",reuseRows],[v4,"trainingRows",reuseRows]].map(([o,k,w])=>[o,k,o[k],w(o[k])]);
 try{for(const [o,k,,now] of swaps)o[k]=now;return fn();}
 finally{for(const [o,k,was] of swaps)o[k]=was;}
}
module.exports={MAX_TRAIN,memoFactor,reuseRows,withReuse};
