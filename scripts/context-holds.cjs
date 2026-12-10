"use strict";
// Context completeness and abstention (research only; no wagers; frozen forecasts are never modified).
// 1. snapshot: archives free ESPN injury reports for NBA, NHL and NFL (three unauthenticated requests).
// 2. decide:  for today's frozen Standard forecasts whose games have not started, writes an immutable decision doc:
//    a completeness score and a HOLD flag per forecast, using only evidence observed before the decision clock:
//      - injury/availability status of the player (ESPN report; exact name, unique in the league list, team must agree)
//      - depth of prior appearances
//      - market weakness measured on graded forecasts that finished before the decision clock
//    Pregame runs (hourly, outside protected windows) refresh holds as reports change. Grading compares held vs kept.
const {createHash}=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const PREFIX="morning/context-snapshot-v1",HOLDS="morning/context-holds-v1",FREEZES="morning/paper-cal-v1";
const SPORTS={NBA:"basketball/nba",NHL:"hockey/nhl",NFL:"football/nfl"};
const LANES=["scheduled","underdog-scheduled","deployment"];
const dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const minutePT=t=>{const h=Number(dayClock(t).hour);return h*60+Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",minute:"2-digit"}).format(new Date(t)));};
const protectedWindow=t=>{const m=minutePT(t);return (m>=350&&m<=460)||(m>=530&&m<=640);};
// Hold-worthy availability: anything short of a clean status. "Probable" is kept.
const RISK=/out|doubtful|questionable|day.to.day|game.time|suspend|inactive|injured reserve|\bir\b/i;
function parseInjuries(payload,observedAt){
 if(!Array.isArray(payload?.injuries))throw Error("injury_contract");
 const rows=[];
 for(const g of payload.injuries)for(const r of g?.injuries??[]){
  const name=r.athlete?.displayName||[r.athlete?.firstName,r.athlete?.lastName].filter(Boolean).join(" ");
  const status=String(r.status??"").trim();if(!name||!status)continue;
  if(r.date&&dt(r.date)>dt(observedAt)+60000)continue;
  rows.push({name,team:String(r.athlete?.team?.abbreviation??g.abbreviation??"").toUpperCase()||null,status,reportedAt:r.date??null});
 }
 return rows;
}
async function snapshot(a,{client=fetch,now=()=>Date.now(),label}){
 const t=now(),{date}=dayClock(t),out={};
 for(const [sport,path] of Object.entries(SPORTS)){
  try{
   const r=await client("https://site.api.espn.com/apis/site/v2/sports/"+path+"/injuries",{headers:{accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(20000)});
   if(!r.ok)throw Error("http");
   const observedAt=new Date(now()).toISOString(),rows=parseInjuries(await r.json(),observedAt);
   const key=PREFIX+"/"+date+"/"+label+"/injuries-"+sport+".json";
   await immutable(a,key,Buffer.from(JSON.stringify({kind:"restricted_injury_snapshot_v1",sport,date,label,observedAt,source:"ESPN injuries",rows})+"\n"));
   out[sport]={status:"archived",rows:rows.length};
  }catch(e){out[sport]={status:/^(injury_contract|immutable_)/.test(e.message)?e.message:"unavailable"};}
 }
 return out;
}
const LABELS=()=>["06","09",...Array.from({length:24},(_,h)=>"pregame-"+String(h).padStart(2,"0"))];
async function latestSnapshots(a,date,before){
 const by={};
 for(const label of LABELS())for(const sport of Object.keys(SPORTS)){
  const b=await a.read(PREFIX+"/"+date+"/"+label+"/injuries-"+sport+".json",{missingOk:true});if(!b)continue;
  const d=JSON.parse(b);if(dt(d.observedAt)<=before&&(!by[sport]||dt(d.observedAt)>dt(by[sport].observedAt)))by[sport]=d;
 }
 return by;
}
function statusOf(snap,name,team,teamAliases){
 if(!snap)return {status:"no_report",known:false};
 const hits=snap.rows.filter(r=>norm(r.name)===norm(name));
 if(!hits.length)return {status:"not_listed",known:true,observedAt:snap.observedAt};
 if(hits.length>1)return {status:"ambiguous",known:false};
 const h=hits[0];if(h.team&&teamAliases.length&&!teamAliases.includes(norm(h.team)))return {status:"team_mismatch",known:false};
 return {status:h.status,known:true,observedAt:snap.observedAt};
}
function weakMarkets(graded,before){
 const m=new Map();
 for(const r of graded){if(r.tier!=="standard"||!["higher","lower"].includes(r.outcome)||!(dt(r.officialFinalAt)<before))continue;
  const p=r.probability,ph=p&&(p.higher+p.lower)>0?p.higher/(p.higher+p.lower):null;if(ph==null)continue;
  const k=r.sport+"|"+r.market,x=m.get(k)??{n:0,b:0,hits:0};const y=r.outcome==="higher"?1:0;x.n++;x.b+=(ph-y)**2;if((ph>0.5)===(y===1))x.hits++;m.set(k,x);}
 const weak=new Set();
 for(const [k,x] of m)if(x.n>=60&&x.b/x.n>=0.27&&x.hits/x.n<0.47)weak.add(k);
 return {weak,markets:Object.fromEntries([...m].map(([k,x])=>[k,{n:x.n,brier:Math.round(x.b/x.n*1e4)/1e4,hit:Math.round(x.hits/x.n*1e4)/1e4}]))};
}
function assess(row,{injury,priorAppearances,weak}){
 const checks={identity:true,availability:injury.known?!RISK.test(injury.status):null,history:priorAppearances>=10,market:!weak};
 const known=Object.values(checks).filter(v=>v!==null),score=known.filter(Boolean).length/4;
 const reasons=[];if(checks.availability===false)reasons.push("availability_risk");if(checks.availability===null)reasons.push("availability_unknown");
 if(!checks.history)reasons.push("thin_history");if(!checks.market)reasons.push("weak_market");
 return {score:Math.round(score*100)/100,hold:checks.availability===false||!checks.market||!checks.history,reasons};
}
async function frozenRows(a,date){
 const {verifyRead}=require("./morning-paper-research.cjs"),rows=[];
 for(const slot of ["06","09"])for(const sport of Object.keys(SPORTS))for(const lane of LANES){
  const base=[FREEZES,date,slot,sport,lane].join("/"),rb=await a.read(base+"/receipt.json",{missingOk:true});if(!rb)continue;
  const r=JSON.parse(rb),fb=await a.read(base+"/frames/"+r.digest+".json",{missingOk:true});if(!fb||sha(fb)!==r.digest)continue;
  const f=JSON.parse(fb);if(!verifyRead(f,r)||f.tierMode==="alternate")continue;rows.push(...f.rows.filter(x=>x.tier==="standard"));
 }
 return rows;
}
async function decide(a,{now=()=>Date.now(),identities,graded=[],label}){
 const t=now(),{date}=dayClock(t),rows=(await frozenRows(a,date)).filter(r=>dt(r.startAt)>t+30*60000);
 if(!rows.length)return {status:"no_open_frozen_rows",date};
 const snaps=await latestSnapshots(a,date,t),{weak,markets}=weakMarkets(graded,t),cache=new Map(),decisions=[],counts={rows:rows.length,held:0,availabilityRisk:0,availabilityUnknown:0,thinHistory:0,weakMarket:0};
 for(const r of rows){
  const ck=r.sport+"|"+r.asOf;if(!cache.has(ck))cache.set(ck,await identities(r.asOf,r.sport).catch(()=>[]));
  const ev=cache.get(ck).find(e=>String(e.eventId)===String(r.eventId)),p=ev?.roster?.find(x=>String(x.playerId)===String(r.playerId));
  const team=ev?.teams?.find(x=>x.code===r.team),aliases=team?[team.code,...(team.aliases??[])].map(norm):[];
  const injury=p?statusOf(snaps[r.sport],p.name,r.team,aliases):{status:"identity_name_unavailable",known:false};
  const a1=assess(r,{injury,priorAppearances:r.priorAppearances,weak:weak.has(r.sport+"|"+r.market)});
  if(a1.hold)counts.held++;if(a1.reasons.includes("availability_risk"))counts.availabilityRisk++;if(a1.reasons.includes("availability_unknown"))counts.availabilityUnknown++;
  if(a1.reasons.includes("thin_history"))counts.thinHistory++;if(a1.reasons.includes("weak_market"))counts.weakMarket++;
  decisions.push({platform:r.platform,sport:r.sport,slot:r.slot,offerId:r.offerId,asOf:r.asOf,startAt:r.startAt,market:r.market,injuryStatus:injury.status,injuryObservedAt:injury.observedAt??null,...a1});
 }
 const doc=Buffer.from(JSON.stringify({kind:"restricted_context_holds_v1",date,label,decidedAt:new Date(t).toISOString(),
  evidence:Object.fromEntries(Object.entries(snaps).map(([s,d])=>[s,d.observedAt])),weakMarkets:[...weak],marketEvidence:markets,decisions})+"\n");
 await immutable(a,HOLDS+"/"+date+"/"+label+"-"+sha(doc).slice(0,16)+".json",doc);
 // Append-only index so readers can find decision docs without a list API.
 for(let i=0;i<200;i++){if(await a.putIfAbsent(HOLDS+"/"+date+"/index/"+i+".json",Buffer.from(JSON.stringify({key:HOLDS+"/"+date+"/"+label+"-"+sha(doc).slice(0,16)+".json",digest:sha(doc),decidedAt:new Date(t).toISOString()})+"\n")))break;}
 return {status:"holds_frozen",date,label,...counts,weakMarkets:weak.size};
}
async function readHolds(a,date){
 const out=[];for(let i=0;i<200;i++){const b=await a.read(HOLDS+"/"+date+"/index/"+i+".json",{missingOk:true});if(!b)break;const x=JSON.parse(b);const d=await a.read(x.key,{missingOk:true});if(d&&sha(d)===x.digest)out.push(JSON.parse(d));}
 return out;
}
async function main(){
 const a=archiveFrom(process.env),mode=process.argv[2]??"pregame",t=Date.now();
 if(protectedWindow(t)){console.log(JSON.stringify({status:"protected_window_skip"}));return;}
 const m=minutePT(t),label=mode==="precapture"?(m<348?"06":m<528&&m>=480?"09":null):"pregame-"+dayClock(t).hour;
 if(!label){console.log(JSON.stringify({status:"outside_precapture_slot"}));return;}
 const snap=await snapshot(a,{label});
 let decision={status:"skipped_precapture"};
 if(mode!=="precapture"){
  const {build}=require("./build-current-prop-identity-context.cjs"),{ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
  const identities=async(at,sport)=>(await require("./current-independent-identity.cjs").asOfIdentity(a,at,{local:()=>build(ROOT,at,{sport}).events})).events;
  let graded=[];try{graded=(await require("./publish-paper-grade-performance.cjs").load(a,{lookbackDays:21})).rows;}catch{}
  decision=await decide(a,{identities,graded,label});
 }
 console.log(JSON.stringify({snapshot:snap,decision}));
}
module.exports={parseInjuries,statusOf,assess,weakMarkets,decide,snapshot,readHolds,latestSnapshots,RISK,protectedWindow};
if(require.main===module)main().catch(e=>{console.error(JSON.stringify({status:"context_holds_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
