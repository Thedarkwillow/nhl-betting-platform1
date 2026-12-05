(function(root){
"use strict";
function rows(doc,filters={}){
 if(doc?.kind!=="public_multisport_board_model_research_v1"||doc.ownerApprovedDerivedPartnerPublication!==true||doc.researchOnly!==true||doc.modelApproved!==false||doc.calibrated!==false||!Array.isArray(doc.rows))return [];
 const q=String(filters.player??"").toLowerCase().trim();
 return doc.rows.filter(x=>x.platform==="PrizePicks"&&x.source==="partner-api.prizepicks.com"&&x.archivalOnly===true&&x.notRecommendation===true&&x.researchOnly===true&&x.calibrated===false&&x.historyProfile&&typeof x.player==="string"&&["NBA","NHL","NFL"].includes(x.sport)&&(!filters.sport||x.sport===filters.sport)&&(!filters.tier||x.tier===filters.tier)&&(!q||x.player.toLowerCase().includes(q))).sort((a,b)=>a.player.localeCompare(b.player)||a.market.localeCompare(b.market)||a.line-b.line);
}
function start(doc,fetcher){
 const section=doc.querySelector("[data-archive-profile]");if(!section)return;
 const status=section.querySelector("[data-archive-status]"),picker=section.querySelector("[data-archive-offer]"),body=section.querySelector("tbody"),details=section.querySelector("[data-archive-detail]"),sport=section.querySelector("[data-archive-sport]"),tier=section.querySelector("[data-archive-tier]"),player=section.querySelector("[data-archive-player]");
 let dataset=null,shown=[];
 const add=(label,x)=>{if(!x)return;const tr=doc.createElement("tr");for(const val of [label,x.n,x.higher,x.tie,x.lower,Number.isFinite(x.mean)?x.mean.toFixed(2):"—"]){const td=doc.createElement("td");td.textContent=String(val);tr.append(td);}body.append(tr);};
 function show(){body.replaceChildren();const x=shown[Number(picker.value)];if(!x){details.textContent="";return;}const p=x.historyProfile;
 details.textContent="Observed "+x.observedAt+" • archived threshold "+x.line+" • "+(p.streak?"consecutive recorded appearances: "+p.streak.n+" "+p.streak.outcome:"streak unavailable")+(p.workload?" • historical workload: "+p.workload.mean.toFixed(2)+" "+p.workload.unit+" (n="+p.workload.n+")":" • workload unavailable")+". Not current availability or calibrated probability.";
 for(const w of p.windows)add("Last "+w.limit+" recorded",w);add("Same opponent",p.headToHead);for(const s of p.seasons)add("Season "+s.season,s);
 }
 function refresh(){const all=rows(dataset,{sport:sport.value,tier:tier.value,player:player.value});shown=all.slice(0,100);picker.replaceChildren();shown.forEach((x,i)=>{const o=doc.createElement("option");o.value=String(i);o.textContent=x.player+" · "+x.sport+" · "+x.market+" "+x.line+" · "+x.tier+" · "+x.side;picker.append(o);});picker.disabled=!shown.length;status.textContent=all.length?shown.length+" of "+all.length+" archived research rows (up to 100 shown; use filters).":"No matching verified archived profile available. Missing history is not a miss.";show();}
 picker.addEventListener("change",show);for(const el of [sport,tier,player])el.addEventListener("input",refresh);
 fetcher("./data/multisport-board-model-research.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("report");return r.json();}).then(d=>{dataset=d;refresh();}).catch(()=>{status.textContent="Archived profile report unavailable.";});
}
if(typeof module==="object"&&module.exports)module.exports={rows};
else if(root?.document){const launch=()=>start(root.document,root.fetch.bind(root));if(root.document.readyState==="loading")root.document.addEventListener("DOMContentLoaded",launch);else launch();}
})(typeof window!=="undefined"?window:null);
