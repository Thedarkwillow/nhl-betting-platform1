"use strict";
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {dayClock,actualMorningTrigger,externalRequested,externalMorningTrigger}=require("./public-morning-readiness.cjs");
const {slotCount}=require("./independent-morning-quota-plan.cjs");
const SCHEDULE_CAP=280,SCHEDULE_RESERVE=2000;
const scheduleSlots={"0 6 * * *":"06","12 6 * * *":"06","0 9 * * *":"09","12 9 * * *":"09","27 6 * * *":"06","27 9 * * *":"09"};
function scheduleBudget(at,balance){
 const t=new Date(at),reset=Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,1),n=slotCount(t.getTime(),reset);
 if(!Number.isSafeInteger(balance)||n===null)return 0;
 // Current slot included separately. At exactly the hour slotCount also includes it;
 // this deliberately conservatively budgets one extra slot in that edge case.
 return Math.max(0,Math.min(SCHEDULE_CAP,Math.floor((balance-SCHEDULE_RESERVE)/(n+1))));
}
// Owner decision 2026-12-12 14:3x PT: scheduled captures share the paced credit budget evenly across sports.
// Today's events rotate one per sport (NBA, NHL, NFL, active esports), then later events, earliest start first.
function scheduledOrder(queue,date){
 const fair=arr=>{const groups=new Map();for(const x of arr){if(!groups.has(x.sport))groups.set(x.sport,[]);groups.get(x.sport).push(x);}const result=[];while([...groups.values()].some(v=>v.length))for(const v of groups.values())if(v.length)result.push(v.shift());return result;};
 const sorted=[...queue].sort((x,y)=>Date.parse(x.e.commence_time)-Date.parse(y.e.commence_time));
 const today=sorted.filter(x=>dayClock(Date.parse(x.e.commence_time)).date===date),later=sorted.filter(x=>dayClock(Date.parse(x.e.commence_time)).date!==date);
 return [...fair(today),...fair(later)];
}
const API="https://api.the-odds-api.com/v4",CAP=600,RESERVE=350,DEC03_NBA_CAP=120;
const sports={NBA:"basketball_nba",NHL:"icehockey_nhl",NFL:"americanfootball_nfl"};
const books=new Set(["prizepicks","underdog"]);
const titles={CS2:/^(?:counterstrike(?:2|globaloffensive|csgo)?|cs2|csgo)$/,VALORANT:/^valorant$/,DOTA2:/^dota2$/,LOL:/^(?:leagueoflegends|lol)$/,COD:/^(?:callofduty|cod|callofdutyleague|cdl)$/};
const norm=x=>String(x??"").toLowerCase().replace(/[^a-z0-9]/g,"");
function esportsDiscovery(list){
 const result={};
 for(const [title,pattern] of Object.entries(titles)){
  const found=list.filter(x=>/^(esports|electronic sports)$/i.test(String(x.group??""))&&typeof x.key==="string"&&/^[a-z0-9_]+$/.test(x.key)&&pattern.test(norm(x.title)));
  const active=found.filter(x=>x.active===true);
  result[title]={status:!found.length?"not_listed_by_provider":active.length?"active_provider_listing":"listed_not_active",keys:[...new Set(active.map(x=>x.key))]};
 }
 return result;
}
const validId=x=>typeof x==="string"&&/^[a-f0-9]{32}$/i.test(x);
const market=x=>typeof x==="string"&&/^player_[a-z0-9_]{1,90}$/.test(x);
const enc=x=>Buffer.from(JSON.stringify(x)+"\n");
const integer=(h,k)=>{const x=h.get(k);return x!==null&&/^\d{1,10}$/.test(x)?Number(x):null;};
function discover(d){return [...new Set((d?.bookmakers??[]).filter(b=>books.has(b.key)).flatMap(b=>(b.markets??[]).map(m=>m.key)).filter(market))].sort();}
function normalize(d,e,keys,at){
 if(d?.id!==e.id||d.home_team!==e.home_team||d.away_team!==e.away_team||Date.parse(d.commence_time)!==Date.parse(e.commence_time)||!(Date.parse(at)<Date.parse(e.commence_time))||!Array.isArray(d.bookmakers))throw Error("event_contract");
 const seen=new Map(),conflicts=new Set();let identicalDuplicates=0;
 for(const b of d.bookmakers){
  if(!books.has(b.key)||!Array.isArray(b.markets))continue;
  for(const m of b.markets){
   const t=Date.parse(m.last_update);
   if(!keys.includes(m.key)||!Array.isArray(m.outcomes)||!(t<=Date.parse(at)&&Date.parse(at)-t<=1800000))continue;
   for(const o of m.outcomes){
    if(typeof o.description!=="string"||!o.description.trim()||!["Over","Under"].includes(o.name)||!Number.isFinite(o.point)||!Number.isFinite(o.price))continue;
    const r={book:b.key,market:m.key,player:o.description,side:o.name,line:o.point,price:o.price,multiplier:Number.isFinite(o.multiplier)?o.multiplier:null,sourceUpdatedAt:m.last_update};
    const k=JSON.stringify([r.book,r.market,r.player,r.side,r.line]);
    const old=seen.get(k);
    if(old){if(JSON.stringify(old)===JSON.stringify(r))identicalDuplicates++;else conflicts.add(k);continue;}
    seen.set(k,r);
   }
  }
 }
 const rows=[...seen].filter(([k])=>!conflicts.has(k)).map(([,r])=>r);
 Object.defineProperty(rows,'quality',{value:{identicalDuplicates,conflictingSelections:conflicts.size}});
 return rows;
}
// A late native cron is harmless only when the original same-day slot is already independently read back.
// Do not turn a genuinely missing capture into success, and never use a provider key here.
async function lateReceipt(a,date,slot,at){
 const base="morning/"+date+"/"+slot+"/odds-dfs-scheduled";
 const raw=await a.read(base+"/run-receipt.json",{missingOk:true}),claimRaw=await a.read(base+"/slot-claim.json",{missingOk:true});
 if(!raw||!claimRaw)return null;
 const r=JSON.parse(raw),c=JSON.parse(claimRaw),dt=Date.parse;
 if(r.kind!=="odds_api_dfs_scheduled_capture_v1"||r.archiveLane!=="odds-dfs-scheduled"||r.status!=="dfs_source_observations_archived"||r.date!==date||r.targetSlot!==slot||r.scheduledCaptureVerified!==true||c.kind!=="odds_dfs_scheduled_slot_claim_v1"||c.date!==date||c.slot!==slot||c.trigger!==r.trigger||c.cron!==r.cron||c.triggerIdentification!==r.triggerIdentification||!/^\d+$/.test(c.runId??"")||!(dt(c.at)<=dt(r.startedAt)&&dt(r.startedAt)<=dt(r.finishedAt)&&dt(r.finishedAt)<=dt(at)))return null;
 const snap=await require("./odds-dfs-morning-movement.cjs").snapshot(a,date,slot);
 const events=r.events.filter(e=>e.archiveReadbackVerified===true&&e.scheduledCaptureVerified===true);
 if(!snap?.events.size||events.length!==snap.events.size||events.some(e=>e.runId!==c.runId||snap.events.get(e.sport+":"+e.eventId)?.digest!==e.sha256))return null;
 return {priorRunId:c.runId,priorReceiptDigest:snap.digest,priorVerifiedEvents:events.length};
}
async function run(env,{client=fetch,make=archiveFrom,clock=()=>new Date().toISOString()}={}){
 const at=clock(),{date,hour}=dayClock(Date.parse(at)),external=externalRequested(env),scheduled=env.GITHUB_EVENT_NAME==="schedule"||external,externalTiming=external?externalMorningTrigger(env,Date.parse(at),[0,12,27]):null,fallback=env.GITHUB_EVENT_NAME==="push"&&env.DEC03_NBA_MANUAL_FALLBACK==="true",slot=external?externalTiming.slot:scheduled?(env.ACTUAL_HOUR_RECOVERY==="true"?actualMorningTrigger(env.GITHUB_EVENT_SCHEDULE,Date.parse(at),[0,12,27],{recover:true}).slot:scheduleSlots[env.GITHUB_EVENT_SCHEDULE]):Number(hour)<9?"06":"09";
 const inWindow=()=>fallback?(()=>{const p=dayClock(Date.parse(clock()));return p.date==="2026-12-03"&&Number(p.hour)>=9&&Number(p.hour)<12;})():!scheduled||(()=>{const p=dayClock(Date.parse(clock()));return p.date===date&&p.hour===slot;})();
 const nbaPrimaryManual=!scheduled&&!fallback&&env.GITHUB_EVENT_NAME==="workflow_dispatch"&&env.NBA_PRIMARY_MANUAL==="true";
 let cap=scheduled?0:fallback?DEC03_NBA_CAP:CAP;const reserve=scheduled||fallback||nbaPrimaryManual?SCHEDULE_RESERVE:RESERVE;
 const out={kind:scheduled?"odds_api_dfs_scheduled_capture_v1":"odds_api_dfs_manual_capture_v1",date,targetSlot:slot,startedAt:at,trigger:env.GITHUB_EVENT_NAME,cron:external?null:scheduled?env.GITHUB_EVENT_SCHEDULE:null,triggerIdentification:external?externalTiming.mode:scheduled?(slot===scheduleSlots[env.GITHUB_EVENT_SCHEDULE]?"cron_matched":slot?"actual_hour_schedule_recovery":"outside_original_trigger"):"manual",archiveLane:scheduled?"odds-dfs-scheduled":nbaPrimaryManual?"odds-dfs-nba-manual-"+env.GITHUB_RUN_ID:"odds-dfs",scheduledCaptureVerified:false,originalOfferIdsVerified:false,completeAppBoardVerified:false,rawRowsPublished:0,requests:0,creditsUsed:0,cap,reserve,events:[],sports:{}};
 if(env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_RUN_ATTEMPT!=="1"||!/^\d+$/.test(env.GITHUB_RUN_ID??""))return {...out,status:"outside_authorized_run"};
 if(!(!scheduled&&env.GITHUB_EVENT_NAME==="workflow_dispatch"||scheduled&&slot&&hour===slot||fallback&&inWindow())){
  const planned=scheduleSlots[env.GITHUB_EVENT_SCHEDULE];
  if(env.GITHUB_EVENT_NAME==="schedule"&&planned&&Number(hour)>Number(planned)&&!["06","09"].includes(hour)){
   try{const proof=await lateReceipt(make(env),date,planned,at);if(proof)return {...out,priorSlot:planned,...proof,status:"late_schedule_existing_verified_capture"};}catch{}
  }
  return {...out,status:"outside_authorized_run"};
 }
 if(!env.ODDS_API_KEY)return {...out,status:"missing_key"};
 const a=make(env),prefix="morning/"+date+"/"+slot+"/"+out.archiveLane,probe=prefix+"/probe-"+env.GITHUB_RUN_ID+".json";
 if(nbaPrimaryManual){
  const claim=prefix+"/run-claim.json",proof=enc({kind:"odds_nba_manual_primary_claim_v1",at,runId:env.GITHUB_RUN_ID,cap,reserve});
  if(!await a.putIfAbsent(claim,proof))return {...out,status:"manual_nba_primary_already_claimed"};
  if(!(await a.read(claim)).equals(proof))throw Error("manual_claim_readback");
 }
 if(fallback){
  const prior=await a.read("morning/manual-recovery/2026-12-03/v1/summary.json",{missingOk:true});
  const p=prior?JSON.parse(prior):null;
  if(p?.kind!=="manual_board_recovery_receipt_v1"||p.status!=="manual_recovery_evaluated"||p.trigger!=="push"||p.scheduledCaptureVerified!==false||p.originalSlot!==null||
   !Array.isArray(p.scopes)||!p.scopes.some(x=>x.platform==="PrizePicks"&&x.sport==="NBA"&&x.status==="provider_refused_429")||
   p.scopes.some(x=>x.platform==="PrizePicks"&&x.sport==="NBA"&&x.status==="manual_archive_readback_verified")||
   !(Date.parse(p.startedAt)<Date.parse(at))||!inWindow())return {...out,status:"manual_nba_fallback_not_qualified"};
  const proof=enc({kind:"owner_manual_nba_fallback_claim_v1",at,runId:env.GITHUB_RUN_ID,priorDigest:sha(prior),maxCredits:cap});
  const claim=prefix+"/dec03-nba-owner-claim.json";
  if(!await a.putIfAbsent(claim,proof))return {...out,status:"manual_nba_fallback_already_claimed"};
  if(!(await a.read(claim)).equals(proof))throw Error("slot_claim_readback");
  out.manualFallback="dec03_nba_only";out.priorManualDigest=sha(prior);
 }
 if(scheduled){const claim=prefix+"/slot-claim.json",proof=enc({kind:"odds_dfs_scheduled_slot_claim_v1",date,slot,at,runId:env.GITHUB_RUN_ID,cron:out.cron,trigger:out.trigger,triggerIdentification:out.triggerIdentification});
  if(!await a.putIfAbsent(claim,proof))return {...out,status:"scheduled_slot_already_claimed"};
  if(!(await a.read(claim)).equals(proof))throw Error("slot_claim_readback");
 }
 await immutable(a,probe,enc({kind:"synthetic_archive_probe",at}));
 let balance=null,halt=false;
 async function call(path,params,bound){
  if(!inWindow()||halt||bound&&(balance===null||balance-bound<reserve||out.creditsUsed+bound>cap))throw Error("quota_bound");
  const u=new URL(API+path);for(const [k,v] of Object.entries({...params,apiKey:env.ODDS_API_KEY}))u.searchParams.set(k,v);
  out.requests++;
  let r;try{r=await client(u,{redirect:"error",signal:AbortSignal.timeout(20000)});}catch{halt=true;throw Error("transport_charge_unknown");}
  const cost=integer(r.headers,"x-requests-last"),left=integer(r.headers,"x-requests-remaining");
  if(cost!==null)out.creditsUsed+=cost;
  if(cost===null||left===null||cost>bound||left<0||(balance!==null&&left!==balance-cost)){halt=true;throw Error("quota_unverified");}
  balance=left;out.remainingCredits=balance;
  if(!r.ok){halt=true;throw Error("provider_http_"+r.status);}
  return r.json();
 }
 const list=await call("/sports",{all:"true"},0);
 if(!Array.isArray(list))throw Error("sports_contract");
 if(scheduled){cap=scheduleBudget(at,balance);out.cap=cap;if(cap===0)return {...out,status:"scheduled_budget_unavailable"};}
 const queue=[];
 out.esportsDiscovery=esportsDiscovery(list);
 const scopes=fallback||nbaPrimaryManual?[["NBA",sports.NBA]]:[...Object.entries(sports),...Object.entries(out.esportsDiscovery).flatMap(([title,d])=>d.keys.map(key=>[title,key]))];
 for(const title of Object.keys(titles))out.sports[title]={eventsDiscovered:0,eventsCaptured:0,prizepicks:0,underdog:0};
 for(const [sport,key] of scopes){
  out.sports[sport]??={eventsDiscovered:0,eventsCaptured:0,prizepicks:0,underdog:0};
  if(!list.some(x=>x.key===key&&x.active===true))continue;
  const d=await call("/sports/"+key+"/events",{},0);
  if(!Array.isArray(d))throw Error("events_contract");
  const horizon=Date.parse(at)+(sport==="NFL"?7:2)*86400000;
  const es=d.filter(e=>validId(e.id)&&e.sport_key===key&&Date.parse(e.commence_time)>Date.parse(at)&&Date.parse(e.commence_time)<=horizon&&(!(fallback||nbaPrimaryManual)||dayClock(Date.parse(e.commence_time)).date===date));
  out.sports[sport].eventsDiscovered+=es.length;
  for(const e of es)queue.push({sport,key,e});
 }
 queue.sort((x,y)=>Date.parse(x.e.commence_time)-Date.parse(y.e.commence_time));
 if(scheduled)queue.splice(0,queue.length,...scheduledOrder(queue,date));
 for(const {sport,key,e} of queue){
  const b={sport,eventId:e.id,eventStartsAt:e.commence_time};out.events.push(b);
  const root=prefix+"/"+sport+"/"+e.id,rawKey=root+".json",receiptKey=root+"-receipt.json";
  try{
   const previous=await a.read(receiptKey,{missingOk:true}),raw=await a.read(rawKey,{missingOk:true});
   if(previous&&raw){
    const p=JSON.parse(previous),d=JSON.parse(raw);
    if(p.kind!=="odds_dfs_event_receipt_v1"||p.sha256!==sha(raw)||p.eventId!==e.id||p.date!==date||p.targetSlot!==slot||d.event?.id!==e.id||!Array.isArray(d.rows)||d.rows.length!==p.rows)throw Error("archive_receipt_unverified");
    Object.assign(b,p,{status:"reused_verified_archive",archiveReadbackVerified:true}); 
   }else{
    if(previous||raw)throw Error("incomplete_archive");
    if(!inWindow()||halt||balance<=reserve||out.creditsUsed>=cap){b.status="quota_or_provider_stop";continue;}
    if(Date.parse(clock())>=Date.parse(e.commence_time)){b.status="event_started";continue;}
    const claim=root+"-claim-"+env.GITHUB_RUN_ID+".json";
    if(!await a.putIfAbsent(claim,enc({at:clock(),runId:env.GITHUB_RUN_ID})))throw Error("claim_exists");
    const base="/sports/"+key+"/events/"+e.id;
    const markets=discover(await call(base+"/markets",{regions:"us_dfs"},1));
    b.marketsDiscovered=markets.length;
    if(!markets.length){b.status="no_dfs_player_markets_seen";continue;}
    if(markets.length>cap-out.creditsUsed||balance-markets.length<reserve){b.status="complete_event_exceeds_budget";continue;}
    const d=await call(base+"/odds",{regions:"us_dfs",markets:markets.join(","),oddsFormat:"decimal",includeMultipliers:"true"},markets.length),observedAt=clock();
    if(!inWindow())throw Error("scheduled_window_closed");
    const rows=normalize(d,e,markets,observedAt);b.quality=rows.quality;
    if(!rows.length){b.status="no_verified_fresh_selections";continue;}
    const data=enc({kind:"restricted_odds_dfs_event_v1",date,targetSlot:slot,event:e,observedAt,requestedMarkets:markets,quality:rows.quality,source:"The Odds API",originalOfferIdsVerified:false,rows});
    const digest=await immutable(a,rawKey,data);
    const p={kind:"odds_dfs_event_receipt_v1",date,targetSlot:slot,eventId:e.id,observedAt,readbackAt:clock(),trigger:env.GITHUB_EVENT_NAME,triggerIdentification:out.triggerIdentification,runId:env.GITHUB_RUN_ID,scheduledCaptureVerified:scheduled&&inWindow(),sha256:digest,quality:rows.quality,rows:rows.length,prizepicks:rows.filter(r=>r.book==="prizepicks").length,underdog:rows.filter(r=>r.book==="underdog").length};
    await immutable(a,receiptKey,enc(p));Object.assign(b,p,{status:"captured",archiveReadbackVerified:true});
   }
   out.sports[sport].eventsCaptured++;out.sports[sport].prizepicks+=b.prizepicks;out.sports[sport].underdog+=b.underdog;
  }catch(err){b.status=/^(quota_|provider_http_|transport_|event_contract|duplicate_selection|archive_|incomplete_archive|claim_exists)/.test(err.message)?err.message:"capture_unverified";}
 }
 const result={...out,scheduledCaptureVerified:scheduled&&out.events.some(e=>e.archiveReadbackVerified&&e.scheduledCaptureVerified===true),status:out.events.some(e=>e.archiveReadbackVerified)?"dfs_source_observations_archived":"no_dfs_archive_verified",finishedAt:clock()};
 if(scheduled||nbaPrimaryManual)await immutable(a,prefix+"/run-receipt.json",enc(result));if(fallback)await immutable(a,prefix+"/dec03-nba-owner-receipt.json",enc(result));return result;
}
if(require.main===module)run(process.env).then(async r=>{r.modelResearch={status:"deferred_to_archive_model_intake",rawRowsPublished:0};if((r.trigger==="schedule"||r.triggerIdentification==="external_in_hour_dispatch")&&r.targetSlot==="09"&&r.scheduledCaptureVerified)try{r.morningMovement=await require("./odds-dfs-morning-movement.cjs").compare(archiveFrom(process.env),r.date);}catch{r.morningMovement={status:"movement_readback_unverified",paidCredits:0};}console.log(JSON.stringify(r));if(!["dfs_source_observations_archived","scheduled_slot_already_claimed","manual_nba_fallback_already_claimed","manual_nba_primary_already_claimed","late_schedule_existing_verified_capture"].includes(r.status))process.exitCode=1;}).catch(()=>{console.error(JSON.stringify({status:"preflight_or_archive_failed",rawRowsPublished:0}));process.exitCode=1;});
module.exports={run,discover,normalize,esportsDiscovery,scheduleBudget,scheduledOrder};
