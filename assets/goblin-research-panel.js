/* Goblin, Demon and Underdog alternate-line hit-probability research (frozen V1-V4 on identical offers). Research only. */
(function(root,factory){
 "use strict";
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else{root.GoblinResearchPanel=api;if(root.document)api.mount(root.document,root.fetch&&root.fetch.bind(root));}
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const pct=x=>typeof x==="number"&&x>=0&&x<=1?(100*x).toFixed(1)+"%":"—",f4=x=>typeof x==="number"&&Number.isFinite(x)?x.toFixed(4):"—",n=x=>Number.isInteger(x)?x.toLocaleString("en-US"):"—";
 const ci=c=>Array.isArray(c)?pct(c[0])+"–"+pct(c[1]):"—";
 const NAMES={goblin:"PrizePicks Goblins",demon:"PrizePicks Demons",underdogAlternate:"Underdog alternate lines"};
 function tier(k,t){
  if(!t||!t.rows)return '<section class="mrp-rev"><h3>'+esc(NAMES[k]??k)+'</h3><p class="mrp-empty">No graded offers yet.</p></section>';
  const d=t.development??{},m=d.models??{};
  const models=Object.entries(m).filter(([,v])=>v).map(([name,v])=>'<tr><th scope="row">'+esc(name)+'</th><td>'+n(v.n)+'</td><td>'+pct(v.hitRate)+'</td><td>'+f4(v.brier)+'</td><td>'+pct(v.higherRate)+' ('+ci(v.higherCi95)+')</td></tr>').join("");
  const sports=Object.entries(d.bySport??{}).map(([s,v])=>'<tr><th scope="row">'+esc(s)+'</th><td>'+n(v.rows)+'</td><td>'+pct(v.alwaysHigherRate)+'</td><td>'+ci(v.ci95)+'</td></tr>').join("");
  const prosp=Object.entries(t.prospective??{}).map(([name,p])=>'<tr><th scope="row">'+esc(name)+'</th><td>'+esc(p.opensFrom)+'</td><td>'+n(p.slates)+' / 10</td><td>'+n(p.rows)+' / 300</td><td>'+(p.metrics?pct(p.metrics.hitRate)+' · Brier '+f4(p.metrics.brier):"—")+'</td></tr>').join("");
  return '<section class="mrp-rev"><h3>'+esc(NAMES[k]??k)+'</h3><p class="mrp-meta">'+n(t.rows)+' graded offers over '+n(t.slates)+' slates · Higher hit '+pct(t.alwaysHigher?.rate)+' (95% interval '+ci(t.alwaysHigher?.ci95)+')</p>'+
   '<details open><summary>Prospective progress (each model on its own reserve slates)</summary><div class="mrp-scroll"><table class="mrp-table"><thead><tr><th scope="col">Model</th><th>Reserve opens</th><th>Slates</th><th>Rows</th><th>Result so far</th></tr></thead><tbody>'+prosp+'</tbody></table></div></details>'+
   '<details><summary>By sport (development, identical offers)</summary><div class="mrp-scroll"><table class="mrp-table"><thead><tr><th scope="col">Sport</th><th>Rows</th><th>Higher hit</th><th>95% interval</th></tr></thead><tbody>'+sports+'</tbody></table></div></details>'+
   '<details><summary>Models (development evidence, not a test)</summary><div class="mrp-scroll"><table class="mrp-table"><thead><tr><th scope="col">Model</th><th>Rows</th><th>Side hit</th><th>Brier</th><th>Higher hit (interval)</th></tr></thead><tbody>'+models+'</tbody></table></div></details></section>';
 }
 function html(d){
  if(!d||d.kind!=="public_tier_challenger_research_v1"||d.modelApproved!==false)return '<p class="mrp-empty">Goblin and alternate-line research is not available yet.</p>';
  return '<p class="mrp-note">Hit-probability research on identical offers. A model\'s estimated probability is not statistical confidence: the intervals, rows and slates show how certain each observed rate is. <strong>Research only — no tier or model is qualified; nothing here is a recommendation.</strong> Payouts are collected but not yet optimised.</p>'+
   Object.keys(NAMES).map(k=>tier(k,d.tiers?.[k])).join("");
 }
 function mount(document,fetcher){const el=document.getElementById("goblinResearch");if(!el||!fetcher)return;
  fetcher("./data/tier-challenger-research.json",{cache:"no-cache"}).then(r=>r.ok?r.json():null).catch(()=>null).then(d=>{el.innerHTML=html(d);});}
 return {html,mount};
});
