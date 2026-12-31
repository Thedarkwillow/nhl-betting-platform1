"use strict";
// The initial per-date pass is unchanged. Continue unprobed keys within the same time budget,
// without repeating reads or treating a document cap as exhaustive discovery.
async function scanHistoricalIntraday({dates,keysForDate,read,retain,priority,perDate,additional,budgetMs,clock=Date.now,futureOnlyDates=new Set()}){
 const began=clock(),states=dates.map(([date,keys])=>({date,keys,paths:keysForDate(date),cursor:0}));
 const result={keysProbed:0,documents:0,bytesRead:0,fullyProbedDays:0,budgetLimited:false,
  additionalDocuments:0,maxAdditionalDocuments:additional,completeDiscovery:false,
  futureOnlyKeysProbed:0,futureOnlyDocuments:0,futureOnlyBytesRead:0};
 async function scan(s,limit,extra){
  let docs=0;
  while(s.cursor<s.paths.length&&docs<limit){
   if(clock()-began>=budgetMs){result.budgetLimited=true;return;}
   const got=await read(s.paths[s.cursor++]);result.keysProbed++;
   const futureOnly=futureOnlyDates.has(s.date);if(futureOnly)result.futureOnlyKeysProbed++;
   if(!got)continue;
   docs++;result.documents++;result.bytesRead+=got.bytes;
   if(futureOnly){result.futureOnlyDocuments++;result.futureOnlyBytesRead+=got.bytes;}
   if(extra)result.additionalDocuments++;
   retain(got,s.keys);
  }
 }
 for(const s of states){
  await scan(s,perDate,false);
  if(result.budgetLimited)break;
 }
 if(!result.budgetLimited&&additional>0){
  const rank=priority();
  const remaining=states.filter(s=>s.cursor<s.paths.length).map(s=>({s,unresolved:rank(s.keys)}))
   .sort((a,b)=>b.unresolved-a.unresolved||a.s.date.localeCompare(b.s.date));
  for(const {s} of remaining){
   const left=additional-result.additionalDocuments;if(left<=0)break;
   await scan(s,left,true);
   if(result.budgetLimited)break;
  }
 }
 result.fullyProbedDays=states.filter(s=>s.cursor===s.paths.length).length;
 result.completeDiscovery=result.fullyProbedDays===states.length&&!result.budgetLimited;
 return result;
}
// Projection on the exact join keys the historical discovery loop can consult.
// Preserve the original saved-then-conflict iteration order and every colliding
// appearance (including a different slot, identity or terminal disposition).
// The common grader still builds its ordinary complete index after load().
function targetGradeIndex(saved,conflicts,targets){
 const Q=require("./model-qualification.cjs");
 function* selected(){
  for(const rows of [saved,conflicts])for(const row of rows.values())if(targets.has(Q.gradeJoinKey(row)))yield row;
 }
 return Q.indexGrades(selected());
}
// Future games are not ordinary terminal results, but an older archive can
// contain a pending appearance, a pregame void or a conflict. Measure the
// potential avoided reads without excluding any date, row, or grade.
function historicalScope(needs,byDate,t){
 const counts={startedTargets:0,futureTargets:0,unknownStartTargets:0,futureOnlyTargetedDays:0},futureKeys=new Set(),futureOnlyDates=new Set();
 for(const [k,x] of needs){
  const start=typeof x.startAt==="string"?Date.parse(x.startAt):NaN;
  if(!Number.isFinite(start))counts.unknownStartTargets++;
  else if(start>t){futureKeys.add(k);counts.futureTargets++;}
  else counts.startedTargets++;
 }
 for(const [date,keys] of byDate)if(keys.size&&[...keys].every(k=>futureKeys.has(k)))futureOnlyDates.add(date);
 counts.futureOnlyTargetedDays=futureOnlyDates.size;
 return {counts,futureKeys,futureOnlyDates};
}
function futureJoinChanges(futureKeys,before,after){
 const Q=require("./model-qualification.cjs"),r={futureEvidenceChanged:0,futureNewMissingToPresent:0,futureNewConflict:0,futureNewTerminal:0};
 for(const k of futureKeys){
  const a=before.get(k),b=after.get(k);
  if(a?.conflict===b?.conflict&&a?.row===b?.row)continue;
  r.futureEvidenceChanged++;
  if(!a&&b)r.futureNewMissingToPresent++;
  if(b?.conflict&&!a?.conflict)r.futureNewConflict++;
  if(b?.row&&Q.terminal(b.row)&&(!a?.row||!Q.terminal(a.row)))r.futureNewTerminal++;
 }
 return r;
}
module.exports={scanHistoricalIntraday,targetGradeIndex,historicalScope,futureJoinChanges};
