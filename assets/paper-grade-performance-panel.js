/* Public counts-only daily graded forecast performance. Research diagnostics, not a recommendation or a platform settlement. */
(function(root,factory){
 "use strict";
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else{root.PaperGradePerformancePanel=api;if(root.document)api.mount(root.document,root.fetch&&root.fetch.bind(root));}
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const KIND="public_paper_grade_performance_v1",SECONDARY="public_nba_secondary_threshold_performance_v1";
 const n=x=>Number.isInteger(x)&&x>=0?x.toLocaleString("en-US"):"—";
 const pct=x=>typeof x==="number"&&x>=0&&x<=1?(100*x).toFixed(1)+"%":"n/a";
 const num=x=>typeof x==="number"&&Number.isFinite(x)?x.toFixed(3):"n/a";
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function cell(c){
  if(!c||![c.rows,c.correct,c.incorrect,c.push,c.void,c.pending].every(Number.isInteger))return null;
  const pb=c.pairedBaseline;
  return {rows:c.rows,correct:c.correct,incorrect:c.incorrect,push:c.push,void:c.void,pending:c.pending,noDirection:c.noDirection??0,reasons:c.noDirectionReasons??null,avoided:c.offeredSideWhenAvoided??null,decided:c.decided,
   hitRate:c.hitRate,brier:c.brier,logLoss:c.logLoss,
   baseline:pb?{rows:pb.rows,historicalBrier:pb.historicalBrier,alwaysHigher:pb.alwaysHigherHitRate,alwaysLower:pb.alwaysLowerHitRate,historical:pb.historicalFrequencyHitRate}:null};
 }
 function group(obj){return Object.entries(obj??{}).map(([k,v])=>({label:k.replaceAll("|"," · "),...cell(v)})).filter(r=>r.rows!==undefined);}
 // Each exact frozen cohort (Pacific freeze date and hour) on its own rows: all tiers, Standard only, Demons excluded.
 function cohorts(obj){
  const out=[];
  for(const [k,c] of Object.entries(obj??{}).sort(([a],[b])=>a<b?1:-1)){
   const label=k.replace("T"," ")+":00 PT";
   for(const [suffix,v] of [["",c?.overall],[" · Standard only",c?.standardOnly],[" · excluding Demons",c?.overallExcludingDemons]]){const x=cell(v);if(x)out.push({label:label+suffix,...x});}
  }
  return out;
 }
 function viewModel(d){
  if(!d||(d.kind!==KIND&&d.kind!==SECONDARY)||(d.kind===SECONDARY&&(d.secondarySource!==true||d.nativeOffersVerified!==false||d.platformSettlementVerified!==false))||d.modelApproved!==false||d.originalPlatformVerified!==false||d.calibrated!==false||!d.overall||!d.deduplication)
   return {available:false,message:"Verified graded performance is not available."};
  return {available:true,secondary:d.kind===SECONDARY,generatedAt:d.generatedAt,overall:cell(d.overall),noDemons:d.overallExcludingDemons?cell(d.overallExcludingDemons):null,dedup:d.deduplication,
   sections:[["Frozen cohort",cohorts(d.byCohort)],["Sport",group(d.bySport)],["Platform",group(d.byPlatform)],["Tier",group(d.byTier)],["Market",group(d.byMarket)],["Direction",group(d.byDirection)],["Confidence",group(d.byConfidence)],["Model",group(d.byModel)]]
    .filter(([,rows])=>rows.length),
   note:"Direction is the larger frozen Higher/Lower probability when that side is offered. These are research diagnostics from immutable pregame forecasts, deduplicated across capture slots; they are not platform settlements, not calibrated probabilities, and not recommendations."};
 }
 function rowHtml(r){
  const b=r.baseline?'<span class="pgp-b">Always Higher '+pct(r.baseline.alwaysHigher)+' · Always Lower '+pct(r.baseline.alwaysLower)+' · History '+pct(r.baseline.historical)+' · History Brier '+num(r.baseline.historicalBrier)+'</span>':"";
  return '<tr><th scope="row">'+esc(r.label)+'</th><td data-l="Correct">'+n(r.correct)+'</td><td data-l="Incorrect">'+n(r.incorrect)+'</td><td data-l="Push">'+n(r.push)+
   '</td><td data-l="Void">'+n(r.void)+'</td><td data-l="Pending">'+n(r.pending)+'</td><td data-l="Hit rate">'+pct(r.hitRate)+'</td><td data-l="Brier">'+num(r.brier)+'</td><td class="pgp-bl">'+b+'</td></tr>';
 }
 function html(m){
  if(!m.available)return '<p class="minor">'+esc(m.message)+'</p>';
  const o=m.overall;
  let out='<p class="pgp-head"><strong>'+n(m.dedup.uniqueForecasts)+'</strong> unique forecasts · '+n(o.correct)+' correct · '+n(o.incorrect)+' incorrect · '+n(o.push)+' push · '+n(o.void)+' void · '+n(o.pending)+' pending · hit rate '+pct(o.hitRate)+' (Brier '+num(o.brier)+')</p>';
  if(o.noDirection>0){const R={preferred_side_not_offered:"the model favoured a side the platform does not offer (Goblins and Demons offer only Higher)",tied_probability:"tied probabilities",no_probability:"no frozen probability",offered_sides_unknown:"offered sides not recorded"};
   const parts=Object.entries(o.reasons??{}).map(([k,v])=>n(v)+' '+(R[k]??k.replaceAll("_"," ")));
   const av=o.avoided&&(o.avoided.won+o.avoided.lost)>0?' When the model avoided the only offered side, that side won '+n(o.avoided.won)+' and lost '+n(o.avoided.lost)+'.':'';
   out+='<p class="pgp-head">'+n(o.noDirection)+' graded forecasts have no scored direction'+(parts.length?': '+esc(parts.join("; ")):'')+'. Their probabilities are still scored in Brier; they are not voids.'+esc(av)+'</p>';}
  if(m.noDemons)out+='<p class="pgp-head">Excluding Demons: '+n(m.noDemons.correct)+' correct · '+n(m.noDemons.incorrect)+' incorrect · hit rate '+pct(m.noDemons.hitRate)+'</p>';
  if(m.secondary)out='<p class="pgp-head"><strong>Secondary-source NBA thresholds (The Odds API)</strong> — labelled by book; not native PrizePicks or Underdog offers, tiers or settlements.</p>'+out;
  out+='<p class="minor">Updated '+esc(m.generatedAt)+'. '+esc(m.note)+'</p>';
  for(const [title,rows] of m.sections)
   out+='<details class="pgp-sec"'+(title==="Frozen cohort"||title==="Sport"||title==="Tier"?' open':'')+'><summary>By '+esc(title)+'</summary><div class="pgp-scroll"><table class="pgp-table"><thead><tr><th scope="col">'+esc(title)+'</th><th>Correct</th><th>Incorrect</th><th>Push</th><th>Void</th><th>Pending</th><th>Hit rate</th><th>Brier</th><th>Baselines</th></tr></thead><tbody>'+rows.map(rowHtml).join("")+'</tbody></table></div></details>';
  return out;
 }
 function mount(document,fetcher){
  if(!fetcher)return;
  for(const [id,file] of [["paperGradePerformance","paper-grade-performance"],["nbaSecondaryPerformance","nba-secondary-threshold-performance"]]){
   const el=document.getElementById(id);
   if(!el)continue;
   fetcher("./data/"+file+".json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json();})
    .then(d=>{el.innerHTML=html(viewModel(d));}).catch(()=>{el.innerHTML=html(viewModel(null));});
  }
 }
 return {viewModel,html,mount};
});
