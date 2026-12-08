/* Public chronological challenger evaluation: models against coin flip and simple baselines. Research only; nothing here is a qualified prediction. */
(function(root,factory){
 "use strict";
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else{root.ModelChallengerPanel=api;if(root.document)api.mount(root.document,root.fetch&&root.fetch.bind(root));}
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const KIND="public_model_challenger_evaluation_v1",GATE_SLATES=10;
 const SHOW=[["champion","Current model"],["fullContext","Full-context model (all features combined)"],["fullContextDistribution","Full-context distribution (learned from history)"],["fullContextAnchored","Full-context distribution anchored to the line"],["coinFlip","Coin flip (50%)"],["historicalFrequency","Historical frequency"],["alwaysHigher","Always Higher"],["alwaysLower","Always Lower"],
  ["championShrunk","Current model, pulled toward 50%"],["distributionShrunk","Distribution, pulled toward 50%"],["championDirectional","Separate Higher/Lower calibration"],
  ["selectedPerMarket","Per-market selection (chosen on training days)"],["weatherShadow","Frozen NFL weather adjustment"],["positionShadow","Frozen defense vs position"],
  ["teamMatchupShadow","Frozen team matchup"],["specialTeamsExposure","NHL strength exposure"],["workloadShare","NFL workload share"]];
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const pct=x=>typeof x==="number"&&x>=0&&x<=1?(100*x).toFixed(1)+"%":"n/a";
 const num=x=>typeof x==="number"&&Number.isFinite(x)?x.toFixed(4):"n/a";
 function rows(models){
  const out=[];
  for(const [k,label] of SHOW){const m=models?.[k];if(!m||!Number.isInteger(m.n)||m.n<1)continue;
   out.push({label,n:m.n,hit:m.hitRate,ci:Array.isArray(m.hitRate95)?m.hitRate95:null,brier:typeof m.brier==="number"?m.brier:null,logLoss:typeof m.logLoss==="number"?m.logLoss:null,
    vsCoin:typeof m.brier==="number"?m.brier-0.25:null});}
  return out;
 }
 function viewModel(d){
  if(d?.kind!==KIND||d.promotionEligible!==false||d.modelApproved!==false)throw Error("invalid challenger evaluation");
  const slates=Number.isInteger(d.holdoutSlates)?d.holdoutSlates:0;
  return {generatedAt:d.generatedAt,rows:d.rows,slates,qualified:false,
   gate:"Qualification needs at least "+GATE_SLATES+" holdout days and a confidence interval entirely better than the current model; "+slates+" of "+GATE_SLATES+" days so far.",
   overall:rows(d.holdout),bySport:Object.entries(d.holdoutBySport??{}).map(([s,v])=>({sport:s,n:v.rows,rows:rows(v.models)})),
   selection:Object.entries(d.selection??{}).map(([s,v])=>({sport:s,model:v.sport?.model??"n/a",markets:Object.entries(v.markets??{}).map(([m,x])=>m.replaceAll("_"," ")+": "+x.model)})),
   reserve:d.prospectiveReserve&&d.prospectiveReserve.status!=="not_configured"?{opensFrom:d.prospectiveReserve.opensFrom,untouched:d.prospectiveReserve.untouched===true,status:String(d.prospectiveReserve.status??""),holdout:d.prospectiveReserve.rows?.holdout??0,slates:d.prospectiveReserve.holdoutSlates??0,rows:rows(d.prospectiveReserve.holdout??{})}:null,
   revision:d.modelRevision?.sha256??null,diagnostics:d.fullContextDistribution?.diagnostics??null,anchoring:d.fullContextDistribution?.anchoring??null,calibration:d.fullContextDistribution?.calibration??null,
   fullContext:Object.entries(d.fullContext?.bySport??{}).map(([s,v])=>({sport:s,status:v.status,train:v.trainRows,holdout:v.holdoutRows,brier:v.holdoutBrier,lambda:v.lambda,
    weights:Object.entries(v.coefficients??{}).filter(([k])=>k!=="intercept").map(([k,x])=>k+" "+(x>=0?"+":"")+Number(x).toFixed(2)),
    ablation:Object.entries(v.ablation??{}).sort((a,b)=>b[1].helpsBy-a[1].helpsBy).map(([g,x])=>g+" "+(x.helpsBy>=0?"+":"")+Number(x.helpsBy).toFixed(4)),
    sd:v.uncertainty?.medianSd??null})),
   ablation:Object.entries(d.ablation??{}).flatMap(([s,v])=>Object.entries(v).filter(([,x])=>x&&Number.isInteger(x.n)).map(([m,x])=>({sport:s,feature:m.replace(/Shrunk$/,""),n:x.n,delta:x.delta})))};
 }
 function table(rs){
  return '<div class="table-wrap"><table><thead><tr><th>Model</th><th>Rows</th><th>Hit rate (95% CI)</th><th>Brier</th><th>Log loss</th><th>Brier vs coin flip</th></tr></thead><tbody>'+
   rs.map(r=>'<tr><td>'+esc(r.label)+'</td><td>'+r.n+'</td><td>'+pct(r.hit)+(r.ci?' ('+pct(r.ci[0])+'–'+pct(r.ci[1])+')':'')+'</td><td>'+num(r.brier)+'</td><td>'+num(r.logLoss)+'</td><td>'+(r.vsCoin===null?'n/a':(r.vsCoin<=0?'':'+')+r.vsCoin.toFixed(4))+'</td></tr>').join("")+'</tbody></table></div>';
 }
 function html(m){
  return '<div class="section-head"><div><div class="section-kicker">MODELS / VALIDATION</div><h2>Model challengers against baselines</h2>'+
   '<p class="section-sub">Every decided forecast is rescored using only results available before it was frozen. Earlier days fit adjustments; the rolling holdout has been looked at during development, so the untouched test is the prospective reserve. Lower Brier is better; a coin flip scores 0.2500. Research only: no model here is qualified.</p></div></div>'+
   '<p class="minor" role="status"><strong>Not qualified.</strong> '+esc(m.gate)+' Holdout '+m.rows.holdout+' of '+m.rows.decided+' decided forecasts. Updated '+esc(m.generatedAt)+'.</p>'+
   (m.reserve?'<details open><summary>Untouched prospective reserve (from '+esc(m.reserve.opensFrom)+')</summary><p class="minor">'+(m.reserve.untouched?'Scored only by the model revision frozen before these days were played; nothing is tuned on them. ':'The model changed after this reserve opened, so these days now count as development evidence only. ')+m.reserve.holdout+' graded rows over '+m.reserve.slates+' days so far; the qualification gate still needs '+GATE_SLATES+' days and 300 rows.</p>'+(m.reserve.holdout?table(m.reserve.rows):'')+'</details>':'')+
   '<details open><summary>All sports, rolling holdout (already inspected: development evidence)</summary>'+table(m.overall)+'</details>'+
   m.bySport.map(s=>'<details><summary>'+esc(s.sport)+' holdout · '+s.n+' rows</summary>'+table(s.rows)+'</details>').join("")+
   '<details open><summary>Why the full-context distribution is overconfident</summary><p class="minor">'+(m.diagnostics?'Outcomes vary '+Number(m.diagnostics.varianceRatio).toFixed(2)+'× more than the model expects; the offered line is closer to the result than the model in '+pct(m.diagnostics.lineCloserToActualShare)+' of '+m.diagnostics.rows+' holdout props. ':'No diagnostics yet. ')+(m.anchoring?.status==="fitted"?'Line anchoring fitted on '+m.anchoring.rows+' earlier forecasts: mean moved '+pct(1-m.anchoring.k)+' toward the line, variance ×'+Number(m.anchoring.varianceInflation).toFixed(2)+'. ':'')+'Probability calibration: '+esc(String(m.calibration?.status??"not available").replaceAll("_"," "))+(m.calibration?.needs?' (needs '+esc(m.calibration.needs)+')':'')+'.'+(m.revision?' Model revision '+esc(m.revision)+'.':'')+'</p></details>'+
   '<details open><summary>Full-context model: how each feature is weighted</summary><p class="minor">One model per sport combines every available feature with weights learned only from earlier days. Ablation shows how much worse the holdout gets when a feature is removed (positive means the feature helps). Research only.</p><ul>'+m.fullContext.map(f=>'<li><strong>'+esc(f.sport)+'</strong>: '+(f.status!=="fitted"?esc(String(f.status).replaceAll("_"," "))+' ('+f.train+' training rows)':'holdout Brier '+num(f.brier)+' on '+f.holdout+' rows · typical uncertainty ±'+pct(f.sd)+'<br><span class="minor">Weights: '+esc(f.weights.join(", "))+'</span><br><span class="minor">Removing each feature: '+esc(f.ablation.join(", "))+'</span>')+'</li>').join("")+'</ul></details>'+
   '<details><summary>Feature selection (chosen on training days only)</summary><ul>'+m.selection.map(s=>'<li>'+esc(s.sport)+': '+esc(s.model)+(s.markets.length?' · '+esc(s.markets.join("; ")):'')+'</li>').join("")+'</ul></details>'+
   '<details><summary>Feature ablation (holdout Brier change when a feature is added; negative helps)</summary><ul>'+m.ablation.map(a=>'<li>'+esc(a.sport)+' · '+esc(a.feature)+': '+(a.delta<=0?'':'+')+a.delta.toFixed(4)+' over '+a.n+' rows</li>').join("")+'</ul></details>';
 }
 async function mount(doc,fetcher){
  const el=doc.getElementById("modelChallengers");if(!el||!fetcher)return;
  try{const r=await fetcher("./data/model-challenger-evaluation.json",{cache:"no-cache"});if(!r.ok)throw Error("unavailable");el.innerHTML=html(viewModel(await r.json()));}
  catch{el.innerHTML='<p class="minor">Model challenger evaluation is not available right now.</p>';}
 }
 return {viewModel,html,mount};
});
