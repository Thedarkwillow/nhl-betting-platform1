"use strict";
// Model-only frozen challenger. Inputs are independent, exact-market, past-only.
// Equal-family linear pooling avoids multiplying overlapping matchup adjustments.
const crypto=require("node:crypto");
const {scaleMass}=require("./morning-prop-market-history.cjs");
const {compareByGame}=require("../scripts/prospective-game-comparison.cjs");
const REV="independent_parity_context_shadow_v1";
const dt=x=>typeof x==="string"&&/(Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const sha=x=>crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex");
const keys=["higher","lower","tie"];
const mass=p=>p&&keys.every(k=>Number.isFinite(p[k])&&p[k]>=0&&p[k]<=1)&&Math.abs(keys.reduce((s,k)=>s+p[k],0)-1)<1e-8;
const mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
function pool(a){return Object.fromEntries(keys.map(k=>[k,mean(a.map(p=>p[k]))]));}
const clockOK=(x,at)=>Number.isFinite(dt(x))&&dt(x)<=dt(at);
function historyIndex(rows,at){
 const index=new Map();
 for(const r of rows){
  if(r.officialFinal!==true||r.disposition==="verified_void"||!Number.isSafeInteger(r.value)||
   !(dt(r.startAt)<dt(r.availableAt)&&dt(r.availableAt)<=dt(at))||
   ![r.sport,r.market,r.playerId,r.eventId].every(x=>typeof x==="string"&&x))continue;
  const k=JSON.stringify([r.sport,r.market,r.playerId]),m=index.get(k)??new Map(),old=m.get(r.eventId);
  const semantic=x=>JSON.stringify([x.value,x.startAt,x.opponent??null,x.workload??null,x.season??null]);
  if(old===undefined)m.set(r.eventId,r);
  else if(old===null||semantic(old)!==semantic(r))m.set(r.eventId,null);
  else if(dt(r.availableAt)<dt(old.availableAt))m.set(r.eventId,r);
  index.set(k,m);
 }
 return index;
}
function past(index,o,at){
 return [...(index.get(JSON.stringify([o.sport,o.market,o.playerId]))?.values()??[])].filter(r=>r&&r.eventId!==o.eventId&&
  dt(r.startAt)<dt(at)&&dt(r.availableAt)<=dt(at)).sort((a,b)=>dt(b.startAt)-dt(a.startAt)||a.eventId.localeCompare(b.eventId));
}
function empirical(a,line){
 const p={higher:1,lower:1,tie:Number.isInteger(line)?.25:0};
 for(const r of a)p[r.value>line?"higher":r.value<line?"lower":"tie"]++;
 const n=keys.reduce((s,k)=>s+p[k],0);return Object.fromEntries(keys.map(k=>[k,p[k]/n]));
}
function summary(a,line){
 return {n:a.length,mean:a.length?mean(a.map(r=>r.value)):null,higher:a.filter(r=>r.value>line).length,
  lower:a.filter(r=>r.value<line).length,tie:a.filter(r=>r.value===line).length};
}
const spec={
 NFL:{positionShadow:["nfl_verified_position_workload_shadow_v1",x=>[x.gameSnapshotSha256,x.weeklyPositionsSha256]],teamMatchupShadow:["verified_team_workload_matchup_shadow_v1",x=>[x.packet]],weatherShadow:["verified_nfl_kickoff_weather_shadow_v1",x=>[x.packet]],rushEfficiencyShadow:["nfl_rush_efficiency_forward_shadow_v1",x=>x.receipts]},
 NBA:{positionShadow:["nba_exact_starter_position_shadow_v1",x=>[x.packetSha256]],teamMatchupShadow:["verified_team_workload_matchup_shadow_v1",x=>[x.packet]],shotZoneShadow:["nba_box_reconciled_shot_zone_shadow_v1",x=>x.packets]},
 NHL:{positionShadow:["nhl_exact_skater_position_shadow_v1",x=>[x.packetSha256]],teamMatchupShadow:["verified_team_workload_matchup_shadow_v1",x=>[x.packet]]}
};
function specialist(o,name,at,{archivedTiers=false}={}){
 const x=o[name];let s=o.sport==="NHL"&&o.market==="saves"&&name==="positionShadow"?
  ["nhl_confirmed_starter_saves_shadow_v1",x=>[x.starterSourceSha256]]:spec[o.sport]?.[name];
 // Tracking zones are a different coordinate frame, never combined with
 // legacy geometric zones. Only the archived research lane may use them.
 const tracking=archivedTiers&&o.sport==="NBA"&&name==="shotZoneShadow"&&x?.revision==="nba_tracking_zone_reconciled_shadow_v1";
 if(tracking){
  if(x.coordinateFrame!=="propline_nba_tracking_zones_v1"||x.knownThrough!==at||
   ![[x.playerGames,8],[x.opponentGames,5],[x.referenceGames,20]].every(([n,min])=>Number.isSafeInteger(n)&&n>=min)||
   !mass(x.neutralProbability)||!Array.isArray(x.zones)||!x.zones.length)return null;
  s=["nba_tracking_zone_reconciled_shadow_v1",x=>x.packets];
 }
 // Complete recent official game sample fallback is available ONLY to the
 // all-tier archived trial, never to the frozen Standard candidate.
 const recentNhl=archivedTiers&&o.sport==="NHL"&&name==="teamMatchupShadow"&&x?.revision==="nhl_reconciled_game_team_matchup_shadow_v1";
 if(recentNhl){
  if(x.scope!=="complete_reconciled_non_shootout_game_sample"||!["goals","sog"].includes(o.market)||
   ![[x.ownGames,5],[x.opponentGames,5],[x.referenceGames,20],[x.modelGames,7]].every(([n,min])=>Number.isSafeInteger(n)&&n>=min))return null;
  s=["nhl_reconciled_game_team_matchup_shadow_v1",x=>[x.packet]];
 }
 if(!s||!x||x.revision!==s[0]||x.researchOnly!==true||x.approved!==false||!clockOK(x.knownThrough,at)||!mass(x.probability))return null;
 const ids=s[1](x);
 if(!Array.isArray(ids)||!ids.length||!ids.every(digest))return null;
 if(x.packetReadbackAt&&!clockOK(x.packetReadbackAt,at))return null;
 if(name==="shotZoneShadow"&&!(o.sport==="NBA"&&["points","threePointersMade"].includes(o.market)))return null;
 if(name==="weatherShadow"&&(o.sport!=="NFL"||!clockOK(x.issuedAt,at)))return null;
 if(name==="rushEfficiencyShadow"&&!["rushing_yards","rushing_attempts"].includes(o.market))return null;
 if(o.sport==="NHL"&&o.market==="saves"&&name==="positionShadow"&&x.confirmedStarter!==true)return null;
 return {name,revision:x.revision,knownThrough:x.knownThrough,digests:[...new Set(ids)].sort(),probability:x.probability,...(tracking?{coordinateFrame:x.coordinateFrame,neutralProbability:x.neutralProbability,playerGames:x.playerGames,opponentGames:x.opponentGames,referenceGames:x.referenceGames}:{}),...(recentNhl?{scope:x.scope,ownGames:x.ownGames,opponentGames:x.opponentGames,referenceGames:x.referenceGames,modelGames:x.modelGames}:{})};
}
function statusEvidence(x,at){
 if(!x)return {status:"unknown",positiveParticipationVerified:false};
 const status=String(x.status??"").toLowerCase();
 if(!["out","doubtful","questionable","probable","available","active","conflict","inactive"].includes(status)||!clockOK(x.reportedAt,at)||!digest(x.receiptDigest))return {status:"unknown",positiveParticipationVerified:false};
 return {status,reportedAt:x.reportedAt,digest:x.receiptDigest,positiveParticipationVerified:x.positiveParticipationVerified===true};
}
function candidate(o,index,at,status=null,{archivedTiers=false}={}){
 if(!spec[o.sport]||o.period!=="full_game"||!(o.tier==="standard"||archivedTiers&&(["goblin","demon","native_variant"].includes(o.tier)||o.tier==="provider_unclassified"&&o.provider==="The Odds API"))||!mass(o.probability)||
  !(dt(at)<=dt(o.asOf)&&dt(o.asOf)<dt(o.startAt)))return null;
 const h=past(index,o,at);if(h.length<7)return null;
 const long=h.slice(0,80),h2h=long.filter(r=>r.opponent===o.opponent),recent=h.slice(0,20);
 const availability=statusEvidence(status,at),missing=[];
 if(["out","doubtful","conflict","inactive"].includes(availability.status))return {revision:REV,status:"withheld_official_status",availability,knownThrough:at,approved:false,researchOnly:true};
 const components=[{name:"incumbent",probability:o.probability}];
 // Long history and H2H are independently shrunk toward the recent baseline.
 const historical=empirical(long,o.line);
 const w=Math.min(.35,Math.max(0,(long.length-20)/120));
 const hist=Object.fromEntries(keys.map(k=>[k,(1-w)*o.probability[k]+w*historical[k]]));
 let historyProbability=hist;
 if(h2h.length>=5){
  const h2hWeight=Math.min(.25,h2h.length/(h2h.length+25)),hp=empirical(h2h,o.line);
  historyProbability=Object.fromEntries(keys.map(k=>[k,(1-h2hWeight)*hist[k]+h2hWeight*hp[k]]));
 }else missing.push("compatible_head_to_head");
 components.push({name:"history",probability:historyProbability});
 // Recent workload is an historical proxy, not a verified future assignment.
 const units=new Set(recent.map(r=>r.workload?.unit).filter(Boolean)),unit=units.size===1?[...units][0]:null;
 const work=unit?recent.filter(r=>r.workload?.unit===unit&&Number.isFinite(r.workload.value)&&r.workload.value>0):[];
 let workload=null;
 if(work.length>=12&&work.slice(0,5).length===5){
  const current=mean(work.slice(0,5).map(r=>r.workload.value)),base=mean(work.map(r=>r.workload.value));
  if(base>0){
   const factor=Math.max(.85,Math.min(1.15,current/base));
   workload={unit,n:work.length,recentMean:current,historyMean:base,factor,projectionVerified:false,probability:scaleMass(work,o.line,factor)};
  }
 }
 if(!workload)missing.push("compatible_workload_history");
 const verified=Object.keys(spec[o.sport]).map(k=>specialist(o,k,at,{archivedTiers})).filter(Boolean);
 const find=k=>verified.find(x=>x.name===k);
 // Context family: position, team, shot, and rushing efficiency overlap.
 // Pool those forecasts rather than multiplying their scaling factors.
 const matchup=verified.filter(x=>x.name!=="weatherShadow");
 const weather=find("weatherShadow");
 if(matchup.length)components.push({name:"matchup",probability:pool(matchup.map(x=>x.probability))});
 else missing.push("verified_matchup_forecast");
 // Use workload only as an alternative family when no specialist already models it.
 if(workload&&!matchup.length)components.push({name:"historical_workload",probability:workload.probability});
 if(weather)components.push({name:"weather",probability:weather.probability});
 if(o.sport==="NBA"&&["points","threePointersMade","pra","pr","pa"].includes(o.market)&&!find("shotZoneShadow"))missing.push("market_specific_shot_zone");
 if(!availability.positiveParticipationVerified&&!(o.sport==="NHL"&&o.market==="saves"&&o.positionShadow?.confirmedStarter===true&&find("positionShadow")))missing.push("positive_pregame_participation");
 const signature=components.map(x=>x.name).join("+")+"|"+verified.map(x=>x.name).sort().join("+");
 return {revision:REV,status:"paper_challenger",knownThrough:at,researchOnly:true,approved:false,modelCalibrated:false,
  probability:pool(components.map(x=>x.probability)),signature,components,verifiedSpecialists:verified,
  history:{all:summary(h,o.line),last5:summary(h.slice(0,5),o.line),last10:summary(h.slice(0,10),o.line),last15:summary(h.slice(0,15),o.line),last20:summary(recent,o.line),long:summary(long,o.line),headToHead:summary(h2h,o.line),historyDigest:sha(long.map(r=>[r.eventId,r.value,r.startAt,r.availableAt,r.opponent??null,r.workload??null]))},
  workload,availability,missing,liveRecommendationEligible:false};
}
function evaluate(rows){
 const groups=new Map(),outcomes=["higher","lower","tie"];
 for(const r of rows){
  const x=r.parityContextShadow;
  if(x?.revision!==REV||x.status!=="paper_challenger"||!mass(x.probability)||!mass(r.probability)||!mass(r.baseline)||
   !clockOK(x.knownThrough,r.asOf)||!(dt(r.asOf)<dt(r.startAt)&&dt(r.startAt)<dt(r.officialFinalAt))||
   !outcomes.includes(r.outcome)||typeof x.signature!=="string")continue;
  const k=x.signature,a=groups.get(k)??[];a.push(r);groups.set(k,a);
 }
 const brier=(p,y)=>keys.reduce((s,k)=>s+(p[k]-Number(k===y))**2,0);
 const log=(p,y)=>-Math.log(Math.max(1e-15,p[y]));
 const cond=p=>p.higher/(p.higher+p.lower);
 return [...groups].map(([signature,a])=>{
  const games=new Map();
  for(const r of a){
   const g=games.get(r.eventId)??{n:0,cb:0,cl:0,ib:0,il:0,bb:0,bl:0};g.n++;
   for(const [prefix,p] of [["c",r.parityContextShadow.probability],["i",r.probability],["b",r.baseline]]){g[prefix+"b"]+=brier(p,r.outcome);g[prefix+"l"]+=log(p,r.outcome);}
   games.set(r.eventId,g);
  }
  const m=k=>mean([...games.values()].map(g=>g[k]/g.n));
  const binary=a.filter(r=>r.outcome!=="tie"&&[r.parityContextShadow.probability,r.probability,r.baseline].every(p=>p.higher+p.lower>0));
  const pair=k=>compareByGame(binary.map(r=>({gameId:r.eventId,outcome:Number(r.outcome==="higher"),candidate:cond(r.parityContextShadow.probability),benchmark:cond(r[k])})));
  return {signature,rows:a.length,distinctGames:games.size,ties:a.filter(r=>r.outcome==="tie").length,
   allOutcomeGameWeighted:{candidate:{brier:m("cb"),logLoss:m("cl")},incumbent:{brier:m("ib"),logLoss:m("il")},historyBaseline:{brier:m("bb"),logLoss:m("bl")}},
   againstIncumbent:binary.length?pair("probability"):null,againstHistory:binary.length?pair("baseline"):null,approved:false};
 });
}
// Separate archival trial revision; never pass these rows into the frozen Standard grader.
const ARCHIVED_REV="independent_all_tier_context_archive_v1";
function archivedCandidate(o,index,at,status=null){
 const x=candidate({...o,asOf:at,probability:o.estimatedOutcomeMass},index,at,status,{archivedTiers:true});
 return x?{...x,revision:ARCHIVED_REV,archivalOnly:true,prospectiveFreeze:false,liveRecommendationEligible:false}:null;
}
// Independent same-row component tests on actual pregame frozen predictions.
// No reconstruction of late evidence, no model selection and no archived trial rows.
function evaluateComponents(rows){
 const groups=new Map();
 for(const r of rows){
  const x=r.parityContextShadow;
  if(x?.revision!==REV||x.status!=="paper_challenger"||!mass(r.probability)||!mass(r.baseline)||!clockOK(x.knownThrough,r.asOf)||
   !(dt(r.asOf)<dt(r.startAt)&&dt(r.startAt)<dt(r.officialFinalAt))||!keys.includes(r.outcome))continue;
  const arms=[...(x.components??[]).filter(c=>["history","historical_workload"].includes(c.name)),
   ...(x.verifiedSpecialists??[]).filter(c=>clockOK(c.knownThrough,r.asOf)&&Array.isArray(c.digests)&&c.digests.length&&c.digests.every(digest))];
  for(const arm of arms){
   if(!mass(arm.probability)||!mass(x.probability))continue;
   const k=JSON.stringify([r.sport,r.market,r.tier,arm.name]),g=groups.get(k)??new Map();
   const id=JSON.stringify([r.eventId,r.playerId,r.line]),old=g.get(id);
   const v={eventId:r.eventId,actual:r.outcome,incumbent:r.probability,baseline:r.baseline,challenger:arm.probability};
   if(!g.has(id))g.set(id,v);else if(!old||JSON.stringify(old)!==JSON.stringify(v))g.set(id,null);
   groups.set(k,g);
  }
 }
 return [...groups].flatMap(([k,g])=>{
  const a=[...g.values()].filter(Boolean);if(!a.length)return [];
  const games=new Map();
  for(const r of a){
   const v=games.get(r.eventId)??{n:0,incumbentBrier:0,incumbentLog:0,baselineBrier:0,baselineLog:0,challengerBrier:0,challengerLog:0};v.n++;
   for(const name of ["incumbent","baseline","challenger"]){
    const p=r[name];v[name+"Brier"]+=keys.reduce((n,z)=>n+(p[z]-Number(z===r.actual))**2,0);
    v[name+"Log"]-=Math.log(Math.max(1e-15,p[r.actual]));
   }games.set(r.eventId,v);
  }
  const meanKey=k=>mean([...games.values()].map(v=>v[k]/v.n));
  const [sport,market,tier,feature]=JSON.parse(k);
  return [{sport,market,tier,feature,decisions:a.length,distinctGames:games.size,ties:a.filter(r=>r.actual==="tie").length,
   scores:Object.fromEntries(["incumbent","baseline","challenger"].map(n=>[n,{brier:meanKey(n+"Brier"),logLoss:meanKey(n+"Log")}])) ,
   minimumSampleMet:a.length>=100&&games.size>=30,approved:false}];
 });
}
module.exports={REV,ARCHIVED_REV,historyIndex,candidate,archivedCandidate,evaluate,evaluateComponents};
