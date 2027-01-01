"use strict";
// Detached research-only projection: verified expected starter claims may
// support a measured historical role comparison, not confirmed participation,
// qualification, a current lineup score, or a model weight.
const M=require("./lineup-conditioned-research.cjs"),dt=Date.parse,H=3600000;
const hash=x=>/^[a-f0-9]{64}$/.test(x??""),key=(...x)=>JSON.stringify(x);
const pid=x=>typeof x==="string"&&/^[1-9]\d*$/.test(x)&&Number.isSafeInteger(Number(x));
const mean=a=>a.reduce((n,x)=>n+x,0)/a.length;
const adverse=x=>["out","doubtful","questionable","conflict","inactive"].includes(x?.kind);
// A first unmet prerequisite is recorded once per exact offer, also within
// the subset with an independently reconciled historical starter/bench contrast.
const DISPOSITIONS=["NoVerifiedExpectedFive","PlayerNotExpectedStarter","Adverse","InsufficientMinutes","InsufficientStarterSamples","InsufficientBenchSamples","EstimateUnverified","Projected"];
const COUNT_KEYS=["offers","exactIdentityOffers","historicalMinutesOffers","historicalRoleMatchedOffers","historicalStarterBenchSupportedOffers","historicalStarterSamples","historicalBenchSamples","projectedStarterOffers","adverseOrConflictingOffers","measuredHistoryOffers","starterBenchSupportedOffers","projectedMinutesOffers","projectedMinutesChangedOffers","starterSamples","benchSamples",...DISPOSITIONS.map(k=>"projection"+k),...DISPOSITIONS.map(k=>"historicalContrast"+k)];
function audit({board,offers=[],events=[],history=[],historyRoles=[],projectedRows=[],listedRows=null,claimsFor=()=>[]}){
 const listed=Array.isArray(listedRows);
 const at=board.observedAt,byEvent=new Map(),groups=new Map(),five=new Map(),players=new Map(),byGroup={};
 const totals=Object.fromEntries(COUNT_KEYS.map(k=>[k,0]));
 if(board.sport!=="NBA"||!Number.isFinite(dt(at)))return null;
 // Only the same independently proven current event and roster; no fuzzy
 // name, team-date or inferred bench/active status from omission.
 for(const e of events){
  if(e.sport!=="NBA"||!/^\d+$/.test(String(e.eventId))||!Number.isSafeInteger(Number(e.eventId))||!(dt(e.observedAt)<=dt(at)&&dt(at)<dt(e.startAt)-900000)||e.teams?.length!==2||new Set(e.teams.map(t=>t.code)).size!==2||
    !Array.isArray(e.roster)||!Array.isArray(e.identityProofs)||e.identityProofs.length<2||!e.identityProofs.every(hash)||new Set(e.identityProofs).size<2)continue;
  const id=String(e.eventId);byEvent.set(id,byEvent.has(id)?null:e);
 }
 for(const q of listed?listedRows:projectedRows){
  const e=byEvent.get(String(q.eventId));
  const validSource=listed?q.kind==="espn_listed_starter"&&q.source==="ESPN"&&q.role==="starter"&&q.researchOnly===true&&q.officialParticipationVerified===false&&hash(q.sourceDigest)&&q.team!==q.opponent&&e?.teams.some(t=>t.code===q.opponent):
    q.providerStatus==="expected"&&q.providerRole==="starter"&&q.positivePregameRosterVerified===false&&q.positiveParticipationVerified===false&&Array.isArray(q.identityDigests)&&q.identityDigests.every(hash)&&new Set(q.identityDigests).size>=2&&dt(q.reportedAt)<=dt(q.observedAt);
  if(!e||q.sport!=="NBA"||!validSource||
    !pid(q.playerId)||!hash(q.digest)||dt(q.startAt)!==dt(e.startAt)||!(dt(q.observedAt)<=dt(q.retainedAt)&&dt(q.retainedAt)<=dt(at)&&dt(at)-dt(q.retainedAt)<=75*60000)||
    !e.teams.some(t=>t.code===q.team)||
    e.roster.filter(p=>String(p.playerId)===q.playerId).length!==1||!e.roster.some(p=>String(p.playerId)===q.playerId&&p.team===q.team))continue;
  const k=key(String(q.eventId),q.team,dt(q.startAt)),rows=groups.get(k)??[];rows.push(q);groups.set(k,rows);
 }
 for(const [k,rows] of groups){
  if(rows.length!==5||new Set(rows.map(q=>q.playerId)).size!==5||new Set(rows.map(q=>q.digest)).size!==1)continue;
  five.set(k,rows);
 }
 // Coverage is independently measured on current exact offer identities,
 // even if no expected five has been published. The projection gate below
 // still requires that five and an adverse-free current claim.
 const eligibleOffer=o=>o.sport==="NBA"&&o.period==="full_game"&&typeof o.market==="string"&&/^[A-Za-z0-9_]{1,48}$/.test(o.market)&&["standard","goblin","demon","native_variant","alternate"].includes(o.tier)&&["PrizePicks","Underdog"].includes(o.platform??board.platform);
 const exactIdentity=o=>{
  const e=byEvent.get(String(o.eventId));
  return !!e&&pid(o.playerId)&&dt(e.startAt)===dt(o.startAt)&&o.team!==o.opponent&&e.teams.some(t=>t.code===o.team)&&e.teams.some(t=>t.code===o.opponent)&&
   e.roster.filter(p=>String(p.playerId)===o.playerId).length===1&&e.roster.some(p=>String(p.playerId)===o.playerId&&p.team===o.team);
 };
 for(const o of offers)if(eligibleOffer(o)&&exactIdentity(o))players.set(o.playerId,true);
 // Index only already-loaded official final points rows for these players;
 // retain cross-team conflicting rows for the existing exact index quarantine.
 const bounded=history.filter(r=>r.sport==="NBA"&&r.market==="points"&&players.has(r.playerId));
 const ix=M.index(bounded,at,"NBA"),roles=new Map();
 for(const r of historyRoles){
  if(!hash(r.digest)||!(dt(r.startAt)<dt(r.retainedAt)&&dt(r.retainedAt)<=dt(at))||!Array.isArray(r.starterIds)||r.starterIds.length!==5||new Set(r.starterIds).size!==5||!r.starterIds.every(pid))continue;
  const k=key(String(r.eventId),r.team,dt(r.startAt)),old=roles.get(k);
  if(!roles.has(k))roles.set(k,r);
  else if(!old||key(old.starterIds.slice().sort())!==key(r.starterIds.slice().sort()))roles.set(k,null);
 }
 const samples=new Map(),sample=(o)=>{
  const k=key(o.playerId,o.team);if(samples.has(k))return samples.get(k);
  const rows=(ix.byPlayer.get(key(o.playerId,"points",o.team))??[]).filter(r=>r.workload?.unit==="minutes"&&Number.isFinite(r.workload.value)&&r.workload.value>0).slice(0,82);
  const start=[],bench=[];
  for(const r of rows){const h=roles.get(key(String(r.eventId),r.team,dt(r.startAt)));if(h)(h.starterIds.includes(o.playerId)?start:bench).push(r.workload.value);}
  const result={recent:rows.length,starter:start.length,bench:bench.length};
  if(rows.length>=10&&start.length>=3&&bench.length>=3){
   const base=mean(rows.slice(0,20).map(r=>r.workload.value)),expected=base+start.length/(start.length+8)*(mean(start)-base);
   if(Number.isFinite(expected)&&expected>0){result.expected=expected;result.changed=Math.abs(expected-base)>1e-8;}
  }
  samples.set(k,result);return result;
 };
 for(const o of offers){
  // All counts are per unsided original offer, never per sportsbook quote.
  if(!eligibleOffer(o))continue;
  const platform=o.platform??board.platform;
  const group=key(platform,"NBA",o.tier,o.market),g=byGroup[group]??=Object.fromEntries(Object.keys(totals).map(k=>[k,0])),add=(k,n=1)=>{g[k]+=n;totals[k]+=n;};add("offers");
  if(!exactIdentity(o))continue;
  add("exactIdentityOffers");
  const v=sample(o);
  if(v.recent>=10)add("historicalMinutesOffers");
  if(v.starter+v.bench>0)add("historicalRoleMatchedOffers");
  const contrast=v.starter>=3&&v.bench>=3;
  const disposition=k=>{add("projection"+k);if(contrast)add("historicalContrast"+k);};
  if(contrast)add("historicalStarterBenchSupportedOffers");
  add("historicalStarterSamples",v.starter);add("historicalBenchSamples",v.bench);
  const q=five.get(key(String(o.eventId),o.team,dt(o.startAt)));
  if(!q){disposition("NoVerifiedExpectedFive");continue;}
  if(!q.some(x=>x.playerId===o.playerId)){disposition("PlayerNotExpectedStarter");continue;}
  add("projectedStarterOffers");
  const claims=claimsFor(o)??[];
  if(q.some(x=>claims.some(c=>c.team===x.team&&c.playerId===x.playerId&&(adverse(c)||listed&&c.kind==="nba_not_listed_starter")))||listed&&claims.some(c=>c.team===o.team&&c.kind==="nba_published_starter"&&!q.some(x=>x.playerId===c.playerId))){add("adverseOrConflictingOffers");disposition("Adverse");continue;}
  add("starterSamples",v.starter);add("benchSamples",v.bench);
  if(v.recent>=10)add("measuredHistoryOffers");
  if(v.starter>=3&&v.bench>=3)add("starterBenchSupportedOffers");
  if(Number.isFinite(v.expected)){add("projectedMinutesOffers");if(v.changed)add("projectedMinutesChangedOffers");disposition("Projected");}
  else if(v.recent<10)disposition("InsufficientMinutes");
  else if(v.starter<3)disposition("InsufficientStarterSamples");
  else if(v.bench<3)disposition("InsufficientBenchSamples");
  else disposition("EstimateUnverified");
 }
 return {status:listed?"espn_listed_starter_minutes_research":"projected_starter_minutes_research",researchOnly:true,approved:false,calibrated:false,positiveParticipationVerified:false,currentLineupVerified:false,verifiedExpectedTeams:five.size,verifiedExpectedPlayers:[...five.values()].reduce((n,r)=>n+r.length,0),totals,byGroup};
}
// Public workflow diagnostics are a bounded, explicit counts-only contract.
function diagnostics(v){
 if(!["projected_starter_minutes_research","espn_listed_starter_minutes_research"].includes(v?.status))return {status:"projection_research_unavailable",researchOnly:true,approved:false};
 const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=10000000;
 const counts=o=>Object.fromEntries(COUNT_KEYS.filter(k=>count(o?.[k])).map(k=>[k,o[k]]));
 const byGroup={};
 for(const [k,g] of Object.entries(v.byGroup??{}).slice(0,256)){
  let a;try{a=JSON.parse(k);}catch{continue;}
  if(!Array.isArray(a)||a.length!==4||!["PrizePicks","Underdog"].includes(a[0])||a[1]!=="NBA"||!["standard","goblin","demon","native_variant","alternate"].includes(a[2])||typeof a[3]!=="string"||!/^[A-Za-z0-9_]{1,48}$/.test(a[3])||key(...a)!==k)continue;
  byGroup[k]=counts(g);
 }
 if(v.status==="espn_listed_starter_minutes_research"){
  const rename=o=>Object.fromEntries(Object.entries(o).map(([k,n])=>[k.replace("NoVerifiedExpectedFive","NoVerifiedListedFive").replace("PlayerNotExpectedStarter","PlayerNotListedStarter").replace("projectedStarterOffers","listedStarterOffers"),n]));
  return {status:v.status,source:"ESPN",researchOnly:true,approved:false,calibrated:false,positiveParticipationVerified:false,currentLineupVerified:false,
   verifiedListedTeams:count(v.verifiedExpectedTeams)?v.verifiedExpectedTeams:0,verifiedListedPlayers:count(v.verifiedExpectedPlayers)?v.verifiedExpectedPlayers:0,totals:rename(counts(v.totals)),byGroup:Object.fromEntries(Object.entries(byGroup).map(([k,g])=>[k,rename(g)]))};
 }
 return {status:v.status,researchOnly:true,approved:false,calibrated:false,positiveParticipationVerified:false,currentLineupVerified:false,...Object.fromEntries(["verifiedExpectedTeams","verifiedExpectedPlayers"].filter(k=>count(v[k])).map(k=>[k,v[k]])),totals:counts(v.totals),byGroup};
}
module.exports={audit,diagnostics};

