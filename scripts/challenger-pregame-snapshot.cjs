"use strict";
const {offerSideEvidence,effectEvidence}=require("../src/v5-confidence-audit.cjs");
// Immutable pregame predictions from every frozen challenger (V1-V4) and development V5 (= V4 blended with layers
// whose weights were fitted on earlier slates; weight 0 keeps V5 equal to V4). V5's pregame inputs are archived too
// for today's frozen offers whose games have not started. Runs after each protected capture window (07:45 and
// 10:45 PT). Each model is the frozen code, trained only on games before today's slate. Records are archived with
// readback clocks; a record counts only if read back 15+ minutes before its game. Nothing is backdated: offers
// whose games start before the snapshot are skipped.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const frozen=require("../src/model-challenger-evaluation.cjs");
const X=require("../src/tier-challenger-evaluation.cjs");
const C=require("./pregame-context-inputs.cjs");
const PREFIX="morning/challenger-pregame-v1",FREEZES="morning/paper-cal-v1",dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const LANES=["scheduled","underdog-scheduled","deployment","alltier-scheduled","alltier-underdog-scheduled","alltier-deployment"];
// Models scored without the frozen ablation refits, whose table snapshots discard. A model is listed only after a real
// snapshot gave bit-identical values both ways: V3 run 51055705306 (all sports), V4 run 51139375610 and
// V1 with V2 run 51526480861 (one job per sport).
const SKIP_ABLATION=new Set(["v1","v2","v3","v4"]);
const REVISIONS={v1:"bfc753a139e7ba6e",v2:"137b7706d58d6b6d",v3:"15388355475c7ef7",v4:"62d35e5e7dc4b7cc"};
const minutePT=t=>Number(dayClock(t).hour)*60+Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",minute:"2-digit"}).format(new Date(t)));
const protectedWindow=t=>{const m=minutePT(t);return (m>=350&&m<=460)||(m>=530&&m<=640);};
async function todaysRows(a,date){
 const {verifyRead}=require("./morning-paper-research.cjs"),rows=[];
 for(const slot of ["06","09"])for(const sport of ["NBA","NHL","NFL"])for(const lane of LANES){
  const base=[FREEZES,date,slot,sport,lane].join("/"),rb=await a.read(base+"/receipt.json",{missingOk:true});if(!rb)continue;
  const r=JSON.parse(rb),fb=await a.read(base+"/frames/"+r.digest+".json",{missingOk:true});if(!fb||sha(fb)!==r.digest)continue;
  const f=JSON.parse(fb);if(!verifyRead(f,r))continue;rows.push(...f.rows);
 }
 return rows;
}
// Restricted work file for one worker job's results at one snapshot clock (write-once; never public). A row shard
// {index,count} (count>1) gets its own file; without one the key is unchanged.
const workKey=(models,t0,shard=null)=>PREFIX+"/work/"+dayClock(t0).date+"/"+new Date(t0).toISOString().replace(/[:.]/g,"-")+"/"+models.join("-")+(shard&&shard.count>1?"-s"+shard.index+"of"+shard.count:"")+".json";
// Row shards (Dec 14 10:45 PT run 49364112593: the V4 worker passed 190 min on 10k+ rows; V3/V4 time grows with rows).
// Row j belongs to shard j % count. The frozen V3/V4 scorers fit one model per market from the market list of the
// rows they are given, and team opportunity series are built from that market list too, so a shard is scored together
// with the first row of every market (in the original order): the market list, and so every fitted model and feature,
// is the same as for the full row set. Representative rows outside the shard are scored but never used from the shard.
const shardOf=v=>{const m=/^(\d+)\/(\d+)$/.exec(String(v??""));if(!m)return null;const index=Number(m[1]),count=Number(m[2]);return count>1&&index<count?{index,count}:null;};
function shardRows(rows,{index,count}){const first=new Map();rows.forEach((r,j)=>{const k=r.sport+"|"+r.market;if(!first.has(k))first.set(k,j);});
 const reps=new Set(first.values());return rows.filter((r,j)=>j%count===index||reps.has(j));}
// Worker job state from this run's own GitHub Actions job list (read-only metadata), so the parent never scores a
// shard itself while its worker job is still running (handoff cg-20261214-shard-deadline). Matrix job names look like
// "worker (v2,v4, 1)". One shared lookup is cached for a minute (eight pollers, GITHUB_TOKEN rate limit).
// Returns state(models,shard) -> "completed" | "active" | null (unknown); null when not configured.
const jobName=(models,shard)=>"worker ("+models.join(",")+(shard&&shard.count>1?", "+shard.index:"")+")";
function workerJobStates({repo=process.env.GITHUB_REPOSITORY,runId=process.env.GITHUB_RUN_ID,token=process.env.GITHUB_TOKEN,client=fetch,clock=Date.now,ttl=55000}={}){
 if(!repo||!runId||!token)return null;
 let cache=null,at=-Infinity,pending=null;
 const load=async()=>{const jobs=[];for(let page=1;page<=3;page++){const r=await client("https://api.github.com/repos/"+repo+"/actions/runs/"+runId+"/jobs?per_page=100&page="+page,{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","User-Agent":"snapshot-worker-gate/1.0"},signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error("jobs_http_"+r.status);const b=await r.json();jobs.push(...(b.jobs??[]));if(jobs.length>=(b.total_count??0)||!(b.jobs??[]).length)break;}
  return new Map(jobs.map(j=>[j.name,j.status]));};
 return async(models,shard)=>{
  if(clock()-at>=ttl&&!pending)pending=load().then(m=>{cache=m;at=clock();},()=>{cache=null;at=clock();}).finally(()=>{pending=null;});
  if(pending)await pending;
  const st=cache?.get(jobName(models,shard));return st==="completed"?"completed":st?"active":null;};
}
// Poll the archive for a remote worker's result. Without job states (local or tests without them): null after the
// deadline (default 150 min after the clock), as before. With job states (remote workflow) the soft deadline does not
// apply: a completed worker job gets one final readback and then null (fallback allowed); while the job is active or
// its state is unknown the parent keeps waiting, and at the hard deadline (default 240 min after the clock) it fails
// closed (throws) instead of scoring a shard that a live worker may still write.
async function pollWorker(a,models,t0,{deadline=t0+Number(process.env.SNAPSHOT_WORKER_WAIT_MIN||150)*60000,hardDeadline=t0+Number(process.env.SNAPSHOT_WORKER_HARD_MIN||240)*60000,every=60000,sleep=ms=>new Promise(r=>setTimeout(r,ms)),clock=Date.now,shard=null,jobState=null}={}){
 const readOnce=async()=>{const b=await a.read(workKey(models,t0,shard),{missingOk:true}).catch(()=>null);if(!b)return undefined;try{return JSON.parse(b);}catch{return null;}};
 for(;;){const r=await readOnce();if(r!==undefined)return r;
  if(jobState){const st=await jobState(models,shard).catch(()=>null);
   if(st==="completed"){const f=await readOnce();return f===undefined?null:f;}
   if(clock()+every>hardDeadline)throw Error("snapshot_worker_still_active:"+jobName(models,shard)+":"+(st??"unknown"));}
  else if(clock()+every>deadline)return null;
  await sleep(every);}
}
// Worker process for parallel scoring: same script, fixed clock, writes only a temp result file (never the archive).
function spawnWorker(models,t0){
 const out=path.join(require("node:os").tmpdir(),"snapshot-"+models.join("-")+"-"+process.pid+".json");
 return new Promise(res=>{const c=require("node:child_process").spawn(process.execPath,[__filename],{env:{...process.env,SNAPSHOT_WORKER_MODELS:models.join(","),SNAPSHOT_AT:new Date(t0).toISOString(),SNAPSHOT_WORKER_OUT:out},stdio:["ignore","ignore","inherit"]});
  c.on("error",()=>res(null));c.on("exit",code=>{if(code!==0)return res(null);try{res(JSON.parse(fs.readFileSync(out,"utf8")));}catch{res(null);}});});
}
// Worker pairs [v1,v3] and [v2,v4]: accept a worker's second model only if its row keys and its first model's values
// (always scored on every row) are bit-identical to the parent's own. Returns the accepted {i, m} pairs. With shards
// (count>1), got[i] is the list of shard results for pair i; each shard is accepted on its own (also checking its
// shard label and that it holds no value outside its shard) and is returned as {i, m, shard}.
function acceptWorkers(got,keys,own,count=1){
 const same=(x,y)=>Array.isArray(x)&&Array.isArray(y)&&x.length===y.length&&x.every((v,i)=>Object.is(v,y[i]));
 const ok=(w,base,m)=>w&&same(w.keys,keys)&&same(w.values?.[base],own(base))&&Array.isArray(w.values?.[m])&&w.values[m].length===keys.length&&!String(w.status?.[m]??"").startsWith("failed");
 const pairs=[[0,"v1","v3"],[1,"v2","v4"]];
 if(!(count>1))return pairs.filter(([i,base,m])=>ok(got[i],base,m)).map(([i,,m])=>({i,m}));
 const out=[];for(const [i,base,m] of pairs)for(let s=0;s<count;s++){const w=got[i]?.[s];
  if(ok(w,base,m)&&w.shard?.index===s&&w.shard?.count===count&&w.values[m].every((v,j)=>v===null||j%count===s))out.push({i,m,shard:s});}
 return out;
}
// Read-only check (SNAPSHOT_ABLATION_PARITY=<models>, verify-snapshot-parallel.yml): score the same rows first without the
// frozen ablation refits, whose result this script discards, and then with them, and compare every value bit for bit.
// The run without refits goes first, so nothing the full path leaves behind can reach it. Never writes to the archive.
function ablationParity(models,rows,scoreAll,keys,onPass=()=>{}){
 const names=models.split(",");if(!names.length||names.some(m=>!keys[m]))throw Error("ablation_parity_models_invalid");
 const pass=skip=>{for(const r of rows)for(const m of names)delete r.c[keys[m]];const s=Date.now();scoreAll(skip);const seconds=Math.round((Date.now()-s)/1000);onPass(skip,seconds);return {seconds,values:names.map(m=>rows.map(r=>r.c[keys[m]]))};};
 const fast=pass(true),full=pass(false),byModel={};
 for(const [i,m] of names.entries()){const b=byModel[m]={identical:0,different:0,unscored:0};
  rows.forEach((_,j)=>{const x=fast.values[i][j],y=full.values[i][j];if(!Object.is(x,y))b.different++;else if(Number.isFinite(x))b.identical++;else b.unscored++;});}
 return {verdict:names.every(m=>byModel[m].different===0&&byModel[m].identical>0)?"identical":"differs",byModel,skipSeconds:fast.seconds,fullSeconds:full.seconds};
}
// True while a sequential fallback may start: unset/invalid limit = always (earlier behaviour).
const fallbackAllowed=(nowMs,t0,lastMin)=>{const n=Number(lastMin);return !(lastMin!==undefined&&lastMin!==""&&Number.isFinite(n)&&n>=0)||nowMs<=t0+n*60000;};
// Pregame decisions exist for Standard offers only. Availability belongs to the player and the game, so another offer of
// the same player and game (Goblin, Demon, alternate) may use the latest one. Market-specific fields are not shared.
function playerDecisions(offers,decisions){
 const key=g=>JSON.stringify([g.sport,String(g.eventId),String(g.playerId),g.team??null]),latest=new Map();
 for(const g of offers){const d=decisions(g);if(!d||g.eventId==null||g.playerId==null)continue;
  const k=key(g),old=latest.get(k);if(!old||dt(d.at)>dt(old.at))latest.set(k,d);}
 return g=>{const d=latest.get(key(g));return d?{at:d.at,injuryStatus:d.injuryStatus,injuryObservedAt:d.injuryObservedAt,injurySource:d.injurySource,availabilityIds:d.availabilityIds,startAt:d.startAt}:null;};
}
async function run(a,{now=()=>Date.now(),root=path.join(__dirname,".."),parallel=process.env.SNAPSHOT_PARALLEL==="remote"?"remote":process.env.SNAPSHOT_PARALLEL==="1"}={}){
 // Parallel scoring (opt-in, SNAPSHOT_PARALLEL=1; off by default after run 48654720120 starved one 16 GB runner of
 // memory with three processes): workers re-run the same deterministic loading with the parent's fixed clock and score
 // [v1,v3] and [v2,v4]; results are used only when their row keys and their v1/v2 outputs are bit-identical to the
 // parent's own. Otherwise (or if a worker fails) the parent scores sequentially, exactly as before.
 const worker=process.env.SNAPSHOT_WORKER_MODELS?process.env.SNAPSHOT_WORKER_MODELS.split(","):null;
 // Remote shards: SNAPSHOT_SHARDS=<count> on the parent; SNAPSHOT_WORKER_SHARD=<index>/<count> on each worker job.
 const shardCount=parallel==="remote"&&!worker?Math.max(1,Math.floor(Number(process.env.SNAPSHOT_SHARDS)||1)):1,myShard=worker?shardOf(process.env.SNAPSHOT_WORKER_SHARD):null;
 const t0=process.env.SNAPSHOT_AT?dt(process.env.SNAPSHOT_AT):now();if(!Number.isFinite(t0))throw Error("snapshot_clock_invalid");
 if(protectedWindow(t0))return {status:"protected_window_skip"};
 // remote: worker jobs on separate runners (own 16 GB each) put their results in the restricted archive; the parent
 // polls for them. local: child processes on this runner (opt-in only; one runner's memory is shared).
 const jobState=parallel==="remote"&&!worker?workerJobStates():null;
 const workers=worker||!parallel?[]:[["v1","v3"],["v2","v4"]].map(ms=>parallel!=="remote"?spawnWorker(ms,t0):shardCount>1?Promise.all(Array.from({length:shardCount},(_,i)=>pollWorker(a,ms,t0,{shard:{index:i,count:shardCount},jobState}))):pollWorker(a,ms,t0,{jobState}));
 // A fail-closed poller can reject before the parent awaits it (still thrown at the await); avoid an unhandled rejection.
 workers.forEach(p=>p.catch?.(()=>{}));
 // Stage timings (seconds, counts only) so a slow run shows where the time goes.
 const stages={},mark=(k,s=Date.now())=>{stages[k]=Math.round((Date.now()-(mark.last??s))/1000);mark.last=Date.now();const rssMb=Math.round(process.resourceUsage().maxRSS/1024);stages.peakRssMb=Math.max(stages.peakRssMb??0,rssMb);console.error(JSON.stringify({stage:k,seconds:stages[k],peakRssMb:rssMb,...(process.env.SNAPSHOT_WORKER_MODELS?{worker:process.env.SNAPSHOT_WORKER_MODELS}:{})}));};mark.last=Date.now();
 if(require("./evaluate-challenger-v4.cjs").revision(root)!==REVISIONS.v4)throw Error("v4_revision_changed");
 const {date,hour}=dayClock(t0),at=new Date(t0).toISOString();
 const open=(await todaysRows(a,date)).filter(r=>dt(r.startAt)>t0+45*60000);
 // Separate labelled slice (owner decision 2026-12-11): PrizePicks-labelled NBA thresholds from The Odds API ledger.
 const OT=require("../src/odds-threshold-slice.cjs"),{readLedger}=require("./grade-odds-threshold-ledger.cjs");
 const ledgerRows=[];for(const slot of ["06","09"]){try{ledgerRows.push(...(await readLedger(a,date,slot)).rows);}catch{}}
 const secondary=OT.offers(ledgerRows).filter(o=>dt(o.asOf)<=t0&&dt(o.startAt)>t0+45*60000),secondaryStats={ledgerRows:ledgerRows.length,offers:secondary.length,insufficientHistory:0};
 open.push(...secondary);
 mark("read_frozen_rows");if(!open.length)return {status:"no_open_frozen_rows",date};
 const {grades}=await readGrades(a,t0,45);mark("read_grades");
 const finals=finalsAsOfEachFreeze(root,[...grades,...open],at,history);await attachSpecialTeams(a,finals,at);mark("finals_as_of");
 // Pregame historical baseline for secondary offers (finals archived before each offer's freeze); too little history
 // drops the offer, as the paper freeze does.
 for(let i=open.length-1;i>=0;i--){const o=open[i];if(!o.secondarySource)continue;const b=OT.baseline(o,finals);
  if(!b){open.splice(i,1);secondaryStats.insufficientHistory++;continue;}o.baseline=b;}
 const idx=frozen.indexHistory(finals),cut=frozen.slateOf(at);
 const std=X.stdTrainingRows(grades.filter(g=>dt(g.officialFinalAt)<dt(cut+"T08:00:00Z")));
 // V5 (parent only) reads the comparison forecasts. Workers and the parity check return V1-V4 values only.
 const rowIdx=worker||process.env.SNAPSHOT_ABLATION_PARITY?frozen.indexHistory([]):idx;
 const rows=open.filter(r=>C.eligible(r,t0)).map(r=>({sport:r.sport,market:r.market,platform:r.platform,tier:r.tier,slate:cut,t:dt(r.asOf),y:NaN,g:r,c:{...frozen.challengers(r,rowIdx)}}));
 mark("index_and_training_rows");const loaded=await C.load(a,finals,open,{at:t0});mark("context_load");
 const ctx={nba:loaded.nba,nhl:require("../src/nhl-context-v4.cjs").buildNhlContext(finals),nfl:loaded.nfl};
 if(process.env.SNAPSHOT_ABLATION_PARITY){
  // One sport per job (SNAPSHOT_PARITY_SPORT): both passes over every sport do not fit one V4 job. Every fit is per
  // sport and market, so a sport's rows get the same values as in the full call.
  const sport=process.env.SNAPSHOT_PARITY_SPORT||null,some=sport?rows.filter(r=>r.sport===sport):rows;if(!some.length)throw Error("ablation_parity_no_rows");
  const parity=ablationParity(process.env.SNAPSHOT_ABLATION_PARITY,some,skipAblation=>process.env.SNAPSHOT_ABLATION_PARITY.split(",").forEach(m=>X.scoreModel(m,some,std,finals,idx,cut,{...ctx,skipAblation})),X.KEYS,
   (skip,seconds)=>console.error(JSON.stringify({stage:skip?"parity_without_refits":"parity_with_refits",seconds})));
  const bySport={};for(const x of some)bySport[x.sport]=(bySport[x.sport]??0)+1;
  return {status:"ablation_parity",rows:some.length,bySport,...parity,stages};}
 const status={},score=(name,shard=null)=>{const k=X.KEYS[name],inShard=(r,j)=>!shard||j%shard.count===shard.index;
  // A shard writes only its own rows: values of representative rows outside it are restored afterwards.
  const keep=shard?rows.map((r,j)=>inShard(r,j)?undefined:[r.c[k]]):null;
  try{X.scoreModel(name,shard?shardRows(rows,shard):rows,std,finals,idx,cut,{...ctx,skipAblation:SKIP_ABLATION.has(name)});status[name]=rows.some((r,j)=>inShard(r,j)&&Number.isFinite(r.c[k]))?"scored":"no_predictions";}catch(e){status[name]="failed:"+String(e?.name??"error");}
  if(keep)rows.forEach((r,j)=>{if(keep[j]){if(keep[j][0]===undefined)delete r.c[k];else r.c[k]=keep[j][0];}});
  mark("score_"+name+(shard?"_s"+shard.index+"of"+shard.count:""));};
 const keys=rows.map(r=>JSON.stringify([r.g.platform,r.g.offerId,r.g.asOf,r.g.market,r.g.line,r.g.playerId]));
 if(worker){
  // A shard worker scores its first model (the check model) on every row and the others on its shard only.
  worker.forEach((m,i)=>score(m,myShard&&i>0?myShard:null));
  const body=JSON.stringify({keys,status,peakRssMb:stages.peakRssMb,stages,...(myShard?{shard:myShard}:{}),values:Object.fromEntries(worker.map((m,i)=>[m,rows.map((r,j)=>myShard&&i>0&&j%myShard.count!==myShard.index?null:r.c[X.KEYS[m]]??null)]))});
  if(process.env.SNAPSHOT_WORKER_OUT)fs.writeFileSync(process.env.SNAPSHOT_WORKER_OUT,body);
  else await immutable(a,workKey(worker,t0,myShard),Buffer.from(body));
  return {status:"worker_done",models:worker,...(myShard?{shard:myShard}:{}),stages};}
 score("v1");score("v2");
 let accepted=[];
 if(workers.length){const got=await Promise.all(workers);
  const own=m=>rows.map(r=>r.c[X.KEYS[m]]??null);
  const peak=w=>w?.peakRssMb??null;stages.workerPeakRssMb=got.map(w=>shardCount>1?(w??[]).map(peak):peak(w));
  // Each worker (or shard) is checked on its own: identical row keys and a bit-identical V1 (or V2). One that timed
  // out or differs is ignored and only its model (or shard) is scored here; verified ones are kept.
  accepted=acceptWorkers(got,keys,own,shardCount);
  for(const {i,m,shard} of accepted){const w=shardCount>1?got[i][shard]:got[i],v=w.values[m];rows.forEach((r,j)=>{if(v[j]!==null)r.c[X.KEYS[m]]=v[j];});
   if(shardCount<=1||status[m]!=="scored")status[m]=w.status[m];}
  mark(accepted.length?"score_"+[...new Set(accepted.map(x=>x.m))].join("_")+"_parallel":"parallel_rejected");}
 const ms=["v3","v4"],done=m=>shardCount>1?accepted.filter(x=>x.m===m).map(x=>x.shard):accepted.some(x=>x.m===m)?[0]:[];
 const missing=Object.fromEntries(ms.map(m=>[m,shardCount>1?Array.from({length:shardCount},(_,s)=>s).filter(s=>!done(m).includes(s)):done(m).length?[]:[0]]));
 // Sequential fallback only while it can still finish inside the parent job (Dec 16 07:45 PT run 49836902786: two V4
 // shard workers hit their limit and the parent began re-scoring them at 190 min; one frozen V4 shard costs about as
 // much as the whole model because every shard fits every market). Past SNAPSHOT_FALLBACK_LAST_MIN after the clock a
 // missing model or shard is left unscored (null) and the snapshot freezes what was verified, labelled "rest_unscored".
 const fallbackOk=()=>fallbackAllowed(now(),t0,process.env.SNAPSHOT_FALLBACK_LAST_MIN),unscored=[];
 for(const m of ms){if(!missing[m].length)continue;if(!fallbackOk()){unscored.push(m);if(missing[m].length===(shardCount>1?shardCount:1))status[m]="unscored_fallback_deadline";continue;}
  if(shardCount>1&&missing[m].length<shardCount){const before=status[m];for(const s of missing[m])score(m,{index:s,count:shardCount});if(before==="scored")status[m]="scored";}
  else score(m);}
 const full=ms.filter(m=>!missing[m].length);
 status.parallel=!workers.length?"off":full.length===2?"verified_identical_v1_v2":shardCount>1&&ms.some(m=>missing[m].length<shardCount)?"partial_shards_"+ms.map(m=>m+"_"+(shardCount-missing[m].length)+"of"+shardCount).join("_")+(unscored.length?"_rest_unscored":"_rest_sequential"):full.length===1?"partial_"+full[0]+"_verified_"+ms.find(m=>m!==full[0])+(unscored.length?"_unscored":"_sequential"):unscored.length?"rejected_unscored":"rejected_sequential_fallback";
 if(unscored.length)status.unscored=Object.fromEntries(unscored.map(m=>[m,missing[m]]));
 if(shardCount>1)status.shards=shardCount;
 // V5 live: pregame availability from our own context-hold decisions read back before this snapshot, layer
 // probabilities from the shared V5 code, weights from the latest published V5 evaluation (earlier slates only).
 const V5=require("../src/challenger-v5-evaluation.cjs"),TA=require("../src/teammate-absence.cjs");
 let weights={},weightsFrom=null;try{const e=JSON.parse(fs.readFileSync(path.join(root,"data/challenger-v5-evaluation.json"),"utf8"));if(dt(e.generatedAt)<t0){weights=e.development?.weights??{};weightsFrom=e.generatedAt;}}catch{}
 try{weights=V5.advanced.mergeReports(weights,JSON.parse(fs.readFileSync(path.join(root,"data/tier-challenger-research.json"),"utf8")),t0);}catch{}
 const hold=new Map();let holdDocs=0;
 for(const doc of await require("./context-holds.cjs").readHolds(a,date).catch(()=>[])){if(!(dt(doc.readbackAt)<=t0))continue;holdDocs++;
  for(const x of doc.decisions??[]){const k=JSON.stringify([x.platform,x.offerId,x.asOf]),o=hold.get(k);if(!o||dt(doc.readbackAt)>dt(o.at))hold.set(k,{...x,at:doc.readbackAt});}}
 const decisions=g=>hold.get(JSON.stringify([g.platform,g.offerId,g.asOf]))??null;ctx.nbaAvailability=decisions;
 const sharedDecision=playerDecisions(open,decisions);
 // Players with no held decision at all: the same archived injury reports, read directly.
 const reported=await require("./v5-player-availability.cjs").lookup(a,open,at).catch(()=>null);loaded.counts.playerAvailability=reported?.diagnostics??{unavailable:true};
 const listed=await require("./v5-player-positions-archive.cjs").load(a,root,at,{finals,offers:rows.map(r=>r.g)});loaded.counts.playerPositions=listed.diagnostics;
 ctx.availability=g=>decisions(g)??sharedDecision(g)??reported?.forOffer(g)??null;
 const advancedIndex=V5.advanced.historyIndex(finals,{positions:listed.positions});
 const pbp=await require("./v5-nfl-pbp-archive.cjs").load(a,rows.map(r=>r.g));ctx.nflPbp=pbp.forOffer;loaded.counts.nflPbp=pbp.diagnostics;
 const nbaTracking=await require("./v5-nba-tracking-archive.cjs").load(a,rows.map(r=>r.g),at);ctx.nbaTracking=nbaTracking.forOffer;loaded.counts.nbaTracking=nbaTracking.diagnostics;
 const propLine=await require("./v5-propline-context.cjs").lookup(a,rows.map(r=>r.g),()=>at);
 // Fitted on Standard offers only, so other tiers do not receive it.
 const underdogPrice=V5.underdogPrices(open.filter(g=>dt(g.asOf)<=t0));
 const sportsbook=await require("./v5-sportsbook-context.cjs").lookup(a,[date]).catch(()=>({documents:0,quotes:0,forOffer:null}));loaded.counts.sportsbook={documents:sportsbook.documents,quotes:sportsbook.quotes};
 const tix=TA.index(finals),v5={rows:0,withDecision:0,withSharedDecision:0,withPlayerReport:0,coverageBySport:{},abstained:0,teammateOut:0,opponentOut:0,injuryLayer:0,opponentLayer:0,underdogLayer:0,sportsbookLayer:0,decisionDocs:holdDocs,weightsFrom,advancedCoverage:{},advancedChanged:0};
 for(const r of rows){const p4=r.c[X.KEYS.v4];if(!Number.isFinite(p4))continue;v5.rows++;
  const own=decisions(r.g),shared=own?null:sharedDecision(r.g),d=own??shared??reported?.forOffer(r.g)??null,info=V5.infoFor(r.g,null,()=>d);let lay={selfOut:false,injury:null,opponent:null};
  if(info){if(own){v5.withDecision++;try{lay=V5.layerInputs(r.g,tix,finals,info,{},p4);}catch{}}
   // The absence layers were fitted on offers with their own check; a shared one only applies the ruled-out abstention.
   else{if(shared)v5.withSharedDecision++;else v5.withPlayerReport++;lay.selfOut=info.selfOut;}
   if(info.teammatesOut.length)v5.teammateOut++;if(info.opponentOut.length)v5.opponentOut++;}
  const abstain=lay.selfOut||!!(d&&/^(out|inactive|doubtful|news_ruled_out)$/i.test(d.injuryStatus??""));if(abstain)v5.abstained++;
  if(Number.isFinite(lay.injury))v5.injuryLayer++;if(Number.isFinite(lay.opponent))v5.opponentLayer++;
  for(const [k,x] of [["injuryUnavailable",lay.injuryReason],["opponentUnavailable",lay.opponentReason]])if(x){v5[k]??={};v5[k][x]=(v5[k][x]??0)+1;}
  const advanced=V5.advanced.inputs(r.g,r.c,advancedIndex,ctx),researchProfile=V5.advanced.profile(r.g,advancedIndex),q=propLine.forOffer(r.g);
  if(Number.isFinite(q?.probabilityHigher))advanced.propLineConsensus=q.probabilityHigher;
  for(const name of Object.keys(advanced))v5.advancedCoverage[name]=(v5.advancedCoverage[name]??0)+1;
  const seen=v5.coverageBySport[r.g.sport]??={rows:0,injuryCheck:0,positionDefense:0,noPositionDefense:{}};seen.rows++;if(d)seen.injuryCheck++;
  if("positionSpecificOpportunityDefense" in advanced||"positionGameDefense" in advanced)seen.positionDefense++;
  else{const why=V5.advanced.positionDefenseReason(r.g,advancedIndex)??"other";seen.noPositionDefense[why]=(seen.noPositionDefense[why]??0)+1;}
  if(r.g.sport==="NHL"&&V5.advanced.powerPlayMarkets.has(r.g.market)){const pp=seen.powerPlay??={rows:0,trend:0,none:{}};pp.rows++;
   if("nhlPowerPlayWorkloadTrend" in advanced)pp.trend++;else{const why=V5.advanced.powerPlayReason(r.g,advancedIndex)??"other";pp.none[why]=(pp.none[why]??0)+1;}}
  const known=seen.known??={};for(const name of Object.keys(V5.advanced.conditionsOf(r.g,advancedIndex,ctx).buckets))known[name]=(known[name]??0)+1;
  if(listed.positions.lineMovement?.(r.g))known.lineMovement=(known.lineMovement??0)+1;
  const underdog=r.g.tier==="standard"?underdogPrice(r.g):null;if(Number.isFinite(underdog))v5.underdogLayer++;
  const quoted=r.g.tier==="standard"?sportsbook.forOffer?.(r.g)??null:null;if(Number.isFinite(quoted))v5.sportsbookLayer++;
  const used={injury:lay.injury,opponent:lay.opponent,underdog,sportsbook:quoted};
  const neutral=V5.combineV5(p4,used,weights,abstain);
  const context={...used,offer:r.g,advanced};
  const contextual=V5.combineV5(p4,context,weights,abstain);
  const scoreWithout=effectEvidence(context,contextual,c=>V5.combineV5(p4,c,weights,abstain));
  if(Number.isFinite(contextual)&&Math.abs(contextual-neutral)>1e-9)v5.advancedChanged++;
  r.v5={p:contextual,researchProfile,scoreWithout,advancedRevision:V5.advanced.REV,advanced,propLine:q?{bookCount:q.bookCount,observedAt:q.observedAt,quoteDigests:q.quotes.map(x=>x.digest)}:null,abstain,decisionAt:d?.at??null,availabilityScope:own?"exact_offer":shared?"same_player_and_game":d?"player_report":null,injuryStatus:d?.injuryStatus??null,
   teammatesOut:info?.teammatesOut?.length??0,opponentOut:info?.opponentOut?.length??0,injury:lay.injury,opponent:lay.opponent,underdog,sportsbook:quoted};}
 v5.propLine=propLine.diagnostics;
 status.v5=v5.rows?"scored":"no_predictions";mark("v5");
 const completedAt=now();
 const out=rows.filter(r=>dt(r.g.startAt)>completedAt+15*60000).map(r=>{const p={};for(const [n,k] of Object.entries(X.KEYS))if(Number.isFinite(r.c[k]))p[n]=Math.round(r.c[k]*1e5)/1e5;if(Number.isFinite(r.v5?.p))p.v5=Math.round(r.v5.p*1e5)/1e5;
  return {platform:r.platform,sport:r.sport,market:r.market,tier:r.tier,offerId:r.g.offerId,asOf:r.g.asOf,startAt:r.g.startAt,line:r.g.line,...offerSideEvidence(r.g),frozenModel:Number.isFinite(r.c.champion)?Math.round(r.c.champion*1e5)/1e5:null,pHigher:p,...(r.g.secondarySource?{secondarySource:true,historicalHigher:Math.round(r.g.baseline.higher/(r.g.baseline.higher+r.g.baseline.lower)*1e5)/1e5}:{}),v5Inputs:r.v5?{...r.v5,p:undefined,injury:r.v5.injury==null?null:Math.round(r.v5.injury*1e5)/1e5,opponent:r.v5.opponent==null?null:Math.round(r.v5.opponent*1e5)/1e5}:null};})
  .filter(x=>Object.keys(x.pHigher).length);
 const coverage=C.coverage(open,rows,X.KEYS,out);
 const doc=Buffer.from(JSON.stringify({kind:"restricted_challenger_pregame_v1",date,startedAt:at,completedAt:new Date(completedAt).toISOString(),revisions:REVISIONS,
  v5:{revision:require("./evaluate-challenger-v5.cjs").revision(root),rule:"development (not frozen): V4 blended with layers by weights fitted on earlier slates; abstains when the player is ruled out pregame",weights,weightsFrom,summary:v5},trainingCut:cut,modelStatus:status,contextSourceCoverage:loaded.counts,coverage,rows:out,stages})+"\n");
 const key=PREFIX+"/"+date+"/"+hour+"-"+sha(doc).slice(0,16)+".json";await immutable(a,key,doc);
 const readbackAt=new Date(now()).toISOString();
 for(let i=0;i<200;i++)if(await a.putIfAbsent(PREFIX+"/"+date+"/index/"+i+".json",Buffer.from(JSON.stringify({key,digest:sha(doc),readbackAt})+"\n")))break;
 const byTier={};for(const x of out){const k=x.platform+"|"+x.tier;byTier[k]=(byTier[k]??0)+1;}
 return {status:"challenger_pregame_frozen",date,stages,secondaryOddsApi:secondaryStats,open:open.length,eligibleRows:rows.length,scoredRows:out.length,byTier,modelStatus:status,v5,contextSourceCoverage:loaded.counts,coverage,readbackAt};
}
async function readSnapshots(a,date){const out=[];for(let i=0;i<200;i++){const b=await a.read(PREFIX+"/"+date+"/index/"+i+".json",{missingOk:true});if(!b)break;const x=JSON.parse(b),d=await a.read(x.key,{missingOk:true});if(d&&sha(d)===x.digest)out.push({...JSON.parse(d),key:x.key,indexKey:PREFIX+"/"+date+"/index/"+i+".json",indexDigest:sha(b),digest:x.digest,readbackAt:x.readbackAt});}return out;}
module.exports={SKIP_ABLATION,playerDecisions,run,readSnapshots,todaysRows,protectedWindow,workKey,pollWorker,workerJobStates,jobName,acceptWorkers,shardOf,shardRows,fallbackAllowed,ablationParity};
if(require.main===module)run(archiveFrom(process.env)).then(o=>console.log(JSON.stringify(o))).catch(e=>{const frame=String(e?.stack??"").split("\n").map(l=>/\/(src|scripts)\/([a-z0-9-]+\.cjs):(\d+)/.exec(l)).find(Boolean);
 console.error(JSON.stringify({status:"challenger_pregame_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null,message:String(e?.message??"").replace(/[^A-Za-z0-9 _.:()'-]/g,"").slice(0,160),at:frame?frame[1]+"/"+frame[2]+":"+frame[3]:null}));process.exitCode=1;});


