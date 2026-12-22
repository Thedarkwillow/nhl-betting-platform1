"use strict";
// The initial per-date pass is unchanged. Continue unprobed keys within the same time budget,
// without repeating reads or treating a document cap as exhaustive discovery.
async function scanHistoricalIntraday({dates,keysForDate,read,retain,priority,perDate,additional,budgetMs,clock=Date.now}){
 const began=clock(),states=dates.map(([date,keys])=>({date,keys,paths:keysForDate(date),cursor:0}));
 const result={keysProbed:0,documents:0,bytesRead:0,fullyProbedDays:0,budgetLimited:false,
  additionalDocuments:0,maxAdditionalDocuments:additional,completeDiscovery:false};
 async function scan(s,limit,extra){
  let docs=0;
  while(s.cursor<s.paths.length&&docs<limit){
   if(clock()-began>=budgetMs){result.budgetLimited=true;return;}
   const got=await read(s.paths[s.cursor++]);result.keysProbed++;
   if(!got)continue;
   docs++;result.documents++;result.bytesRead+=got.bytes;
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
module.exports={scanHistoricalIntraday};
