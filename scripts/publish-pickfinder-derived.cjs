'use strict';
// Publish allowlisted public reports, plus staged immutable NBA receipts for the
// validation workflow only. Build atop the current remote tree without a rebase.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {canArchive}=require('./pickfinder-forecast-archive-gate.cjs');
const validationReport='data/pickfinder-public-research-health.json';
const archiveRoot='research/pickfinder-public-validation-v1/';
const files={
 'data/pickfinder-public-activity.json':'public_pickfinder_activity_readiness_v1',
 'data/pickfinder-current-identity-registry.json':'pickfinder_current_identity_registry_v1',
 'data/prizepicks-model-rankings.json':'public_prizepicks_model_ranking_v1',
 'data/multisport-board-model-research.json':'public_multisport_board_model_research_v1',
 'data/paper-grade-performance.json':'public_paper_grade_performance_v1',
 'data/nba-secondary-threshold-performance.json':'public_nba_secondary_threshold_performance_v1',
 'data/model-challenger-evaluation.json':'public_model_challenger_evaluation_v1',
 'data/challenger-v2-evaluation.json':'full_context_challenger_v2_evaluation_v1',
 'data/challenger-v3-evaluation.json':'full_context_challenger_v3_evaluation_v1',
 'data/lineup-correlation-evidence.json':'public_lineup_correlation_evidence_v1',
 'data/standard-calibration-research.json':'public_standard_calibration_research_v1',
 'data/cross-platform-line-research.json':'public_cross_platform_line_research_v1',
 'data/context-holds-research.json':'public_context_holds_research_v1',
 'data/context-screening.json':'public_context_screening_v1',
 'data/pending-backlog.json':'public_pending_backlog_v1',
 'data/model-qualification.json':'public_model_qualification_v1',
 'data/challenger-v5-evaluation.json':'full_context_challenger_v5_evaluation_v1',
 'data/tier-challenger-research.json':'public_tier_challenger_research_v1',
 'data/sportsbook-discrepancy-research.json':'public_sportsbook_discrepancy_research_v1',
 'data/challenger-v4-evaluation.json':'full_context_challenger_v4_evaluation_v1',
 'data/esports-kill-model-evaluation.json':'esports_kill_model_evaluation_v1',
 'data/daily-improvement-cycle.json':'daily_improvement_cycle_v1',
 [validationReport]:'pickfinder_public_research_health_v1'
};
const receiptKinds={
 'nba-forecasts':['pickfinder_public_nba_shadow_forecasts_v1'],
 'nba-grades':['pickfinder_public_nba_independent_grades_v1'],
 'nba-schedule':['nba_official_schedule_v1'],
 'nba-history':['nba_official_stats_regular_season_log_v1'],
 'nba-final-history':['nba_official_cdn_final_history_v1','nba_official_web_final_history_v1'],
 'nba-identity-candidates':['public_nba_identity_candidates_v1'],
 'nba-official-availability':['nba_public_official_pregame_availability_v1']
};
const git=(root,args,opts={})=>execFileSync('git',['-C',root,...args],{stdio:['ignore','pipe','pipe'],maxBuffer:32*1024*1024,timeout:120000,...opts});
const sha=x=>/^[a-f0-9]{40}$/.test(x);
function validate(raw,file,at){
 if(!Object.hasOwn(files,file))throw Error('report allowlist');
 const limit=file==='data/multisport-board-model-research.json'?24e6:8e6;
 if(Buffer.byteLength(raw)>limit)throw Error('report size limit');
 const x=JSON.parse(raw),t=Date.parse(x.generatedAt);
 if(file==='data/paper-grade-performance.json')return require('../src/paper-grade-performance.cjs').validatePublic(x,at);
 if(file==='data/nba-secondary-threshold-performance.json')return require('../src/paper-grade-performance.cjs').validateSecondary(x,at);
 if(file==='data/model-challenger-evaluation.json')return require('../src/model-challenger-evaluation.cjs').validatePublic(x,at);
 if(file==='data/challenger-v4-evaluation.json'){require('../src/challenger-v4-evaluation.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/sportsbook-discrepancy-research.json'){require('../src/sportsbook-discrepancy-research.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/tier-challenger-research.json'){require('../src/tier-challenger-evaluation.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/challenger-v5-evaluation.json'){require('../src/challenger-v5-evaluation.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/model-qualification.json'){if(x.modelApproved!==false||/"(playerId|eventId|offerId|player)"/.test(JSON.stringify(x))||!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/pending-backlog.json'){require('./report-pending-backlog.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/context-screening.json'){require('./publish-context-screening.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/context-holds-research.json'){if(x.modelApproved!==false||/"(playerId|eventId|offerId|player|team)"/.test(JSON.stringify(x))||!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/cross-platform-line-research.json'){require('../src/cross-platform-line-research.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/standard-calibration-research.json'){require('../src/standard-calibration-research.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/lineup-correlation-evidence.json'){require('./report-lineup-correlations.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/challenger-v3-evaluation.json'){require('../src/challenger-v3-evaluation.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/challenger-v2-evaluation.json'){require('../src/challenger-v2-evaluation.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/esports-kill-model-evaluation.json'){require('../src/esports-kill-model.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/daily-improvement-cycle.json'){require('./daily-improvement-cycle.cjs').validatePublic(x);if(!Number.isFinite(t)||t>at)throw Error('public report contract');return {t};}
 if(file==='data/multisport-board-model-research.json')return require('../src/public-multisport-research-contract.cjs').validate(x,at);
 if((file===validationReport?x.schema:x.kind)!==files[file]||x.paidRequests!==0||x.modelApproved!==false||x.originalPlatformVerified!==false||!Number.isFinite(t)||t>at)throw Error('public report contract');
 if(file===validationReport){
  if(x.privateRepoUsed!==false||!x.bySport||!x.independentGrading)throw Error('validation report contract');
 }else if(file==='data/pickfinder-public-activity.json'){
  if(!Array.isArray(x.events)||!x.readiness||!x.delivery||x.delivery.nativePickFinder!=='unverified')throw Error('activity contract');
 }else if(file==='data/pickfinder-current-identity-registry.json'){
  const validDigest=d=>/^[a-f0-9]{64}$/.test(d||'');
  const reviewedNba=new Set((x.statisticalCrosswalks||[]).filter(r=>
   r.sport==='nba'&&r.namespace==='nba:official'&&r.evidenceKind==='independent_nba_schedule_and_roster_review'&&
   validDigest(r.crosswalkReceiptDigest)&&r.crosswalkReceiptDigest===r.nativeReceiptDigest&&/^\d+$/.test(String(r.playerId))&&
   Number.isFinite(Date.parse(r.proofAvailableAt))&&Date.parse(r.proofAvailableAt)<Date.parse(r.startAt)).
   map(r=>JSON.stringify([String(r.playerId),r.crosswalkReceiptDigest])));
  const reviewedPaths=new Map((x.reviewedStatIdentities||[]).filter(r=>
   r.evidenceKind==='archived_independently_reviewed_player_identity'&&validDigest(r.nativeReceiptDigest)&&
   validDigest(r.identityEvidenceSha256)&&Number.isFinite(Date.parse(r.proofAvailableAt))&&Date.parse(r.proofAvailableAt)<=t
  ).map(r=>[JSON.stringify([r.sport,String(r.playerId),r.nativeReceiptDigest,r.identityEvidenceSha256]),Date.parse(r.proofAvailableAt)]));
  const archiveIdentity=r=>r.timezoneReceiptDigests.length===0&&validDigest(r.archivedIdentityEvidenceSha256)&&
   (reviewedPaths.get(JSON.stringify([r.sport,String(r.playerId),r.identityReceiptDigest,r.archivedIdentityEvidenceSha256]))??Infinity)<=Date.parse(r.availableAt);
  const nflProofKey=r=>JSON.stringify([r.sourcePlayerPath??r.nflStatIdentityPath,r.playerId,r.profileDigest,r.nativeReceiptDigest??r.identityReceiptDigest]);
  const nflStats=new Map((x.nflStatProfileIdentities||[]).filter(r=>r.sport==='nfl'&&r.namespace==='nfl:gsis'&&
   r.evidenceKind==='nfl_weekly_roster_and_exact_completed_logs'&&/^00-\d{7}$/.test(r.playerId)&&
   /^\/players\/nfl\/[A-Za-z0-9_-]+$/.test(r.sourcePlayerPath)&&validDigest(r.profileDigest)&&validDigest(r.nativeReceiptDigest)&&
   r.activeStatusVerified===false&&r.eventTimeVerified===false&&Array.isArray(r.matchedCompletedGames)&&
   new Set(r.matchedCompletedGames).size===r.matchedCompletedGames.length&&r.matchedCompletedGames.length>=2&&
   r.matchedCompletedGames.every(g=>/^\d{4}_\d{1,2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(g))&&Date.parse(r.proofAvailableAt)<=t
  ).map(r=>[nflProofKey(r),r]));
  const nflLogProof=r=>{
   if(r.sport!=='nfl'||r.timezoneReceiptDigests.length!==0)return false;
   const p=nflStats.get(nflProofKey(r));
   return p?.matchedCompletedGames.includes(r.eventId)&&Date.parse(p.proofAvailableAt)<=Date.parse(r.availableAt)&&
    Date.parse(r.officialStartAt)<Date.parse(r.availableAt);
  };
  const identityEvidence=r=>Array.isArray(r.timezoneReceiptDigests)&&(
   r.timezoneReceiptDigests.length===3&&new Set(r.timezoneReceiptDigests).size===3&&r.timezoneReceiptDigests.every(validDigest)||
   r.sport==='nba'&&r.timezoneReceiptDigests.length===0&&r.crosswalkReceiptDigest===r.identityReceiptDigest&&
   reviewedNba.has(JSON.stringify([String(r.playerId),r.crosswalkReceiptDigest]))||archiveIdentity(r)||nflLogProof(r));
  const goalieGroup=r=>JSON.stringify([String(r.playerId),r.profileDigest,r.identityReceiptDigest]);
  const goalieEvent=r=>JSON.stringify([String(r.eventId),r.officialStartAt,r.availableAt,r.nativeDigest]);
  const goalieKind='authenticated_goalie_overview_and_official_final',goalie=new Map();
  for(const r of Array.isArray(x.qualifiedShadowStatistics)?x.qualifiedShadowStatistics:[]){
   if(r?.evidenceKind!==goalieKind)continue;
   if(r.sport!=='nhl'||!/^[0-9]+$/.test(String(r.playerId))||!/^[0-9]+$/.test(String(r.eventId))||
      !['saves','goalsAgainst'].includes(r.market)||!Number.isSafeInteger(r.value)||r.value<0||
      !Array.isArray(r.timezoneReceiptDigests)||r.timezoneReceiptDigests.length!==0||
      !Number.isFinite(Date.parse(r.officialStartAt))||Date.parse(r.officialStartAt)>=Date.parse(r.availableAt))throw Error('goalie shadow scope contract');
   const group=goalie.get(goalieGroup(r))||new Map(),k=goalieEvent(r),e=group.get(k)||{event:String(r.eventId),markets:new Set()};
   if(e.markets.has(r.market))throw Error('duplicate goalie shadow market');
   e.markets.add(r.market);group.set(k,e);goalie.set(goalieGroup(r),group);
  }
  for(const group of goalie.values())if(new Set([...group.values()].map(e=>e.event)).size!==group.size||group.size<2||
    [...group.values()].some(e=>e.markets.size!==2))throw Error('goalie shadow paired-game contract');
  if(x.qualifiedShadowStatistics!==undefined&&(!Array.isArray(x.qualifiedShadowStatistics)||x.qualifiedShadowStatistics.some(r=>
   !r||!(r.evidenceKind===goalieKind||r.evidenceKind==='verified_current_identity_and_independent_final_stat'&&identityEvidence(r))||
   r.productionModelEligible!==false||r.shadowResearchEligible!==true||r.operatorOfferVerified!==false||r.settlementVerified!==false||
   !validDigest(r.nativeDigest)||!validDigest(r.profileDigest)||!validDigest(r.identityReceiptDigest)||
   !Number.isFinite(r.value)||!Number.isFinite(Date.parse(r.availableAt))||Date.parse(r.availableAt)>t)))throw Error('shadow statistic evidence contract');
  if(!Array.isArray(x.rows)||!Array.isArray(x.registry)||!sha(x.archiveRevision)||x.rows.some(r=>r.operatorOfferVerified!==false||r.settlementVerified!==false||r.statisticalModelEligible!==false))throw Error('identity registry contract');
 }else if(!Array.isArray(x.rows)||x.researchOnly!==true||x.privateRepoUsed!==false||x.calibrated!==false){
  throw Error('ranking contract');
 }
 return {t};
}
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function stagedReceipts(root){
 const changes=git(root,['diff','--cached','--name-status','--no-renames','-z','HEAD']).toString().split('\0').filter(Boolean);
 if(changes.length%2||changes.length>256)throw Error('staged receipt diff');
 const result=[];
 for(let i=0;i<changes.length;i+=2){
  const [status,file]=changes.slice(i,i+2),m=file.startsWith(archiveRoot)&&/^([a-z-]+)\/([a-f0-9]{64})\.json$/.exec(file.slice(archiveRoot.length));
  if(status!=='A'||!m||!Object.hasOwn(receiptKinds,m[1]))throw Error('only new allowlisted NBA receipt paths may be archived');
  const index=git(root,['ls-files','-s','--',file]).toString().trim();
  const staged=/^100644 ([a-f0-9]{40}) 0\t/.exec(index);
  if(!staged)throw Error('immutable receipt mode');
  const raw=git(root,['cat-file','blob',staged[1]]);
  if(raw.length>12e6||createHash('sha256').update(raw).digest('hex')!==m[2])throw Error('immutable receipt hash');
  const doc=JSON.parse(raw);
  if(!receiptKinds[m[1]].includes(doc.kind))throw Error('immutable receipt schema');
  result.push({file,blob:staged[1],kind:m[1],doc});
 }
 return result;
}
// Only called on the full report after contract validation. Never read a sidecar from disk.
const boardPath='data/multisport-board-model-research.json';
const digestPath='data/prop-nexus-shortlist.json';
function shortlist(report,blob){
 const board=JSON.parse(report), groups=new Map(), latest=new Map();
 for(const r of board.results){
  if(r.platform==='PrizePicks'&&r.source==='partner-api.prizepicks.com'&&Number.isFinite(Date.parse(r.observedAt)))
   latest.set(r.sport,Math.max(latest.get(r.sport)||0,Date.parse(r.observedAt)));
 }
 for(const r of board.rows){
  const c=r.contextResearch;
  if(!r.team||!r.opponent||!['standard','goblin'].includes(r.tier)||
    Date.parse(r.observedAt)!==latest.get(r.sport)||Date.parse(r.gameStartAt)<=Date.parse(board.generatedAt)||
    c?.status!=='paper_challenger'||['out','doubtful'].includes(c.availability))continue;
  const key=JSON.stringify([r.sport,r.gameStartAt,...[r.team,r.opponent].sort(),r.tier]);
  if(!groups.has(key))groups.set(key,new Map());
  const group=groups.get(key), id=JSON.stringify([r.team,r.player,r.market]);
  if(group.has(id)&&group.get(id).score>=c.score)continue;
  const sample=s=>s?[s[r.side.toLowerCase()],s.n]:null;
  group.set(id,{sport:r.sport,gameStartAt:r.gameStartAt,observedAt:r.observedAt,team:r.team,opponent:r.opponent,
   player:r.player,market:r.market,line:r.line,side:r.side,tier:r.tier,score:c.score,availability:c.availability,
   last10:sample(r.historyProfile?.windows.find(w=>w.limit===10)),h2h:sample(r.historyProfile?.headToHead)});
 }
 const byScore=(a,b)=>b.score-a.score||a.player.localeCompare(b.player);
 const ranked=[...groups.values()].flatMap(g=>[...g.values()].sort(byScore).slice(0,8)).sort(byScore);
 const meta={kind:'prop_nexus_shortlist_v1',platform:'PrizePicks',generatedAt:board.generatedAt,boardBlob:blob,
  researchOnly:true,calibrated:false,modelApproved:false,liveAvailabilityVerified:false,positiveParticipationVerified:false,
  scope:'Top 8 per game and tier at generation. Check gameStartAt and observedAt before use. Samples are [hits,games].',
  shortlisted:ranked.length};
 // Keep the summary small even on large slates. Each row is separately addressable by line.
 const lines=[];let bytes=0;
 for(const r of ranked){
  const line=JSON.stringify(r);bytes+=Buffer.byteLength(line)+2;
  if(bytes>320000)break;
  lines.push(line);
 }
 return JSON.stringify({...meta,truncated:lines.length<ranked.length}).slice(0,-1)+',"rows":[\n'+lines.join(',\n')+'\n]}\n';
}
async function publish(root,file,{now=Date.now,backoff=ms=>sleep(ms),beforePush=()=>{}}={}){
 if(!Object.hasOwn(files,file))throw Error('report allowlist');
 const report=fs.readFileSync(path.join(root,file));
 const wanted=validate(report,file,now());
 const checkout=git(root,['rev-parse','HEAD']).toString().trim();
 const receipts=file===validationReport?stagedReceipts(root):[];
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pf-derived-index-'));
 const env={...process.env,GIT_INDEX_FILE:path.join(tmp,'index')};
 const remote=()=>{git(root,['fetch','--no-tags','origin','main']);return git(root,['rev-parse','FETCH_HEAD']).toString().trim();};
 const read=(rev)=>{try{return git(root,['show',rev+':'+file]);}catch{return null;}};
 const equivalentOrNewer=old=>{
  if(!old)return false;
  if(report.equals(old))return true;
  try{return validate(old,file,now()).t>=wanted.t;}catch{return false;}
 };
 try{
  const blob=git(root,['hash-object','-w','--stdin'],{input:report,stdio:['pipe','pipe','pipe']}).toString().trim();
  const summary=file===boardPath?{file:digestPath,kind:'shortlist',blob:git(root,['hash-object','-w','--stdin'],
    {input:shortlist(report,blob),stdio:['pipe','pipe','pipe']}).toString().trim()}:null;
  for(let i=0;i<8;i++){
   const parent=remote();
   if(!sha(parent)||!sha(blob))throw Error('git revision');
   git(root,['merge-base','--is-ancestor',checkout,parent]);
   const publishReport=!equivalentOrNewer(read(parent)), adds=[];
   if(summary&&publishReport){
    const prior=git(root,['ls-tree',parent,'--',digestPath]).toString().trim();
    if(!prior.startsWith('100644 blob '+summary.blob+'\t'))adds.push(summary);
   }
   for(const receipt of receipts){
    const entry=git(root,['ls-tree',parent,'--',receipt.file]).toString().trim();
    if(!entry)adds.push(receipt);
    else if(!entry.startsWith('100644 blob '+receipt.blob+'\t'))throw Error('immutable receipt conflict');
   }
   if(!publishReport&&!adds.length)return {status:'already_current_or_newer',commit:parent};
   // If another writer committed model-lock evidence after our input checkout,
   // do not archive an overlapping forecast or grade computed from stale inputs.
   for(const kind of ['nba-forecasts','nba-grades'])if(adds.some(r=>r.kind===kind)&&
     git(root,['diff','--name-only',checkout,parent,'--',archiveRoot+kind+'/']).toString().trim())
    throw Error('model archive advanced; rebuild forecasts or grades on current main');
   git(root,['read-tree',parent],{env});
   if(publishReport)git(root,['update-index','--add','--cacheinfo','100644,'+blob+','+file],{env});
   for(const a of adds)git(root,['update-index','--add','--cacheinfo','100644,'+a.blob+','+a.file],{env});
   const tree=git(root,['write-tree'],{env}).toString().trim();
   const commit=git(root,['-c','user.name=Prop Nexus public research reporting','-c','user.email=41898282+github-actions[bot]@users.noreply.github.com','commit-tree',tree,'-p',parent,'-m','Publish validated public research website report']).toString().trim();
   const paths=[...(publishReport?[file]:[]),...adds.map(a=>a.file)].sort();
   const diff=git(root,['diff-tree','--no-commit-id','--name-only','-r',commit]).toString().trim().split('\n').sort();
   if(JSON.stringify(diff)!==JSON.stringify(paths))throw Error('report staged paths');
   await beforePush({i,parent,commit});
   for(const a of adds)if(a.kind==='nba-forecasts'&&!canArchive(a.doc,now()))throw Error('forecast archive gate rejected an invalid or late frame');
   try{git(root,['push','origin',commit+':refs/heads/main']);}
   catch{if(i<7)await backoff(1000*(i+1));continue;}
   const confirmed=remote();
   git(root,['merge-base','--is-ancestor',commit,confirmed]);
   if(!equivalentOrNewer(read(confirmed)))throw Error('remote report changed after publication');
   if(summary&&git(root,['ls-tree',commit,'--',digestPath]).toString().trim().split(/\s+/)[2]!==summary.blob)throw Error('shortlist readback');
   for(const a of receipts)if(!git(root,['ls-tree',confirmed,'--',a.file]).toString().startsWith('100644 blob '+a.blob+'\t'))throw Error('remote receipt changed after publication');
   return {status:'published_and_verified',commit};
  }
  throw Error('concurrent main update exhausted publication retries');
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
module.exports={publish,validate};
if(require.main===module)publish(process.cwd(),process.argv[2]).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error('Public PickFinder publisher failed closed: '+e.message.split('\n')[0]);process.exitCode=1;});
