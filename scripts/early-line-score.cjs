"use strict";
// Early-line forecasts (owner request Dec 14 2026 UTC): score offers the early-line watcher saw for the first time,
// at the line first seen, with the frozen V1-V4 challengers and development V5 — the same frozen calls the 07:45/10:45
// snapshot makes. A separate labelled slice under morning/early-line-v1/<date>/scores: it never writes paper-cal-v1
// freezes or challenger-pregame-v1 snapshots and is never a qualification input. Restricted archive only; job logs
// carry counts only. Reads R2 and permitted free context only; no provider board request.
//
// Each forecast is frozen at this job's clock (asOf) for the line observed at lineObservedAt. The line may have moved
// since: line moves are kept in the watcher's event ledger so the opening line can be compared with later lines.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const W=require("./early-line-watch.cjs");
const PREFIX=W.PREFIX,dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex"),iso=t=>new Date(t).toISOString();
const ROOT=path.join(__dirname,"..");
const MODELS=["v1","v2","v3","v4"];
const REVISIONS={v1:"bfc753a139e7ba6e",v2:"137b7706d58d6b6d",v3:"15388355475c7ef7",v4:"62d35e5e7dc4b7cc"};
const handledKey=e=>JSON.stringify([e.platform,e.sport,e.offerId]);
const indexKey=(date,i)=>PREFIX+"/"+date+"/scores/index/"+i+".json";

// New offers from yesterday's and today's ledgers that are not yet handled and start 45+ minutes after t0.
async function pending(a,t0){
 const {date}=dayClock(t0),dates=[W.prevDate(date),date],handled=new Set(),out=new Map();
 for(const d of dates)for(let i=0;i<2000;i++){const x=await W.readJson(a,indexKey(d,i));if(!x)break;for(const k of x.handled??[])handled.add(k);}
 for(const d of dates)for(const doc of await W.readEvents(a,d))for(const e of doc.events??[]){
  if(e.type!=="new_offer"||handled.has(handledKey(e))||!(dt(e.startAt)>t0+45*60000)||!(dt(e.at)<=t0))continue;
  out.set(handledKey(e),e);
 }
 return [...out.values()];
}

// One run scores at most `max` pending events, soonest game first (those lapse first), then earliest first-seen. The
// rest stay pending (not marked handled) for the next run. An unbounded batch timed out at 150 minutes on Dec 15 UTC
// (run 49453115193); a full backlog of 8,865 events took 132 minutes (run 49436254928).
const MAX_PENDING=3000;
function batch(todo,max=MAX_PENDING){
 const n=Number.isSafeInteger(max)&&max>0?max:MAX_PENDING;
 const sorted=[...todo].sort((x,y)=>dt(x.startAt)-dt(y.startAt)||dt(x.at)-dt(y.at)||(handledKey(x)<handledKey(y)?-1:handledKey(x)>handledKey(y)?1:0));
 return {now:sorted.slice(0,n),deferred:sorted.length-Math.min(n,sorted.length)};
}

// New-offer events -> identity-joined offers, using the same adapters as the morning freeze.
function toOffers(events,{fromPartner,underdogOffers,exactOffers,identities,at}){
 const out=[],states={};const skip=k=>states[k]=(states[k]??0)+1;
 for(const sport of ["NBA","NHL","NFL"])for(const platform of ["PrizePicks","Underdog"]){
  const evs=events.filter(e=>e.sport===sport&&e.platform===platform);if(!evs.length)continue;
  const offers=[],meta=new Map();
  for(const e of evs){
   let o=null;
   if(platform==="PrizePicks")o=fromPartner(sport,[e.source],e.observedAt,{allTiers:true})[0];
   else o=underdogOffers({rows:[e.source],at:e.observedAt,sport},at,sport,{allTiers:true})[0];
   if(!o?.identity){skip("unmapped_or_unsupported_offer");continue;}
   if(meta.has(o.offerId))continue;meta.set(o.offerId,e);
   // The forecast is made at `at`, so the roster packet known at `at` applies. The packet keeps only its newest
   // snapshot per game; judged by the first-seen time, an offer seen before the latest refresh could never match.
   offers.push({...o,identity:{...o.identity,observedAt:at}});
  }
  const joined=offers.length?exactOffers(offers,sport,identities(sport),at,platform):[];
  const ids=new Set(joined.map(x=>x.offerId));
  for(const o of offers)if(!ids.has(o.offerId))skip("identity_not_resolved");
  for(const x of joined){const e=meta.get(x.offerId);out.push({...x,firstSeenAt:e.at,lineObservedAt:e.observedAt,newFamily:e.newFamily===true,afterGapMinutes:e.afterGapMinutes??null,boardTime:e.boardTime??null});}
 }
 return {offers:out,states};
}

// Same row rule as the morning freeze frame (src/morning-paper-calibration.cjs frame): full game, both offered sides
// for standard tiers, 1-2 sides for alternates, 7+ prior official appearances, incumbent probability from the 20 most
// recent. Reuses that module's exported functions; frame() itself only accepts the 06/09 slots.
function earlyRows(offers,history,clock){
 const P=require("../src/morning-paper-calibration.cjs"),t=dt(clock),states={},rows=[],seen=new Set();
 const skip=k=>states[k]=(states[k]??0)+1,key=JSON.stringify;
 const byPlayer=new Map();
 for(const h of history){
  if(!P.isSport(h.sport,h.market)||(h.officialFinal!==undefined&&h.officialFinal!==true)||h.disposition==="verified_void"||!Number.isSafeInteger(h.value)||(h.value<0&&h.sport!=="NFL")||
   !(dt(h.startAt)<dt(h.availableAt)&&dt(h.availableAt)<=t))continue;
  const k=key([h.sport,h.market,h.playerId]),m=byPlayer.get(k)??new Map(),old=m.get(h.eventId);
  if(old===undefined)m.set(h.eventId,h);else if(old===null||old.value!==h.value||old.startAt!==h.startAt)m.set(h.eventId,null);
  byPlayer.set(k,m);
 }
 for(const r of offers){
  const alternate=P.ALTERNATE_TIERS.has(r.tier);
  if(!P.isSport(r.sport,r.market)||!["PrizePicks","Underdog"].includes(r.platform)||(!alternate&&r.tier!=="standard")||
   r.period!=="full_game"||![r.offerId,r.playerId,r.eventId,r.team,r.opponent].every(x=>typeof x==="string"&&x)||
   !Number.isFinite(r.line)||!Number.isInteger(r.line*2)||r.team===r.opponent||!(dt(r.startAt)>t+900000)||
   !Array.isArray(r.sides)||new Set(r.sides).size!==r.sides.length||
   (alternate?r.sides.length<1||r.sides.length>2||!r.sides.every(x=>x==="Higher"||x==="Lower"):r.sides.length!==2||!r.sides.includes("Higher")||!r.sides.includes("Lower"))){skip("ineligible_offer_scope");continue;}
  const k=key([r.platform,r.sport,r.offerId]);if(seen.has(k)){skip("duplicate_offer");continue;}seen.add(k);
  const h=[...(byPlayer.get(key([r.sport,r.market,r.playerId]))?.values()??[])].filter(x=>x&&x.eventId!==r.eventId&&dt(x.startAt)<t).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
  const h20=h.slice(0,20);if(h20.length<7){skip("insufficient_prior_appearances");continue;}
  const lineHistory=P.lineHistoryFeatures(h,r.line);
  rows.push({...r,asOf:clock,slot:"early",model:P.MODEL,probability:P.mass(lineHistory.modelLast20,h20,r.line),baseline:P.mass(lineHistory.modelLast20,null,r.line),priorAppearances:h20.length,lineHistory});
 }
 return {rows,states};
}

// Frozen V1-V4 plus development V5, mirroring scripts/challenger-pregame-snapshot.cjs. `models` limits a worker job
// to some of V1-V4 (V5 runs with V4, since it blends V4); default all, sequentially.
async function score(a,open,t0,{root=ROOT,mark=()=>{},models=MODELS}={}){
 const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
 const {history}=require("./morning-paper-research.cjs");
 const frozen=require("../src/model-challenger-evaluation.cjs"),X=require("../src/tier-challenger-evaluation.cjs"),C=require("./pregame-context-inputs.cjs");
 if(require("./evaluate-challenger-v4.cjs").revision(root)!==REVISIONS.v4)throw Error("v4_revision_changed");
 const at=iso(t0),{grades}=await readGrades(a,t0,45);mark("read_grades");
 const finals=finalsAsOfEachFreeze(root,[...grades,...open],at,history);await attachSpecialTeams(a,finals,at);mark("finals_as_of");
 const idx=frozen.indexHistory(finals),cut=frozen.slateOf(at);
 const std=X.stdTrainingRows(grades.filter(g=>dt(g.officialFinalAt)<dt(cut+"T08:00:00Z")));
 // Only the incumbent probability is read from these comparison forecasts here, and it needs no history.
 const bare=frozen.indexHistory([]);
 const rows=open.filter(r=>C.eligible(r,t0)).map(r=>({sport:r.sport,market:r.market,platform:r.platform,tier:r.tier,slate:cut,t:dt(r.asOf),y:NaN,g:r,c:{...frozen.challengers(r,bare)}}));
 mark("index_and_training_rows");const loaded=await C.load(a,finals,open,{at:t0});mark("context_load");
 const ctx={nba:loaded.nba,nhl:require("../src/nhl-context-v4.cjs").buildNhlContext(finals),nfl:loaded.nfl};
 const status={},{SKIP_ABLATION}=require("./challenger-pregame-snapshot.cjs");
 for(const m of models){try{X.scoreModel(m,rows,std,finals,idx,cut,{...ctx,skipAblation:SKIP_ABLATION.has(m)});status[m]=rows.some(r=>Number.isFinite(r.c[X.KEYS[m]]))?"scored":"no_predictions";}catch(e){status[m]="failed:"+String(e?.name??"error");}mark("score_"+m);}
 const V5=require("../src/challenger-v5-evaluation.cjs"),TA=require("../src/teammate-absence.cjs");
 let weights={},weightsFrom=null;try{const e=JSON.parse(fs.readFileSync(path.join(root,"data/challenger-v5-evaluation.json"),"utf8"));if(dt(e.generatedAt)<t0){weights=e.development?.weights??{};weightsFrom=e.generatedAt;}}catch{}
 const hold=new Map();
 for(const date of [...new Set(open.map(r=>dayClock(dt(r.startAt)).date)),dayClock(t0).date])
  for(const doc of await require("./context-holds.cjs").readHolds(a,date).catch(()=>[])){if(!(dt(doc.readbackAt)<=t0))continue;
   for(const x of doc.decisions??[]){const k=JSON.stringify([x.platform,x.offerId]),o=hold.get(k);if(!o||dt(doc.readbackAt)>dt(o.at))hold.set(k,{...x,at:doc.readbackAt});}}
 // Holds are keyed by the morning freeze clock; an early offer has its own clock, so match by platform and offer ID.
 const decisions=g=>hold.get(JSON.stringify([g.platform,g.offerId]))??null;
 // A newly posted prop has no held decision; the archived injury reports still say whether the player is ruled out.
 const reported=await require("./v5-player-availability.cjs").lookup(a,open,at).catch(()=>null);
 const tix=TA.index(finals);
 if(models.includes("v4"))for(const r of rows){const p4=r.c[X.KEYS.v4];if(!Number.isFinite(p4))continue;
  const own=decisions(r.g),d=own??reported?.forOffer(r.g)??null,info=V5.infoFor(r.g,null,()=>d);let lay={selfOut:false,injury:null,opponent:null};
  if(info){if(own)try{lay=V5.layerInputs(r.g,tix,finals,info,{},p4);}catch{}else lay.selfOut=info.selfOut;}
  const abstain=lay.selfOut||!!(d&&/^(out|inactive|doubtful|news_ruled_out)$/i.test(d.injuryStatus??""));
  r.v5={p:V5.combineV5(p4,{injury:lay.injury,opponent:lay.opponent},weights,abstain),abstain,decisionAt:d?.at??null};}
 if(models.includes("v4"))mark("v5");
 const round=x=>Math.round(x*1e5)/1e5;
 const out=rows.map(r=>{const p={};for(const [n,k] of Object.entries(X.KEYS))if(Number.isFinite(r.c[k]))p[n]=round(r.c[k]);if(Number.isFinite(r.v5?.p))p.v5=round(r.v5.p);
  return {platform:r.platform,sport:r.sport,market:r.market,tier:r.tier,offerId:r.g.offerId,playerId:r.g.playerId,eventId:r.g.eventId,asOf:r.g.asOf,startAt:r.g.startAt,line:r.g.line,
   firstSeenAt:r.g.firstSeenAt,lineObservedAt:r.g.lineObservedAt,newFamily:r.g.newFamily,afterGapMinutes:r.g.afterGapMinutes,boardTime:r.g.boardTime,
   frozenModel:Number.isFinite(r.c.champion)?round(r.c.champion):null,pHigher:p,v5Abstain:r.v5?.abstain??null};});
 return {rows:out,status,weightsFrom,contextSourceCoverage:loaded.counts};
}

// Parallel model jobs (Dec 15 UTC: run 49495106677 hit 150 min with 3,000 events; setup 12 min, V1 14, V2 15, V3 59,
// V4 50+ and not done). Each worker job gets the same fixed clock (EARLY_LINE_AT), so it sees the same pending batch,
// scores only its models and writes a restricted work file. The combine job checks that every worker saw the same
// batch and the same rows, merges the model values into the usual score document and only then marks the batch
// handled. A missing or mismatched worker writes nothing, so the batch stays pending for the next run.
const workKey=(date,at,models)=>PREFIX+"/work/"+date+"/"+at.replace(/[:.]/g,"-")+"/"+models.join("-")+".json";
const modelList=v=>{const xs=String(v??"").split(/[,;\s]+/).filter(Boolean);if(!xs.length||!xs.every(m=>MODELS.includes(m))||new Set(xs).size!==xs.length)throw Error("early_line_models_invalid");return MODELS.filter(m=>xs.includes(m));};
const groupList=v=>{const gs=String(v??"").split(";").filter(Boolean).map(modelList),all=gs.flat();
 if(all.length!==MODELS.length||new Set(all).size!==MODELS.length)throw Error("early_line_combine_groups_invalid");return gs;};
// Model values a worker owns in its rows: its own models, plus v5 with v4.
const owned=models=>models.includes("v4")?[...models,"v5"]:models;
const identityOf=r=>{const {pHigher,v5Abstain,...rest}=r;return JSON.stringify(rest);};
function mergeWorkers(works,groups,todoKeys){
 const base=works[0];
 for(const [i,w] of works.entries()){
  if(w?.kind!=="early_line_score_work_v1"||JSON.stringify(w.models)!==JSON.stringify(groups[i]))throw Error("early_line_worker_mismatch");
  if(JSON.stringify(w.todo)!==JSON.stringify(todoKeys)||w.rows.length!==base.rows.length||w.rows.some((r,j)=>identityOf(r)!==identityOf(base.rows[j])))throw Error("early_line_worker_mismatch");
 }
 const rows=base.rows.map((r,j)=>{const p={...r.pHigher};let v5Abstain=null;
  for(const w of works){for(const m of owned(w.models)){const v=w.rows[j].pHigher?.[m];if(Number.isFinite(v))p[m]=v;else delete p[m];}if(w.models.includes("v4"))v5Abstain=w.rows[j].v5Abstain??null;}
  return {...r,pHigher:p,v5Abstain};});
 const status={},stages={};for(const w of works){for(const m of w.models)status[m]=w.modelStatus?.[m]??"missing";stages[w.models.join("-")]=w.stages;}
 const v4=works.find(w=>w.models.includes("v4"));
 return {rows,status,weightsFrom:v4?.v5WeightsFrom??null,contextSourceCoverage:base.contextSourceCoverage,joinStates:base.joinStates,rowStates:base.rowStates,stages};
}

async function run(a,{now=Date.now,at:fixedAt=null,models=null,combine=null,root=ROOT,maxPending=Number(process.env.EARLY_LINE_MAX_PENDING)||MAX_PENDING,progress=()=>{}}={}){
 if(fixedAt!==null&&!Number.isFinite(dt(fixedAt)))throw Error("early_line_at_invalid");
 const t0=fixedAt!==null?dt(fixedAt):now(),{date}=dayClock(t0),at=iso(t0);
 const base={kind:"early_line_score_v1",at,date,paidRequests:0,rawRowsPublished:0,slice:"early-line (separate; not a qualification input)"};
 if(W.protectedWindow(t0))return {...base,status:"protected_window_skip"};
 const all=await pending(a,t0);if(!all.length)return {...base,status:"no_pending_new_offers"};
 const {now:todo,deferred}=batch(all,maxPending);progress({stage:"pending",pending:all.length,batch:todo.length,deferred});
 if(combine){
  const groups=groupList(combine),works=[];
  for(const g of groups){const b=await a.read(workKey(date,at,g),{missingOk:true});if(!b)throw Error("early_line_worker_missing");works.push(JSON.parse(b));}
  const m=mergeWorkers(works,groups,todo.map(handledKey));
  return write(a,{base,all,todo,deferred,date,at,now,joinStates:m.joinStates,rowStates:m.rowStates,joined:works[0].joined,eligible:works[0].eligible,
   scored:{rows:m.rows,status:m.status,weightsFrom:m.weightsFrom,contextSourceCoverage:m.contextSourceCoverage},stages:m.stages,parallel:groups.map(g=>g.join("-"))});
 }
 // Counts-only stage lines on stderr, so a run that hits its time limit still shows where it stopped.
 const stages={},mark=k=>{stages[k]=Math.round((Date.now()-(mark.last??t0))/1000);mark.last=Date.now();progress({stage:k,seconds:stages[k]});};
 // The clock is fixed before the jobs start, so this first stage is mostly waiting for a runner.
 mark("queue_and_pending");
 const M=require("./morning-paper-research.cjs");
 const {offers:underdogOffers}=require("./morning-underdog-paper-input.cjs");
 const identity=await require("./current-independent-identity.cjs").asOfIdentity(a,at);mark("identity");
 const {offers,states:joinStates}=toOffers(todo,{fromPartner:M.fromPartner,underdogOffers,exactOffers:M.exactOffers,identities:()=>identity.events,at});
 const hist=M.history(root,at,{context:true});mark("history");
 const {rows,states}=earlyRows(offers,hist,at);
 const mine=models?modelList(models):MODELS;
 const scored=rows.length?await score(a,rows,t0,{root,mark,models:mine}):{rows:[],status:{},weightsFrom:null,contextSourceCoverage:null};
 if(models){
  const work=Buffer.from(JSON.stringify({kind:"early_line_score_work_v1",at,date,models:mine,todo:todo.map(handledKey),joinStates,rowStates:states,joined:offers.length,eligible:rows.length,
   modelStatus:scored.status,v5WeightsFrom:scored.weightsFrom,contextSourceCoverage:scored.contextSourceCoverage,rows:scored.rows,stages})+"\n");
  await immutable(a,workKey(date,at,mine),work);
  return {...base,status:"early_line_worker_written",models:mine,pending:all.length,batch:todo.length,deferred,joined:offers.length,eligible:rows.length,scored:scored.rows.length,modelStatus:scored.status,stages};
 }
 return write(a,{base,all,todo,deferred,date,at,now,joinStates,rowStates:states,joined:offers.length,eligible:rows.length,scored,stages,parallel:null});
}

async function write(a,{base,all,todo,deferred,date,at,now,joinStates,rowStates:states,joined,eligible,scored,stages,parallel}){
 const doc=Buffer.from(JSON.stringify({kind:"restricted_early_line_forecasts_v1",date,startedAt:at,completedAt:iso(now()),revisions:REVISIONS,
  rule:"Separate early-line slice: frozen V1-V4 and development V5 on offers first seen by the early-line watcher, at the first-seen line. Not a qualification input.",
  pending:all.length,batch:todo.length,deferred,joinStates,rowStates:states,modelStatus:scored.status,v5WeightsFrom:scored.weightsFrom,contextSourceCoverage:scored.contextSourceCoverage,rows:scored.rows,stages,...(parallel?{parallel}:{})})+"\n");
 const key=PREFIX+"/"+date+"/scores/"+sha(doc).slice(0,16)+".json";const digest=await immutable(a,key,doc);
 // Every pending event is marked handled (scored or not eligible) so it is never re-forecast at a later clock.
 const idx=Buffer.from(JSON.stringify({key,digest,readbackAt:iso(now()),handled:todo.map(handledKey)})+"\n");
 let i=0;for(;i<2000;i++)if(await a.putIfAbsent(indexKey(date,i),idx))break;
 const byScope={};for(const r of scored.rows){const k=r.platform+"|"+r.sport+"|"+r.tier;byScope[k]=(byScope[k]??0)+1;}
 return {...base,status:"early_forecasts_frozen",pending:all.length,batch:todo.length,deferred,joined,eligible,scored:scored.rows.length,
  newFamilies:scored.rows.filter(r=>r.newFamily).length,byScope,joinStates,rowStates:states,modelStatus:scored.status,stages};
}
module.exports={run,pending,batch,MAX_PENDING,toOffers,earlyRows,score,REVISIONS,MODELS,workKey,modelList,groupList,mergeWorkers};
if(require.main===module){
 if(process.env.GITHUB_REF!=="refs/heads/main"||!["schedule","workflow_dispatch","workflow_run"].includes(process.env.GITHUB_EVENT_NAME)){
  console.log(JSON.stringify({status:"unauthorized_trigger",paidRequests:0}));
 }else run(archiveFrom(process.env),{at:process.env.EARLY_LINE_AT||null,models:process.env.EARLY_LINE_MODELS||null,combine:process.env.EARLY_LINE_COMBINE||null,progress:x=>console.error(JSON.stringify(x))}).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(JSON.stringify({status:"early_line_score_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null}));process.exitCode=1;});
}
