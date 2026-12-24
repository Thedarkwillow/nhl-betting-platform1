"use strict";
// Reuse only verified stored morning boards, independently verified identity packets and historical facts.
// BDL schedule + historical same-team player identity is an explicitly conditional research lane,
// never a confirmed current roster, original operator offer, official NBA event ID or frozen prediction.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {snapshot}=require("./odds-dfs-morning-movement.cjs");
const {evaluate,integrate,matchEvent}=require("./odds-dfs-model-input.cjs");
const {partition,scan}=require("./bdl-history-archive.cjs");
const {archive}=require("./report-native-workload-matchup.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {load:history}=require("./dfs-research-history.cjs");
const dt=Date.parse,hash=x=>/^[a-f0-9]{64}$/.test(x??""),norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const teamCode=x=>({NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",UTAH:"UTA"})[x]??x;
const teamsOf=g=>[["home",g.home_team],["away",g.visitor_team]].map(([homeAway,t])=>({code:teamCode(t?.abbreviation),homeAway,aliases:[t?.abbreviation,t?.full_name,[t?.city,t?.name].filter(Boolean).join(" ")].filter(Boolean)}));
function scheduleCandidate(doc,items){
 const candidates=new Map();
 for(const {game:g,observedAt,proof} of items){
  if(g.season!==2026||g.postseason!==false||g.postponed!==false||!["scheduled","pre","upcoming"].includes(g.status_state)||!Number.isSafeInteger(g.id)||g.id<=0||!hash(proof)||!(dt(observedAt)<=dt(doc.observedAt)&&dt(doc.observedAt)<dt(g.datetime)-900000)||dt(g.datetime)!==dt(doc.event.commence_time))continue;
  const teams=teamsOf(g),match=(t,n)=>t.aliases.some(x=>norm(x)===norm(n));
  if(!teams.every(t=>/^[A-Z]{2,3}$/.test(t.code??""))||teams[0].code===teams[1].code||!match(teams[0],doc.event.home_team)||!match(teams[1],doc.event.away_team))continue;
  const e={sport:"NBA",eventId:"balldontlie:nba:"+g.id,startAt:new Date(dt(g.datetime)).toISOString(),observedAt,teams,identityProofs:[proof]};
  const prior=candidates.get(g.id);
  if(!prior||dt(prior.observedAt)<dt(observedAt))candidates.set(g.id,e);
 }
 return candidates.size===1?[...candidates.values()][0]:null;
}
function historicalRoster(docs,event,at){
 const map=new Map();
 for(const d of docs){
  if(d.kind!=="nba_official_web_final_history_v1"||d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true||!hash(d.sourceResponseSha256)||!String(d.gameId).padStart(10,"0").startsWith("002")||!(dt(d.startAt)<dt(d.capturedAt)&&dt(d.capturedAt)<=dt(at)))continue;
  for(const p of d.rows??[]){
   if(p.gameId!==d.gameId||p.appeared!==true||p.identityVerified!==true||p.officialGameFinalVerified!==true||!Number.isSafeInteger(p.playerId)||!p.player||!p.team)continue;
   const k=norm(p.player),by=map.get(k)??new Map(),v=by.get(p.playerId)??new Map(),id=String(d.gameId),row={playerId:String(p.playerId),name:p.player,team:teamCode(p.team),startAt:d.startAt,proof:d.sourceResponseSha256};
   const old=v.get(id);if(!v.has(id))v.set(id,row);else if(!old||old.team!==row.team||old.startAt!==row.startAt)v.set(id,null);
   by.set(p.playerId,v);map.set(k,by);
  }
 }
 const out=[];
 for(const by of map.values()){
  if(by.size!==1)continue;
  const appearances=[...by.values()][0];if([...appearances.values()].some(x=>!x))continue;
  const rows=[...appearances.values()].sort((x,y)=>dt(y.startAt)-dt(x.startAt)),latest=rows[0];
  if(!latest||dt(at)-dt(latest.startAt)>30*86400000||!event.teams.some(t=>t.code===latest.team)||rows.filter(x=>x.team===latest.team).length<2||rows.some(x=>dt(x.startAt)===dt(latest.startAt)&&x.team!==latest.team))continue;
  out.push({playerId:latest.playerId,name:latest.name,team:latest.team,position:null,priorTeamAppearances:rows.filter(x=>x.team===latest.team).length,latestHistoricalGameAt:latest.startAt,identityProof:latest.proof});
 }
 return out;
}
async function schedules(a){
 const items=[];
 const result=await scan(a,partition("games",2026),{visit:(d,e,b)=>{for(const game of d.data)items.push({game,observedAt:e.observedAt,proof:sha(b)});}});
 return {items,pages:result.i,complete:result.complete};
}
const notYetOpen=(date,slot,now)=>{const p=dayClock(dt(now));return date===p.date&&p.hour<slot;};
async function replay(a,{date=dayClock(Date.now()).date,clock=()=>new Date().toISOString(),getSchedule=schedules,priorDocs=()=>archive(ROOT,"NBA"),prior=(at)=>history(ROOT,at,"NBA"),getIdentity=at=>require("./current-independent-identity.cjs").asOfIdentity(a,at,{local:()=>require("./build-current-prop-identity-context.cjs").build(ROOT,at,{sport:"NBA"}).events})}={}){
 const out={kind:"nba_odds_archive_only_recovery_v1",date,paidCredits:0,operatorBoardRequests:0,providerRequests:0,rawRowsPublished:0,modelApproved:false,prospectiveFreeze:false,slots:[]};
 let sched=null,docs=null;const now=clock(),later=(await getIdentity(now).catch(()=>({events:[]}))).events.filter(e=>e.sport==="NBA");
 for(const slot of ["06","09"]){
  const s={slot,sourceRows:0,sourceEvents:0,strictMatchedEvents:0,strictResearchRows:0,conditionalScheduleMatches:0,conditionalHistoricalPlayerRows:0,conditionalResearchRows:0,events:[]};
  // A replay started before a slot opens (for example by a merge at 07:50 Pacific) has nothing to read for it yet.
  if(notYetOpen(date,slot,now)){s.status="slot_not_open_yet";out.slots.push(s);continue;}
  try{
   const base="morning/"+date+"/"+slot+"/odds-dfs-scheduled",r=JSON.parse(await a.read(base+"/run-receipt.json")),c=JSON.parse(await a.read(base+"/slot-claim.json")),snap=await snapshot(a,date,slot);
   if(!snap||r.kind!=="odds_api_dfs_scheduled_capture_v1"||r.date!==date||r.targetSlot!==slot||r.archiveLane!=="odds-dfs-scheduled"||r.scheduledCaptureVerified!==true||r.originalOfferIdsVerified!==false||c.kind!=="odds_dfs_scheduled_slot_claim_v1"||c.date!==date||c.slot!==slot||c.trigger!==r.trigger||c.triggerIdentification!==r.triggerIdentification||c.cron!==r.cron||!(dt(c.at)<=dt(r.startedAt)&&dt(r.startedAt)<=dt(r.finishedAt)&&dt(r.finishedAt)<=dt(now)))throw Error("slot_proof");
   const events=r.events.filter(e=>e.sport==="NBA"&&e.archiveReadbackVerified===true&&e.scheduledCaptureVerified===true&&e.runId===c.runId&&snap.events.get("NBA:"+e.eventId)?.digest===e.sha256);
   const strict=await integrate({...r,events},a,{identities:async at=>(await getIdentity(at)).events,prior:(at)=>prior(at),laterEvents:later,identityCutoff:now});
   for(const e of events){
    const d=snap.events.get("NBA:"+e.eventId).d,x=strict.events.find(y=>y.sourceDigest===e.sha256);
    const q={sourceDigest:e.sha256,sourceRows:d.rows.length,strictEventMatched:x?.eventMatched===true,strictResearchRows:x?.researchRows??0,conditionalScheduleMatched:false,conditionalHistoricalPlayerRows:0,conditionalResearchRows:0,strictExcluded:x?.excluded??{}};
    s.sourceRows+=q.sourceRows;s.sourceEvents++;s.strictMatchedEvents+=Number(q.strictEventMatched);s.strictResearchRows+=q.strictResearchRows;
    if(!q.strictEventMatched){
     sched??=await getSchedule(a).catch(()=>({items:[],pages:0,complete:false}));
     const candidate=sched.complete?scheduleCandidate(d,sched.items):null;
     if(candidate){
      q.conditionalScheduleMatched=true;s.conditionalScheduleMatches++;
      docs??=await priorDocs();
      const roster=historicalRoster(docs,candidate,d.observedAt),event={...candidate,roster};
      const names=new Set(roster.map(p=>norm(p.name)));q.conditionalHistoricalPlayerRows=d.rows.filter(row=>names.has(norm(row.player))).length;s.conditionalHistoricalPlayerRows+=q.conditionalHistoricalPlayerRows;
      const result=roster.length?evaluate(d,"NBA",[event],await prior(d.observedAt)):{rows:[],counts:{}};
      const rows=result.rows.map(row=>({...row,nativeEventId:null,conditionalEventNamespace:"balldontlie:nba",conditionalEventId:event.eventId,identityEvidenceBasis:"archived_bdl_schedule_and_prior_official_same_team_appearances",currentRosterVerified:false,positiveParticipationVerified:false,originalPlatformVerified:false,researchOnly:true,modelApproved:false,prospectiveFreeze:false}));
      const raw=Buffer.from(JSON.stringify({kind:"restricted_nba_conditional_archive_threshold_research_v1",sourceDigest:e.sha256,asOf:d.observedAt,scheduleProof:event.identityProofs[0],officialEventIdVerified:false,currentRosterVerified:false,modelApproved:false,prospectiveFreeze:false,rows})+"\n"),digest=sha(raw);
      await immutable(a,base+"/NBA/"+e.eventId+"-conditional-research-"+digest+".json",raw);
      q.conditionalResearchRows=rows.length;q.conditionalExcluded=result.counts;q.conditionalDerivativeDigest=digest;s.conditionalResearchRows+=rows.length;
     }
    }
    s.events.push(q);
   }
   s.status=s.sourceEvents?"verified_archive_replayed":"no_verified_nba_events";
  }catch(e){s.status="archive_or_context_unverified";s.reason=/^(slot_proof|invalid_run_receipt|event_readback_unverified)$/.test(e.message)?e.message:"archive_context_error";}
  out.slots.push(s);
 }
 out.schedulePages=sched?.pages??0;out.scheduleComplete=sched?.complete??false;
 out.peakRssMiB=Math.round(process.resourceUsage().maxRSS/1024);
 const open=out.slots.filter(s=>s.status!=="slot_not_open_yet");
 out.status=!open.every(s=>s.status==="verified_archive_replayed")?"partial_or_missing_archive":open.length===out.slots.length?"both_slots_replayed":open.length?"open_slots_replayed":"no_slot_open_yet";
 return out;
}
if(require.main===module)replay(archiveFrom(process.env),{date:process.argv[2]??dayClock(Date.now()).date}).then(r=>{console.log(JSON.stringify(r));if(r.status==="partial_or_missing_archive")process.exitCode=1;}).catch(()=>{console.error("NBA archive-only recovery failed closed");process.exitCode=1;});
module.exports={replay,notYetOpen,scheduleCandidate,historicalRoster};
