(function(root){
"use strict";
const SPORTS=new Set(["NBA","NHL","NFL","CS2","VALORANT","DOTA2","LOL","COD"]);
const BOOKS=new Set(["PrizePicks","Underdog"]);
const ESP=new Set(["CS2","VALORANT","DOTA2","LOL","COD"]);
const SIDES=new Set(["higher","lower"]);
const id=x=>typeof x==="string"&&x.trim()===x&&x.length>0&&x.length<=160;
const num=Number.isFinite;
const time=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(x)?Date.parse(x):NaN;
const approvedSource=s=>id(s)&&!/pick\s*finder|\boutlier(?:\.bet)?\b/i.test(s);
const key=(...a)=>JSON.stringify(a);
const list=x=>Array.isArray(x)?x:[];
function scope(r){
 if(!SPORTS.has(r?.sport)||![r.market,r.period,r.rulesId].every(id))return null;
 const a=[r.sport,r.market,r.period,r.rulesId],s=r.segment;
 if(!ESP.has(r.sport))return s==null?key(...a):null;
 if(!s||!["map","map_span","mode","series"].includes(s.kind)||!id(s.ordinalScope)||
  (s.map!=null&&!id(s.map))||(s.mode!=null&&!id(s.mode)))return null;
 if(r.sport==="COD"&&["map","mode"].includes(s.kind)&&!id(s.mode))return null;
 if(s.kind==="mode"&&!id(s.mode))return null;
 return key(...a,s.kind,s.ordinalScope,s.map??null,s.mode??null);
}
function aggregate(rows,line){
 const d={higher:0,tie:0,lower:0,dnp:0,missing:0,played:0,observed:rows.length};
 let sum=0;
 for(const r of rows){
  if(r.status!=="played"){d[r.status]++;continue;}
  d.played++;sum+=r.value;
  d[r.value>line?"higher":r.value<line?"lower":"tie"]++;
 }
 return {...d,higherShare:d.played?d.higher/d.played:null,lowerShare:d.played?d.lower/d.played:null,
  mean:d.played?sum/d.played:null};
}
function group(map,k,v){if(!map.has(k))map.set(k,[]);map.get(k).push(v);}
function unique(groups,signature){
 const index=new Map();let conflicts=0;
 for(const [k,rows] of groups){
  if(new Set(rows.map(signature)).size!==1){conflicts++;continue;}
  index.set(k,rows.reduce((a,b)=>time(a.availableAt)<=time(b.availableAt)?a:b));
 }
 return {index,conflicts};
}
const hasSegId=r=>!ESP.has(r.sport)||id(r.segment?.id);
function histories(rows,t){
 const groups=new Map();let rejected=0;
 for(const r of list(rows)){
  if(!(scope(r)&&hasSegId(r)&&approvedSource(r.source)&&[r.playerId,r.eventId,r.opponent,r.season].every(id)&&
   time(r.eventAt)<time(r.availableAt)&&time(r.availableAt)<=t&&["played","dnp","missing"].includes(r.status)&&
   (r.status==="played"?num(r.value):r.value==null))){
   rejected++;continue;
  }
  group(groups,key(scope(r),r.playerId,r.eventId,r.segment?.id??null),r);
 }
 const {index,conflicts}=unique(groups,r=>key(r.status,r.value,r.season,r.opponent,time(r.eventAt),
   r.workload?.metric??null,r.workload?.value??null,r.workload?.unit??null));
 const perPlayer=new Map();
 for(const r of index.values())group(perPlayer,key(scope(r),r.playerId),r);
 return {perPlayer,rejected,conflicts};
}
function defenseIndex(rows,t){
 const groups=new Map();let rejected=0;
 for(const r of list(rows)){
  if(!(scope(r)&&hasSegId(r)&&approvedSource(r.source)&&[r.defense,r.eventId,r.role,r.season].every(id)&&
    time(r.eventAt)<time(r.availableAt)&&time(r.availableAt)<=t&&num(r.allowed)&&
    (r.opportunities==null||(num(r.opportunities)&&r.opportunities>=0&&id(r.opportunityUnit))))){rejected++;continue;}
  group(groups,key(scope(r),r.defense,r.role,r.eventId,r.segment?.id??null),r);
 }
 const {index,conflicts}=unique(groups,r=>key(r.allowed,r.opportunities??null,r.opportunityUnit??null,r.season,time(r.eventAt)));
 const byDefense=new Map();
 for(const r of index.values())group(byDefense,key(scope(r),r.defense,r.role),r);
 return {byDefense,rejected,conflicts};
}
function validOffer(r,t){
 return scope(r)&&hasSegId(r)&&BOOKS.has(r.platform)&&approvedSource(r.source)&&
  ["operator_native","operator_partner","local_observation"].includes(r.sourceClass)&&
  [r.offerId,r.playerId,r.player,r.eventId,r.opponent,r.team].every(id)&&r.opponent!==r.team&&
  num(r.line)&&SIDES.has(r.side)&&id(r.tier)&&time(r.observedAt)<=t&&t<time(r.startAt)&&
  r.available===true;
}
function seasonLists(doc,sport){
 const v=doc?.[sport];
 if(!v||!Array.isArray(v.completed)||v.completed.length!==3||new Set(v.completed).size!==3||
  ![...v.completed,v.active].every(id)||v.completed.includes(v.active))return null;
 return v;
}
function describeDefense(rows,cutoff,seasons){
 const prior=list(rows).filter(r=>time(r.availableAt)<=cutoff&&(!seasons||[...seasons.completed,seasons.active].includes(r.season)));
 const a=prior.filter(r=>r.season===seasons?.active);
 const sample=a.length?a:prior;
 if(!sample.length)return null;
 const sum=sample.reduce((n,r)=>n+r.allowed,0);
 const units=new Set(sample.map(r=>r.opportunityUnit));
 const opportunity=units.size===1&&id(sample[0].opportunityUnit)&&sample.every(r=>num(r.opportunities))?
   sample.reduce((n,r)=>n+r.opportunities,0):null;
 return {sample:sample.length,seasons:[...new Set(sample.map(r=>r.season))],
  allowedPerSample:sum/sample.length,allowedPerOpportunity:opportunity>0?sum/opportunity:null,
  opportunityUnit:opportunity>0?sample[0].opportunityUnit:null};
}
function describeWorkload(rows){
 const recent=rows.slice(0,10).filter(r=>r.status==="played"&&id(r.workload?.metric)&&id(r.workload?.unit)&&
   num(r.workload?.value)&&r.workload.value>=0);
 if(!recent.length||new Set(recent.map(r=>key(r.workload.metric,r.workload.unit))).size!==1)return null;
 return {sample:recent.length,mean:recent.reduce((n,r)=>n+r.workload.value,0)/recent.length,
   metric:recent[0].workload.metric,unit:recent[0].workload.unit};
}
function build(packet,at=new Date().toISOString()){
 const t=time(at);
 if(packet?.kind!=="current_prop_research_inputs_v1"||!Number.isFinite(t)||!Array.isArray(packet.offers)||packet.offers.length>20000||
   (packet.history!=null&&(!Array.isArray(packet.history)||packet.history.length>150000))||
   (packet.defense!=null&&(!Array.isArray(packet.defense)||packet.defense.length>75000)))throw Error("Invalid current prop research packet.");
 const h=histories(packet.history,t),d=defenseIndex(packet.defense,t);
 const profileCache=new Map(), rows=[],bookGroups=new Map();
 for(const r of packet.offers){
  if(!validOffer(r,t)){rows.push({platform:BOOKS.has(r?.platform)?r.platform:null,
    player:id(r?.player)?r.player:null,offerId:id(r?.offerId)?r.offerId:null,status:"offer_scope_clock_or_availability_unverified"});continue;}
  const sc=scope(r),s=seasonLists(packet.seasons,r.sport),cutoff=t;
  const sameEvent=key(sc,r.playerId,r.eventId,r.team,r.opponent,time(r.startAt),r.segment?.id??null);
  const pk=key(sameEvent,r.line,cutoff,r.role??null);
  if(!profileCache.has(pk)){
   const history=list(h.perPlayer.get(key(sc,r.playerId))).filter(x=>time(x.availableAt)<=cutoff&&
     x.eventId!==r.eventId&&(!s||[...s.completed,s.active].includes(x.season)))
    .sort((x,y)=>time(y.eventAt)-time(x.eventAt)||x.eventId.localeCompare(y.eventId));
   const tags=s?[...s.completed,s.active]:[];
   const bySeason=tags.map(season=>({season,active:season===s.active,
     ...aggregate(history.filter(x=>x.season===season),r.line)}));
   const exactDefense=id(r.role)?describeDefense(d.byDefense.get(key(sc,r.opponent,r.role)),cutoff,s):null;
   const fallback=r.sport==="NFL"&&r.market==="rushing_yards"&&r.period==="full_game"
    ?describeDefense(d.byDefense.get(key(sc,r.opponent,"all_rushers")),cutoff,s):null;
   const defense=exactDefense?{...exactDefense,role:r.role}:fallback?{...fallback,role:"all_rushers"}:null;
   const workload=describeWorkload(history);
   profileCache.set(pk,{completedSeasons:s?aggregate(history.filter(x=>s.completed.includes(x.season)),r.line):null,
    activeSeason:s?aggregate(history.filter(x=>x.season===s.active),r.line):null,
    bySeason,recent:[5,10].map(n=>({n,...aggregate(history.slice(0,n),r.line)})),
    headToHead:aggregate(history.filter(x=>x.opponent===r.opponent),r.line),defense,workload,
    missing:[!s?"three_completed_seasons_not_verified":null,!history.length?"no_exact_prior_history":null,
     !defense?"exact_opponent_role_context_missing":null,!workload?"historical_workload_missing":null].filter(Boolean),
    records:history.length,descriptionOnly:true});
  }
  const p=profileCache.get(pk);
  const row={platform:r.platform,source:r.source,sourceClass:r.sourceClass,offerId:r.offerId,sport:r.sport,player:r.player,
    side:r.side,market:r.market,period:r.period,tier:r.tier,line:r.line,opponent:r.opponent,role:r.role??null,
    observedAt:r.observedAt,profile:p,status:p.records?"historical_context_only":"awaiting_exact_history"};
  rows.push(row);group(bookGroups,key(sameEvent,r.side,r.tier),row);
 }
 const crossApp=[];
 for(const a of bookGroups.values()){
  const pp=a.filter(x=>x.platform==="PrizePicks"),ud=a.filter(x=>x.platform==="Underdog");
  if(pp.length!==1||ud.length!==1||Math.abs(time(pp[0].observedAt)-time(ud[0].observedAt))>30*60000)continue;
  crossApp.push({player:pp[0].player,sport:pp[0].sport,market:pp[0].market,period:pp[0].period,side:pp[0].side,
   prizePicks:pp[0].line,underdog:ud[0].line,sameThreshold:pp[0].line===ud[0].line,
   bothNativeInputs:pp[0].sourceClass==="operator_native"&&ud[0].sourceClass==="operator_native",
   payoutComparable:false});
 }
 return {kind:"current_prop_research_report_v1",asOf:at,rows,crossApp,
   diagnostics:{historyRejected:h.rejected,historyConflicts:h.conflicts,defenseRejected:d.rejected,defenseConflicts:d.conflicts},
   historicalProbabilityClaimed:false,paidRequests:0};
}
const api={scope,aggregate,build};
if(typeof module==="object"&&module.exports)module.exports=api;
const doc=root?.document, panel=doc?.getElementById("rp-current-line-research");
if(!panel)return;
const q=s=>panel.querySelector(s),picker=q("[data-current-card]"),file=q("[data-current-file]"),state=q("[data-current-status]"),
 detail=q("[data-current-detail]"),output=q("[data-current-counts]"),compare=q("[data-current-cross]");
let result, revision=0;
const fmt=n=>n==null?"—":Number(n).toFixed(2);
function render(table,data){
 const body=table.tBodies[0];body.replaceChildren();
 for(const row of data){
  const tr=doc.createElement("tr");
  row.forEach((x,i)=>{const cell=doc.createElement(i===0?"th":"td"); if(!i)cell.scope="row";cell.textContent=String(x);tr.append(cell);});
  body.append(tr);
 }
 table.hidden=!data.length;
}
function selected(){
 const r=result?.rows[Number(picker.value)],p=r?.profile;
 if(!r){detail.textContent="";render(output,[]);return;}
 if(!p){detail.textContent="This offer failed the scope, evidence clock, or availability check.";render(output,[]);return;}
 detail.textContent=[r.sourceClass.replaceAll("_"," "),r.source,"Defense: "+(p.defense?
  p.defense.role.replaceAll("_"," ")+" · "+p.defense.sample+" scope-matched samples, "+fmt(p.defense.allowedPerSample)+" allowed per sample"+(p.defense.opportunityUnit?
   " and "+fmt(p.defense.allowedPerOpportunity)+" per "+p.defense.opportunityUnit:""):"unavailable"),
  "Workload: "+(p.workload?p.workload.sample+" records, "+fmt(p.workload.mean)+" "+p.workload.unit+" ("+p.workload.metric+")":"unavailable"),
  ...(p.missing.length?p.missing.map(x=>x.replaceAll("_"," ")):[])].join(" · ");
 const summarize=(label,x)=>[label,x.higher,x.tie,x.lower,x.played,x.dnp,x.missing];
 render(output,[...(p.completedSeasons?[summarize("3 completed seasons",p.completedSeasons)]:[]),
  ...(p.activeSeason?[summarize("Active season",p.activeSeason)]:[]),
  ...p.recent.map(x=>summarize("Last "+x.n,x)),summarize("Same opponent",p.headToHead),
  ...p.bySeason.map(x=>summarize(x.season,x))]);
}
picker.addEventListener("change",selected);
file.addEventListener("change",async()=>{
 const ticket=++revision;result=null;picker.replaceChildren();picker.disabled=true;selected();render(compare,[]);
 try{
  const f=file.files[0];if(!f||f.size>32e6)throw Error("Choose a research JSON file under 32 MB.");
  const parsed=JSON.parse(await f.text());
  if(ticket!==revision)return;
  const useNFL=q("[data-current-nfl]").checked&&parsed.kind==="current_prop_research_inputs_v1"&&
    parsed.offers?.some(o=>o?.sport==="NFL"&&o.market==="rushing_yards"&&o.period==="full_game"&&o.rulesId==="nfl_full_rush_yards_v1");
  if(useNFL){
   const response=await root.fetch("./data/current-prop-nfl-rush-context.json",{cache:"no-cache"});
   if(!response.ok)throw Error("Published NFL rushing context unavailable. Uncheck the NFL context option to use only the supplied file.");
   const nfl=await response.json();if(ticket!==revision)return;
   if(nfl.kind!=="current_prop_nfl_rush_context_v1"||!Array.isArray(nfl.history)||!Array.isArray(nfl.defense))throw Error("Invalid NFL rushing context.");
   parsed.history=[...list(parsed.history),...nfl.history];parsed.defense=[...list(parsed.defense),...nfl.defense];parsed.seasons={...parsed.seasons,NFL:nfl.seasons};
  }
  result=build(parsed); if(ticket!==revision)return;
  result.rows.forEach((r,i)=>{
   const o=doc.createElement("option");o.value=String(i);
   o.textContent=[r.platform,r.player,r.market,r.period,r.tier,r.side,r.line].filter(x=>x!=null).join(" · ")||"Unverified offer";
   picker.append(o);
  });
  picker.disabled=!result.rows.length;
  state.textContent=result.rows.length+" supplied offers · "+result.rows.filter(r=>r.status==="historical_context_only").length+
   " with exact history · "+result.crossApp.length+" comparable app pairs. Local inputs are not independently authenticated by this page. "+(useNFL?"Published NFL rushing form only counts games with a recorded carry. Opponent context is all rushers.":"");
  render(compare,result.crossApp.map(r=>[r.player,r.market,r.period,r.side,r.prizePicks,r.underdog]));
  selected();
 }catch(e){if(ticket===revision)state.textContent=e instanceof SyntaxError?"The file is not valid JSON.":e.message;}
});
})(typeof window==="object"?window:null);
