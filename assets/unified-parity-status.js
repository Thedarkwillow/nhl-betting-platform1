/* Counts-only coverage and grades; no picks, odds, or settlement claims. */
(function(){
 "use strict";
 const target=document.getElementById("unifiedParityContent"),select=document.getElementById("unifiedParityDate"),note=document.getElementById("unifiedParityStatus");
 if(!target||!select||!note)return;
 const fmt=x=>Number.isSafeInteger(x)&&x>=0?x.toLocaleString():"—";
 const label=x=>String(x??"unverified").replaceAll("_"," ");
 const node=(tag,text)=>{const el=document.createElement(tag);el.textContent=text;return el;};
 function table(title,headers,rows){
  const section=document.createElement("details");section.open=true;section.className="research-drawer";
  section.append(node("summary",title));
  const wrapper=document.createElement("div");wrapper.style.overflowX="auto";
  const t=document.createElement("table"),head=document.createElement("thead"),h=document.createElement("tr");
  for(const v of headers){const c=node("th",v);c.scope="col";h.append(c);}
  head.append(h);t.append(head);
  const body=document.createElement("tbody");
  for(const values of rows){const tr=document.createElement("tr");for(const v of values)tr.append(node("td",String(v)));body.append(tr);}
  t.append(body);wrapper.append(t);section.append(wrapper);target.append(section);
 }
 function render(d){
  target.replaceChildren();
  if(!d){target.append(node("p","No verified reports for this date."));return;}
  const verified=d.boards.flatMap(x=>x.slots).filter(x=>x.status==="restricted_audit_readback_verified").length;
  target.append(node("p",verified+" of 12 expected traditional-sport scheduled board scopes have verified audit receipts. Unknown is not an empty board."));
  table("Morning boards and line history",["Sport","Platform","06:00","09:00","Movement"],d.boards.map(x=>[x.sport,x.platform,...x.slots.map(s=>s.offers===null?label(s.status):fmt(s.offers)+" offers"),label(x.lineHistory)]));
  const categories=d.boards.flatMap(x=>x.slots.flatMap(s=>s.categories.map(c=>[x.sport,x.platform,s.slot,c.market,c.period,fmt(c.offers),fmt(c.missing.exact_stat_history),fmt(c.missing.opponent_by_position),fmt(c.missing.shot_zone_defense),fmt(c.missing.positive_pregame_confirmation)])));
  if(categories.length)table("Per-market evidence gaps",["Sport","Platform","Slot","Market","Period","Offers","History missing","Role defense missing","Shot zone missing","Pregame confirmation missing"],categories);
  table("Original directional results (game slate date)",["Sport","Registered","Correct","Incorrect","Push","Pending"],d.directional.map(x=>[x.sport,fmt(x.registered),fmt(x.correct),fmt(x.incorrect),fmt(x.push),fmt(x.pending)]));
  table("Morning paper probabilities (freeze date; not directional wins)",["Sport","Platform","Slot","Lane","Frozen","Higher","Lower","Tie","Void","Pending","Status"],d.paper.map(x=>[x.sport,x.platform,x.slot,x.lane,fmt(x.frozenRows),fmt(x.outcomes?.higher),fmt(x.outcomes?.lower),fmt(x.outcomes?.tie),fmt(x.outcomes?.void),fmt(x.outcomes?.pending),label(x.status)]));
  table("Esports original paper directions (freeze date)",["Title","Platform","Slot","Registered","Correct","Incorrect","Push","Pending","Status"],d.esports.map(x=>[x.title,x.platform,x.slot,fmt(x.counts?.registered),fmt(x.counts?.correct),fmt(x.counts?.incorrect),fmt(x.counts?.push),fmt(x.counts?.pending),label(x.status)]));
 }
 fetch("./data/unified-parity-status.json",{cache:"no-store"}).then(r=>{if(!r.ok)throw Error("unavailable");return r.json();}).then(x=>{
  if(x.kind!=="public_unified_parity_status_v1"||x.separateCohorts!==true||!Array.isArray(x.days))throw Error("invalid");
  select.replaceChildren(...x.days.map(d=>{const o=node("option",d.date);o.value=d.date;return o;}));
  note.textContent="Counts-only reports staged "+x.generatedAt+". Sources: paper "+(x.sourceTimes.paper??"unavailable")+", esports "+(x.sourceTimes.esports??"unavailable")+", board audit "+(x.sourceTimes.board??"unavailable")+".";
  select.addEventListener("change",()=>render(x.days.find(d=>d.date===select.value)));render(x.days[0]);
 }).catch(()=>{note.textContent="Unified evidence report unavailable; this does not establish zero forecasts or empty boards.";});
})();
