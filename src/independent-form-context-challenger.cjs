'use strict';
const {settings,priorOf}=require('./native-workload-matchup-challenger.cjs');
const revision='independent-form-opponent-shadow-v1';
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const summarize=(rows,metric,line)=>{
 const vals=rows.map(r=>r.values[metric]), n=vals.length;
 const higher=vals.filter(x=>x>line).length;
 const mean=n?vals.reduce((s,x)=>s+x,0)/n:null;
 return {n,higher,average:mean,difference:mean===null?null:mean-line};
};
const rate=s=>(s.higher+.5)/(s.n+1);
function estimate({playerRows,target,metric,line,incumbentHigher,asOf=null}){
 const c=settings[target?.sport];
 if(!c||!c.markets.includes(metric)||!Array.isArray(playerRows)||
  !target.id||!target.event||!target.team||!target.opponent||target.team===target.opponent||
  !Number.isFinite(target.start)||!Number.isFinite(line)||line<0||line%1!==.5||
  !Number.isFinite(incumbentHigher)||incumbentHigher<0||incumbentHigher>1||
  asOf!==null&&(!Number.isFinite(asOf)||target.start-asOf<=900000))return null;
 const p=priorOf(playerRows,target,asOf).filter(r=>r.id===target.id&&r.team===target.team&&
  Number.isSafeInteger(r.values?.[metric])&&r.values[metric]>=0&&Number.isFinite(r.exposure)&&r.exposure>=0&&
  (asOf===null||r.knownAt<asOf)).slice(-30);
 if(p.length<c.minimum||new Set(p.map(r=>r.event)).size!==p.length||
  p.slice(-5).reduce((sum,r)=>sum+r.exposure,0)/5<c.role)return null;
 // Separate samples so the same result never feeds both incremental adjustments.
 const recent=p.slice(-5),older=p.slice(0,-5),h2h=older.filter(r=>r.opponent===target.opponent);
 const reference=older.filter(r=>r.opponent&&r.opponent!==target.opponent);
 const short=summarize(recent,metric,line),ref=summarize(reference,metric,line),match=summarize(h2h,metric,line);
 if(ref.n<5)return null;
 const delta=clamp((rate(short)-rate(ref))*short.n/(short.n+15),-.10,.10);
 const opp=match.n>=3?clamp((rate(match)-rate(ref))*match.n/(match.n+20),-.08,.08):null;
 return {revision,formHigher:clamp(incumbentHigher+delta,.005,.995),
  formOpponentHigher:opp===null?null:clamp(incumbentHigher+delta+opp,.005,.995),
  features:{windows:Object.fromEntries([5,10,15,20].map(n=>['L'+n,summarize(p.slice(-n),metric,line)])),
   allPrior:summarize(p,metric,line),olderSameOpponent:match,olderOtherOpponents:ref},
  ...(asOf!==null&&{sourceDigests:[...new Set(p.map(r=>r.archiveDigest))].sort(),
   latestArchiveKnownAt:new Date(Math.max(...p.map(r=>r.knownAt))).toISOString()}),
  modelApproved:false};
}
module.exports={estimate,revision};
