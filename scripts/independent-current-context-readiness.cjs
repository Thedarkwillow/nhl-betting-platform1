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
    const recent=old.slice(0,20),statLine=Math.floor(recent.reduce((n,r)=>n+r.value,0)/recent.length)+.5,scale=market==="sacksHalfUnits"?2:market==="fantasyTenths"?10:1;
    const row={sport,market,period:market.endsWith("_q1")?"q1":"full_game",nativePlayerId:String(p.playerId),nativeEventId:k,team:p.team,opponent,startAt:e.startAt,line:statLine/scale,statLine,statScale:scale,identityEvidenceAfterCapture:false,historyContext:historyContext(old,statLine,opponent),position:p.position??null};
    const m=buckets.get(market)??new Map(),q=m.get(k)??[];q.push(row);m.set(k,q);buckets.set(market,m);
   }
  }
 }
 const queues=[...buckets].sort(([a],[b])=>a.localeCompare(b)).map(([,m])=>{const q=[],events=[...m.values()];for(let i=0;i<Math.max(...events.map(a=>a.length));i++)for(const a of events)if(a[i])q.push(a[i]);return q;});
 for(let i=0;out.length<maxPerSport&&queues.some(q=>q.length>i);i++)for(const q of queues)if(q[i]&&out.length<maxPerSport)out.push(q[i]);
 return out;
}
async function run(a,{now=clock,recover=true}={}){
 const start=now(),date=dayClock(dt(start)).date,failures={},recovery={};
 const safe=async (k,f)=>{try{return await f();}catch{failures[k]=(failures[k]??0)+1;return null;}};
 const b=await a.read("morning/2026-12-01/09/odds-dfs/replay-identity-"+digest+".json");
 if(sha(b)!==digest)throw Error("identity_readback");
 const d=JSON.parse(b);if(d.kind!=="independent_dfs_identity_replay_context_v1"||d.sourceRun!==46724091869||!Array.isArray(d.events))throw Error("identity_scope");
 const events=d.events.filter(e=>dt(e.observedAt)<=dt(start)&&dt(e.observedAt)<dt(e.startAt)-900000&&e.identityProofs?.length>=2&&e.identityProofs.every(x=>/^[a-f0-9]{64}$/.test(x)));
 const current=()=>events.filter(e=>dt(e.startAt)>dt(now())+900000);
 if(recover&&current().length){
  const missing=await Promise.all(sports.map(s=>safe("team_"+s,()=>team.readPacket(a,s,start))));
  // Existing collectors have immutable daily claims; no duplicate board or paid source requests.
  if(missing.some(x=>!x))recovery.team=await safe("team_recovery",()=>team.collect(a));
  if(current().some(e=>e.sport==="NBA")&&!(await safe("shot_read",()=>shot.readPackets(a,start)))?.length)recovery.shot=await safe("shot_recovery",()=>shot.collect(a));
  if(current().some(e=>e.sport==="NHL")&&!(await safe("NHL_preview_read",()=>nhlPreview.read(a,now())))?.length)recovery.NHL=await safe("NHL_preview_recovery",()=>nhlPreview.run(a,{slot:"manual",events:()=>current()}));
  for(const [s,fn] of [["NBA",nbaStatus],["NFL",nflStatus]])if(current().some(e=>e.sport===s)&&!(await safe(s+"_status_read",()=>readStatuses(a,{sport:s,date,observedAt:now()})))?.length){
   recovery[s]=await safe(s+"_status_recovery",()=>s==="NFL"?fn(a,{slot:"manual",events:()=>current()}):fn(a,{slot:"manual"}));
  }
 }
 const at=now(),history=clean(withSums(load(ROOT,at)),at).rows,result={};
 const eligible=events.filter(e=>dt(e.startAt)>dt(at)+900000);
 for(const s of sports){
  const board={sport:s,date:dayClock(dt(at)).date,observedAt:at},e=eligible.filter(e=>e.sport===s);
  const rows=scopes(e,history,at,s);
  const [t,p,z,i]=await Promise.all([safe(s+"_team",()=>team.readPacket(a,s,at)),s==="NFL"?null:safe(s+"_position",()=>position.readPacket(a,s,at)),s==="NBA"?safe("NBA_shot",()=>shot.readPackets(a,at)):null,s==="NHL"?null:safe(s+"_injury",()=>readStatuses(a,board))]);
  const counts=await safe(s+"_context",()=>attach(a,board,rows,e,history));
  const g=s==="NHL"?await safe("NHL_goalie",()=>goalie.readGoalie(a,at,e)):null,markets={};
  for(const row of rows){const m=markets[row.market]??={period:row.period,scopes:0,headToHead:0,seasonSplits:0,recordedWorkload:0,teamMatchup:0,positionMatchup:0,shotZone:0,officialInjury:0,confirmedGoalieContext:0,nhlProjectedRole:0,projectedWorkloadContext:0};m.scopes++;
   for(const [k,v] of [["headToHead",row.historyContext.headToHead?.n],["seasonSplits",Object.keys(row.historyContext.seasons??{}).length],["recordedWorkload",row.historyContext.recentRecordedWorkload]])m[k]+=Number(!!v);
   for(const k of ["teamMatchup","positionMatchup","shotZone","officialInjury","nhlProjectedRole","projectedWorkloadContext"])m[k]+=Number(!!row.independentContext?.[k]);
   if(row.market==="saves"&&g?.prediction({...row,eventId:row.nativeEventId,playerId:row.nativePlayerId})?.confirmedStarter)m.confirmedGoalieContext++;
  }
  result[s]={eligibleEvents:e.length,syntheticScopes:rows.length,markets,teamPacketVerified:!!t,positionPacketVerified:s==="NFL"?null:!!p,shotGames:s==="NBA"?new Set((z??[]).flatMap(p=>p.games.map(g=>g.eventId))).size:null,injuryPackets:s==="NHL"?null:(i??[]).length,contextCounts:counts,positiveParticipationVerified:false,confirmedPregameWorkload:false};
 }
 return {kind:"independent_current_context_readiness_v1",at,identityDigest:digest,sports:result,recovery,failures,syntheticOnly:true,originalOffersVerified:0,prospectiveFreeze:false,modelApproved:false,paidRequests:0,rawRowsPublished:0};
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("Context readiness failed closed");process.exitCode=1;});
module.exports={scopes,run};
