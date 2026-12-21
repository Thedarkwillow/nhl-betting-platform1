"use strict";
// Early-line watcher (owner request Dec 14 2026 UTC): every 15 minutes outside the protected capture windows, read
// the free PrizePicks partner boards (NHL, NFL, NBA; NBA approved by the owner on Dec 14 2026 for this watcher only)
// and the free native Underdog board once, then record which offers are new, which lines moved and which offers were
// removed. Restricted R2 archive only (morning/early-line-v1); job logs carry counts only. One attempt per source per
// poll, no retries, no paid provider. Never touches the 6/9 AM captures, freezes, snapshots or qualification.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {LEAGUES,fetchLeague}=require("./collect-live-partner-nhl-nfl.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const L=require("../src/early-line-ledger.cjs");
const PREFIX="morning/early-line-v1",dt=Date.parse;
const SPORTS=["NBA","NHL","NFL"];
// Intraday thresholds: an evening board can be small, so any complete single page is accepted (the morning
// minimums belong to the 6/9 AM capture acceptance, not to this watcher).
const PARTNER=[...LEAGUES.filter(l=>l.sport!=="NBA").map(l=>({...l,minimumRows:1})),{sport:"NBA",leagueId:7,minimumRows:1}];
const minutePT=t=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));return Number(p.hour)*60+Number(p.minute);};
// Same windows as the snapshot and context-holds jobs: 05:50-07:40 and 08:50-10:40 PT inclusive.
const protectedWindow=t=>{const m=minutePT(t);return (m>=350&&m<=460)||(m>=530&&m<=640);};
const enc=x=>Buffer.from(JSON.stringify(x)+"\n");
const prevDate=date=>new Date(dt(date+"T12:00:00Z")-86400000).toISOString().slice(0,10);
const baseKey=date=>PREFIX+"/"+date+"/base.json",eventKey=(date,i)=>PREFIX+"/"+date+"/events/"+i+".json";

async function readJson(a,key){const b=await a.read(key,{missingOk:true});return b?JSON.parse(b):null;}
async function readEvents(a,date,limit=2000){const docs=[];for(let i=0;i<limit;i++){const d=await readJson(a,eventKey(date,i));if(!d)break;docs.push(d);}return docs;}

// Spacing between partner league reads: the first live poll (run 49194579485) got HTTP 429 on the third league read
// made back to back, so the reads are spread out instead of retried.
const GAP_MS=15000,GAP_LIMIT_MIN=40;
async function pollBoards({pullPartner=fetchLeague,pullUnderdog=require("./underdog-native-morning.cjs").readSource,now=Date.now,
 pause=ms=>new Promise(r=>setTimeout(r,ms)),gapMs=GAP_MS}={}){
 const observations=[],scopes=[];
 // Rotate which league is read first each poll (by 15-minute slot): runs 49194579485 and 49196452349 got HTTP 429 on
 // the league read last, so a fixed order would starve the same league every time.
 const k=Math.floor(now()/900000)%PARTNER.length,order=[...PARTNER.slice(k),...PARTNER.slice(0,k)];
 for(const [i,league] of order.entries()){
  const scope="PrizePicks|"+league.sport;
  if(i>0)await pause(gapMs);
  if(protectedWindow(now())){scopes.push({scope,status:"protected_window_stop"});continue;}
  try{const x=await pullPartner(league,{maxAttempts:1});let n=0;
   for(const t of x.rows){const o=L.fromPartnerTuple(league.sport,t,COLUMNS,x.receivedAt);if(o){observations.push({...o,observedAt:x.receivedAt});n++;}}
   scopes.push({scope,status:"ok",at:x.receivedAt,sourceRows:x.rows.length,pregame:n});}
  catch(e){scopes.push({scope,status:/HTTP 429/.test(String(e?.message))?"rate_limited":"source_unavailable"});}
 }
 if(protectedWindow(now()))for(const s of SPORTS)scopes.push({scope:"Underdog|"+s,status:"protected_window_stop"});
 else try{const x=await pullUnderdog();
  for(const s of SPORTS){let n=0;for(const e of x.decoded.groups[s]??[]){const o=L.fromUnderdogEntry(s,e,x.at);if(o){observations.push({...o,observedAt:x.at});n++;}}
   scopes.push({scope:"Underdog|"+s,status:"ok",at:x.at,pregame:n});}}
 catch{for(const s of SPORTS)scopes.push({scope:"Underdog|"+s,status:"source_unavailable"});}
 return {observations,scopes};
}

// Today's state: today's base (written by the first poll of the Pacific day from yesterday's state) plus today's
// event docs. With no usable earlier state the current board is seeded: nothing on it counts as new.
async function loadState(a,date,at){
 const base=await readJson(a,baseKey(date));
 const lastAt=(b,docs)=>docs.length?docs[docs.length-1].at:(b.previousPollAt??b.at);
 if(base){const docs=await readEvents(a,date);return {state:L.replay(base,docs),next:docs.length,baseReady:true,lastPollAt:lastAt(base,docs)};}
 const y=prevDate(date),yb=await readJson(a,baseKey(y));
 if(!yb)return {state:null,next:0,baseReady:false};
 const ydocs=await readEvents(a,y),carried=L.prune(L.replay(yb,ydocs),at);
 await a.putIfAbsent(baseKey(date),enc({kind:L.KIND_BASE,date,at,carriedFrom:y,seeded:false,previousPollAt:lastAt(yb,ydocs),state:carried}));
 const now=await readJson(a,baseKey(date)),docs=await readEvents(a,date);
 return {state:L.replay(now,docs),next:docs.length,baseReady:true,lastPollAt:lastAt(now,docs)};
}

async function run(a,{now=Date.now,...sources}={}){
 const t=now(),at=new Date(t).toISOString(),{date}=dayClock(t);
 const out={kind:"early_line_watch_v1",at,date,paidRequests:0,rawRowsPublished:0};
 if(protectedWindow(t))return {...out,status:"protected_window_skip"};
 const loaded=await loadState(a,date,at);
 const {observations,scopes}=await pollBoards({now,...sources});
 const okScopes=scopes.filter(s=>s.status==="ok").map(s=>s.scope);
 const scopeCounts=scopes.map(({at:_,...s})=>s);
 // Archive the exact current native pregame subset, including unchanged
 // offers and empty/failed scopes. This uses the same already-fetched poll.
 try{if(!protectedWindow(now()))out.watchlistBoard=await require("./fresh-watchlist-board.cjs").capture(a,{startedAt:at,observations,scopes,now});}
 catch{out.watchlistBoard={status:"fresh_watchlist_board_unverified"};}

 if(!okScopes.length)return {...out,status:"all_sources_unavailable",scopes:scopeCounts};
 if(!loaded.baseReady){
  const seeded=L.seed(observations.filter(o=>okScopes.includes(o.platform+"|"+o.sport)),at,okScopes);
  await a.putIfAbsent(baseKey(date),enc({kind:L.KIND_BASE,date,at,carriedFrom:null,seeded:true,okScopes,state:seeded}));
  return {...out,status:"seeded_baseline",offers:Object.keys(seeded.offers).length,scopes:scopeCounts};
 }
 // A scope fetched OK for the first time today (e.g. it failed during seeding) would make its whole board look
 // new. Seed such scopes silently instead of emitting events for them.
 const known=new Set(loaded.state.scopes??[]);
 const freshScopes=okScopes.filter(s=>!known.has(s));
 // After a polling gap (missed runs), a "new" offer may have appeared at any time since the last poll, so its
 // first-seen clock is not an opening-line clock. Such events are labelled afterGapMinutes and excluded from
 // early-line edge analysis; they are still forecast.
 const gapMin=Math.round((t-dt(loaded.lastPollAt))/60000),afterGap=Number.isFinite(gapMin)&&gapMin>GAP_LIMIT_MIN?gapMin:null;
 const {events}=L.diff(loaded.state,observations,okScopes.filter(s=>known.has(s)),at,{afterGapMinutes:afterGap});
 const seededScope=L.seed(observations.filter(o=>freshScopes.includes(o.platform+"|"+o.sport)),at,freshScopes);
 const doc={kind:L.KIND_EVENTS,date,at,okScopes,seededScopes:freshScopes,seededOffers:Object.values(seededScope.offers).map(o=>({platform:o.platform,sport:o.sport,offerId:o.offerId,family:o.family,line:o.line,startAt:o.startAt})),
  scopes:scopes.map(s=>({scope:s.scope,status:s.status,observedAt:s.at??null})),events};
 let i=loaded.next;for(;i<loaded.next+20;i++)if(await a.putIfAbsent(eventKey(date,i),enc(doc)))break;
 if(i===loaded.next+20)throw Error("early_line_event_slot_unavailable");
 const newOffers=events.filter(e=>e.type==="new_offer").length;
 return {...out,status:"recorded",eventDoc:i,newOffers,afterGapMinutes:afterGap,newFamilies:events.filter(e=>e.type==="new_offer"&&e.newFamily).length,
  summary:L.summarize(events),seededScopes:freshScopes,scopes:scopeCounts};
}
module.exports={run,pollBoards,loadState,protectedWindow,PREFIX,PARTNER,baseKey,eventKey,readEvents,readJson,prevDate};
if(require.main===module){
 if(process.env.GITHUB_REF!=="refs/heads/main"||!["schedule","workflow_dispatch"].includes(process.env.GITHUB_EVENT_NAME)){
  console.log(JSON.stringify({status:"unauthorized_trigger",paidRequests:0}));
 }else run(archiveFrom(process.env)).then(x=>{console.log(JSON.stringify(x));
  if(process.env.GITHUB_OUTPUT)require("node:fs").appendFileSync(process.env.GITHUB_OUTPUT,"new_offers="+(x.newOffers??0)+"\n");})
  .catch(e=>{console.error(JSON.stringify({status:"early_line_watch_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
}

