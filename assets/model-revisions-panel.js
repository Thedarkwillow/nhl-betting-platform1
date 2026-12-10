/* Frozen model revisions side by side: reserve status and gate progress. Research diagnostics; no model is qualified. */
(function(root,factory){
 "use strict";
 const api=factory();
 if(typeof module==="object"&&module.exports)module.exports=api;
 else{root.ModelRevisionsPanel=api;if(root.document)api.mount(root.document,root.fetch&&root.fetch.bind(root));}
})(typeof globalThis!=="undefined"?globalThis:this,function(){
 "use strict";
 const FILES=[["V1","model-challenger-evaluation"],["V2","challenger-v2-evaluation"],["V3","challenger-v3-evaluation"],["V4","challenger-v4-evaluation"],["V5","challenger-v5-evaluation"]];
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const n=x=>Number.isInteger(x)&&x>=0?x.toLocaleString("en-US"):"—";
 const S={collecting_untouched_slates:"collecting untouched slates",awaiting_first_graded_reserve_slate:"awaiting first graded slate",not_open_in_development:"in development (no reserve)",
  challenger_changed_after_reserve_opened_development_evidence_only:"changed after opening — development evidence only"};
 function row(label,d){
  if(!d||d.modelApproved!==false)return {label,status:"report unavailable"};
  const r=d.reserve??d.prospectiveReserve,rev=typeof d.challenger?.revision==="string"?d.challenger.revision:d.modelRevision?.sha256??d.revision?.sha256??null;
  const rows=r?.rows?.tripleScored??r?.rows?.pairedScored??r?.rows?.holdout??null;
  return {label,revision:rev,opensFrom:r?.opensFrom??null,status:r?S[r.status]??String(r.status??"not configured").replaceAll("_"," "):(label==="V5"?S.not_open_in_development:"no reserve"),
   untouched:r?.untouched===true,slates:Number.isInteger(r?.holdoutSlates)?r.holdoutSlates:0,rows:Number.isInteger(rows)?rows:0,generatedAt:d.generatedAt};
 }
 function html(rows){
  const body=rows.map(x=>'<tr><th scope="row">'+esc(x.label)+'</th><td data-l="Revision"><code>'+esc(x.revision??"—")+'</code></td><td data-l="Reserve opens">'+esc(x.opensFrom??"—")+
   '</td><td data-l="Status">'+esc(x.status)+(x.opensFrom?(x.untouched?" · untouched":" · not untouched"):"")+'</td><td data-l="Untouched slates">'+n(x.slates)+' / 10</td><td data-l="Graded rows">'+n(x.rows)+' / 300</td></tr>').join("");
  return '<p class="minor">Each revision is frozen and scored only on slates after its own opening date, on identical offers. A revision can qualify only after 10 untouched slates and 300 graded rows plus calibration and payout-adjusted checks. <strong>No revision is qualified; nothing here is a recommendation.</strong> Development (retrospective) results are not shown here because they do not count toward qualification.</p>'+
   '<div class="pgp-scroll"><table class="pgp-table"><thead><tr><th scope="col">Model</th><th>Revision</th><th>Reserve opens</th><th>Status</th><th>Untouched slates</th><th>Graded rows</th></tr></thead><tbody>'+body+'</tbody></table></div>';
 }
 async function mount(document,fetcher){
  const el=document.getElementById("modelRevisions");if(!el||!fetcher)return;
  const rows=await Promise.all(FILES.map(async([label,f])=>{try{const r=await fetcher("./data/"+f+".json",{cache:"no-cache"});return row(label,r.ok?await r.json():null);}catch{return row(label,null);}}));
  el.innerHTML=html(rows);
 }
 return {row,html,mount};
});
