"use strict";
// Fixed, retrospective diagnostic on independently verified native final appearances.
// Synthetic half-lines are generated from prior games, not historical sportsbook lines.
// Archive-clock replay is reported separately; no claim of an untouched holdout.
const {load,season}=require("./dfs-research-history.cjs");
const {withSums}=require("./odds-dfs-model-input.cjs");
const {mass,lineHistoryFeatures}=require("../src/morning-paper-calibration.cjs");
const {scaleMass}=require("../src/morning-prop-market-history.cjs");
const dt=Date.parse,key=(...x)=>JSON.stringify(x),mean=a=>a.reduce((n,v)=>n+v,0)/a.length;
const clip=x=>Math.min(.9999,Math.max(.0001,x)),clamp=(x,a,b)=>Math.min(b,Math.max(a,x));
const stages=["development","validation","evaluation"];
function clean(rows,at){
 const m=new Map(),bad=new Set();
 for(const r of rows){
  if(!["NBA","NHL","NFL"].includes(r.sport)||typeof r.market!=="string"||!r.playerId||!r.eventId||r.officialFinal!==true||!Number.isSafeInteger(r.value)||!(dt(r.startAt)<dt(r.availableAt)&&dt(r.availableAt)<=dt(at)))continue;
  const k=key(r.sport,r.market,String(r.playerId),String(r.eventId)),old=m.get(k);
  if(old&&(old.value!==r.value||dt(old.startAt)!==dt(r.startAt)||old.opponent&&r.opponent&&old.opponent!==r.opponent)){bad.add(k);continue;}
  if(!old||dt(r.availableAt)<dt(old.availableAt))m.set(k,r);
 }
 return {rows:[...m].filter(([k])=>!bad.has(k)).map(([,r])=>r),conflicts:bad.size};
}
function batch(r){if(r.sport==="NFL"){const m=/^(\d{4})_(\d{1,2})_/.exec(String(r.eventId));if(!m)return null;return m[1]+"-W"+m[2].padStart(2,"0");}return new Date(dt(r.startAt)).toISOString().slice(0,10);}
function bucket(r,active){const s=r.season??season(r.sport,r.startAt,r.eventId);return s>=active?"evaluation":s===active-1?"validation":"development";}
function blank(){return {n:0,brier:0,loss:0,wins:0,bins:Array.from({length:10},()=>({n:0,p:0,y:0}))};}
function score(a,p,y){p=clip(p);a.n++;a.brier+=(p-y)**2;a.loss-=Math.log(y?p:1-p);a.wins+=Number((p>=.5?1:0)===y);const b=a.bins[Math.floor(p*10)];b.n++;b.p+=p;b.y+=y;}
function reportScore(a){return {n:a.n,brier:a.brier/a.n,logLoss:a.loss/a.n,hitRate:a.wins/a.n,ece:a.bins.reduce((n,b)=>n+Math.abs(b.p-b.y),0)/a.n,reliability:a.bins.map(b=>({n:b.n,meanProbability:b.n?b.p/b.n:null,observedFraction:b.n?b.y/b.n:null}))};}
function addArm(groups,stage,arm,target,p,baseline,y){
 if(!Number.isFinite(p))return;const k=key(stage,arm),g=groups.get(k)??{base:blank(),candidate:blank(),events:new Map(),days:new Set(),higher:0};
 score(g.base,baseline,y);score(g.candidate,p,y);g.higher+=y;g.days.add(new Date(dt(target.startAt)).toISOString().slice(0,10));const e=g.events.get(target.eventId)??{n:0,delta:0};e.n++;e.delta+=(clip(baseline)-y)**2-(clip(p)-y)**2;g.events.set(target.eventId,e);groups.set(k,g);
}
function projection(prior,line){
 const last=prior.slice(0,20),features=lineHistoryFeatures(last,line);return {incumbent:mass(features.modelLast20,last,line).higher,empirical:mass(features.modelLast20,null,line).higher};
}
// Player history is kept ascending by start clock, ties in insertion order; rows without a clock never pass the
// prior filter and are dropped. latest() returns exactly filter(insertion order).sort(start desc, stable).slice(0,n).
function insertByClock(list,x){
 if(!Number.isFinite(x.t))return;let lo=0,hi=list.length;
 if(!hi||list[hi-1].t<=x.t){list.push(x);return;}
 while(lo<hi){const m=(lo+hi)>>1;if(list[m].t<=x.t)lo=m+1;else hi=m;}list.splice(lo,0,x);
}
function latest(list,keep,n){
 const out=[];let i=list.length-1;
 while(i>=0&&out.length<n){let j=i;while(j>0&&list[j-1].t===list[i].t)j--;for(let k=j;k<=i;k++)if(keep(list[k]))out.push(list[k].r);i=j-1;}
 return out.slice(0,n);
}
function compareMarket(rows,active,strict){
 const batches=new Map(),players=new Map(),league=new Map(),groups=new Map(),coverage={};
 for(const r of rows){
  const s=r.season??season(r.sport,r.startAt,r.eventId),c=coverage[s]??={rows:0,events:new Set(),players:new Set(),opponent:0,recordedWorkload:0};
  c.rows++;c.events.add(r.eventId);c.players.add(r.playerId);c.opponent+=Number(!!r.opponent);c.recordedWorkload+=Number(Number.isFinite(r.workload?.value)&&r.workload.value>0&&!!r.workload.unit);
  const b=batch(r);if(!b)continue;const a=batches.get(b)??[];a.push(r);batches.set(b,a);
 }
 for(const [_,a] of [...batches].sort(([x],[y])=>x.localeCompare(y))){
  for(const target of a){
   const cutoff=dt(target.startAt)-(target.sport==="NFL"?48:24)*3600000;
   // Clocks are parsed once per history row (same filter, same stable order as parsing inside the comparator).
   const tStart=dt(target.startAt),tEvent=String(target.eventId);
   const prior=latest(players.get(String(target.playerId))??[],x=>x.t<=cutoff&&(!strict||x.a<=tStart)&&x.e!==tEvent,30);
   if(prior.length<7)continue;
   const last20=prior.slice(0,20),line=Math.floor(mean(last20.map(r=>r.value)))+.5,{incumbent,empirical}=projection(prior,line),y=Number(target.value>line),stage=bucket(target,active);
   addArm(groups,stage,"empirical",target,empirical,incumbent,y);addArm(groups,stage,"neutral",target,.5,incumbent,y);
   const h2h=target.opponent?prior.filter(r=>r.opponent===target.opponent):[];
   if(h2h.length>=3)addArm(groups,stage,"sameOpponent",target,(20*incumbent+h2h.filter(r=>r.value>line).length)/(20+h2h.length),incumbent,y);
   const units=new Set(last20.map(r=>r.workload?.unit)),work=last20.filter(r=>Number.isFinite(r.workload?.value)&&r.workload.value>0);
   let factor=null,defense=null;
   if(units.size===1&&!units.has(undefined)&&work.length===last20.length&&last20.length>=7){
    const long=mean(work.map(r=>r.workload.value)),recent=mean(work.slice(0,5).map(r=>r.workload.value));factor=clamp(recent/long,.8,1.2);
    addArm(groups,stage,"historicalWorkload",target,scaleMass(last20,line,factor).higher,incumbent,y);
    // Same filter and order as a full scan, but whole date/week chunks outside the window are skipped.
    const unit=work[0].workload.unit,lo=dt(target.startAt)-(target.sport==="NFL"?460:60)*86400000,reference=[];
    for(const ch of league.get(unit)??[]){if(ch.max<lo||ch.min>cutoff)continue;for(const r of ch.rows)if(r.start<=cutoff&&r.start>=lo&&(!strict||r.known<=dt(target.startAt)))reference.push(r);}
    const own=reference.filter(r=>r.opponent===target.opponent),others=reference.filter(r=>r.opponent!==target.opponent);
    const rate=rr=>rr.reduce((n,r)=>n+r.value,0)/rr.reduce((n,r)=>n+r.work,0);
    if(own.length>=5&&others.length>=30&&rate(others)>0&&rate(own)>=0){
     defense=clamp(1+.3*(rate(own)/rate(others)-1),.8,1.2);
     addArm(groups,stage,"opponentSampleRate",target,scaleMass(last20,line,defense).higher,incumbent,y);
     addArm(groups,stage,"workloadOpponentSampleRate",target,scaleMass(last20,line,clamp(factor*defense,.8,1.2)).higher,incumbent,y);
    }
   }
  }
  // Only insert the date/week after every prediction in that block has been scored.
  const samples=new Map();
  for(const r of a){
   const p=players.get(String(r.playerId))??[];insertByClock(p,{r,t:dt(r.startAt),a:dt(r.availableAt),e:String(r.eventId)});players.set(String(r.playerId),p);
   if(!r.opponent||!r.workload?.unit||!(Number.isFinite(r.workload.value)&&r.workload.value>0))continue;
   const k=key(r.workload.unit,r.eventId,r.opponent),v=samples.get(k)??{unit:r.workload.unit,event:r.eventId,opponent:r.opponent,start:dt(r.startAt),known:dt(r.availableAt),value:0,work:0};v.value+=r.value;v.work+=r.workload.value;v.known=Math.max(v.known,dt(r.availableAt));samples.set(k,v);
  }
  // League samples are kept per unit as one chunk per date/week block, in insertion order, with start bounds.
  const chunks=new Map();for(const v of samples.values()){const c=chunks.get(v.unit)??{rows:[],min:Infinity,max:-Infinity};c.rows.push(v);c.min=Math.min(c.min,v.start);c.max=Math.max(c.max,v.start);chunks.set(v.unit,c);}
  for(const [unit,c] of chunks){const l=league.get(unit)??[];l.push(c);league.set(unit,l);}
 }
 const metrics={};
 for(const [k,g] of groups){
  const [stage,arm]=JSON.parse(k),n=g.base.n,events=g.events.size,delta=(g.base.brier-g.candidate.brier)/n;
  const se=events>=30&&g.days.size>=10?Math.sqrt(events/(events-1)*[...g.events.values()].reduce((a,b)=>a+(b.delta-delta*b.n)**2,0)/(n*n)):null;
  (metrics[stage]??={})[arm]={decisions:n,events,days:g.days.size,incumbent:reportScore(g.base),candidate:reportScore(g.candidate),alwaysHigher:g.higher/n,alwaysLower:1-g.higher/n,brierImprovement:delta,eventCluster95:se===null?null:[delta-1.96*se,delta+1.96*se],minimumEvidenceMet:n>=100&&events>=30&&g.days.size>=10,approved:false};
 }
 return {coverage:Object.fromEntries(Object.entries(coverage).map(([k,c])=>[k,{...c,events:c.events.size,players:c.players.size}])),metrics};
}
const VALID_SPORTS=["NFL","NBA","NHL"];
const activeSeason=at=>new Date(dt(at)).getUTCFullYear()-(new Date(dt(at)).getUTCMonth()<6?1:0);
function validateSport(root,at,sport,loader=load,onStage=()=>{}){
 if(!VALID_SPORTS.includes(sport))throw Error("history_validation_sport");
 const active=activeSeason(at),started=Date.now(),all=clean(withSums(loader(root,at,sport)),at),groups=new Map();
 // Sport is in the deduplication key and every fitted market. Cross-sport
 // facts cannot influence a score. Reject an unexpectedly unscoped loader.
 if(all.rows.some(r=>r.sport!==sport))throw Error("history_validation_scope_mismatch");
 onStage({stage:"history_loaded",sport,rows:all.rows.length,conflicts:all.conflicts,seconds:Math.round((Date.now()-started)/1000)});
 for(const r of all.rows){if(![active-3,active-2,active-1,active].includes(r.season??season(r.sport,r.startAt,r.eventId)))continue;const k=r.market,g=groups.get(k)??[];g.push(r);groups.set(k,g);}
 const markets={};for(const [market,rows] of groups){const retrospective=compareMarket(rows,active,false),asOf=compareMarket(rows,active,true);markets[market]={...retrospective,archiveClockMetrics:asOf.metrics};}
 onStage({stage:"history_scored",sport,markets:groups.size,seconds:Math.round((Date.now()-started)/1000)});
 return {sport,conflicts:all.conflicts,markets};
}
function validate(root,at=new Date().toISOString(),{evaluateSport=validateSport}={}){
 const active=activeSeason(at),sports={};let conflicts=0;
 for(const sport of VALID_SPORTS){
  const result=evaluateSport(root,at,sport);
  if(result?.sport!==sport||!Number.isSafeInteger(result.conflicts)||result.conflicts<0||!result.markets||Array.isArray(result.markets))throw Error("history_validation_worker_contract");
  conflicts+=result.conflicts;if(Object.keys(result.markets).length)sports[sport]=result.markets;
 }
 return {kind:"independent_dfs_history_model_validation_v1",at,activeSeason:active,completedSeasons:[active-3,active-2,active-1],conflictingFactsExcluded:conflicts,sports,policy:"Fixed candidates, earlier date/week blocks and 24h/48h embargo; synthetic thresholds; archive-clock comparisons separate from reconstructed history; appearance conditional. No target-game workload. Opponent sample rate is NOT complete defense-v-position.",missingFeatureValidation:["confirmedGameDayAvailability","exactPositionDefense","shotZoneDefense"],untouchedHoldout:false,modelApproved:false,rawRowsPublished:0,paidRequests:0};
}
// CLI workers run sequentially with fresh heaps. The historical archive
// parser uses process-local memoization, so sequential functions alone do
// not release those large caches. Only aggregated results cross the pipe.
function isolatedSport(root,at,sport){
 const raw=require("node:child_process").execFileSync(process.execPath,[__filename,"--sport-worker",sport,at],{cwd:root,encoding:"utf8",maxBuffer:32*1024*1024,stdio:["ignore","pipe","inherit"]});
 return JSON.parse(raw);
}
if(require.main===module&&process.argv[2]==="--sport-worker"){
 const result=validateSport(process.cwd(),process.argv[4],process.argv[3],(root,at,sport)=>load(root,at,sport,{oneCutoff:true}),x=>console.error(JSON.stringify(x)));
 process.stdout.write(JSON.stringify(result));
}else if(require.main===module){const r=validate(process.cwd(),new Date().toISOString(),{evaluateSport:isolatedSport});const raw=JSON.stringify(r);if(process.argv[2])require("node:fs").writeFileSync(process.argv[2],raw+"\n",{flag:"wx"});console.log(JSON.stringify({kind:r.kind,at:r.at,activeSeason:r.activeSeason,conflictingFactsExcluded:r.conflictingFactsExcluded,sports:Object.fromEntries(Object.entries(r.sports).map(([s,mm])=>[s,Object.fromEntries(Object.entries(mm).map(([m,v])=>[m,{coverage:v.coverage,evaluation:Object.fromEntries(Object.entries(v.metrics.evaluation??{}).map(([a,x])=>[a,{n:x.decisions,events:x.events,baseBrier:x.incumbent.brier,candidateBrier:x.candidate.brier,baseLogLoss:x.incumbent.logLoss,candidateLogLoss:x.candidate.logLoss,minimumEvidenceMet:x.minimumEvidenceMet,eventCluster95:x.eventCluster95}])),archiveClockEvaluated:Object.keys(v.archiveClockMetrics.evaluation??{}).length}]))])),modelApproved:false,paidRequests:0,rawRowsPublished:0}));}
module.exports={clean,batch,compareMarket,validate,validateSport,isolatedSport,insertByClock,latest};
