"use strict";
// Research lineup check: a what-if panel that runs the research lineup engine (assets/research-lineup-engine.js, built
// from src/research-lineup-engine.cjs) on probabilities the reader enters. It uses verified payout tables only, varies
// unknown correlations over plausible ranges and reports the worst case as the headline. Not a recommendation, places
// nothing, and the model estimates elsewhere on this site are not calibrated inputs for it.
(function(root,factory){const api=factory(root);if(typeof module==="object"&&module.exports)module.exports=api;else{root.LineupResearchCheck=api;if(root.document)root.document.addEventListener("DOMContentLoaded",()=>api.mount(root.document,root.ResearchLineupEngine));}})(typeof self!=="undefined"?self:this,function(){
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const pct=x=>Number.isFinite(x)?(x>=0?"+":"")+(100*x).toFixed(1)+"%":"—";
 const DEFAULT=[0.56,0.56,0.55,0.55,0.54,0.54];
 // Legs: probability, tier and which game/team they belong to; relations follow from game and team.
 function legsFrom(state){return state.legs.slice(0,state.size).map((l,i)=>({id:"L"+(i+1),playerId:"L"+(i+1),gameId:"G"+l.game,team:"G"+l.game+(l.side==="a"?"A":"B"),probability:l.p,tier:l.tier}));}
 function run(engine,state){return engine.evaluateLineup({platform:state.platform,playType:state.playType,legs:legsFrom(state),sims:60000,uncertaintyDraws:0});}
 function resultHtml(e){
  if(!e)return "";
  if(e.status!=="evaluated")return '<p class="lrc-warn">Not evaluated: '+esc(e.status.replaceAll("_"," "))+(e.restrictions?.length?' ('+esc(e.restrictions.join(", ").replaceAll("_"," "))+')':'')+'.</p>';
  if(e.expectedValue===null)return '<p class="lrc-warn">No verified payout table for this platform, size, play type or tier ('+esc(e.payoutBasis)+').</p>';
  const unk=e.correlationsUnknown?.length?'<p class="pp-minor">Unknown correlations ('+esc(e.correlationsUnknown.join(", ").replace(/([A-Z])/g," $1").toLowerCase())+') are varied over plausible ranges; the headline is the worst case. At zero correlation: '+pct(e.expectedValueAtZeroUnknownCorrelation)+'. Range across correlations: '+pct(e.expectedValueAcrossUnknownCorrelation?.min)+' to '+pct(e.expectedValueAcrossUnknownCorrelation?.max)+'.</p>':'';
  const sens=e.calibrationSensitivity?'<p class="pp-minor">If your probabilities are overconfident: shrunk 25% toward even '+pct(e.calibrationSensitivity.shrink25)+', shrunk 50% '+pct(e.calibrationSensitivity.shrink50)+', 2 points lower '+pct(e.calibrationSensitivity.minus2pts)+', 5 points lower '+pct(e.calibrationSensitivity.minus5pts)+'.</p>':'';
  const n=e.hitCountDistribution?.reduce((s,x)=>s+x,0)||1;
  const dist='<div class="lrc-dist" role="img" aria-label="Chance of each number of hits">'+(e.hitCountDistribution??[]).map((c,k)=>'<div class="lrc-d"><span>'+k+' hit'+(k===1?'':'s')+'</span><span class="lrc-dbar"><span style="width:'+Math.round(100*c/n)+'%"></span></span><span>'+(100*c/n).toFixed(0)+'%</span></div>').join("")+'</div>';
  return '<p class="lrc-ev"><strong>Expected return (worst case): '+pct(e.expectedValue)+'</strong> per entry · all legs hit '+(100*e.jointAllHit).toFixed(1)+'% (independent '+(100*e.independentAllHit).toFixed(1)+'%)</p>'+
   unk+sens+dist+'<p class="pp-minor">Payouts: '+esc(e.payoutBasis)+'. '+esc(e.label)+'. Nothing is placed or submitted.</p>';
 }
 function legRow(l,i){
  return '<div class="lrc-leg" data-i="'+i+'"><span class="lrc-n">Leg '+(i+1)+'</span>'+
   '<label>Chance<input type="number" class="lrc-p" min="1" max="99" step="1" value="'+Math.round(l.p*100)+'" inputmode="numeric">%</label>'+
   '<label>Tier<select class="lrc-tier">'+["standard","goblin","demon"].map(t=>'<option'+(t===l.tier?' selected':'')+'>'+t+'</option>').join("")+'</select></label>'+
   '<label>Game<select class="lrc-game">'+[1,2,3,4,5,6].map(g=>'<option'+(g===l.game?' selected':'')+'>'+g+'</option>').join("")+'</select></label>'+
   '<label>Team<select class="lrc-side"><option value="a"'+(l.side==="a"?' selected':'')+'>Home</option><option value="b"'+(l.side==="b"?' selected':'')+'>Away</option></select></label></div>';
 }
 function shell(state){
  return '<details class="lrc"><summary>Research check: expected return with verified payouts (what-if)</summary>'+
   '<p class="pp-note">Enter your own probability for each leg. This uses published payout tables and treats unknown correlations conservatively. The model estimates on this site are not calibrated, so they are not suitable inputs here; this is not a recommendation.</p>'+
   '<div class="lrc-controls"><label>Platform<select id="lrcPlatform"><option value="PrizePicks|power">PrizePicks Power</option><option value="PrizePicks|flex">PrizePicks Flex</option><option value="Underdog|standard">Underdog 2-pick</option></select></label>'+
   '<label>Picks<select id="lrcSize">'+[2,3,4,5,6].map(n=>'<option'+(n===state.size?' selected':'')+'>'+n+'</option>').join("")+'</select></label></div>'+
   '<div id="lrcLegs"></div><button type="button" id="lrcRun">Run research check</button><div id="lrcOut" aria-live="polite"></div></details>';
 }
 function mount(doc,engine){
  const host=doc.getElementById("slips");if(!host||!engine||doc.getElementById("lineupResearchCheck"))return;
  const el=doc.createElement("div");el.id="lineupResearchCheck";
  const state={platform:"PrizePicks",playType:"power",size:2,legs:DEFAULT.map((p,i)=>({p,tier:"standard",game:i+1,side:"a"}))};
  el.innerHTML=shell(state);(host.querySelector(".slip-inner")??host).appendChild(el);
  const legs=el.querySelector("#lrcLegs"),out=el.querySelector("#lrcOut");
  const draw=()=>{legs.innerHTML=state.legs.slice(0,state.size).map(legRow).join("");};
  el.querySelector("#lrcSize").addEventListener("change",e=>{state.size=Number(e.target.value);draw();out.innerHTML="";});
  el.querySelector("#lrcPlatform").addEventListener("change",e=>{const [p,t]=e.target.value.split("|");state.platform=p;state.playType=t;out.innerHTML="";});
  legs.addEventListener("change",e=>{const row=e.target.closest(".lrc-leg");if(!row)return;const l=state.legs[Number(row.dataset.i)];
   if(e.target.classList.contains("lrc-p"))l.p=Math.min(0.99,Math.max(0.01,Number(e.target.value)/100||0.5));
   if(e.target.classList.contains("lrc-tier"))l.tier=e.target.value;if(e.target.classList.contains("lrc-game"))l.game=Number(e.target.value);if(e.target.classList.contains("lrc-side"))l.side=e.target.value;out.innerHTML="";});
  el.querySelector("#lrcRun").addEventListener("click",()=>{out.innerHTML='<p class="pp-minor">Simulating…</p>';setTimeout(()=>{try{out.innerHTML=resultHtml(run(engine,state));}catch{out.innerHTML='<p class="lrc-warn">The check could not run.</p>';}},20);});
  draw();
 }
 return {legsFrom,run,resultHtml,shell,mount};
});
