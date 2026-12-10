"use strict";
// Pre-capture sportsbook prop prices (restricted research archive; no wagers; nothing public but counts).
// Runs at about 05:35 and 08:35 PT, before the 6 AM and 9 AM platform captures, so every price is genuinely
// available at freeze time. The Odds API credits come out of the existing monthly allowance only: the per-slot budget
// is what is left after the scheduled DFS capture's full remaining-month allotment (280 per slot) plus its 2,000
// reserve, so the morning capture budget is never reduced. Never runs inside the protected capture windows.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {slotCount}=require("./independent-morning-quota-plan.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const API="https://api.the-odds-api.com/v4",PREFIX="morning/sportsbook-precapture-v1";
const DFS_SLOT_CAP=280,DFS_RESERVE=2000,SLOT_MAX=60;
const BOOKS=["draftkings","fanduel","betmgm","caesars","espnbet","fanatics","betrivers"];
const SPORTS={
 NBA:{key:"basketball_nba",days:1,markets:["player_points","player_rebounds","player_assists","player_points_rebounds_assists","player_threes"]},
 NHL:{key:"icehockey_nhl",days:1,markets:["player_shots_on_goal","player_points","player_total_saves","player_blocked_shots","player_assists"]},
 NFL:{key:"americanfootball_nfl",days:5,markets:["player_reception_yds","player_rush_yds","player_pass_yds","player_receptions","player_rush_attempts"]}};
const dt=Date.parse;
const minutePT=t=>{const p=dayClock(t);return Number(p.hour)*60+Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",minute:"2-digit"}).format(new Date(t)));};
// Slot from the clock: 05:00-05:47 feeds the 6 AM capture, 08:00-08:47 the 9 AM capture.
function slotOf(t){const m=minutePT(t);return m>=300&&m<348?"06":m>=480&&m<528?"09":null;}
const stopBy=slot=>slot==="06"?348:528;
function budget(balance,t){
 const reset=Date.UTC(new Date(t).getUTCFullYear(),new Date(t).getUTCMonth()+1,1),slots=slotCount(t,reset);
 if(!Number.isSafeInteger(balance)||slots===null)return 0;
 // Upcoming DFS slots (this slot included) keep their full allotment; sportsbook slots share only the remainder.
 const spare=balance-DFS_RESERVE-(slots+1)*DFS_SLOT_CAP;
 return Math.max(0,Math.min(SLOT_MAX,Math.floor(spare/Math.max(1,slots))));
}
// Round-robin allocation: every event gets its first market before any event gets a second.
function allocate(events,credits){
 const plan=events.map(e=>({...e,markets:[]}));
 for(let depth=0;credits>0;depth++){let added=false;
  for(const p of plan){if(credits<=0)break;const m=SPORTS[p.sport].markets[depth];if(!m)continue;p.markets.push(m);credits--;added=true;}
  if(!added)break;}
 return plan.filter(p=>p.markets.length);
}
const decimal=x=>Number.isFinite(x)&&x>1&&x<1000?x:null;
function normalize(d,e,markets,observedAt){
 const rows=[];let skipped=0;
 for(const b of d?.bookmakers??[]){if(!BOOKS.includes(b.key))continue;
  for(const m of b.markets??[]){if(!markets.includes(m.key)){skipped++;continue;}
   const up=dt(m.last_update);if(!(up<=dt(observedAt)&&dt(observedAt)-up<=6*3600000)){skipped++;continue;}
   const pairs=new Map(),bad=new Set();
   for(const o of m.outcomes??[]){
    if(!["Over","Under"].includes(o.name)||typeof o.description!=="string"||!o.description.trim()||!Number.isFinite(o.point)||!decimal(o.price)){skipped++;continue;}
    const k=JSON.stringify([o.description,o.point]),p=pairs.get(k)??{player:o.description,line:o.point};
    if(p[o.name]!==undefined)bad.add(k);p[o.name]=o.price;pairs.set(k,p);}
   for(const [k,p] of pairs){if(bad.has(k)||!p.Over||!p.Under){skipped++;continue;}
    rows.push({book:b.key,market:m.key,player:p.player,line:p.line,overPrice:p.Over,underPrice:p.Under,sourceUpdatedAt:m.last_update});}}}
 return {rows,skipped};
}
async function run(a,{env=process.env,client=fetch,now=()=>Date.now()}={}){
 const t0=now(),slot=slotOf(t0),{date}=dayClock(t0);
 const out={kind:"public_sportsbook_precapture_status_v1",date,slot,requests:0,creditsUsed:0,remainingCredits:null,budget:null,events:0,rows:0,bySport:{},status:null};
 if(!slot){out.status="outside_precapture_slot";return out;}
 if(!env.ODDS_API_KEY){out.status="missing_key";return out;}
 const base=PREFIX+"/"+date+"/"+slot;
 if(await a.read(base+"/manifest.json",{missingOk:true})){out.status="already_captured";return out;}
 let balance=null,halt=false,cap=0;
 const live=()=>minutePT(now())<stopBy(slot)&&dayClock(now()).date===date;
 async function call(path,params,bound){
  if(!live()||halt||bound&&(balance===null||out.creditsUsed+bound>cap||balance-bound<DFS_RESERVE))throw Error("quota_bound");
  const u=new URL(API+path);for(const [k,v] of Object.entries({...params,apiKey:env.ODDS_API_KEY}))u.searchParams.set(k,v);
  out.requests++;let r;
  try{r=await client(u,{redirect:"error",signal:AbortSignal.timeout(20000)});}catch{halt=true;throw Error("transport_charge_unknown");}
  const h=n=>{const v=r.headers.get(n);return /^\d+$/.test(v??"")?Number(v):null;},cost=h("x-requests-last"),left=h("x-requests-remaining");
  if(cost!==null)out.creditsUsed+=cost;
  if(cost===null||left===null||cost>bound||(balance!==null&&left>balance-cost)){halt=true;throw Error("quota_unverified");}
  balance=left;out.remainingCredits=left;
  if(!r.ok){halt=true;throw Error("provider_http_"+r.status);}
  return r.json();
 }
 // Claim before any paid request: a replay or overlapping dispatch never spends twice.
 if(!await a.putIfAbsent(base+"/claim.json",Buffer.from(JSON.stringify({at:new Date(t0).toISOString(),runId:env.GITHUB_RUN_ID??null})+"\n"))){out.status="slot_already_claimed";return out;}
 const list=await call("/sports",{},0);
 cap=budget(balance,t0);out.budget=cap;
 if(!Array.isArray(list)){out.status="sports_contract";return out;}
 if(cap<=0){out.status="no_spare_credits";return out;}
 const queue=[];
 for(const [sport,s] of Object.entries(SPORTS)){
  out.bySport[sport]={eventsDiscovered:0,eventsPriced:0,rows:0};
  if(!list.some(x=>x.key===s.key&&x.active===true))continue;
  const ev=await call("/sports/"+s.key+"/events",{},0);
  if(!Array.isArray(ev))continue;
  const es=ev.filter(e=>typeof e.id==="string"&&/^[a-z0-9]{8,64}$/.test(e.id)&&dt(e.commence_time)>t0+3600000&&dt(e.commence_time)<=t0+s.days*86400000+6*3600000);
  out.bySport[sport].eventsDiscovered=es.length;
  for(const e of es)queue.push({sport,e,today:dayClock(dt(e.commence_time)).date===date});
 }
 // Today's games first (they are on the boards being frozen), earliest first, then later NFL games.
 queue.sort((x,y)=>(y.today-x.today)||dt(x.e.commence_time)-dt(y.e.commence_time));
 const manifest=[];
 for(const p of allocate(queue,cap)){
  const st=out.bySport[p.sport];
  try{
   const d=await call("/sports/"+SPORTS[p.sport].key+"/events/"+p.e.id+"/odds",{regions:"us",bookmakers:BOOKS.join(","),markets:p.markets.join(","),oddsFormat:"decimal"},p.markets.length),observedAt=new Date(now()).toISOString();
   if(d?.id!==p.e.id||d.commence_time!==p.e.commence_time||!(dt(observedAt)<dt(p.e.commence_time)))throw Error("event_contract");
   const {rows,skipped}=normalize(d,p.e,p.markets,observedAt);
   if(!rows.length){manifest.push({sport:p.sport,eventId:p.e.id,status:"no_priced_props",skipped});continue;}
   const doc=Buffer.from(JSON.stringify({kind:"restricted_sportsbook_precapture_v1",date,slot,sport:p.sport,observedAt,source:"The Odds API",requestedMarkets:p.markets,books:BOOKS,
    event:{id:p.e.id,sport_key:p.e.sport_key,home_team:p.e.home_team,away_team:p.e.away_team,commence_time:p.e.commence_time},rows})+"\n");
   const key=base+"/"+p.sport+"-"+p.e.id+".json",digest=await immutable(a,key,doc);
   manifest.push({sport:p.sport,eventId:p.e.id,key,sha256:digest,rows:rows.length,observedAt,status:"captured"});
   st.eventsPriced++;st.rows+=rows.length;out.events++;out.rows+=rows.length;
  }catch(e){manifest.push({sport:p.sport,eventId:p.e.id,status:/^(quota_|provider_http_|transport_|event_contract|immutable_)/.test(e.message)?e.message:"capture_unverified"});if(halt)break;}
 }
 await immutable(a,base+"/manifest.json",Buffer.from(JSON.stringify({kind:"restricted_sportsbook_precapture_manifest_v1",date,slot,budget:cap,creditsUsed:out.creditsUsed,remainingCredits:balance,entries:manifest})+"\n"));
 out.status=out.events?"captured":"no_priced_events";
 return out;
}
// Readers for research: all captured docs for a date (both slots), verified against the manifest digests.
async function readDate(a,date){
 const docs=[];
 for(const slot of ["06","09"]){const m=await a.read(PREFIX+"/"+date+"/"+slot+"/manifest.json",{missingOk:true});if(!m)continue;
  for(const e of JSON.parse(m).entries??[]){if(e.status!=="captured")continue;const b=await a.read(e.key,{missingOk:true});if(b&&sha(b)===e.sha256)docs.push(JSON.parse(b));}}
 return docs;
}
module.exports={run,readDate,budget,allocate,normalize,slotOf,SPORTS,PREFIX};
if(require.main===module)run(archiveFrom(process.env)).then(o=>console.log(JSON.stringify(o))).catch(e=>{console.error(JSON.stringify({status:"sportsbook_precapture_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
