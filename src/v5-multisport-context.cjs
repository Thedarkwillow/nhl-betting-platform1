"use strict";
// V5-only contextual layers. No provider requests, no changes to frozen models.
// Each estimate is a pregame candidate, never an approved probability.
const opportunity=require("./v5-opportunity-research.cjs");
const REV="v5_multisport_context_v3",dt=Date.parse,finite=Number.isFinite;
const prob=x=>finite(x)&&x>=0&&x<=1,clamp=x=>Math.max(.01,Math.min(.99,x));
const digest=x=>/^[a-f0-9]{64}$/.test(x??"");
const scope=g=>JSON.stringify([g.sport,g.platform,g.tier,g.market]);
const sports=new Set(["NBA","NHL","NFL"]),mean=a=>a.reduce((s,x)=>s+x,0)/a.length;
const LIMITS={rows:300,slates:10,games:30};
const SHADOWS={
 NBA:{positionShadow:["nba_exact_starter_position_shadow_v1",x=>[x.packetSha256]],teamMatchupShadow:["verified_team_workload_matchup_shadow_v1",x=>[x.packet]],shotZoneShadow:["nba_box_reconciled_shot_zone_shadow_v1",x=>x.packets],trackingShotZoneShadow:["nba_tracking_zone_reconciled_shadow_v1",x=>x.packets]},
 NHL:{positionShadow:["nhl_exact_skater_position_shadow_v1",x=>[x.packetSha256]],teamMatchupShadow:["verified_team_workload_matchup_shadow_v1",x=>[x.packet]]},
 NFL:{positionShadow:["nfl_verified_position_workload_shadow_v1",x=>[x.gameSnapshotSha256,x.weeklyPositionsSha256]],teamMatchupShadow:["verified_team_workload_matchup_shadow_v1",x=>[x.packet]],weatherShadow:["verified_nfl_kickoff_weather_shadow_v1",x=>[x.packet]],rushEfficiencyShadow:["nfl_rush_efficiency_forward_shadow_v1",x=>x.receipts]}
};
function fromShadow(g,k){
 const x=g[k],s=g.sport==="NHL"&&g.market==="saves"&&k==="positionShadow"?
  ["nhl_confirmed_starter_saves_shadow_v1",z=>[z.starterSourceSha256]]:SHADOWS[g.sport]?.[k];
 if(!s||x?.revision!==s[0]||x.researchOnly!==true||x.approved!==false||
   !(dt(x.knownThrough)<=dt(g.asOf)&&dt(g.asOf)<dt(g.startAt)))return null;
 const ids=s[1](x),p=x.probability;
 if(!Array.isArray(ids)||!ids.length||!ids.every(digest)||!p||
   !["higher","lower","tie"].every(k=>prob(p[k]))||Math.abs(p.higher+p.lower+p.tie-1)>1e-8||p.higher+p.lower<=0)return null;
 if(x.packetReadbackAt&&!(dt(x.packetReadbackAt)<=dt(g.asOf)))return null;
 if(k==="weatherShadow"&&!(dt(x.issuedAt)<=dt(g.asOf)))return null;
 if(k==="positionShadow"&&g.sport==="NHL"&&g.market==="saves"&&x.confirmedStarter!==true)return null;
 return p.higher/(p.higher+p.lower);
}
function historyIndex(rows,{positions=null}={}){
 const m=new Map();
 for(const r of rows){
  if(!sports.has(r.sport)||r.officialFinal!==true||r.disposition==="verified_void"||!finite(r.value)||r.playerId==null||r.eventId==null||
   !(dt(r.startAt)<dt(r.availableAt)))continue;
  const k=JSON.stringify([r.sport,r.market,String(r.playerId)]),games=m.get(k)??new Map(),id=String(r.eventId),old=games.get(id);
  const signature=x=>JSON.stringify([x.value,x.startAt,x.team,x.opponent,x.venue??x.venueV2??null,x.workload??null,x.positionV2??x.position??null]);
  if(old===null||(old&&signature(old)!==signature(r)))games.set(id,null);
  else if(!old||dt(r.availableAt)<dt(old.availableAt))games.set(id,r);
  m.set(k,games);
 }
 return opportunity.attach(m,positions);
}
const venue=x=>["home","away"].includes(x.venue??x.venueV2)?(x.venue??x.venueV2):null;
const empirical=(rows,line)=>{const h=rows.filter(x=>x.value>line).length,l=rows.filter(x=>x.value<line).length;return h+l>0?(h+1)/(h+l+2):null;};
function inputs(g,c,idx,contexts){
 const out={};
 if(!sports.has(g.sport)||!finite(g.line)||!(dt(g.asOf)<dt(g.startAt))||g.playerId==null||g.eventId==null)return out;
 const add=(k,p)=>{if(prob(p))out[k]=p;};
 const raw=idx?.get(JSON.stringify([g.sport,g.market,String(g.playerId)]));
 const prior=[...(raw?.values()??[])].filter(r=>r&&String(r.eventId)!==String(g.eventId)&&dt(r.availableAt)<=dt(g.asOf)&&dt(r.startAt)<dt(g.asOf)).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
 for(const n of [5,10,20])if(prior.length>=n)add("last"+n,empirical(prior.slice(0,n),g.line));
 const opponent=g.opponent,head=prior.filter(r=>opponent&&r.opponent===opponent);
 if(head.length>=5)add("headToHead",empirical(head.slice(0,20),g.line));
 const v=venue(g);
 if(v){const same=prior.filter(r=>venue(r)===v),other=prior.filter(r=>venue(r)&&venue(r)!==v);
  if(same.length>=5&&other.length>=5)add("homeAway",empirical(same.slice(0,20),g.line));}
 // Prior player appearances are not team travel data. Use only the measured
 // rest-interval cohort; no implied travel, injury, or bench status.
 const group=d=>g.sport==="NFL"?(d<6?"short":d>9?"long":"normal"):(d<1.6?"short":d>3?"long":"normal");
 if(prior.length>=11){const cat=group((dt(g.startAt)-dt(prior[0].startAt))/86400000);
  const same=[],other=[];for(let i=0;i<prior.length-1;i++){
   const d=(dt(prior[i].startAt)-dt(prior[i+1].startAt))/86400000;if(d<=0)continue;
   (group(d)===cat?same:other).push(prior[i]);
  }if(same.length>=5&&other.length>=5)add("appearanceRest",empirical(same.slice(0,20),g.line));}
 // These candidate values are recomputed from official prior finals by the
 // frozen helper. Require evidence of actual compatible workload/opponent rows.
 if(c?.opponentJoin?.canonical==="matched"&&c.opponentRows>=10)add("opponentDefense",c.matchupAdjusted);
 if(c?.workloadRows>=5)add("measuredWorkload",c.workloadAdjusted);
 if(c?.shareGames>=5){add("workloadShare",c.workloadShare);if(c.opponentRows>=10&&c.opponentJoin?.canonical==="matched")add("workloadOpponent",c.workloadShareOpponent);}
 if(g.sport==="NFL"&&c?.snapGames>=5)add("nflSnapShare",c.snapShareFTN);
 if(g.sport==="NHL"&&c?.specialTeamsGames>=5)add("nhlStrengthExposure",c.specialTeamsExposure);
 for(const k of Object.keys(SHADOWS[g.sport]))add(k,fromShadow(g,k));
 for(const [k,p] of Object.entries(opportunity.inputs(g,idx,contexts)))add(k,p);
 if(contexts?.nbaTracking&&g.sport==="NBA")for(const [k,p] of Object.entries(contexts.nbaTracking(g,prior,contexts.nbaAvailability?.(g))))add(k,p);
 if(contexts?.nflPbp&&g.sport==="NFL")for(const [k,p] of Object.entries(contexts.nflPbp(g,prior)))add(k,p);
 return out;
}
const identity=r=>JSON.stringify([scope(r.g),String(r.g.eventId),String(r.g.playerId),r.g.line,r.g.period??null]);
function clean(rows,baseKey,before){
 const map=new Map();
 for(const r of rows){
  const g=r.g;if(!g||g.eventId==null||g.playerId==null||!prob(r.c?.[baseKey])||![0,1].includes(r.y)||
   !(dt(g.asOf)<dt(g.startAt)&&dt(g.startAt)<dt(g.officialFinalAt)&&dt(g.officialFinalAt)<before))continue;
  const k=identity(r),old=map.get(k);
  if(old===null||old&&old.y!==r.y){map.set(k,null);continue;}
  if(!old||dt(g.asOf)<dt(old.g.asOf))map.set(k,r);
 }
 return [...map.values()].filter(Boolean);
}
const counts=a=>({rows:a.length,slates:new Set(a.map(r=>r.slate)).size,games:new Set(a.map(r=>String(r.g.eventId))).size});
const enough=n=>!!n&&Object.keys(LIMITS).every(k=>n[k]>=LIMITS[k]);
const loss=(p,y)=>({brier:(p-y)**2,logLoss:-(y*Math.log(clamp(p))+(1-y)*Math.log(1-clamp(p)))});
function paired(a,baseKey,predict){
 const games=new Map();
 for(const r of a){const p=r.c[baseKey],q=predict(r);if(!prob(q))continue;
  const b=loss(p,r.y),c=loss(q,r.y),id=String(r.g.eventId),ls=games.get(id)??[];ls.push({brier:c.brier-b.brier,logLoss:c.logLoss-b.logLoss});games.set(id,ls);}
 const groups=[...games.values()];if(!groups.length)return null;
 const deltas=k=>groups.map(a=>mean(a.map(x=>x[k]))),b=deltas("brier"),l=deltas("logLoss");
 const ci=a=>{if(a.length<30)return null;const m=mean(a),se=Math.sqrt(a.reduce((s,x)=>s+(x-m)**2,0)/(a.length-1)/a.length);return [m-1.96*se,m+1.96*se];};
 return {brierDelta:mean(b),logLossDelta:mean(l),gameClusters:groups.length,brierClusterCI95:ci(b),logLossClusterCI95:ci(l)};
}
function fit(rows,baseKey,testBefore){
 const by=new Map();
 for(const r of clean(rows,baseKey,testBefore)){const key=scope(r.g);(by.get(key)??by.set(key,[]).get(key)).push(r);}
 const groups={};
 for(const [key,rs] of by){
  const slates=[...new Set(rs.map(r=>r.slate))].sort(),split=slates[Math.floor(slates.length/2)];
  const validation=rs.filter(r=>r.slate>=split),cut=validation.reduce((n,r)=>Math.min(n,dt(r.g.asOf)),Infinity);
  const training=rs.filter(r=>r.slate<split&&dt(r.g.officialFinalAt)<cut),factors={};
  for(const feature of [...new Set(rs.flatMap(r=>Object.keys(r.advanced??{})))].sort()){
   const a=training.filter(r=>prob(r.advanced?.[feature])),b=validation.filter(r=>prob(r.advanced?.[feature]));
   const tn=counts(a),vn=counts(b),result={w:0,training:tn,validation:vn,status:"insufficient_independent_sample"};
   if(enough(tn)&&enough(vn)){
    let best=0,bestLoss=0;
    for(const w of [.05,.10,.15,.20,.25,.30,.40,.50]){
     const d=paired(a,baseKey,r=>clamp((1-w)*r.c[baseKey]+w*r.advanced[feature]));
     if(d&&d.brierDelta<bestLoss){best=w;bestLoss=d.brierDelta;}
    }
    const d=paired(b,baseKey,r=>clamp((1-best)*r.c[baseKey]+best*r.advanced[feature]));
    result.validationDifference=d;
    result.status="no_independent_improvement";
    if(best>0&&d?.brierDelta<0&&d?.logLossDelta<0){result.w=best;result.status="validated_development_weight";}
   }
   factors[feature]=result;
  }
  groups[key]={factors};
 }
 return {revision:REV,limits:LIMITS,groups,researchOnly:true,approved:false};
}
function apply(base,g,advanced,weights){
 if(!prob(base)||weights?.revision!==REV)return base;
 const factors=weights.groups?.[scope(g)]?.factors??{},active=[];
 for(const [feature,p] of Object.entries(advanced??{})){
  const f=factors[feature];if(prob(p)&&f?.status==="validated_development_weight"&&finite(f.w)&&f.w>0&&f.w<=.5&&enough(f.training)&&enough(f.validation)&&f.validationDifference?.brierDelta<0&&f.validationDifference?.logLossDelta<0)active.push(f.w*(p-base));
 }
 // Equal-weight pooling of incremental changes prevents correlated historical,
 // workload and defensive candidates from being multiplied together.
 return active.length?clamp(base+mean(active)):base;
}
function report(rows,baseKey,weights){
 const result={},sets=new Map();
 for(const r of rows){if(!prob(r.c?.[baseKey]))continue;const key=scope(r.g),x=result[key]??={rows:0,withInputs:0,changed:0,coverage:{},pairedFactors:{},profileRows:0,profileSummary:{}};x.rows++;
  if(r.researchProfile){x.profileRows++;for(const k of ["rows","effectiveRows","standardDeviation","medianAbsoluteDeviation","observedPushRate","lineSensitivityHalfPoint","lineSensitivityLowerHalfPoint","lineSensitivityHigherHalfPoint","lineSensitivityLowerOnePoint","lineSensitivityHigherOnePoint","p10","p25","p75","p90"]){const v=r.researchProfile[k];if(finite(v)){const m=x.profileSummary[k]??={sum:0,rows:0};m.sum+=v;m.rows++;}}}
  const names=Object.keys(r.advanced??{});if(names.length)x.withInputs++;
  const group=sets.get(key)??sets.set(key,new Map()).get(key);
  for(const k of names){x.coverage[k]=(x.coverage[k]??0)+1;(group.get(k)??group.set(k,[]).get(k)).push(r);}
  if(Math.abs(apply(r.c[baseKey],r.g,r.advanced,weights)-r.c[baseKey])>1e-9)x.changed++;
 }
 // Each factor is compared on exactly the same held-out games as its baseline.
 // Zero eligible rows are omitted, not fabricated or interpreted as improvement.
 for(const [key,group] of sets)for(const [name,rs] of group){
  const a=clean(rs,baseKey,Infinity),f=weights?.groups?.[key]?.factors?.[name],w=f?.status==="validated_development_weight"?f.w:0;
  const ablation=w>0?a.map(r=>({...r,c:{...r.c,fullContext:apply(r.c[baseKey],r.g,r.advanced,weights)}})):[];
  result[key].pairedFactors[name]={...counts(a),rawDifference:paired(a,baseKey,r=>r.advanced[name]),weightedDifference:paired(a,baseKey,r=>clamp((1-w)*r.c[baseKey]+w*r.advanced[name])),weight:w,
   leaveOneOutDifference:paired(ablation,"fullContext",r=>apply(r.c[baseKey],r.g,Object.fromEntries(Object.entries(r.advanced).filter(([k])=>k!==name)),weights))};
 }
 for(const x of Object.values(result))for(const m of Object.values(x.profileSummary)){m.mean=m.sum/m.rows;delete m.sum;}
 return result;
}
function mergeReports(base,tierReport,at){
 const weights={...(base??{})};
 const existing=weights.advancedContext?.revision===REV?weights.advancedContext:{revision:REV,limits:LIMITS,groups:{},researchOnly:true,approved:false};
 const groups={...existing.groups};
 if(tierReport?.kind==="public_tier_challenger_research_v1"&&tierReport.researchOnly===true&&tierReport.modelApproved===false&&dt(tierReport.generatedAt)<at){
  for(const [name,data] of Object.entries(tierReport.tiers??{})){
   const expected={goblin:"goblin",demon:"demon",underdogAlternate:"native_variant"}[name],d=data?.development?.advancedWeights;
   if(!expected||d?.revision!==REV||d.approved!==false||d.researchOnly!==true)continue;
   for(const [k,v] of Object.entries(d.groups??{})){let scope;try{scope=JSON.parse(k);}catch{continue;}
    if(scope[2]===expected&&((expected==="native_variant"&&scope[1]==="Underdog")||(expected!=="native_variant"&&scope[1]==="PrizePicks")))groups[k]=v;}
  }
 }
 return {...weights,advancedContext:{...existing,groups}};
}
module.exports={conditionsOf:opportunity.conditionsOf,powerPlayMarkets:opportunity.nhlPowerPlayMarkets,powerPlayReason:opportunity.powerPlayReason,positionDefenseReason:opportunity.positionDefenseReason,REV,LIMITS,historyIndex,inputs,profile:opportunity.profile,correlationReport:opportunity.correlationReport,fit,apply,report,fromShadow,mergeReports};

