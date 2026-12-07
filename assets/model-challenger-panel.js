/* Public chronological challenger evaluation: models against coin flip and simple baselines. Research only; nothing here is a qualified prediction. */
(function(root,factory){
 "use strict";
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else{root.ModelChallengerPanel=api;if(root.document)api.mount(root.document,root.fetch&&root.fetch.bind(root));}
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const KIND="public_model_challenger_evaluation_v1",GATE_SLATES=10;
 const SHOW=[["champion","Current model"],["coinFlip","Coin flip (50%)"],["historicalFrequency","Historical frequency"],["alwaysHigher","Always Higher"],["alwaysLower","Always Lower"],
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
   ablation:Object.entries(d.ablation??{}).flatMap(([s,v])=>Object.entries(v).filter(([,x])=>x&&Number.isInteger(x.n)).map(([m,x])=>({sport:s,feature:m.replace(/Shrunk$/,""),n:x.n,delta:x.delta})))};
 }
 function table(rs){
  return '<div class="table-wrap"><table><thead><tr><th>Model</th><th>Rows</th><th>Hit rate (95% CI)</th><th>Brier</th><th>Log loss</th><th>Brier vs coin flip</th></tr></thead><tbody>'+
   rs.map(r=>'<tr><td>'+esc(r.label)+'</td><td>'+r.n+'</td><td>'+pct(r.hit)+(r.ci?' ('+pct(r.ci[0])+'–'+pct(r.ci[1])+')':'')+'</td><td>'+num(r.brier)+'</td><td>'+num(r.logLoss)+'</td><td>'+(r.vsCoin===null?'n/a':(r.vsCoin<=0?'':'+')+r.vsCoin.toFixed(4))+'</td></tr>').join("")+'</tbody></table></div>';
 }
 function html(m){
  return '<div class="section-head"><div><div class="section-kicker">MODELS / VALIDATION</div><h2>Model challengers against baselines</h2>'+
   '<p class="section-sub">Every decided forecast is rescored using only results available before it was frozen. Earlier days fit adjustments; later days are an untouched holdout. Lower Brier is better; a coin flip scores 0.2500. Research only: no model here is qualified.</p></div></div>'+
   '<p class="minor" role="status"><strong>Not qualified.</strong> '+esc(m.gate)+' Holdout '+m.rows.holdout+' of '+m.rows.decided+' decided forecasts. Updated '+esc(m.generatedAt)+'.</p>'+
   '<details open><summary>All sports, holdout</summary>'+table(m.overall)+'</details>'+
   m.bySport.map(s=>'<details><summary>'+esc(s.sport)+' holdout · '+s.n+' rows</summary>'+table(s.rows)+'</details>').join("")+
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
