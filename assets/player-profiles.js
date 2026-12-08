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
  for(const r of rows){const k=r.sport+"|"+r.player;const p=players.get(k)??{sport:r.sport,player:r.player,team:null,opponents:new Set(),games:new Set(),rows:[]};p.rows.push(r);
   if(r.team)p.team=r.team;if(r.opponent)p.opponents.add(r.opponent);if(r.gameStartAt)p.games.add(r.gameStartAt+"|"+(r.opponent??""));players.set(k,p);}
  // Standard props arrive as one row per side: merge them into one card carrying both model sides.
  for(const p of players.values()){const g=new Map();for(const r of p.rows){const k=[r.market,r.line,r.tier,r.gameStartAt].join("|");const m=g.get(k);
   const side=["Higher","Lower"].includes(r.side)&&typeof r.rawOutcomeMass==="number"?{[r.side]:r.rawOutcomeMass}:{};
   if(!m)g.set(k,{...r,sides:side});else{m.sides={...m.sides,...side};if(Date.parse(r.observedAt)>Date.parse(m.observedAt))m.observedAt=r.observedAt;}}
   p.rows=[...g.values()];}
  for(const p of players.values())p.rows.sort((a,b)=>String(a.market).localeCompare(String(b.market))||a.line-b.line);
  const teams=[...new Set(rows.flatMap(r=>[r.team,r.opponent]).filter(Boolean))].sort();
  return {generatedAt:doc?.generatedAt??null,teams,sports:[...new Set(rows.map(r=>r.sport))].sort(),players:[...players.values()].sort((a,b)=>a.player.localeCompare(b.player))};
 }
 function filterPlayers(ix,{sport="",query="",team="",opponent=""}){
  const q=query.trim().toLowerCase();
  return ix.players.filter(p=>(!sport||p.sport===sport)&&(!q||p.player.toLowerCase().includes(q))&&(!team||p.team===team)&&(!opponent||p.opponents.has(opponent)));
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
   moveLine(r,now)+modelLine(r)+abstain(r)+
   '<p class="pp-minor">'+esc(cov)+' · Game '+esc(new Date(r.gameStartAt).toLocaleString([], {weekday:"short",hour:"numeric",minute:"2-digit"}))+' · Line seen '+esc(ago(r.observedAt,now))+'</p></details>';
 }
 // The model estimate is shown apart from history and labelled uncalibrated research; never a recommendation.
 // Line history (standard props): first line seen and the line before the current one.
 function moveLine(r,now){
  const m=r.lineMovement;if(!m||!Number.isFinite(m.firstLine)||!Number.isFinite(m.previousLine))return '';
  const dir=r.line>m.previousLine?'up':r.line<m.previousLine?'down':'';
  return '<p class="pp-minor pp-move">Line '+(dir?'moved '+dir+' ':'')+esc(m.previousLine)+' → '+esc(r.line)+' (earlier line seen '+esc(ago(m.previousSeenAt,now))+')'+(m.firstLine!==m.previousLine?' · first seen at '+esc(m.firstLine):'')+'</p>';
 }
 // Why no direction would be scored: the model favours a side the platform does not offer for this tier.
 function abstain(r){
  const s=r.sides??{},offered=r.tier==="standard"?["Higher","Lower"]:["Higher"];
  const h=s.Higher,l=s.Lower;const fav=typeof h==="number"&&typeof l==="number"?(h>l?"Higher":l>h?"Lower":null):typeof h==="number"?(h<0.5?"Lower":"Higher"):typeof l==="number"?(l<0.5?"Higher":"Lower"):null;
  return fav&&!offered.includes(fav)?'<p class="pp-minor pp-abstain">Model abstains: it favours '+fav+', but only '+offered.join(" or ")+' is offered on '+esc(r.tier)+' props.</p>':'';
 }
 // Which context the model had for this prop.
 function contextLine(r){
  const c=r.contextResearch;if(!c||!Number.isFinite(c.features))return '';
  const total=c.features+(Number.isFinite(c.missing)?c.missing:0);
  return '<p class="pp-minor pp-context">Context: '+c.features+' of '+total+' features available'+(c.missing?', '+c.missing+' missing':'')+' · participation '+esc(c.availability??"unknown")+'</p>';
 }
 function modelLine(r){
  const sides=r.sides??(["Higher","Lower"].includes(r.side)?{[r.side]:r.rawOutcomeMass}:{});
  const parts=["Higher","Lower"].filter(k=>typeof sides[k]==="number"&&sides[k]>=0&&sides[k]<=1).map(k=>k+' '+(100*sides[k]).toFixed(0)+'%');
  if(!parts.length)return '<p class="pp-model">Model estimate: not available.</p>';
  return '<p class="pp-model"><span class="pp-model-tag">Model estimate</span> '+esc(parts.join(" / "))+' · uncalibrated research, not a recommendation</p>';
 }
 function profile(p,tier="all",now=Date.now()){
  const rows=p.rows.filter(r=>tier==="all"||r.tier===tier);
  const games=[...p.games].sort().map(g=>{const [t,o]=g.split("|");const d=new Date(t);return (o?(p.team?esc(p.team)+' vs '+esc(o):'vs '+esc(o))+' · ':'')+(Number.isFinite(d.getTime())?esc(d.toLocaleString([], {weekday:"short",hour:"numeric",minute:"2-digit"})):"time unknown");});
  return '<div class="pp-profile"><h3>'+esc(p.player)+' <span class="pp-sport">'+esc(p.sport)+'</span>'+(p.team?' <span class="pp-team">'+esc(p.team)+'</span>':'')+'</h3>'+
   (games.length?'<p class="pp-minor pp-games">Next: '+games.join("; ")+'</p>':'')+
   '<p class="pp-minor pp-status">Model status: research challenger, not qualified and not calibrated. Qualification needs 10 untouched days and 300 graded rows; calibration needs 300 rows over 3 days.</p>'+
   '<p class="pp-note">Historical hit counts at each exact line are past results, not probabilities. Models are research only and not calibrated; nothing here is a recommendation.</p>'+
   '<div class="pp-tabs" role="tablist">'+TIERS.map(([k,l])=>'<button type="button" role="tab" class="pp-tab" data-tier="'+k+'" aria-selected="'+(k===tier)+'">'+l+' ('+(k==="all"?p.rows.length:p.rows.filter(r=>r.tier===k).length)+')</button>').join("")+'</div>'+
   (rows.length?rows.map(r=>propCard(r,now)).join(""):'<p class="pp-minor">No props in this tier.</p>')+'</div>';
 }
 function shell(ix){
  return '<div class="pp-controls"><div class="pp-chips" role="group" aria-label="Sport">'+['',...ix.sports].map(s=>'<button type="button" class="pp-chip" data-sport="'+esc(s)+'" aria-pressed="'+(s==="")+'">'+(s?esc(s):"All sports")+'</button>').join("")+'</div>'+
   '<label class="pp-search"><span>Find a player</span><input type="search" id="ppSearch" autocomplete="off" placeholder="Player name"></label>'+
   (ix.teams.length?'<div class="pp-selects"><label><span>Team</span><select id="ppTeam"><option value="">All teams</option>'+ix.teams.map(t=>'<option>'+esc(t)+'</option>').join("")+'</select></label>'+
    '<label><span>Opponent</span><select id="ppOpp"><option value="">All opponents</option>'+ix.teams.map(t=>'<option>'+esc(t)+'</option>').join("")+'</select></label></div>':'')+'</div>'+
   '<p class="pp-minor" id="ppFreshness">Board research updated '+esc(ix.generatedAt?new Date(ix.generatedAt).toLocaleString():"unknown")+' · '+ix.players.length+' players</p>'+
   '<ul class="pp-list" id="ppList"></ul><div class="pp-pager" id="ppPager"></div><div id="ppProfile" aria-live="polite"></div>';
 }
 const PAGE=30;
 function listHtml(players,page=0){const n=Math.max(1,Math.ceil(players.length/PAGE)),pg=Math.min(Math.max(0,page),n-1);
  return players.slice(pg*PAGE,pg*PAGE+PAGE).map(p=>'<li><button type="button" class="pp-player" data-key="'+esc(p.sport+"|"+p.player)+'">'+esc(p.player)+' <span class="pp-sport">'+esc(p.sport)+'</span>'+(p.team?' <span class="pp-team">'+esc(p.team)+'</span>':'')+' <span class="pp-count">'+p.rows.length+(p.rows.length===1?' prop':' props')+'</span></button></li>').join("")||'<li class="pp-minor">No players match.</li>';}
 function pagerHtml(total,page){const n=Math.max(1,Math.ceil(total/PAGE)),pg=Math.min(Math.max(0,page),n-1);if(n<2)return '<span class="pp-minor">'+total+' players</span>';
  return '<button type="button" class="pp-page" data-page="'+(pg-1)+'"'+(pg===0?' disabled':'')+'>Previous</button><span class="pp-minor">Page '+(pg+1)+' of '+n+' · '+total+' players</span><button type="button" class="pp-page" data-page="'+(pg+1)+'"'+(pg===n-1?' disabled':'')+'>Next</button>';}
 async function mount(doc,fetcher){
  const el=doc.getElementById("playerProfiles");if(!el||!fetcher)return;
  let d;try{const r=await fetcher("./data/multisport-board-model-research.json",{cache:"no-store"});if(!r.ok)throw 0;d=await r.json();}catch{el.innerHTML='<p class="pp-minor">Player research is not available right now.</p>';return;}
  const ix=index(d);el.innerHTML=shell(ix);
  const state={sport:"",query:"",team:"",opponent:"",page:0,key:null,tier:"all"};
  const list=el.querySelector("#ppList"),prof=el.querySelector("#ppProfile");
  const pager=el.querySelector("#ppPager");
  const draw=()=>{const f=filterPlayers(ix,state);list.innerHTML=listHtml(f,state.page);pager.innerHTML=pagerHtml(f.length,state.page);const p=ix.players.find(x=>x.sport+"|"+x.player===state.key);prof.innerHTML=p?profile(p,state.tier):"";};
  el.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
   if(b.classList.contains("pp-page")){state.page=Number(b.dataset.page)||0;draw();list.scrollIntoView({block:"nearest"});return;}
   if(b.classList.contains("pp-chip")){state.sport=b.dataset.sport;state.page=0;el.querySelectorAll(".pp-chip").forEach(c=>c.setAttribute("aria-pressed",String(c===b)));}
   else if(b.classList.contains("pp-player")){state.key=b.dataset.key;state.tier="all";}
   else if(b.classList.contains("pp-tab")){state.tier=b.dataset.tier;}
   draw();if(b.classList.contains("pp-player"))prof.scrollIntoView({behavior:"smooth",block:"start"});});
  el.querySelector("#ppSearch").addEventListener("input",e=>{state.query=e.target.value;state.page=0;draw();});
  el.querySelector("#ppTeam")?.addEventListener("change",e=>{state.team=e.target.value;state.page=0;draw();});
  el.querySelector("#ppOpp")?.addEventListener("change",e=>{state.opponent=e.target.value;state.page=0;draw();});
  draw();
 }
 return {index,filterPlayers,profile,shell,listHtml,pagerHtml,mount,modelLine,moveLine,abstain,contextLine,PAGE};
});
