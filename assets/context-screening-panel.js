/* Public context completeness of open frozen Standard forecasts, by sport and market. Research screening only. */
(function(root,factory){
 "use strict";
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else{root.ContextScreeningPanel=api;if(root.document)api.mount(root.document,root.fetch&&root.fetch.bind(root));}
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const KIND="public_context_screening_v1";
 const n=x=>Number.isInteger(x)&&x>=0?x.toLocaleString("en-US"):"—";
 const pct=x=>typeof x==="number"&&x>=0&&x<=1?(100*x).toFixed(1)+"%":"n/a";
 const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const R={availability_risk:"availability risk",availability_unknown:"availability unknown",thin_history:"thin history",weak_market:"weak market",goalie_start_unlikely_or_uncertain:"goalie start unlikely or uncertain",goalie_unconfirmed:"goalie unconfirmed"};
 function row(label,c){
  const why=Object.entries(c.reasons??{}).sort((a,b)=>b[1]-a[1]).map(([k,v])=>n(v)+" "+(R[k]??k.replaceAll("_"," "))).join(" · ");
  return '<tr><th scope="row">'+esc(label)+'</th><td data-l="Forecasts">'+n(c.forecasts)+'</td><td data-l="Completeness">'+pct(c.meanCompleteness)+'</td><td data-l="Held">'+n(c.held)+' ('+pct(c.heldShare)+')</td><td data-l="Fresh context">'+pct(c.freshContextShare)+'</td><td class="pgp-bl"><span class="pgp-b">'+esc(why)+'</span></td></tr>';
 }
 function table(title,obj,open){
  const rows=Object.entries(obj??{}).sort((a,b)=>b[1].forecasts-a[1].forecasts).map(([k,v])=>row(k.replaceAll("|"," · "),v)).join("");
  return rows?'<details class="pgp-sec"'+(open?' open':'')+'><summary>By '+esc(title)+'</summary><div class="pgp-scroll"><table class="pgp-table"><thead><tr><th scope="col">'+esc(title)+'</th><th>Forecasts</th><th>Completeness</th><th>Held</th><th>Fresh context</th><th>Hold reasons</th></tr></thead><tbody>'+rows+'</tbody></table></div></details>':"";
 }
 function html(d){
  if(!d||d.kind!==KIND||d.modelApproved!==false||!d.overall)return '<p class="minor">Context screening is not available yet.</p>';
  const o=d.overall;
  return '<p class="pgp-head"><strong>'+n(o.forecasts)+'</strong> open frozen Standard forecasts screened · mean completeness '+pct(o.meanCompleteness)+' · '+n(o.held)+' held ('+pct(o.heldShare)+') · fresh context '+pct(o.freshContextShare)+'</p>'+
   '<p class="minor">Decided '+esc(d.decidedAt)+'. Checks: '+esc(d.completenessChecks)+'. '+esc(d.caution)+'</p>'+table("Sport",d.bySport,true)+table("Market",d.byMarket,false);
 }
 function mount(document,fetcher){
  const el=document.getElementById("contextScreening");if(!el||!fetcher)return;
  fetcher("./data/context-screening.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json();}).then(d=>{el.innerHTML=html(d);}).catch(()=>{el.innerHTML=html(null);});
 }
 return {html,mount};
});
