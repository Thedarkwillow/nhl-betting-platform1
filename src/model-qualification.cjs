"use strict";
// Per-slice prospective qualification from ARCHIVED PREGAME predictions only (challenger-pregame-v1), graded
// independently. A slice is (model revision, platform, tier, sport, market). Each slice qualifies on its own; no
// slice waits for others or for newer models. Gates (unchanged): >=10 untouched slates and >=300 graded rows; the
// model's Brier must beat the identical-row historical-frequency baseline with a slate-clustered 95% interval below
// zero; calibration error (binned) <= 0.05. No hit-probability thresholds; no payout ranking (offeredPayout is
// informational only).
const dt=Date.parse;
const {isPostseasonRow}=require("./nfl-postseason.cjs");
const ptDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
const pacificSlate=at=>ptDay.format(new Date(at));
const gradeJoinKey=r=>JSON.stringify([r.platform,r.offerId,r.asOf]);
const present=v=>v!==null&&v!==undefined&&String(v).trim()!=="";
const same=(a,b)=>present(a)&&present(b)&&String(a)===String(b);
const sameClock=(a,b)=>Number.isFinite(dt(a))&&dt(a)===dt(b);
const sameLine=(a,b)=>typeof a==="number"&&Number.isFinite(a)&&typeof b==="number"&&a===b;
const normalizedOutcome=r=>r.outcome==="tie"?"push":r.outcome;
const terminal=r=>["higher","lower","push","void"].includes(normalizedOutcome(r));
const sameOptional=(a,b)=>a==null&&b==null||same(a,b);
const sideKey=r=>JSON.stringify(Array.isArray(r.sides)?[...r.sides].sort():null);
const tierKey=r=>JSON.stringify([r.sideTiers?.Higher??null,r.sideTiers?.Lower??null]);
const baseKey=r=>JSON.stringify([r.baseline?.higher??null,r.baseline?.lower??null,r.baseline?.tie??null]);
// Compare full grade identities, not merely the compact prediction key. The historic snapshot stores no
// player/event identifiers, so any competing grade-side identity for its exact offer clock is quarantined.
function sameGradeIdentity(a,b){
 return ["platform","offerId","asOf","sport","market","eventId","playerId","period"].every(k=>sameOptional(a[k],b[k]))&&
  (a.line==null&&b.line==null||sameLine(a.line,b.line))&&(a.startAt==null&&b.startAt==null||sameClock(a.startAt,b.startAt))&&
  sameOptional(a.tier,b.tier)&&sideKey(a)===sideKey(b)&&tierKey(a)===tierKey(b)&&baseKey(a)===baseKey(b);
}
function conflictingGrades(a,b){
 return !sameGradeIdentity(a,b)||(terminal(a)&&terminal(b)&&
  (normalizedOutcome(a)!==normalizedOutcome(b)||!sameOptional(a.actual,b.actual)));
}
function indexGrades(grades){
 const g=new Map();
 for(const r of grades){
  const k=gradeJoinKey(r),old=g.get(k);
  if(r.outcome==="conflict"||old?.conflict||old&&conflictingGrades(old.row,r)){g.set(k,{conflict:true});continue;}
  if(!old||!terminal(old.row)&&terminal(r)||terminal(old.row)&&terminal(r)&&
   dt(r.officialFinalAt)<dt(old.row.officialFinalAt))g.set(k,{row:r});
 }
 return g;
}
function gradeIdentityReason(x,r){
 if(!["sport","market","platform","offerId","asOf"].every(k=>present(x[k])&&present(r[k]))||
  !present(r.eventId)||!present(r.playerId)||!present(r.period)||!Number.isFinite(x.line)||!Number.isFinite(r.line)||
  !Number.isFinite(dt(x.startAt))||!Number.isFinite(dt(r.startAt)))return "identityMissing";
 if(!["sport","market","platform","offerId","asOf"].every(k=>same(x[k],r[k]))||!sameLine(x.line,r.line)||
  !sameClock(x.startAt,r.startAt)||["eventId","playerId","period","tier"].some(k=>present(x[k])&&!same(x[k],r[k])))return "identityMismatch";
 return null;
}
function gradeOutcomeReason(x,r){
 const o=normalizedOutcome(r);
 if(o==="pending"||o==="void")return o;
 if(!["higher","lower","push"].includes(o))return "otherOutcome";
 const verifiedZero=r.actual===0&&r.settlement?.reason==="participated_no_stat_recorded"&&
  r.settlement?.rule==="participated_stat_absent_from_complete_official_final_is_zero"&&
  ["espn_category_absent_team_total_reconciled","espn_team_score_below_three_official_total_zero"].includes(r.settlement?.verification);
 const finalAt=verifiedZero?r.settlement.resolvedAt:r.officialFinalAt;
 if(!(dt(x.asOf)<dt(x.startAt)&&dt(x.startAt)<dt(finalAt)))return "invalidGradeClock";
 if(!Number.isFinite(r.actual)||(r.actual>x.line?"higher":r.actual<x.line?"lower":"push")!==o)return "invalidGradeOutcome";
 return o==="push"?"push":null;
}
function baselineOf(x,r){
 const b=r.baseline;
 if(b&&[b.higher,b.lower].every(v=>Number.isFinite(v)&&v>=0)&&b.higher+b.lower>0)return b.higher/(b.higher+b.lower);
 return x.secondarySource===true&&Number.isFinite(x.historicalHigher)&&x.historicalHigher>0&&x.historicalHigher<1?x.historicalHigher:null;
}
// Payout multiplier Underdog stated for each side of the frozen offer; null when the grade kept no price. `pays` is the
// compact form the qualification loader keeps, the full grade row has the native offer itself.
function statedPayout(r){
 if(r.platform!=="Underdog")return null;
 if(r.pays!==undefined)return r.pays;
 const sel=r.nativeOffer?.selections;if(!Array.isArray(sel))return null;
 const out={};for(const s of sel)if(["higher","lower"].includes(s?.side)&&Number.isFinite(s.payoutMultiplier)&&s.payoutMultiplier>0){
  if(out[s.side]!==undefined&&out[s.side]!==s.payoutMultiplier)return null;out[s.side]=s.payoutMultiplier;}
 return Object.keys(out).length?out:null;
}
const GATES={slates:10,rows:300,maxCalibrationError:0.05};
function ece(xs){const b=Array.from({length:10},()=>({n:0,p:0,y:0}));for(const x of xs){const k=Math.min(9,Math.floor(x.p*10));b[k].n++;b[k].p+=x.p;b[k].y+=x.y;}
 return xs.length?b.reduce((s,v)=>s+(v.n?v.n*Math.abs(v.p/v.n-v.y/v.n):0),0)/xs.length:null;}
function clusteredDiff(xs,seed=20261210,reps=1000){const by=new Map();for(const x of xs)(by.get(x.slate)??by.set(x.slate,[]).get(x.slate)).push((x.p-x.y)**2-(x.h-x.y)**2);
 const cl=[...by.values()];if(cl.length<2)return null;let st=seed>>>0;const rnd=()=>{st=(st*1664525+1013904223)>>>0;return st/4294967296;};const d=[];
 for(let i=0;i<reps;i++){let s=0,n=0;for(let j=0;j<cl.length;j++){const c=cl[Math.floor(rnd()*cl.length)];for(const v of c){s+=v;n++;}}d.push(s/n);}d.sort((a,b)=>a-b);
 const all=cl.flat();return {mean:all.reduce((a,b)=>a+b,0)/all.length,ci95:[d[Math.floor(reps*0.025)],d[Math.floor(reps*0.975)-1]]};}
// A slate counts toward the gate from its first graded game, so a slice can reach ten slates while most of the tenth is
// still being played. A slate is open while an offer of the same platform, tier, sport and market waits for its grade.
// Offers still ungraded this long after their start (postponed, disputed) no longer hold a slate open.
const OPEN_SLATE_MS=3*864e5;
const slateScope=(x,slate)=>JSON.stringify([x.platform,x.tier??"standard",x.sport,x.market,slate]);
// snapshots: [{readbackAt, rows:[{platform,sport,market,tier,offerId,asOf,startAt,pHigher:{v1..v4}}]}]; grades: graded rows.
const r4=v=>Math.round(v*1e4)/1e4;
// NFL playoff grades never enter a regular-season slice; postseason:true scores them alone.
function evaluate(snapshots,grades,{now=Date.now(),postseason=false}={}){
 // Every grade row is kept with its status so each archived prediction that does not count is classified, never
 // silently dropped. Identity must agree on sport, market and line whenever both sides record them.
 const g=indexGrades(grades);
 const slices=new Map(),rejected={noRevision:0,conflictingForecasts:0,byGroup:{}},seen=new Set(),openSlates=new Set();
 const waiting=x=>{if(dt(x.startAt)>now-OPEN_SLATE_MS)openSlates.add(slateScope(x,pacificSlate(x.startAt)));};
 const bump=(x,why)=>{const k=[x.platform,x.sport,x.tier??"standard"].join("|"),b=rejected.byGroup[k]??={};b[why]=(b[why]??0)+1;};
 for(const s of snapshots)for(const x of s.rows){
  const key=gradeJoinKey(x);
  if(!(dt(s.readbackAt)<dt(x.startAt)-15*60000)){bump(x,"lateArchive");continue;}
  if(!(dt(x.asOf)<=dt(s.readbackAt))){bump(x,"invalidArchiveClock");continue;}
  const v=g.get(key);if(!v){bump(x,"missingGrade");waiting(x);continue;}
  if(v.conflict){bump(x,"gradeConflict");continue;}
  const r=v.row;if(isPostseasonRow(r)!==postseason){bump(x,postseason?"regularSeason":"postseason");continue;}
  const identity=gradeIdentityReason(x,r);
  if(identity){bump(x,identity);continue;}
  const reason=gradeOutcomeReason(x,r);if(reason){bump(x,reason);if(reason==="pending")waiting(x);continue;}
  // Use only the archived baseline, or the secondary threshold's own pregame historical frequency.
  const y=r.outcome==="higher"?1:0,h=baselineOf(x,r);
  if(h==null){bump(x,"missingBaseline");continue;}
  if(!seen.has(key)){seen.add(key);bump(x,"decided");}
  // The grade and offer clock, original available sides and identity are common across models
  // on this snapshot row. Materialize the shared calibration proof only when a model accepts
  // the appearance, then attach each model's own probability when its slice is evaluated.
  let common;
  const proof=()=>{
   if(common)return common;
   const slate=pacificSlate(x.startAt),tier=x.tier??"standard",sides=(Array.isArray(r.sides)?r.sides:[]).filter(side=>["Higher","Lower"].includes(side)&&(r.sideTiers?.[side]??r.tier)===tier);
   const final=r.actual===0&&r.settlement?.reason==="participated_no_stat_recorded"?r.settlement.resolvedAt:r.officialFinalAt;
   const calibration=x.secondarySource!==true&&["PrizePicks","Underdog"].includes(x.platform)&&["NBA","NFL","NHL"].includes(x.sport)&&sides.length?{h,y,slate,readback:dt(s.readbackAt),asOf:dt(x.asOf),start:dt(x.startAt),final:dt(final),game:String(r.eventId),key:JSON.stringify([r.eventId,r.playerId,r.period,x.line]),sides:[...new Set(sides)]}:null;
   return common={slate,calibration,sides,pay:statedPayout(r)};
  };
  for(const [m,p] of Object.entries(x.pHigher)){if(!Number.isFinite(p)||p<0||p>1)continue;
   // Exact revision from the archived snapshot document itself (never inferred from the alias). V5 is development
   // (layer weights refit daily), so its slices are reported but never qualify until it is frozen with a reserve.
   const rev=m==="v5"?s.v5?.revision:s.revisions?.[m];if(!/^[0-9a-f]{16}$/.test(String(rev??""))){rejected.noRevision++;continue;}
   const k=JSON.stringify([m,rev,x.platform,x.tier??"standard",x.sport,x.market]);
   const a=slices.get(k)??slices.set(k,new Map()).get(k),old=a.get(key),readback=dt(s.readbackAt);
   if(old?.conflict)continue;
   if(old&&!/^v5/.test(m)&&old.p!==p){a.set(key,{conflict:true});rejected.conflictingForecasts++;continue;}
   if(!old||readback<old.readback){
    const {slate,calibration,sides,pay}=proof();
    a.set(key,{p,h,y,slate,readback,calibration,sides,pay});
   }}}
 const out=[];
 for(const [k,m] of slices){slices.delete(k);const xs=[...m.values()].filter(x=>!x.conflict);if(!xs.length)continue;const [model,modelRevision,platform,tier,sport,market]=JSON.parse(k),slates=new Set(xs.map(x=>x.slate)).size,frozen=!/^v5/.test(model);
  const scope={platform,tier,sport,market},settled=xs.filter(x=>!openSlates.has(slateScope(scope,x.slate))),settledSlates=new Set(settled.map(x=>x.slate)).size;
  const brier=xs.reduce((s,x)=>s+(x.p-x.y)**2,0)/xs.length,base=xs.reduce((s,x)=>s+(x.h-x.y)**2,0)/xs.length,e=ece(xs),d=xs.length>=GATES.rows&&slates>=GATES.slates?clusteredDiff(xs):null;
  const qualified=frozen&&slates>=GATES.slates&&xs.length>=GATES.rows&&!!d&&d.ci95[1]<0&&e<=GATES.maxCalibrationError;
  // The same gate on fully graded slates only. Informational only, never part of the gate; null when the slice does not qualify.
  const settledDiff=qualified&&settled.length>=GATES.rows&&settledSlates>=GATES.slates?settled.length===xs.length?d:clusteredDiff(settled):null;
  const qualifiedOnSettledSlates=qualified?!!settledDiff&&settledDiff.ci95[1]<0&&ece(settled)<=GATES.maxCalibrationError:null;
  // Same paired, slate-clustered comparison against a constant 50% forecast (Brier 0.25). The historical baseline can be
  // worse than a coin flip, so beating it alone does not show skill. Informational only, never part of the gate.
  const n50=d?clusteredDiff(xs.map(x=>({...x,h:0.5}))):null;
  // Side the model leans to (p>=0.5 Higher, else Lower) and how often that side won; informational only.
  const side=k=>{const v=xs.filter(x=>(x.p>=0.5)===(k==="higher"));return {n:v.length,won:v.filter(x=>x.y===(k==="higher"?1:0)).length};};
  // How much of the slice could actually be entered: the leaned side was offered in this tier at the graded offer.
  // PrizePicks Demon and Goblin rows are often More-only, so a Lower lean there counts for the gate but is not playable.
  // Informational only, never part of the gate.
  const playable=xs.filter(x=>x.sides.includes(x.p>=0.5?"Higher":"Lower")),playableWon=playable.filter(x=>(x.p>=0.5?1:0)===x.y).length;
  const offeredLean={rows:playable.length,slates:new Set(playable.map(x=>x.slate)).size,won:playableWon,hitRate:playable.length?r4(playableWon/playable.length):null,
   higherRows:playable.filter(x=>x.p>=0.5).length,alwaysHigherHitRate:playable.length?r4(playable.filter(x=>x.y===1).length/playable.length):null};
  out.push({model,modelRevision,frozen,platform,tier,sport,market,slates,settledSlates,rows:xs.length,settledRows:settled.length,bySide:{higher:side("higher"),lower:side("lower")},offeredLean,offeredPayout:offeredPayout(platform,tier,playable),brier:Math.round(brier*1e5)/1e5,historicalBrier:Math.round(base*1e5)/1e5,
   // Informational baselines (never part of the gate): Always-Higher hit rate is the actual Higher share; picks take the side
   // with p>=0.5 for the model and h>=0.5 for the historical-frequency baseline.
   meanP:r4(xs.reduce((t,x)=>t+x.p,0)/xs.length),alwaysHigherHitRate:r4(xs.filter(x=>x.y===1).length/xs.length),
   modelHitRate:r4(xs.filter(x=>(x.p>=0.5?1:0)===x.y).length/xs.length),historicalHitRate:r4(xs.filter(x=>(x.h>=0.5?1:0)===x.y).length/xs.length),calibrationError:e==null?null:Math.round(e*1e4)/1e4,
   brierDiffVsHistorical:d?{mean:Math.round(d.mean*1e5)/1e5,ci95:d.ci95.map(v=>Math.round(v*1e5)/1e5)}:null,
   brierDiffVsNeutral:n50?{mean:Math.round(n50.mean*1e5)/1e5,ci95:n50.ci95.map(v=>Math.round(v*1e5)/1e5)}:null,beatsNeutral:n50?n50.ci95[1]<0:null,qualified,qualifiedOnSettledSlates,
   independentCalibration:require("./model-independent-calibration.cjs").evaluate(xs.flatMap(x=>x.calibration?[{p:x.p,...x.calibration}]:[]),{asOf:now})});}
 out.sort((a,b)=>b.rows-a.rows);Object.defineProperty(out,"rejected",{value:rejected});return out;
}
// Playoff results by slice, informational only: too few slates ever exist for the gate, so none is applied or reported.
function postseasonReport(snapshots,grades,{now=Date.now()}={}){
 const rows=grades.filter(isPostseasonRow);
 const slices=rows.length?evaluate(snapshots,rows,{now,postseason:true}).map(s=>Object.fromEntries(
  ["model","modelRevision","platform","tier","sport","market","slates","rows","brier","historicalBrier","modelHitRate","historicalHitRate","alwaysHigherHitRate","offeredLean"].map(k=>[k,s[k]]))):[];
 return {researchOnly:true,modelApproved:false,rule:"NFL playoff forecasts only. They are kept out of every regular-season slice, audit and gate.",gradedRows:rows.length,slices};
}
// What the offered lean was worth: hit rate times Underdog's stated multiplier. A 0.75x pick must win more often than a
// 1x pick, so a hit rate on priced lines means little alone. PrizePicks states no payout for Goblin and Demon lines, so
// theirs is unknown, and its Standard lines have one rate (null here). Informational only, never part of the gate.
function offeredPayout(platform,tier,playable){
 if(platform==="PrizePicks")return ["goblin","demon"].includes(tier)?{status:"unknown"}:null;
 if(platform!=="Underdog")return null;
 const priced=playable.flatMap(x=>{const mult=x.pay?.[x.p>=0.5?"higher":"lower"];return mult?[{slate:x.slate,mult,hit:Number((x.p>=0.5?1:0)===x.y)}]:[];});
 const n=priced.length,unpriced=playable.length-n;if(!n)return {status:"unavailable",unpriced};
 const mean=f=>r4(priced.reduce((t,x)=>t+f(x),0)/n),enough=n>=GATES.rows&&new Set(priced.map(x=>x.slate)).size>=GATES.slates;
 return {status:"stated",rows:n,unpriced,hitRate:mean(x=>x.hit),meanMultiplier:mean(x=>x.mult),payoutAdjusted:mean(x=>x.hit*x.mult),
  ci95:enough?require("./price-edge.cjs").clustered(priced,x=>x.hit*x.mult).ci95:null};
}
// Informational rollup per (model revision, platform, sport, tier) across markets, so Standard, Goblin, Demon and Underdog
// alternate tiers are compared separately. Row-weighted means; qualification is still decided per market slice only.
function rollup(slices){
 const g=new Map();
 for(const s of slices){const k=JSON.stringify([s.model,s.modelRevision,s.platform,s.sport,s.tier]);
  const a=g.get(k)??g.set(k,{model:s.model,modelRevision:s.modelRevision,frozen:s.frozen,platform:s.platform,sport:s.sport,tier:s.tier,markets:0,rows:0,maxSlates:0,qualifiedMarkets:0,w:{brier:0,historicalBrier:0,meanP:0,alwaysHigherHitRate:0,modelHitRate:0,historicalHitRate:0}}).get(k);
  a.markets++;a.rows+=s.rows;a.maxSlates=Math.max(a.maxSlates,s.slates);if(s.qualified)a.qualifiedMarkets++;for(const f of Object.keys(a.w))a.w[f]+=(s[f]??0)*s.rows;}
 return [...g.values()].map(({w,...a})=>({...a,...Object.fromEntries(Object.entries(w).map(([f,v])=>[f,a.rows?Math.round(v/a.rows*1e4)/1e4:null])),
  brierVsHistorical:a.rows?Math.round((w.brier-w.historicalBrier)/a.rows*1e5)/1e5:null})).sort((x,y)=>x.sport.localeCompare(y.sport)||x.tier.localeCompare(y.tier)||x.model.localeCompare(y.model));
}
// Descriptive research only. Rank a common, genuinely pregame universe before examining settlements.
// Separate exact model revisions, original platforms, sports and markets. Do not rank only decided rows;
// unresolved/invalid/side-ineligible selections stay in the denominator of selected candidates.
const BANDS=[1,5,10,20,100];
const validP=p=>Number.isFinite(p)&&p>=0&&p<=1;
const direction=p=>p>0.5?"higher":p<0.5?"lower":null;
const offeredStandard=(r,side)=>!!side&&Array.isArray(r.sides)&&r.sides.includes(side==="higher"?"Higher":"Lower")&&
 (r.sideTiers?.[side==="higher"?"Higher":"Lower"]??r.tier)==="standard";
function wilson(w,n){
 if(!n)return null;const z=1.959963984540054,p=w/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,m=z*Math.sqrt((p*(1-p)+z*z/(4*n))/n)/d;
 return [r4(Math.max(0,c-m)),r4(Math.min(1,c+m))];
}
const newMetrics=()=>({v3:{hits:0,brier:0},v5:{hits:0,brier:0},historical:{hits:0,brier:0},alwaysHigher:{hits:0}});
const finishMetrics=(acc,n)=>n?Object.fromEntries(Object.entries(acc).map(([k,v])=>[k,{hits:v.hits,hitRate:r4(v.hits/n),wilson95:wilson(v.hits,n),...(v.brier!=null?{brier:Math.round(v.brier/n*1e5)/1e5}:{})}])):null;
const sideCell=()=>({selected:0,decided:0,hits:0,acc:newMetrics()});
const finishSide=({acc,...c})=>({...c,hitRate:c.decided?r4(c.hits/c.decided):null,wilson95:wilson(c.hits,c.decided),metrics:finishMetrics(acc,c.decided)});
function addMetrics(acc,x,r,h,y){
 for(const [model,p] of [["v3",x.pHigher.v3],["v5",x.pHigher.v5],["historical",h]]){acc[model].hits+=Number(direction(p)===r.outcome);acc[model].brier+=(p-y)**2;}
 acc.alwaysHigher.hits+=y;
}
function pairedStandardBands(snapshots,grades){
 const groups=new Map(),g=indexGrades(grades);
 for(const s of snapshots){
  const v3=s.revisions?.v3,v5=s.v5?.revision;
  if(!/^[a-f0-9]{16}$/.test(v3??"")||!/^[a-f0-9]{16}$/.test(v5??""))continue;
  for(const x of s.rows){
   if(x.tier!=="standard"||x.secondarySource===true||!["PrizePicks","Underdog"].includes(x.platform)||
    !["NBA","NHL","NFL"].includes(x.sport)||!present(x.market)||!present(x.offerId)||!Number.isFinite(x.line)||
    !(dt(x.asOf)<=dt(s.readbackAt)&&dt(s.readbackAt)<dt(x.startAt)-15*60000)||
    !validP(x.pHigher?.v3)||!validP(x.pHigher?.v5))continue;
   const key=JSON.stringify([v3,v5,x.platform,x.sport,x.market]),m=groups.get(key)??groups.set(key,new Map()).get(key);
   // Earliest immutable appearance of each exact offered threshold/event clock, not one observation per rescore.
   const id=JSON.stringify([x.offerId,x.line,x.startAt]),o=m.get(id),at=dt(x.asOf),readback=dt(s.readbackAt);
   if(o&&at===o.at&&(x.pHigher.v3!==o.x.pHigher.v3||readback===o.readback&&x.pHigher.v5!==o.x.pHigher.v5)){o.conflict=true;continue;}
   if(!o||at<o.at||at===o.at&&readback<o.readback&&!o.conflict)m.set(id,{x,at,readback,slate:pacificSlate(x.startAt),id});
  }
 }
 const out=[];
 for(const [key,offers] of groups){
  const [v3Revision,v5Revision,platform,sport,market]=JSON.parse(key),bySlate=new Map(),bands=[];
  for(const v of offers.values())if(!v.conflict)(bySlate.get(v.slate)??bySlate.set(v.slate,[]).get(v.slate)).push(v);
  const candidates=[...bySlate.values()].reduce((n,x)=>n+x.length,0);
  for(const rankModel of ["v3","v5"]){
   const sorted=[...bySlate.values()].map(a=>[...a].sort((u,v)=>Math.abs(v.x.pHigher[rankModel]-.5)-Math.abs(u.x.pHigher[rankModel]-.5)||u.id.localeCompare(v.id)));
   for(const topPercent of BANDS){
    const selected=sorted.flatMap(a=>a.slice(0,Math.ceil(a.length*topPercent/100)));
    const b={rankModel,topPercent,selected:selected.length,slates:sorted.length,pairedDecided:0,missingGrade:0,gradeConflict:0,identityMissing:0,identityMismatch:0,
     pending:0,void:0,push:0,invalidGradeClock:0,invalidGradeOutcome:0,otherOutcome:0,missingBaseline:0,sideUnavailable:0,tiedDirection:0};
    const side={higher:sideCell(),lower:sideCell(),none:sideCell()},acc=newMetrics();
    for(const {x} of selected){
     const rankSide=direction(x.pHigher[rankModel]);side[rankSide??"none"].selected++;
     const v=g.get(gradeJoinKey(x));if(!v){b.missingGrade++;continue;}if(v.conflict){b.gradeConflict++;continue;}
     const r=v.row,reason=gradeIdentityReason(x,r)??gradeOutcomeReason(x,r);
     if(reason){b[reason]=(b[reason]??0)+1;continue;}
     const h=baselineOf(x,r),d3=direction(x.pHigher.v3),d5=direction(x.pHigher.v5);
     if(!offeredStandard(r,"higher")||d3&&!offeredStandard(r,d3)||d5&&!offeredStandard(r,d5)){b.sideUnavailable++;continue;}
     if(h==null){b.missingBaseline++;continue;}
     const dh=direction(h);
     if(!d3||!d5||!dh){b.tiedDirection++;continue;}
     if(!offeredStandard(r,dh)){b.sideUnavailable++;continue;}
     const y=r.outcome==="higher"?1:0;
     b.pairedDecided++;side[rankSide].decided++;side[rankSide].hits+=Number(rankSide===r.outcome);
     addMetrics(acc,x,r,h,y);addMetrics(side[rankSide].acc,x,r,h,y);
    }
    const n=b.pairedDecided;
    b.metrics=finishMetrics(acc,n);
    b.bySide=Object.fromEntries(Object.entries(side).map(([k,v])=>[k,finishSide(v)]));
    bands.push(b);
   }
  }
  out.push({sport,platform,market,tier:"standard",v3Revision,v5Revision,candidates,conflictingForecasts:offers.size-candidates,slates:bySlate.size,bands});
 }
 return {researchOnly:true,modelApproved:false,selection:"earliest timely same-snapshot V3/V5 per offer threshold and event clock; rank absolute probability distance from 0.5 within Pacific game slate and exact revision/platform/sport/market; ceil quota, stable offer tie-break; outcomes never select rows",comparison:"all four directions on identical independently decided selections with verified available Standard sides and pregame historical baseline; missing grades/side evidence remain held; Wilson intervals descriptive, not slate-clustered qualification",groups:out};
}
module.exports={postseasonReport,evaluate,statedPayout,rollup,GATES,ece,clusteredDiff,gradeJoinKey,gradeIdentityReason,gradeOutcomeReason,baselineOf,indexGrades,conflictingGrades,terminal,pacificSlate,pairedStandardBands};


