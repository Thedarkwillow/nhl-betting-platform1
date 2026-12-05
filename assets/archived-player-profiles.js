(function(root){
"use strict";
function rows(doc,filters={}){
 if(doc?.kind!=="public_multisport_board_model_research_v1"||doc.ownerApprovedDerivedPartnerPublication!==true||doc.researchOnly!==true||doc.modelApproved!==false||doc.calibrated!==false||!Array.isArray(doc.rows))return [];
 const q=String(filters.player??"").toLowerCase().trim();
 const limit=[5,10,15,20].includes(Number(filters.window))?Number(filters.window):10;
 const minSample=Number.isFinite(Number(filters.minSample))?Math.max(0,Math.min(20,Number(filters.minSample))):0;
 const minRate=Number.isFinite(Number(filters.minRate))?Math.max(0,Math.min(100,Number(filters.minRate))):0;
 return doc.rows.filter(x=>x.platform==="PrizePicks"&&x.source==="partner-api.prizepicks.com"&&x.archivalOnly===true&&x.notRecommendation===true&&x.researchOnly===true&&x.calibrated===false&&x.historyProfile&&typeof x.player==="string"&&["NBA","NHL","NFL"].includes(x.sport)&&(!filters.sport||x.sport===filters.sport)&&(!filters.tier||x.tier===filters.tier)&&(!q||x.player.toLowerCase().includes(q))&&(!filters.market||x.market===filters.market)&&(!filters.side||x.side===filters.side)).filter(x=>{const s=windowStats(x,limit);return (!minSample||s&&s.n>=minSample)&&(!minRate||s&&s.rate!==null&&s.rate*100>=minRate);}).sort((a,b)=>{const x=windowStats(a,limit),y=windowStats(b,limit);return (filters.sort==="historical"?(y?.rate??-1)-(x?.rate??-1)||(y?.n??0)-(x?.n??0):0)||a.player.localeCompare(b.player)||a.market.localeCompare(b.market)||a.line-b.line;});
}
function windowStats(row,limit){
 const x=row.historyProfile?.windows?.find(w=>w.limit===limit);
 if(!x||!Number.isSafeInteger(x.n)||x.n<0||![x.higher,x.lower,x.tie].every(v=>Number.isSafeInteger(v)&&v>=0)||x.higher+x.lower+x.tie!==x.n||!["Higher","Lower"].includes(row.side))return null;
 const hits=row.side==="Higher"?x.higher:x.lower,decided=x.n-x.tie;
 return {n:x.n,hits,misses:decided-hits,ties:x.tie,rate:decided?hits/decided:null};
}
function start(doc,fetcher){
 const section=doc.querySelector("[data-archive-profile]");if(!section)return;
 const status=section.querySelector("[data-archive-status]"),picker=section.querySelector("[data-archive-offer]"),body=section.querySelector("tbody"),details=section.querySelector("[data-archive-detail]"),sport=section.querySelector("[data-archive-sport]"),tier=section.querySelector("[data-archive-tier]"),player=section.querySelector("[data-archive-player]");
 const market=section.querySelector("[data-archive-market]"),side=section.querySelector("[data-archive-side]"),window=section.querySelector("[data-archive-window]"),minSample=section.querySelector("[data-archive-min-sample]"),minRate=section.querySelector("[data-archive-min-rate]"),sort=section.querySelector("[data-archive-sort]");
 let dataset=null,shown=[];
 const add=(label,x)=>{if(!x)return;const tr=doc.createElement("tr");for(const val of [label,x.n,x.higher,x.tie,x.lower,Number.isFinite(x.mean)?x.mean.toFixed(2):"—",x.n>x.tie?((shown[Number(picker.value)].side==="Higher"?x.higher:x.lower)/(x.n-x.tie)*100).toFixed(1)+"%":"—"]){const td=doc.createElement("td");td.textContent=String(val);tr.append(td);}body.append(tr);};
 function show(){body.replaceChildren();const x=shown[Number(picker.value)];if(!x){details.textContent="";return;}const p=x.historyProfile;
 details.textContent="Observed "+x.observedAt+" • archived threshold "+x.line+" • "+(p.streak?"consecutive recorded appearances: "+p.streak.n+" "+p.streak.outcome:"streak unavailable")+(p.workload?" • historical workload: "+p.workload.mean.toFixed(2)+" "+p.workload.unit+" (n="+p.workload.n+")":" • workload unavailable")+". Not current availability or calibrated probability.";
 const c=x.contextResearch,decode=(mask,names)=>names.filter((_,i)=>(mask&(1<<i))!==0).join(", ");
 if(c){details.textContent+=" • Baseline research score "+(x.rawOutcomeMass*100).toFixed(1)+"% • "+(c.status==="paper_challenger"?"Adjusted archival score "+(c.score*100).toFixed(1)+"% (tier rank "+c.rank+")":c.status.replaceAll("_"," "))+" • Evidence: "+(decode(c.features,["Defense vs. position","Opposing team","NBA shot zone","NFL weather","NFL rushing efficiency"])||"no specialist match")+" • Availability report: "+c.availability+" • Missing: "+(decode(c.missing,["Compatible H2H","Compatible workload","Matchup forecast","Market-specific shot zone","Positive participation"])||"none recorded")+" • No verified future playing time or recommendation.";}
 for(const w of p.windows)add("Last "+w.limit+" recorded",w);add("Same opponent",p.headToHead);for(const s of p.seasons)add("Season "+s.season,s);
 }
 function refresh(){const all=rows(dataset,{sport:sport.value,tier:tier.value,player:player.value,market:market.value,side:side.value,window:window.value,minSample:minSample.value,minRate:minRate.value,sort:sort.value});shown=all.slice(0,100);picker.replaceChildren();shown.forEach((x,i)=>{const o=doc.createElement("option");o.value=String(i);const s=windowStats(x,Number(window.value));o.textContent=x.player+" · "+x.sport+" · "+x.market+" "+x.line+" · "+x.tier+" · "+x.side+(s?.rate!=null?" · "+(s.rate*100).toFixed(1)+"% ("+s.n+" recorded)":"");picker.append(o);});picker.disabled=!shown.length;status.textContent=all.length?shown.length+" of "+all.length+" archived research rows (up to 100 shown; use filters).":"No matching verified archived profile available. Missing history is not a miss.";show();}
 picker.addEventListener("change",show);for(const el of [sport,tier,player,market,side,window,minSample,minRate,sort])el.addEventListener("input",refresh);
 fetcher("./data/multisport-board-model-research.json",{cache:"no-cache"}).then(r=>{if(!r.ok)throw Error("report");return r.json();}).then(d=>{dataset=d;for(const name of [...new Set(rows(d).map(x=>x.market))].sort()){const o=doc.createElement("option");o.value=name;o.textContent=name;market.append(o);}refresh();}).catch(()=>{status.textContent="Archived profile report unavailable.";});
}
if(typeof module==="object"&&module.exports)module.exports={rows,windowStats};
else if(root?.document){const launch=()=>start(root.document,root.fetch.bind(root));if(root.document.readyState==="loading")root.document.addEventListener("DOMContentLoaded",launch);else launch();}
})(typeof window!=="undefined"?window:null);
