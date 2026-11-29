'use strict';
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),{ROOT,sha}=require('./pickfinder-public-archive.cjs'),{pacific}=require('./pacific-morning-capture-gate.cjs');
const {PUBLIC_MORNING_MINUTES}=require('./pickfinder-public-morning-preflight.cjs');
const REPOSITORY='Thedarkwillow/nhl-betting-platform1';
const AUDIT_PATH='.github/workflows/morning-private-archive-health.yml';
const CAPTURE_PATH='.github/workflows/pickfinder-premium-hosted.yml';
const AUDIT_CRONS=Object.fromEntries([7,10].flatMap(hour=>[20,47].map(minute=>[minute+' '+hour+' * * *',{slot:hour===7?'06:00':'09:00',hour,minute}])));
const CORE_PARTITIONS=['nba','nhl','nfl'].flatMap(s=>['prizepicks','underdog'].map(b=>s+'/'+b));
const validDay=day=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
const validRunId=id=>/^[1-9][0-9]{0,19}$/.test(id);
const validRevision=revision=>typeof revision==='string'&&/^[a-f0-9]{40}$/.test(revision);
function requestOptions(env){
 return {redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'application/vnd.github+json',...(env.GH_TOKEN?{Authorization:'Bearer '+env.GH_TOKEN}:{})}};
}
async function auditContext(slot,requestedDay,env=process.env,client=fetch,now=new Date()){
 if(!['06:00','09:00'].includes(slot))throw Error('unsupported_slot');
 if(env.GITHUB_EVENT_NAME!=='schedule'){
  if(requestedDay&&!validDay(requestedDay))throw Error('invalid_requested_day');
  return {day:requestedDay||pacific(now).day,dayBasis:requestedDay?'explicit_pacific_day':'current_pacific_day'};
 }
 const cron=AUDIT_CRONS[env.AUDIT_CRON],id=String(env.GITHUB_RUN_ID||'');
 if(requestedDay||!cron||cron.slot!==slot||!validRunId(id))throw Error('unverified_audit_trigger');
 let run;
 try{
  const response=await client('https://api.github.com/repos/'+REPOSITORY+'/actions/runs/'+id,requestOptions(env));
  if(response.ok)run=await response.json();
 }catch{}
 if(!run||String(run.id)!==id||run.event!=='schedule'||run.repository?.full_name!==REPOSITORY||
  run.head_branch!=='main'||run.path!==AUDIT_PATH||!Number.isFinite(Date.parse(run.created_at))||
  Date.parse(run.created_at)>Number(now))throw Error('unverified_scheduler_run_metadata');
 const time=pacific(run.created_at);
 if(time.hour<cron.hour||time.hour===cron.hour&&time.minute<cron.minute)throw Error('unverified_scheduler_day');
 // A runner may start after Pacific midnight. Never roll to the execution day.
 // This binds to GitHub's run creation clock, not a fabricated nominal cron date.
 return {day:time.day,dayBasis:'github_run_created_at',auditRunId:id};
}
const git=(root,args)=>execFileSync('git',['-C',root,...args],{stdio:['ignore','pipe','pipe'],maxBuffer:32e6,timeout:30000});
const resolveHead=root=>git(root,['rev-parse','HEAD']).toString().trim();
const inHour=(at,day,h)=>{try{const x=pacific(at);return x.day===day&&x.hour===h;}catch{return false;}};
function assess({manifest,first,parts,day,slot}){
 const h=Number(slot.slice(0,2)),m=manifest;
 if(m.schema!=='pickfinder-public-normalized-v1'||m.localDay!==day||m.slot!==slot||m.authenticated!==true||m.withinSlot!==true||!inHour(m.firstObservedAt,day,h)||!inHour(m.lastObservedAt,day,h)||Date.parse(m.lastObservedAt)<Date.parse(m.firstObservedAt)||Date.parse(first)<Date.parse(m.lastObservedAt)-999||!inHour(first,day,h)||!Array.isArray(m.partDigests)||new Set(m.partDigests).size!==m.partDigests.length)return 'pending';
 const totals={offers:0,researchObservations:0,unpricedTierObservations:0,sportsbookQuotes:0};
 for(const digest of m.partDigests){const p=parts.get(digest);if(!p||p.doc.sourceDigest!==m.sourceDigest||p.doc.book!==m.book||p.doc.sport!==m.sport||!(p.doc.field in totals)||!Array.isArray(p.doc.rows)||!inHour(p.first,day,h)||Date.parse(p.first)>Date.parse(first))return 'pending';totals[p.doc.field]+=p.doc.rows.length;}
 if(totals.offers!==m.health?.distinctOfferKeys||totals.researchObservations!==m.health?.researchFields||totals.unpricedTierObservations!==m.health?.unpricedTierObservations||totals.sportsbookQuotes!==m.health?.sportsbookQuoteObservations)return 'pending';
 if((m.boardState==='empty'&&m.explicitEmpty||m.boardState==='disabled'&&m.disabledConfirmed)&&m.health.pages===0&&totals.offers===0)return 'verified_empty_or_disabled';
 return m.pageTraversalComplete&&m.health.pages===m.displayedPageCount?'verified_displayed_traversal':'pending';
}
function load(root,revision,kind,required=null){
 const dir=ROOT+'/'+kind,files=git(root,['ls-tree','-r','--name-only',revision,'--',dir]).toString().trim().split('\n').filter(p=>new RegExp('^'+dir+'/[a-f0-9]{64}\\.json$').test(p)),out=new Map();
 for(const rel of files){if(required&&!required.has(path.basename(rel,'.json')))continue;try{const raw=git(root,['show',revision+':'+rel]),digest=path.basename(rel,'.json');if(sha(raw)!==digest)continue;const cs=git(root,['log','--format=%H',revision,'--',rel]).toString().trim().split('\n');if(cs.length!==1)continue;out.set(digest,{digest,doc:JSON.parse(raw),first:git(root,['show','-s','--format=%cI',cs[0]]).toString().trim(),firstCommit:cs[0]});}catch{}}
 return out;
}
function slotEvidence(root,day,slot,revision=resolveHead(root)){
 if(!validRevision(revision))throw Error('invalid_archive_revision');
 const boards=[...load(root,revision,'boards').values()].filter(({doc})=>doc.localDay===day&&doc.slot===slot);
 const needed=new Set(boards.flatMap(({doc})=>Array.isArray(doc.partDigests)?doc.partDigests:[]));
 return {revision,boards,parts:needed.size?load(root,revision,'board-parts',needed):new Map()};
}
function missingCoreSlotPartitions(root,day,slot,evidence=slotEvidence){
 if(!validDay(day)||!['06:00','09:00'].includes(slot))throw Error('slot');
 const {boards,parts}=evidence(root,day,slot),verified=new Set();
 for(const {doc,first} of boards){
  const key=doc.sport+'/'+doc.book;
  if(CORE_PARTITIONS.includes(key)&&assess({manifest:doc,first,parts,day,slot})!=='pending')verified.add(key);
 }
 return CORE_PARTITIONS.filter(key=>!verified.has(key));
}
function run(root,day,slot,now=new Date(),evidence=slotEvidence){
 const h=Number(slot.slice(0,2));if(!validDay(day)||!['06:00','09:00'].includes(slot))throw Error('slot');
 const t=pacific(now);if(t.day<day||t.day===day&&t.hour<=h)return {state:'slot_not_finished',day,slot};
 const {revision,boards,parts}=evidence(root,day,slot),results={};
 for(const {doc,first} of boards){if(doc.localDay!==day||doc.slot!==slot)continue;const k=doc.sport+'/'+doc.book,r=results[k]??={verified:0,pending:0,offers:0};const state=assess({manifest:doc,first,parts,day,slot});if(state==='pending')r.pending++;else{r.verified++;r.offers+=doc.health.distinctOfferKeys;}}
 return {state:'public_pickfinder_morning_audit',day,slot,archiveRevision:revision,archiveMissingCorePartitions:CORE_PARTITIONS.filter(key=>!(results[key]?.verified>0)),partitions:results,corePartitionsVerified:CORE_PARTITIONS.every(key=>results[key]?.verified>0),originalPlatformAvailabilityVerified:false,modelApproved:false,privateRepoUsed:false};
}
function scheduledRunMatches(origin,run,day,slot,first){
 const hour=Number(slot.slice(0,2)),cronMinute=PUBLIC_MORNING_MINUTES.find(m=>origin?.cron===m+' '+hour+' * * *');
 return !!cronMinute&&origin.event==='schedule'&&/^[1-9][0-9]{0,19}$/.test(origin.runId)&&/^[1-9][0-9]{0,5}$/.test(origin.attempt)&&/^[a-f0-9]{40}$/.test(origin.revision)&&!!run&&String(run.id)===origin.runId&&String(run.run_attempt)===origin.attempt&&run.event==='schedule'&&run.head_sha===origin.revision&&run.head_branch==='main'&&run.repository?.full_name==='Thedarkwillow/nhl-betting-platform1'&&run.path===CAPTURE_PATH&&run.status==='completed'&&run.conclusion==='success'&&inHour(run.run_started_at,day,hour)&&pacific(run.run_started_at).minute>=cronMinute&&Date.parse(run.run_started_at)<=Date.parse(first);
}
async function verifyScheduled(root,report,env=process.env,client=fetch,evidence=slotEvidence){
 if(report.state!=='public_pickfinder_morning_audit')return report;
 const results={},cache=new Map(),receipts=[],independentDispatchReceipts=[],{boards,parts,revision}=evidence(root,report.day,report.slot,report.archiveRevision);
 if(!validRevision(revision)||revision!==report.archiveRevision)throw Error('invalid_archive_revision');
 for(const {doc,first,digest,firstCommit} of boards){
  const archiveState=assess({manifest:doc,first,parts,day:report.day,slot:report.slot});
  if(doc.localDay!==report.day||doc.slot!==report.slot||archiveState==='pending')continue;
  const key=doc.sport+'/'+doc.book,r=results[key]??={scheduledVerified:0,manual:0,originUnknown:0,scheduledUnverified:0};
  const o=doc.captureOrigin;
  if(o?.event==='workflow_dispatch'||o?.event==='push'){
   r.manual++;
   if(o.event==='push'||o.dispatchDay!==report.day)continue;
  }
  if(!['schedule','workflow_dispatch'].includes(o?.event)||!/^[1-9][0-9]{0,19}$/.test(o.runId)||!/^[1-9][0-9]{0,5}$/.test(o.attempt)){r.originUnknown++;continue;}
  const k=o.runId+'/'+o.attempt;
  if(!cache.has(k)){let data=null;try{
    const res=await client('https://api.github.com/repos/'+REPOSITORY+'/actions/runs/'+o.runId+'/attempts/'+o.attempt,requestOptions(env));
    if(res.ok)data=await res.json();
   }catch{}cache.set(k,data);}
  const attempt=cache.get(k);
  if(o.event==='workflow_dispatch'){
   const hour=Number(report.slot.slice(0,2));
   if(attempt&&String(attempt.id)===o.runId&&String(attempt.run_attempt)===o.attempt&&attempt.event==='workflow_dispatch'&&
      attempt.head_sha===o.revision&&attempt.head_branch==='main'&&attempt.repository?.full_name===REPOSITORY&&attempt.path===CAPTURE_PATH&&
      attempt.status==='completed'&&attempt.conclusion==='success'&&inHour(attempt.created_at,report.day,hour)&&
      inHour(attempt.run_started_at,report.day,hour)&&Date.parse(attempt.run_started_at)<=Date.parse(first)){
    independentDispatchReceipts.push({partition:key,manifestDigest:digest,firstCommit,firstCommitAt:first,runId:o.runId,
     runAttempt:o.attempt,archiveState,originalCronVerified:false,schedulerIdentityVerified:false});
   }
   continue;
  }
  if(scheduledRunMatches(o,attempt,report.day,report.slot,first)){
   r.scheduledVerified++;
   receipts.push({partition:key,manifestDigest:digest,firstCommit,firstCommitAt:first,runId:o.runId,runAttempt:o.attempt,cron:o.cron,
    runStartedAt:attempt.run_started_at,firstObservedAt:doc.firstObservedAt,lastObservedAt:doc.lastObservedAt,archiveState,
    pagesTraversed:doc.health.pages,pagesDisplayed:doc.displayedPageCount??null,offers:doc.health.distinctOfferKeys,
    unresolvedRows:Number.isSafeInteger(doc.health.unresolvedRows)?doc.health.unresolvedRows:null});
  }else r.scheduledUnverified++;
 }
 const scheduledMissingCorePartitions=CORE_PARTITIONS.filter(key=>!(results[key]?.scheduledVerified>0));
 return {...report,scheduledPartitions:results,scheduledReceipts:receipts,independentDispatchReceipts,scheduledMissingCorePartitions,scheduledCorePartitionsVerified:scheduledMissingCorePartitions.length===0,scheduledFullCoverageCertified:false};
}
async function dispatchReadback(report,env=process.env,client=fetch){
 const {day,slot}=report,hour=Number(slot?.slice(0,2));
 if(report.state!=='public_pickfinder_morning_audit'||!validDay(day)||![6,9].includes(hour))return {state:'slot_not_audited'};
 // Resolve Pacific slot to UTC from the real time-zone conversion, including DST.
 const midnight=new Date(day+'T00:00:00Z').getTime();
 const start=[7,8].map(offset=>new Date(midnight+(hour+offset)*3600000)).find(d=>inHour(d,day,hour));
 if(!start)return {state:'capture_dispatch_history_unavailable'};
 const end=new Date(+start+3599999);
 const query=new URLSearchParams({branch:'main',event:'schedule',created:start.toISOString()+'..'+end.toISOString(),per_page:'100'});
 let data;
 try{
  const result=await client('https://api.github.com/repos/'+REPOSITORY+'/actions/workflows/pickfinder-premium-hosted.yml/runs?'+query,requestOptions(env));
  if(result.ok)data=await result.json();
 }catch{}
 if(!Array.isArray(data?.workflow_runs)||!Number.isSafeInteger(data.total_count)||data.total_count!==data.workflow_runs.length)
  return {state:'capture_dispatch_history_unavailable'};
 const states=new Set(['requested','queued','pending','waiting','in_progress','completed']);
 const conclusions=new Set(['success','failure','cancelled','skipped','timed_out','action_required','neutral','stale','startup_failure']);
 const rows=data.workflow_runs.filter(r=>r.event==='schedule'&&r.head_branch==='main'&&r.path===CAPTURE_PATH&&
  r.repository?.full_name===REPOSITORY&&validRunId(String(r.id))&&inHour(r.created_at,day,hour));
 if(data.workflow_runs.length!==rows.length||new Set(rows.map(r=>r.id)).size!==rows.length)return {state:'capture_dispatch_history_unavailable'};
 const runs=rows.map(r=>({id:String(r.id),status:states.has(r.status)?r.status:null,
  conclusion:conclusions.has(r.conclusion)?r.conclusion:null,createdAt:new Date(r.created_at).toISOString(),
  startedWithinSlot:inHour(r.run_started_at,day,hour)}));
 const state=report.scheduledCorePartitionsVerified?'scheduled_core_archived':!runs.length?'no_scheduled_dispatch_recorded_in_slot':
  runs.some(r=>r.startedWithinSlot)?'scheduled_start_seen_missing_core_archives':'scheduled_dispatch_seen_no_in_slot_start';
 return {state,runs};
}
function scheduledAuditExit(report){
 return report.state==='public_pickfinder_morning_audit'&&report.scheduledCorePartitionsVerified===true?0:1;
}
module.exports={assess,run,scheduledRunMatches,verifyScheduled,scheduledAuditExit,missingCoreSlotPartitions,auditContext,dispatchReadback};
if(require.main===module){(async()=>{
 const root=process.argv[2],slot=process.argv[3],now=new Date();
 const context=await auditContext(slot,process.env.AUDIT_DAY,process.env,fetch,now);
 let pinned;
 const read=(...args)=>pinned??=(slotEvidence(...args));
 const report={...await verifyScheduled(root,run(root,context.day,slot,now,read),process.env,fetch,read),...context,generatedAt:now.toISOString()};
 report.dispatch=await dispatchReadback(report);
 const evidence=JSON.stringify(report);
 if(process.env.AUDIT_OUTPUT)fs.writeFileSync(process.env.AUDIT_OUTPUT,evidence+'\n');
 console.log(evidence);
 if(process.env.GITHUB_STEP_SUMMARY&&report.dispatch.state!=='slot_not_audited')
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,`PickFinder ${report.day} ${report.slot} Pacific — ${report.dispatch.state}. Verified core archives: ${CORE_PARTITIONS.length-report.scheduledMissingCorePartitions.length}/${CORE_PARTITIONS.length}.\n`);
 if(process.argv.includes('--require-scheduled-core')&&scheduledAuditExit(report)!==0){
  console.error('::error::No independently verified complete scheduled core partitions for '+context.day+' '+report.slot+' Pacific. Audit only, no collection or retry.');
  process.exitCode=1;
 }
})().catch(error=>{
 const allowed=['unsupported_slot','invalid_requested_day','unverified_audit_trigger','unverified_scheduler_run_metadata','unverified_scheduler_day','invalid_archive_revision'];
 const report={state:'public_pickfinder_morning_audit_blocked',reason:allowed.includes(error.message)?error.message:'audit_failed_closed',generatedAt:new Date().toISOString(),scheduledCorePartitionsVerified:false,privateRepoUsed:false};
 const evidence=JSON.stringify(report);
 if(process.env.AUDIT_OUTPUT)try{fs.writeFileSync(process.env.AUDIT_OUTPUT,evidence+'\n',{flag:'wx'});}catch{}
 console.log(evidence);
 console.error('Public archive audit failed closed');process.exitCode=1;
});}
