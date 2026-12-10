/* Model revisions and prospective evaluation progress, from published aggregate reports only. Research diagnostics. */
(function(root,factory){
 "use strict";
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else{root.ModelRevisionsPanel=api;if(root.document)api.mount(root.document,root.fetch&&root.fetch.bind(root));}
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const f3=x=>typeof x==="number"&&Number.isFinite(x)?x.toFixed(3):"—",f4=x=>typeof x==="number"&&Number.isFinite(x)?x.toFixed(4):"—";
 const pct=x=>typeof x==="number"&&x>=0&&x<=1?(100*x).toFixed(1)+"%":"—",int=x=>Number.isInteger(x)?x.toLocaleString("en-US"):"—";
 const GATE={slates:10,rows:300};
 // One row per model in a split: n, hit rate, Brier, log loss, calibration error.
 function metricRows(models,labels){return Object.entries(labels).map(([k,label])=>{const m=models?.[k];return m&&Number.isInteger(m.n)&&m.n>0?{label,n:m.n,hit:m.hitRate,brier:m.brier,logLoss:m.logLoss,ece:m.ece}:null;}).filter(Boolean);}
 function revision(d,{name,frozen,labels,modelsKey}){
  if(!d||d.modelApproved!==false||d.promotionEligible!==false)return null;
  const r=d.reserve,dev=d.development;
  const paired=r?.rows?.pairedScored??r?.rows?.tripleScored??0;
  return {name,frozen,revision:r?.frozenRevision??null,opensFrom:r?.opensFrom??null,status:r?.status??"no_reserve",untouched:r?.untouched===true,
   progress:{slates:r?.holdoutSlates??0,rows:paired,gate:GATE},reserve:metricRows(r?.[modelsKey],labels),development:metricRows(dev?.[modelsKey],labels),generatedAt:d.generatedAt};
 }
 function viewModel(v2,v3,esports){
  const out=[];
  const a=revision(v2,{name:"Full-context v1 and challenger v2",frozen:["bfc753a139e7ba6e (v1, reserve from 2026-12-08)","137b7706d58d6b6d (v2, reserve from 2026-12-09)"],
   labels:{frozen:"v1 frozen (calibrated)",v2:"v2 (calibrated)",v2Anchored:"v2 line-anchored"},modelsKey:"paired"});if(a)out.push(a);
  const b=revision(v3,{name:"Challenger v3 (workload × conversion, per-market distributions)",frozen:[v3?.reserve?.frozenRevision?v3.reserve.frozenRevision+" (v3)":"not frozen yet (development)"],
   labels:{frozen:"v1 frozen",v2:"v2",v3:"v3 (calibrated when fitted)",v3Raw:"v3 raw",v3Anchored:"v3 line-anchored",historicalFrequency:"historical frequency"},modelsKey:"models"});if(b)out.push(b);
  const c=revision(arguments[3],{name:"Challenger v4 (v3 plus NBA shot zones, usage, starters, pace; NHL goaltending and power play; NFL snap share)",frozen:[arguments[3]?.reserve?.frozenRevision?arguments[3].reserve.frozenRevision+" (v4)":"not frozen yet (development)"],
   labels:{frozen:"v1 frozen",v2:"v2",v3frozen:"v3 frozen",v3:"v4 (line-anchored)",v3Raw:"v4 raw",historicalFrequency:"historical frequency"},modelsKey:"models"});if(c)out.push(c);
  const v5d=arguments[4];
  if(v5d&&v5d.modelApproved===false)out.push({name:"Challenger v5 (frozen v4 plus market, injury, workload and opponent layers)",frozen:[v5d.reserve?.frozenRevision?v5d.reserve.frozenRevision+" (v5)":"not frozen yet (development; no reserve)"],
   revision:v5d.reserve?.frozenRevision??null,opensFrom:v5d.reserve?.opensFrom??null,status:v5d.reserve?.status??"not_open_in_development",untouched:false,
   progress:{slates:0,rows:0,gate:GATE},reserve:[],development:metricRows(v5d.development?.models,{v4:"v4 frozen",v5:"v5",underdog:"Underdog implied (priced rows)"}),generatedAt:v5d.generatedAt});
  const es=[];if(esports&&esports.modelApproved===false)for(const [s,v] of Object.entries(esports.results??{})){const m=v.models?.model,r=v.models?.recentAverage,l=v.models?.leagueAverage;
   if(m&&m.n>0)es.push({sport:s,n:m.n,mae:m.mae,recent:r?.mae,league:l?.mae});}
  return {available:out.length>0||es.length>0,revisions:out,esports:es,esportsNote:"Esports results are rolling-origin backtests on historical maps with proxy thresholds, not offered-line forecast performance."};
 }
 function table(rows){
  if(!rows.length)return '<p class="mrp-empty">No scored rows yet.</p>';
  return '<div class="mrp-scroll"><table class="mrp-table"><thead><tr><th scope="col">Model</th><th>Rows</th><th>Hit</th><th>Brier</th><th>Log loss</th><th>Calib. error</th></tr></thead><tbody>'+
   rows.map(r=>'<tr><th scope="row">'+esc(r.label)+'</th><td>'+int(r.n)+'</td><td>'+pct(r.hit)+'</td><td>'+f4(r.brier)+'</td><td>'+f3(r.logLoss)+'</td><td>'+pct(r.ece)+'</td></tr>').join("")+'</tbody></table></div>';
 }
 function html(m){
  if(!m.available)return '<p class="mrp-empty">Model revision reports are not available.</p>';
  let out='<p class="mrp-note">Frozen revisions are never changed after their reserve opens. Development results come from slates already inspected and are not a test; only untouched reserve slates can support a claim, after '+GATE.slates+' slates and '+GATE.rows+' rows. Nothing here is a recommendation.</p>';
  for(const r of m.revisions){const p=r.progress,sw=Math.min(100,100*p.slates/p.gate.slates),rw=Math.min(100,100*p.rows/p.gate.rows);
   out+='<section class="mrp-rev"><h3>'+esc(r.name)+'</h3><p class="mrp-meta">'+r.frozen.map(esc).join(" · ")+(r.opensFrom?' · reserve opens '+esc(r.opensFrom):'')+' · status: '+esc(String(r.status).replaceAll("_"," "))+'</p>'+
    '<div class="mrp-gate"><span>Untouched slates '+int(p.slates)+' / '+p.gate.slates+'</span><span class="mrp-bar"><i style="width:'+sw.toFixed(0)+'%"></i></span>'+
    '<span>Scored rows '+int(p.rows)+' / '+p.gate.rows+'</span><span class="mrp-bar"><i style="width:'+rw.toFixed(0)+'%"></i></span></div>'+
    '<details open><summary>Prospective reserve</summary>'+table(r.reserve)+'</details><details><summary>Development evidence (inspected)</summary>'+table(r.development)+'</details></section>';}
  if(m.esports.length)out+='<section class="mrp-rev"><h3>Esports kill models (historical backtests)</h3><p class="mrp-meta">'+esc(m.esportsNote)+'</p><div class="mrp-scroll"><table class="mrp-table"><thead><tr><th scope="col">Title</th><th>Predictions</th><th>Model MAE</th><th>Recent avg MAE</th><th>League avg MAE</th></tr></thead><tbody>'+
   m.esports.map(e=>'<tr><th scope="row">'+esc(e.sport)+'</th><td>'+int(e.n)+'</td><td>'+f3(e.mae)+'</td><td>'+f3(e.recent)+'</td><td>'+f3(e.league)+'</td></tr>').join("")+'</tbody></table></div></section>';
  return out;
 }
 function mount(document,fetcher){
  const el=document.getElementById("modelRevisions");if(!el||!fetcher)return;
  const get=f=>fetcher("./data/"+f+".json",{cache:"no-cache"}).then(r=>r.ok?r.json():null).catch(()=>null);
  Promise.all([get("challenger-v2-evaluation"),get("challenger-v3-evaluation"),get("esports-kill-model-evaluation"),get("challenger-v4-evaluation"),get("challenger-v5-evaluation")]).then(([a,b,c,d,e])=>{el.innerHTML=html(viewModel(a,b,c,d,e));});
 }
 return {viewModel,html,mount};
});
