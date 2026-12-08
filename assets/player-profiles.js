"use strict";
// Player profiles from the published model-board research (derived rows only). Historical hit counts at each
// exact line are history, not probabilities; every row is research only and the models are not calibrated.
(function(root,factory){const api=factory();if(typeof module==="object"&&module.exports)module.exports=api;else{root.PlayerProfiles=api;if(root.document)api.mount(root.document,root.fetch&&root.fetch.bind(root));}})(typeof self!=="undefined"?self:this,function(){
 const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const TIERS=[["all","All"],["standard","Standard"],["goblin","Goblin"],["demon","Demon"]];
 const MARKET=m=>String(m??"").replaceAll("_"," ");
 const pct=(a,n)=>n?Math.round(100*a/n)+"%":"–";
 const ago=(iso,now)=>{const m=Math.round((now-Date.parse(iso))/60000);return !Number.isFinite(m)?"unknown":m<60?m+" min ago":m<2880?Math.round(m/60)+" h ago":Math.round(m/1440)+" d ago";};

 function index(doc){
  const rows=(doc?.rows??[]).filter(r=>r&&typeof r.player==="string"&&r.player&&Number.isFinite(r.line));
  const players=new Map();
  for(const r of rows){const k=r.sport+"|"+r.player;const p=players.get(k)??{sport:r.sport,player:r.player,rows:[]};p.rows.push(r);players.set(k,p);}
  // Standard props arrive as one row per side: merge them into one card carrying both model sides.
  for(const p of players.values()){const g=new Map();for(const r of p.rows){const k=[r.market,r.line,r.tier,r.gameStartAt].join("|");const m=g.get(k);
   const side=["Higher","Lower"].includes(r.side)&&typeof r.rawOutcomeMass==="number"?{[r.side]:r.rawOutcomeMass}:{};
   if(!m)g.set(k,{...r,sides:side});else{m.sides={...m.sides,...side};if(Date.parse(r.observedAt)>Date.parse(m.observedAt))m.observedAt=r.observedAt;}}
   p.rows=[...g.values()];}
  for(const p of players.values())p.rows.sort((a,b)=>String(a.market).localeCompare(String(b.market))||a.line-b.line);
  return {generatedAt:doc?.generatedAt??null,sports:[...new Set(rows.map(r=>r.sport))].sort(),players:[...players.values()].sort((a,b)=>a.player.localeCompare(b.player))};
 }
 function filterPlayers(ix,{sport="",query=""}){
  const q=query.trim().toLowerCase();
  return ix.players.filter(p=>(!sport||p.sport===sport)&&(!q||p.player.toLowerCase().includes(q)));
 }
 function windowBars(h){
  return (h?.windows??[]).map(w=>'<div class="pp-bar"><span class="pp-bar-label">Last '+w.limit+'</span><span class="pp-bar-track" role="img" aria-label="'+w.higher+' of '+w.n+' over the line"><span class="pp-bar-fill" style="width:'+(w.n?Math.round(100*w.higher/w.n):0)+'%"></span></span><span class="pp-bar-value">'+w.higher+'/'+w.n+' over · avg '+(Number.isFinite(w.mean)?w.mean.toFixed(1):"–")+'</span></div>').join("");
 }
 function propCard(r,now){
  const h=r.historyProfile,seasons=(h?.seasons??[]).slice(0,3).map(s=>esc(s.season)+': '+s.higher+'/'+s.n+' ('+pct(s.higher,s.n)+')').join(" · ");
  const h2h=h?.headToHead?.n?h.headToHead.higher+'/'+h.headToHead.n+' over vs this opponent':'No head-to-head games';
  const wl=h?.workload?esc(String(h.workload.unit).replaceAll("_"," "))+' avg '+Number(h.workload.mean).toFixed(1)+' (last '+h.workload.n+')':'Workload not available';
  const cov=r.contextResearch?(r.contextResearch.features+' context features used, '+r.contextResearch.missing+' missing'):'Context coverage not reported';
  const l10=(h?.windows??[]).find(w=>w.limit===10);
  return '<details class="pp-prop" data-tier="'+esc(r.tier)+'"><summary><strong>'+esc(MARKET(r.market))+' '+esc(r.line)+'</strong><span class="pp-sum">'+(l10?l10.higher+'/'+l10.n+' over, last 10':'no history')+'</span><span class="pp-tier pp-tier-'+esc(r.tier)+'">'+esc(r.tier)+'</span></summary>'+
   (h?windowBars(h)+'<p class="pp-minor">'+(seasons?'Seasons '+seasons+' · ':'')+esc(h2h)+(h.streak?.n?' · Streak: '+h.streak.n+' '+esc(h.streak.outcome):'')+'</p><p class="pp-minor">'+wl+'</p>':'<p class="pp-minor">No verified history at this line.</p>')+
   moveLine(r,now)+modelLine(r)+
   '<p class="pp-minor">'+esc(cov)+' · Game '+esc(new Date(r.gameStartAt).toLocaleString([], {weekday:"short",hour:"numeric",minute:"2-digit"}))+' · Line seen '+esc(ago(r.observedAt,now))+'</p></details>';
 }
 // The model estimate is shown apart from history and labelled uncalibrated research; never a recommendation.
 // Line history (standard props): first line seen and the line before the current one.
 function moveLine(r,now){
  const m=r.lineMovement;if(!m||!Number.isFinite(m.firstLine)||!Number.isFinite(m.previousLine))return '';
  const dir=r.line>m.previousLine?'up':r.line<m.previousLine?'down':'';
  return '<p class="pp-minor pp-move">Line '+(dir?'moved '+dir+' ':'')+esc(m.previousLine)+' → '+esc(r.line)+' (earlier line seen '+esc(ago(m.previousSeenAt,now))+')'+(m.firstLine!==m.previousLine?' · first seen at '+esc(m.firstLine):'')+'</p>';
 }
 function modelLine(r){
  const sides=r.sides??(["Higher","Lower"].includes(r.side)?{[r.side]:r.rawOutcomeMass}:{});
  const parts=["Higher","Lower"].filter(k=>typeof sides[k]==="number"&&sides[k]>=0&&sides[k]<=1).map(k=>k+' '+(100*sides[k]).toFixed(0)+'%');
  if(!parts.length)return '<p class="pp-model">Model estimate: not available.</p>';
  return '<p class="pp-model"><span class="pp-model-tag">Model estimate</span> '+esc(parts.join(" / "))+' · uncalibrated research, not a recommendation</p>';
 }
 function profile(p,tier="all",now=Date.now()){
  const rows=p.rows.filter(r=>tier==="all"||r.tier===tier);
  return '<div class="pp-profile"><h3>'+esc(p.player)+' <span class="pp-sport">'+esc(p.sport)+'</span></h3>'+
   '<p class="pp-note">Historical hit counts at each exact line are past results, not probabilities. Models are research only and not calibrated; nothing here is a recommendation.</p>'+
   '<div class="pp-tabs" role="tablist">'+TIERS.map(([k,l])=>'<button type="button" role="tab" class="pp-tab" data-tier="'+k+'" aria-selected="'+(k===tier)+'">'+l+' ('+(k==="all"?p.rows.length:p.rows.filter(r=>r.tier===k).length)+')</button>').join("")+'</div>'+
   (rows.length?rows.map(r=>propCard(r,now)).join(""):'<p class="pp-minor">No props in this tier.</p>')+'</div>';
 }
 function shell(ix){
  return '<div class="pp-controls"><div class="pp-chips" role="group" aria-label="Sport">'+['',...ix.sports].map(s=>'<button type="button" class="pp-chip" data-sport="'+esc(s)+'" aria-pressed="'+(s==="")+'">'+(s?esc(s):"All sports")+'</button>').join("")+'</div>'+
   '<label class="pp-search"><span>Find a player</span><input type="search" id="ppSearch" autocomplete="off" placeholder="Player name"></label></div>'+
   '<p class="pp-minor" id="ppFreshness">Board research updated '+esc(ix.generatedAt?new Date(ix.generatedAt).toLocaleString():"unknown")+' · '+ix.players.length+' players</p>'+
   '<ul class="pp-list" id="ppList"></ul><div id="ppProfile" aria-live="polite"></div>';
 }
 function listHtml(players){return players.slice(0,60).map(p=>'<li><button type="button" class="pp-player" data-key="'+esc(p.sport+"|"+p.player)+'">'+esc(p.player)+' <span class="pp-sport">'+esc(p.sport)+'</span> <span class="pp-count">'+p.rows.length+' props</span></button></li>').join("")+(players.length>60?'<li class="pp-minor">Showing 60 of '+players.length+'. Refine the search.</li>':'')||'<li class="pp-minor">No players match.</li>';}
 async function mount(doc,fetcher){
  const el=doc.getElementById("playerProfiles");if(!el||!fetcher)return;
  let d;try{const r=await fetcher("./data/multisport-board-model-research.json",{cache:"no-store"});if(!r.ok)throw 0;d=await r.json();}catch{el.innerHTML='<p class="pp-minor">Player research is not available right now.</p>';return;}
  const ix=index(d);el.innerHTML=shell(ix);
  const state={sport:"",query:"",key:null,tier:"all"};
  const list=el.querySelector("#ppList"),prof=el.querySelector("#ppProfile");
  const draw=()=>{list.innerHTML=listHtml(filterPlayers(ix,state));const p=ix.players.find(x=>x.sport+"|"+x.player===state.key);prof.innerHTML=p?profile(p,state.tier):"";};
  el.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
   if(b.classList.contains("pp-chip")){state.sport=b.dataset.sport;el.querySelectorAll(".pp-chip").forEach(c=>c.setAttribute("aria-pressed",String(c===b)));}
   else if(b.classList.contains("pp-player")){state.key=b.dataset.key;state.tier="all";}
   else if(b.classList.contains("pp-tab")){state.tier=b.dataset.tier;}
   draw();if(b.classList.contains("pp-player"))prof.scrollIntoView({behavior:"smooth",block:"start"});});
  el.querySelector("#ppSearch").addEventListener("input",e=>{state.query=e.target.value;draw();});
  draw();
 }
 return {index,filterPlayers,profile,shell,listHtml,mount,modelLine,moveLine};
});
