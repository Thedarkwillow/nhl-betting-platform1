"use strict";
// Early-line picks: freeze (after each early-line score), prepare and confirm (inside the existing Discord delivery
// run) and grade. Restricted R2 archive only, under morning/early-line-v1/picks-v1; logs carry counts only.
//
//   <PT day>/<n>.json                 picks frozen by one freeze run, written before anything is sent
//   posts/<item id>-plan.json         the exact message and picks, fixed at the first send attempt
//   posts/<item id>-confirmed.json    written after Discord's receipt; only these picks are graded
//   results/<slate>/<platform>/<n>.json   graded results, a new revision only when an outcome changes
//
// No provider request, no paid usage, no write to forecasts, freezes, snapshots or qualification.
const fs=require("node:fs"),path=require("node:path");
const W=require("./early-line-watch.cjs"),P=require("../src/early-line-picks.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,iso=t=>new Date(t).toISOString(),ROOT=path.join(__dirname,"..");
const PREFIX=W.PREFIX+"/picks-v1",LAUNCH="2026-12-26";
// NFL props open up to a week before the game, so earlier picks are looked up that far back.
const LOOKBACK_DAYS=8,SEND_MS=60*60000,PLAN_MS=25*60000,PER_RUN=2;
const dayBack=(d,n)=>iso(dt(d+"T12:00:00Z")-n*86400000).slice(0,10);
const enc=x=>Buffer.from(JSON.stringify(x)+"\n");
const frozenKey=(d,i)=>PREFIX+"/"+d+"/"+i+".json",postKey=(id,k)=>PREFIX+"/posts/"+id+"-"+k+".json",resultKey=(slate,platform,i)=>PREFIX+"/results/"+slate+"/"+platform+"/"+i+".json";
async function series(a,key,limit=500){const out=[];for(let i=0;i<limit;i++){const x=await W.readJson(a,key(i));if(!x)break;out.push(x);}return out;}
async function write(a,key,doc){
 const b=enc(doc);if(!await a.putIfAbsent(key,b))return false;
 const got=await a.read(key);if(!Buffer.from(got).equals(b))throw Error("early_pick_readback");return true;
}
async function append(a,key,doc){for(let i=0;i<500;i++)if(await write(a,key(i),doc))return i;throw Error("early_pick_slot_unavailable");}
const frozenDays=async(a,today,n)=>(await Promise.all(Array.from({length:n},(_,i)=>dayBack(today,i)).filter(d=>d>=LAUNCH).map(d=>series(a,i=>frozenKey(d,i))))).flat();
const readQualification=root=>{try{return JSON.parse(fs.readFileSync(path.join(root,"data/model-qualification.json"),"utf8"));}catch{return null;}};
const moved=e=>["line_change","removed","reposted"].includes(e.type);
const freshBoard=(t,at)=>dt(at)<=t&&t-dt(at)<=40*60000;

// Freeze new picks from the forecasts of the last day. Safe to repeat: an offer is only ever frozen once.
async function freeze(a,{now=Date.now,root=ROOT,preview=false}={}){
 const t=now(),{date}=dayClock(t),y=dayBack(date,1),base={kind:"early_line_picks_freeze_v1",at:iso(t),paidRequests:0,rawRowsPublished:0};
 if(!preview&&W.protectedWindow(t))return {...base,status:"protected_window_skip"};
 const [ydocs,docs,rows]=await Promise.all([W.readEvents(a,y),W.readEvents(a,date),Promise.all([y,date].map(async d=>{
  const idx=await series(a,i=>W.PREFIX+"/"+d+"/scores/index/"+i+".json",2000);
  return (await Promise.all(idx.map(x=>W.readJson(a,x.key)))).flatMap(x=>x?.rows??[]);}))]);
 const events=new Map(),changed=new Set();
 for(const e of [...ydocs,...docs].flatMap(d=>d.events??[])){const k=P.offerKey(e);if(e.type==="new_offer")events.set(k,e);else if(moved(e))changed.add(k);}
 // "Line unchanged" needs a recent successful look at that board.
 const lastOk=new Map();for(const d of [...ydocs,...docs])for(const s of d.okScopes??[])lastOk.set(s,d.at);
 const {fromPartner}=require("./morning-paper-research.cjs"),{offers:underdog}=require("./morning-underdog-paper-input.cjs");
 const qualification=readQualification(root),reasons={},found=[],miss=k=>{reasons[k]=(reasons[k]??0)+1;};
 for(const r of rows.flat()){
  const k=P.offerKey(r),e=events.get(k);
  if(!e){miss("event_missing");continue;}
  if(changed.has(k)){miss("line_moved_or_removed");continue;}
  if(!freshBoard(t,lastOk.get(r.platform+"|"+r.sport))){miss("board_not_checked_recently");continue;}
  const offer=r.platform==="PrizePicks"?fromPartner(r.sport,[e.source],e.observedAt,{allTiers:true})[0]:underdog({rows:[e.source],at:e.observedAt,sport:r.sport},iso(t),r.sport,{allTiers:true})[0];
  const c=P.candidate(r,e,offer,{now:t,qualification});
  if(c.pick)found.push(c.pick);else miss(c.reason);
 }
 const earlier=(await frozenDays(a,date,LOOKBACK_DAYS)).flatMap(d=>d.items.map(it=>({...it,frozenAt:d.at}))),open=[];
 for(const it of earlier){const picks=it.picks.filter(p=>dt(p.gameStartAt)>t);if(!picks.length)continue;
  // A message that was never sent stops holding its game's places once it can no longer be sent.
  if(dt(it.frozenAt)+SEND_MS>t)open.push(...picks);
  else if(await a.read(postKey(it.id,"confirmed"),{missingOk:true})){const plan=await W.readJson(a,postKey(it.id,"plan"));open.push(...(plan?.picks??picks).filter(p=>dt(p.gameStartAt)>t));}}
 const items=P.select(found,{offers:earlier.flatMap(it=>it.picks),open}).map(picks=>{while(picks.length>1&&P.message(picks,iso(t)).length>1880)picks.pop();return picks;}).map(picks=>({id:P.hash(JSON.stringify([P.RULE,...picks.map(p=>[P.offerKey(p),p.line,p.side])])),platform:picks[0].platform,sport:picks[0].sport,checkedAt:lastOk.get(picks[0].platform+"|"+picks[0].sport),picks}));
 const byScope={};for(const it of items)for(const p of it.picks){const k=[p.platform,p.sport,p.tier,p.gate].join("|");byScope[k]=(byScope[k]??0)+1;}
 const out={...base,forecasts:rows.flat().length,candidates:found.length,picks:items.reduce((n,x)=>n+x.picks.length,0),byScope,notPicked:reasons};
 if(preview)return {...out,status:"preview",longestMessage:Math.max(0,...items.map(it=>P.message(it.picks,iso(t)).length))};
 if(!items.length)return {...out,status:"no_new_picks"};
 // The cursor lets delivery re-check only the polls that ran after this freeze.
 await append(a,i=>frozenKey(date,i),{kind:"restricted_early_line_picks_v1",rule:P.RULE,at:iso(t),cursor:{date,next:docs.length},items});
 return {...out,status:"picks_frozen"};
}

// Messages ready to send now. Picks whose line moved or left the board since the freeze are dropped first.
async function prepare(a,{now=Date.now,underdogAllowed=false}={}){
 const t=now(),{date}=dayClock(t),stats={frozen:0,ready:0,dropped:0,results:0},items=[],polls=new Map(),perRun={};
 if(W.protectedWindow(t))return {items,stats:{...stats,status:"protected_window"}};
 const after=async c=>{const k=JSON.stringify(c);if(!polls.has(k)){
  const same=await series(a,i=>W.eventKey(c.date,c.next+i)),later=c.date===date?[]:await W.readEvents(a,date);polls.set(k,[...same,...later]);}
  return polls.get(k);};
 const allowed=x=>x.platform==="PrizePicks"||x.platform==="Underdog"&&underdogAllowed;
 for(const d of (await frozenDays(a,date,2)).filter(d=>t-dt(d.at)<SEND_MS).sort((x,y)=>dt(x.at)-dt(y.at)))for(const it of d.items){
  const scope=it.platform+"|"+it.sport;
  if(!allowed(it)||(perRun[scope]??0)>=PER_RUN||await a.read(postKey(it.id,"confirmed"),{missingOk:true}))continue;
  stats.frozen++;
  let plan=await W.readJson(a,postKey(it.id,"plan"));
  const docs=await after(d.cursor),gone=new Set(docs.flatMap(x=>x.events??[]).filter(moved).map(P.offerKey));
  const checkedAt=docs.filter(x=>x.okScopes?.includes(scope)).at(-1)?.at??it.checkedAt;
  if(!freshBoard(t,checkedAt))continue;
  if(!plan){
   const picks=it.picks.filter(p=>P.tierEnabled(p.platform,p.tier)&&!gone.has(P.offerKey(p))&&dt(p.gameStartAt)>t+15*60000);
   stats.dropped+=it.picks.length-picks.length;if(!picks.length)continue;
   await write(a,postKey(it.id,"plan"),{kind:"restricted_early_line_post_v1",id:it.id,at:iso(t),platform:it.platform,sport:it.sport,picks,content:P.message(picks,checkedAt)});
   plan=await W.readJson(a,postKey(it.id,"plan"));
  }
  // Never rewrite a plan that might have reached Discord. Suppress new attempts if any pick has moved.
  if(!plan?.picks?.length||plan.picks.some(p=>!P.tierEnabled(p.platform,p.tier)||gone.has(P.offerKey(p))))continue;
  const expiresAt=Math.min(dt(plan.at)+PLAN_MS,...plan.picks.map(p=>dt(p.gameStartAt)-15*60000));
  if(!(expiresAt>t))continue;
  perRun[scope]=(perRun[scope]??0)+1;stats.ready++;
  items.push({id:it.id,dest:"newProps",platform:it.platform,deliveryType:"earlyLineResearch",expiresAt,content:plan.content});
 }
 for(let i=0;i<LOOKBACK_DAYS;i++)for(const platform of ["PrizePicks","Underdog"]){
  const slate=dayBack(date,i);if(slate<LAUNCH||!allowed({platform}))continue;
  const last=(await series(a,n=>resultKey(slate,platform,n))).at(-1);
  // Older slates are only ever re-sent when a late grade changed them, which writes a new revision.
  if(!last||t-dt(last.at)>24*3600000)continue;
  stats.results++;items.push({id:P.hash(JSON.stringify([P.RULE,"results",slate,platform,last.outcomes])),dest:"newProps",platform,deliveryType:"earlyLineRecord",content:last.content});
 }
 return {items,stats:{...stats,status:"ready"}};
}
// Called after Discord's receipt was verified. Results messages need no marker; the delivery ledger is enough.
async function confirm(a,it,deliveredAt){
 if(it.deliveryType!=="earlyLineResearch")return;
 const key=postKey(it.id,"confirmed");
 await a.putIfAbsent(key,enc({kind:"early_line_post_confirmed_v1",id:it.id,deliveredAt:iso(deliveredAt)}));
 if(!await a.read(key,{missingOk:true}))throw Error("early_pick_readback");
}

// Grade every confirmed pick whose game has started, from official finals and verified participation records.
async function grade(a,{now=Date.now,root=ROOT,preview=false,deps={}}={}){
 const t=now(),{date}=dayClock(t),base={kind:"early_line_picks_grade_v1",at:iso(t),paidRequests:0,rawRowsPublished:0};
 if(!preview&&W.protectedWindow(t))return {...base,status:"protected_window_skip"};
 const slates=new Map();
 for(const it of (await frozenDays(a,date,LOOKBACK_DAYS*2)).flatMap(d=>d.items)){
  if(!await a.read(postKey(it.id,"confirmed"),{missingOk:true}))continue;
  const plan=await W.readJson(a,postKey(it.id,"plan"));if(!plan)throw Error("early_pick_plan_missing");
  for(const p of plan.picks){const slate=dayClock(dt(p.gameStartAt)).date;
   if(slate<=date&&slate>dayBack(date,LOOKBACK_DAYS)){const k=JSON.stringify([slate,p.platform]);(slates.get(k)??slates.set(k,[]).get(k)).push(p);}}
 }
 const started=[...slates.entries()].filter(([,ps])=>ps.some(p=>dt(p.gameStartAt)<t));
 if(!started.length)return {...base,status:"nothing_to_grade"};
 const {gradePicks}=require("./goblin-watchlist-record.cjs");
 const sports=new Set(started.flatMap(([,ps])=>ps.map(p=>p.sport)));
 const history=deps.history??require("./morning-paper-research.cjs").history,participation=deps.participation??require("./resolve-pending-participation.cjs").readParticipation;
 const finals=[...sports].flatMap(sport=>history(root,iso(t),{sport})),absent=await participation(a,t,LOOKBACK_DAYS+1);
 const latest=new Map(),byScope=new Map(),changed=[],counts={};
 for(const [k,picks] of started){
  const [slate,platform]=JSON.parse(k),graded=gradePicks(picks,new Map(picks.map(p=>[p.offerId,{playerId:p.playerId,eventId:p.eventId,startAt:p.gameStartAt}])),finals,t,absent);
  const outcomes=graded.map(g=>[g.offerId,g.outcome,g.actual??null,g.outcome==="pending"?g.pendingKind:null]).sort((x,y)=>x[0].localeCompare(y[0]));
  for(const g of graded){counts[g.outcome]=(counts[g.outcome]??0)+1;const s=platform+"|"+g.sport;(byScope.get(s)??byScope.set(s,[]).get(s)).push(g);}
  const old=(await series(a,n=>resultKey(slate,platform,n))).at(-1),tally=P.tally(graded);
  latest.set(k,tally);
  // Nothing to say until at least one pick is settled, and no repeat when nothing changed.
  if(!graded.every(g=>g.outcome==="pending")&&JSON.stringify(old?.outcomes)!==JSON.stringify(outcomes))changed.push({slate,platform,graded,outcomes,tally});
 }
 // Counts per platform, sport and tier, because Goblin payouts are unknown and a mixed hit rate says little.
 const byTier={};for(const [k,g] of byScope)for(const [tier,x] of Object.entries(P.tally(g)))byTier[k+"|"+tier]=x;
 const out={...base,slates:started.length,changed:changed.length,outcomes:counts,byTier};
 if(preview)return {...out,status:"preview"};
 for(const c of changed){
  const days=[];for(let d=LAUNCH;d<=date;d=dayBack(d,-1))days.push(d);
  const totals=P.mergeTally(await Promise.all(days.map(async d=>latest.get(JSON.stringify([d,c.platform]))??(await series(a,n=>resultKey(d,c.platform,n))).at(-1)?.tally??{})));
  await append(a,n=>resultKey(c.slate,c.platform,n),{kind:"restricted_early_line_results_v1",rule:P.RULE,at:iso(t),slate:c.slate,platform:c.platform,outcomes:c.outcomes,tally:c.tally,graded:c.graded,content:P.results(c.platform,c.slate,c.graded,totals)});
 }
 return {...out,status:changed.length?"results_written":"no_change"};
}
module.exports={freeze,prepare,confirm,grade,PREFIX,LAUNCH,PER_RUN,frozenKey,postKey,resultKey};
if(require.main===module){
 const mode=process.argv[2],preview=process.env.EARLY_PICKS_PREVIEW==="1",run={freeze,grade}[mode];
 if(!run||!preview&&(process.env.GITHUB_REF!=="refs/heads/main"||!["schedule","workflow_dispatch"].includes(process.env.GITHUB_EVENT_NAME)))console.log(JSON.stringify({status:"unauthorized_trigger"}));
 else run(require("./morning-board-identity-join.cjs").archiveFrom(process.env),{preview}).then(x=>console.log(JSON.stringify(x)))
  .catch(e=>{console.error(JSON.stringify({status:"early_line_picks_failed",mode,reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null}));process.exitCode=1;});
}

