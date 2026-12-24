"use strict";
// Counts-only current-clock source readiness, not a board capture or forecast.
const {archiveFrom,sha}=require("./morning-board-identity-join.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {load}=require("./dfs-research-history.cjs");
const {clean}=require("./dfs-history-model-validation.cjs");
const {withSums,historyContext}=require("./odds-dfs-model-input.cjs");
const goalie=require("./morning-goalie-saves-shadow.cjs");
const {attach}=require("./odds-dfs-context-features.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const team=require("./morning-team-matchup-paper.cjs"),position=require("./morning-court-ice-role-shadow.cjs"),shot=require("./nba-shot-zone-paper.cjs");
const {readStatuses}=require("./morning-prop-evidence-audit.cjs");
const nhlPreview=require("./collect-independent-nhl-preview.cjs");
const identity=require("./current-independent-identity.cjs");
const nbaPosition=require("./collect-independent-nba-position.cjs");
const {run:nbaStatus}=require("./collect-independent-nba-injury-morning.cjs"),{run:nflStatus}=require("./collect-independent-nfl-status.cjs");
const dt=Date.parse,clock=()=>new Date().toISOString(),digest="b2eb1f2a5e02b9c34890312f8a446acbd0605e79fc1c4b31f359c0d3325b4ae7";
const sports=["NBA","NHL","NFL"],maxPerSport=150;
function scopes(events,hist,at,sport){
 const by=new Map(),out=[],buckets=new Map();
 for(const r of hist){if(r.sport!==sport||r.officialFinal!==true||!Number.isSafeInteger(r.value)||!(dt(r.startAt)<dt(r.availableAt)&&dt(r.availableAt)<=dt(at)))continue;const k=String(r.playerId),p=by.get(k)??new Map(),a=p.get(r.market)??[];a.push(r);p.set(r.market,a);by.set(k,p);}
 const unique=new Map(),conflicts=new Set();
 for(const e of events.filter(x=>x.sport===sport&&dt(x.observedAt)<=dt(at)&&dt(x.startAt)>dt(at)+900000&&x.teams?.length===2)){
  const k=String(e.eventId),old=unique.get(k);
  if(old&&JSON.stringify([old.startAt,old.teams.map(t=>t.code).sort()])!==JSON.stringify([e.startAt,e.teams.map(t=>t.code).sort()]))conflicts.add(k);
  if(!old||dt(e.observedAt)>dt(old.observedAt))unique.set(k,e);
 }
 for(const [k,e] of [...unique].sort(([,a],[,b])=>dt(a.startAt)-dt(b.startAt))){
  if(conflicts.has(k))continue;
  for(const p of e.roster??[]){const opponent=e.teams.find(t=>t.code!==p.team)?.code;if(!opponent||!e.teams.some(t=>t.code===p.team))continue;
   for(const [market,h] of by.get(String(p.playerId))??[]){const old=h.filter(x=>String(x.eventId)!==k).sort((a,b)=>dt(b.startAt)-dt(a.startAt));if(old.length<7)continue;
    const recent=old.slice(0,20),statLine=Math.floor(recent.reduce((n,r)=>n+r.value,0)/recent.length)+.5,scale=market==="sacksHalfUnits"?2:market==="fantasyTenths"?10:market.endsWith("Hundredths")?100:1;
    const row={sport,market,period:market==="regulationToiHundredths"?"regulation":market.endsWith("_q1")?"q1":"full_game",nativePlayerId:String(p.playerId),nativeEventId:k,team:p.team,opponent,startAt:e.startAt,line:statLine/scale,statLine,statScale:scale,identityEvidenceAfterCapture:false,historyContext:historyContext(old,statLine,opponent),position:p.position??null};
    const m=buckets.get(market)??new Map(),q=m.get(k)??[];q.push(row);m.set(k,q);buckets.set(market,m);
   }
  }
 }
 const queues=[...buckets].sort(([a],[b])=>a.localeCompare(b)).map(([,m])=>{const q=[],events=[...m.values()];for(let i=0;i<Math.max(...events.map(a=>a.length));i++)for(const a of events)if(a[i])q.push(a[i]);return q;});
 for(let i=0;out.length<maxPerSport&&queues.some(q=>q.length>i);i++)for(const q of queues)if(q[i]&&out.length<maxPerSport)out.push(q[i]);
 return out;
}
// Recovery/identity is performed exactly once in the parent. The CLI isolates
// the existing sport-specific read-only audit in a fresh heap. No recovery or
// source collection is performed by the child; use the parent's fixed clock
// and exact event membership. The in-process function is kept for offline parity.
async function auditSportDirect(a,s,at,e,onPhase=()=>{}){
 const failures={},safe=async(k,f)=>{try{return await f();}catch{failures[k]=(failures[k]??0)+1;return null;}};
 // Without eligible events, scopes is empty and attach returns the same zero
 // counts without inspecting history. Packet coverage reads still run below.
 onPhase(s,"history_load");
 let history=[];
 if(e.length){
  // NFL duplicates and nonselected archive versions are unnecessary at this
  // single fixed cutoff. Reuse the tested history-validation reader mode;
  // keep player-game versions together for withSums and conflict quarantine.
  history=s==="NFL"?load(ROOT,at,s,{oneCutoff:true}):load(ROOT,at,s);
  onPhase(s,"history_sums");
  history=withSums(history);
  onPhase(s,"history_clean");
  history=clean(history,at).rows;
 }
 onPhase(s,"scope_build");
 const board={sport:s,date:dayClock(dt(at)).date,observedAt:at},rows=scopes(e,history,at,s);
  const [t,p,z,i]=await Promise.all([safe(s+"_team",()=>team.readPacket(a,s,at)),s==="NFL"?null:safe(s+"_position",()=>position.readPacket(a,s,at)),s==="NBA"?safe("NBA_shot",()=>shot.readPackets(a,at)):null,s==="NHL"?null:safe(s+"_injury",()=>readStatuses(a,board))]);
  onPhase(s,"context_attach");
  const counts=await safe(s+"_context",()=>attach(a,board,rows,e,history));
  const g=s==="NHL"?await safe("NHL_goalie",()=>goalie.readGoalie(a,at,e)):null,markets={};
  for(const row of rows){const m=markets[row.market]??={period:row.period,scopes:0,headToHead:0,seasonSplits:0,recordedWorkload:0,teamMatchup:0,positionMatchup:0,shotZone:0,officialInjury:0,confirmedGoalieContext:0,nhlProjectedRole:0,projectedWorkloadContext:0};m.scopes++;
   for(const [k,v] of [["headToHead",row.historyContext.headToHead?.n],["seasonSplits",Object.keys(row.historyContext.seasons??{}).length],["recordedWorkload",row.historyContext.recentRecordedWorkload]])m[k]+=Number(!!v);
   for(const k of ["teamMatchup","positionMatchup","shotZone","officialInjury","nhlProjectedRole","projectedWorkloadContext"])m[k]+=Number(!!row.independentContext?.[k]);
   if(row.market==="saves"&&g?.prediction({...row,eventId:row.nativeEventId,playerId:row.nativePlayerId})?.confirmedStarter)m.confirmedGoalieContext++;
  }
  const result={eligibleEvents:e.length,syntheticScopes:rows.length,markets,teamPacketVerified:!!t,positionPacketVerified:s==="NFL"?null:!!p,shotGames:s==="NBA"?new Set((z??[]).flatMap(p=>p.games.map(g=>g.eventId))).size:null,injuryPackets:s==="NHL"?null:(i??[]).length,contextCounts:counts,positiveParticipationVerified:false,confirmedPregameWorkload:false};
 onPhase(s,"complete");
 return {sport:s,result,failures};
}
function workerAudit(_a,s,at,e,_onPhase,spawn=require("node:child_process").spawnSync){
 const input=JSON.stringify({sport:s,at,events:e});
 // Inputs remain local IPC, never arguments, output, workflow artifacts or logs.
 const out=spawn(process.execPath,[__filename,"--readiness-worker"],{input,encoding:"utf8",stdio:["pipe","pipe","inherit"],maxBuffer:4*1024*1024,timeout:18*60000});
 if(out.error||out.status!==0||out.signal)throw Error("context_readiness_worker_failed");
 let x;try{x=JSON.parse(out.stdout);}catch{throw Error("context_readiness_worker_unverified");}
 if(x?.sport!==s||x.result?.eligibleEvents!==e.length||!Number.isSafeInteger(x.result?.syntheticScopes)||x.result.syntheticScopes<0||x.result.syntheticScopes>maxPerSport||!x.failures||typeof x.failures!=="object")throw Error("context_readiness_worker_unverified");
 return x;
}
const phaseClock=Date.now();
function phaseLog(sport,phase){
 // Fixed labels + process usage only. Do not print event identities, source
 // docs, paths, credentials or exception messages, including on crash.
 console.error(JSON.stringify({kind:"readiness_phase_v1",sport,phase,elapsedMs:Date.now()-phaseClock,heapUsedBytes:process.memoryUsage().heapUsed}));
}
async function run(a,{now=clock,recover=true,slot="manual",auditSport=auditSportDirect,onPhase=()=>{}}={}){
 const start=now(),date=dayClock(dt(start)).date,failures={},recovery={};
 onPhase("ALL","identity_setup");
 const safe=async (k,f)=>{try{return await f();}catch{failures[k]=(failures[k]??0)+1;return null;}};
 let packet=await safe("current_identity_read",()=>identity.read(a,start));
 if(recover){const fresh=await safe("current_identity_refresh",()=>identity.refresh(a,{clock:now,slot}));if(fresh){recovery.identity={status:fresh.status,requests:fresh.requests,failures:fresh.failures,byStage:fresh.byStage,bySport:fresh.bySport,digests:fresh.digests,paidRequests:0};packet=await safe("current_identity_readback",()=>identity.read(a,now()))??packet;}}
 // Fixed December replay receipt is only a bounded fallback, never the primary source.
 const pinned=await safe("historical_identity_fallback",()=>nhlPreview.pinnedEvents(a,now()));
 const events=identity.current([...(pinned??[]),...(packet?.events??[])],now());
 const current=()=>events.filter(e=>dt(e.startAt)>dt(now())+900000);
 if(recover&&current().length){
  onPhase("ALL","source_recovery");
  const missing=await Promise.all(sports.map(s=>safe("team_"+s,()=>team.readPacket(a,s,start))));
  // Existing collectors have immutable daily claims; no duplicate board or paid source requests.
  if(missing.some(x=>!x))recovery.team=await safe("team_recovery",()=>team.collect(a));
  if(current().some(e=>e.sport==="NBA")&&!(await safe("shot_read",()=>shot.readPackets(a,start)))?.length)recovery.shot=await safe("shot_recovery",()=>shot.collect(a));
  if(current().some(e=>e.sport==="NBA"))recovery.NBAPosition=await safe("NBA_position_recovery",()=>nbaPosition.collect(a,{clock:now,events:current()}));
  if(current().some(e=>e.sport==="NHL")&&!(await safe("NHL_preview_read",()=>nhlPreview.read(a,now())))?.length)recovery.NHL=await safe("NHL_preview_recovery",()=>nhlPreview.run(a,{slot,events:()=>current()}));
  for(const [s,fn] of [["NBA",nbaStatus],["NFL",nflStatus]])if(current().some(e=>e.sport===s)){
   const existing=await safe(s+"_status_read",()=>readStatuses(a,{sport:s,date,observedAt:now()}));
   // A receipt from the earlier morning is not proof of a fresh afternoon report.
   const fresh=(existing??[]).some(p=>dt(p.first)<=dt(now())&&dt(now())-dt(p.first)<=2*3600000);
   if(!fresh)recovery[s]=await safe(s+"_status_recovery",()=>s==="NFL"?fn(a,{slot,events:()=>current()}):fn(a,{slot}));
  }
 }
 onPhase("ALL","archive_readiness");
 const sourceArchiveAudit=recover?await safe("archived_source_evidence",()=>require("./archived-source-evidence-readiness.cjs").audit(a,current(),now())):null;
 const at=now(),result={};
 const eligible=events.filter(e=>dt(e.startAt)>dt(at)+900000);
 for(const s of sports){
  const e=eligible.filter(e=>e.sport===s);
  onPhase(s,"worker_start");
  const part=await auditSport(a,s,at,e,onPhase);
  result[s]=part.result;
  for(const [k,n] of Object.entries(part.failures))failures[k]=(failures[k]??0)+n;
  onPhase(s,"worker_complete");
 }
 return {kind:"independent_current_context_readiness_v1",at,identityDigests:packet?.digests??[],historicalFallbackUsed:events.some(e=>(pinned??[]).some(p=>p.eventId===e.eventId&&p.observedAt===e.observedAt)),sports:result,recovery,sourceArchiveAudit,failures,syntheticOnly:true,originalOffersVerified:0,prospectiveFreeze:false,modelApproved:false,paidRequests:0,rawRowsPublished:0};
}
if(require.main===module){
 const fail=()=>{console.error("Context readiness failed closed");process.exitCode=1;};
 if(process.argv[2]==="--readiness-worker"){
  (async()=>{
   // Only the existing independent read-only audit. No identity refresh, team
   // collection, board/provider pull or new production write in this mode.
   const raw=require("node:fs").readFileSync(0,"utf8"),input=JSON.parse(raw);
   if(!sports.includes(input.sport)||!Number.isFinite(dt(input.at))||!Array.isArray(input.events)||input.events.some(e=>e?.sport!==input.sport||!(dt(e.startAt)>dt(input.at)+900000)))throw Error("context_readiness_worker_input");
   const r=await auditSportDirect(archiveFrom(process.env),input.sport,input.at,input.events,phaseLog);
   console.log(JSON.stringify(r));
  })().catch(fail);
 }else run(archiveFrom(process.env),{slot:process.env.GITHUB_EVENT_SCHEDULE?.startsWith("20 4 ")?"early":process.env.GITHUB_EVENT_SCHEDULE?.startsWith("20 11 ")?"midday":process.env.GITHUB_EVENT_SCHEDULE?.startsWith("20 15 ")?"afternoon":process.env.GITHUB_EVENT_NAME==="push"?"repair":"manual",auditSport:workerAudit,onPhase:phaseLog}).then(r=>console.log(JSON.stringify(r))).catch(fail);
}
module.exports={scopes,run,auditSportDirect,workerAudit};
