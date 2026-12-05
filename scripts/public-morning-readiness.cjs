"use strict";
const teams=Object.fromEntries("ANA=Anaheim Ducks|BOS=Boston Bruins|BUF=Buffalo Sabres|CAR=Carolina Hurricanes|CBJ=Columbus Blue Jackets|CGY=Calgary Flames|CHI=Chicago Blackhawks|COL=Colorado Avalanche|DAL=Dallas Stars|DET=Detroit Red Wings|EDM=Edmonton Oilers|FLA=Florida Panthers|LAK=Los Angeles Kings|MIN=Minnesota Wild|MTL=Montreal Canadiens|NJD=New Jersey Devils|NSH=Nashville Predators|NYI=New York Islanders|NYR=New York Rangers|OTT=Ottawa Senators|PHI=Philadelphia Flyers|PIT=Pittsburgh Penguins|SEA=Seattle Kraken|SJS=San Jose Sharks|STL=St Louis Blues|TBL=Tampa Bay Lightning|TOR=Toronto Maple Leafs|UTA=Utah Mammoth|VAN=Vancouver Canucks|VGK=Vegas Golden Knights|WPG=Winnipeg Jets|WSH=Washington Capitals".split("|").map(v=>v.split("=")));
const normal=v=>typeof v==="string"?v.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,""):"";
const time=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v)?Date.parse(v):NaN;
function dayClock(now){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 return {date:p.year+"-"+p.month+"-"+p.day,hour:p.hour};
}
// Each UTC entry has a winter and summer counterpart. Compare the actual
// Pacific hour of the scheduled UTC instant, not just the runner start hour.
function morningCronSlot(cron,now,minutes){
 const m=/^(\d{1,2}) (6|9|13|14|16|17) \* \* \*$/.exec(cron??"");
 if(!m||!minutes.includes(Number(m[1]))||!Number.isFinite(now))return null;
 const hour=Number(m[2]);
 if(hour===6||hour===9)return m[2].padStart(2,"0"); // Historical receipts.
 const then=new Date(now);then.setUTCHours(hour,Number(m[1]),0,0);
 if(then.getTime()>now)return null;
 const slot=dayClock(then.getTime()),actual=dayClock(now);
 return ["06","09"].includes(slot.hour)&&slot.date===actual.date?slot.hour:null;
}
// Only recover known cron labels, using the actual Pacific capture hour.
function actualMorningTrigger(cron,now,minutes,{recover=false}={}){
 const planned=morningCronSlot(cron,now,minutes),actual=dayClock(now).hour;
 if(planned===actual&&["06","09"].includes(actual))return {slot:actual,mode:"cron_matched",cron};
 const m=/^(\d{1,2}) (6|9|13|14|16|17) \* \* \*$/.exec(cron??"");
 if(recover&&m&&minutes.includes(Number(m[1]))&&["06","09"].includes(actual))return {slot:actual,mode:"actual_hour_schedule_recovery",cron};
 return {slot:null,mode:"outside_original_trigger",cron:typeof cron==="string"?cron:null};
}
// Explicit dispatch is a separate trigger, not proof of Cloudflare identity or a native cron.
function externalRequested(env){return env.GITHUB_EVENT_NAME==="workflow_dispatch"&&[env.EXTERNAL_MORNING_DATE,env.EXTERNAL_MORNING_SLOT,env.EXTERNAL_MORNING_ATTEMPT].some(Boolean);}
function externalMorningTrigger(env,now,minutes){
 const actual=dayClock(now),attempt=env.EXTERNAL_MORNING_ATTEMPT;
 if(externalRequested(env)&&env.GITHUB_REF==="refs/heads/main"&&env.GITHUB_RUN_ATTEMPT==="1"&&/^\d+$/.test(env.GITHUB_RUN_ID??"")&&env.EXTERNAL_MORNING_DATE===actual.date&&["06","09"].includes(actual.hour)&&env.EXTERNAL_MORNING_SLOT===actual.hour&&minutes.map(String).includes(attempt))return {slot:actual.hour,mode:"external_in_hour_dispatch",cron:null,attempt};
 return {slot:null,mode:"outside_original_trigger",cron:null,attempt:null};
}
function externalEvidence(doc){return doc?.trigger==="workflow_dispatch"&&doc?.triggerIdentification==="external_in_hour_dispatch";}
function scheduledEvidence(doc){return doc?.trigger==="schedule"||externalEvidence(doc);}
function crosswalk(schedule,events,now){
 const out={nhlUpcoming:0,providerEvents:events.length,matched:[],noProviderMatch:0,ambiguous:0};
 const games=schedule.gameWeek.flatMap(d=>d.games??[]).filter(g=>Number.isSafeInteger(g.id)&&time(g.startTimeUTC)>now&&time(g.startTimeUTC)<=now+7*86400000);
 const idCount=(rows,read)=>rows.reduce((m,v)=>m.set(read(v),(m.get(read(v))??0)+1),new Map());
 const gameIds=idCount(games,g=>g.id), providerIds=idCount(events,e=>e?.id);
 const tentative=[];
 for(const g of games){
  out.nhlUpcoming++;
  const home=teams[g.homeTeam?.abbrev],away=teams[g.awayTeam?.abbrev];
  const c=home&&away?events.filter(e=>e?.sport_key==="icehockey_nhl"&&
   normal(e.home_team)===normal(home)&&normal(e.away_team)===normal(away)&&
   time(e.commence_time)>now&&Math.abs(time(e.commence_time)-time(g.startTimeUTC))<=30*60000):[];
  if(!c.length){out.noProviderMatch++;continue;}
  if(c.length!==1||gameIds.get(g.id)!==1||providerIds.get(c[0].id)!==1||
    typeof c[0].id!=="string"||!/^[0-9a-f]{32}$/.test(c[0].id)){out.ambiguous++;continue;}
  tentative.push({nhlGameId:g.id,oddsApiEventId:c[0].id,home:g.homeTeam.abbrev,away:g.awayTeam.abbrev,
   nhlStart:g.startTimeUTC,providerStart:c[0].commence_time,
   pregameCutoff:new Date(Math.min(time(g.startTimeUTC),time(c[0].commence_time))).toISOString()});
 }
 const joins=idCount(tentative,r=>r.oddsApiEventId);
 out.matched=tentative.filter(r=>joins.get(r.oddsApiEventId)===1);
 out.ambiguous+=tentative.length-out.matched.length;
 return out;
}
async function discovery(key,{client=fetch,clock=()=>Date.now()}={}){
 const safe={source:"official_nhl_and_odds_api_live_events",historicalQuoteRequests:0,oddsCredits:null,matched:[]};
 if(!key)return {...safe,status:"missing_odds_api_key"};
 const u=new URL("https://api.the-odds-api.com/v4/sports/icehockey_nhl/events");
 u.searchParams.set("apiKey",key);
 try{
  const get=url=>client(url,{redirect:"error",signal:AbortSignal.timeout(20000)});
  const [nhl,provider]=await Promise.all([get("https://api-web.nhle.com/v1/schedule/"+dayClock(clock()).date),get(u)]);
  if(provider.headers.get("x-requests-last")!=="0")return {...safe,status:"quota_unverified"};
  if(!nhl.ok||!provider.ok)return {...safe,oddsCredits:0,status:"source_unavailable",nhlHttp:nhl.status,oddsHttp:provider.status};
  const [a,b]=await Promise.all([nhl.json(),provider.json()]);
  if(!Array.isArray(a.gameWeek)||!Array.isArray(b))return {...safe,oddsCredits:0,status:"source_contract_invalid"};
  const at=clock(),j=crosswalk(a,b,at);
  return {...safe,...j,checkedAt:new Date(at).toISOString(),oddsCredits:0,status:j.matched.length?"verified_upcoming_event_ids":"no_verified_events"};
 }catch{return {...safe,status:"source_unavailable"};}
}
function boardReadiness(results,now,{r2Readback=false}={}){
 const leagues=["NBA","NHL","NFL"];
 const {RESET_AT_UTC}=require("../src/prizepicksapi-november-quota-lock.cjs");
 return results.map(x=>{
  const pp=x.platform==="PrizePicks",creditMode=pp&&["credit","credits"].includes(x.quota?.usageUnit);
  const unit=pp&&!creditMode?"requests":"credits", reserve=pp?(creditMode?null:100):30;
  const balance=unit==="requests"?x.quota?.remainingRequests:x.quota?.remainingCredits;
  const quotaVerified=[unit,unit.slice(0,-1)].includes(x.quota?.usageUnit)&&Number.isSafeInteger(balance)&&time(x.quota?.resetAt)>now;
  const sportStatus=Object.fromEntries(leagues.map(l=>{
   const rows=x.traditionalSportRows?.filter(r=>r.code===l)??[];
   const r=rows.length===1?rows[0]:null;
   const good=r&&r.freshnessVerified&&Number.isSafeInteger(r.offers)&&["fresh","live","recent"].includes(r.sourceStatus);
   return [l,{status:good?(r.offers>0?"fresh_nonempty_metadata":"reported_empty_metadata"):"not_verified",reportedOffers:good?r.offers:null}];
  }));
  const blockers=[];
  if(x.status!=="authenticated_independent_metadata")blockers.push(x.status);
  if(!quotaVerified)blockers.push("quota_unverified");
  if(quotaVerified&&reserve!==null&&balance<=reserve)blockers.push("protected_reserve");
  if(creditMode)blockers.push("credit_mode_automatic_capture_not_authorized");
  if(pp&&now<time(RESET_AT_UTC))blockers.push("november_metered_lock");
  if(!pp)blockers.push("underdog_full_pagination_and_original_id_contract_not_verified");
  if(Object.values(sportStatus).some(v=>v.status==="not_verified"))blockers.push("one_or_more_sports_missing_fresh_metadata");
  if(!r2Readback)blockers.push("restricted_r2_archive_readback_not_verified");
  blockers.push("metadata_cannot_verify_original_offers");
  return {platform:x.platform,quotaVerified,quotaUnit:unit,remaining:quotaVerified?balance:null,
   reserve,resetAt:quotaVerified?x.quota.resetAt:null,sportStatus,blockers,originalOffersArchived:0,ready:false};
 });
}
function boardClock(now,{event,cron}){ const p=dayClock(now);const slot=event==="schedule"?morningCronSlot(cron,now,[7,27]):null;
 return {...p,slot,sameWindow:slot!==null&&slot===p.hour,
  status:event!=="schedule"?"preflight_not_a_slot":slot===p.hour?"started_in_slot":"late_or_unknown_slot"};
}
async function main(){
 const {check,capturePlan}=require("./esports-zero-credit-coverage.cjs");
 const fs=require("node:fs");
 const env=process.env,start=boardClock(Date.now(),{event:env.GITHUB_EVENT_NAME,cron:env.GITHUB_EVENT_SCHEDULE});
 const jobs=await Promise.all([check("PrizePicks",env.PRIZEPICKSAPI_KEY),check("Underdog",env.UNDERDOG_API_KEY),discovery(env.ODDS_API_KEY)]);
 const capture=await require("./capture-public-morning-boards.cjs").runCapture(jobs.slice(0,2),start,env);
 const finish=dayClock(Date.now());
 const r={kind:"public_morning_readiness_v1",timing:{...start,finishedInSlot:start.sameWindow&&finish.date===start.date&&finish.hour===start.slot},
  metadataOnly:capture.projectionRequests===0,rawRowsPublished:0,boardProjectionsRequested:capture.projectionRequests,capture,
  boardPreflight:boardReadiness(jobs.slice(0,2),Date.now(),capture),esportsMetadata:jobs.slice(0,2).map(j=>({platform:j.platform,rows:j.rows??[]})),nhl:jobs[2]};
 fs.writeFileSync(process.argv[2],JSON.stringify(r,null,2)+"\n",{flag:"wx",mode:0o600});
 const results=jobs.slice(0,2), clock=new Date().toISOString();
 const {quotaEvidence}=require("./independent-morning-quota-plan.cjs");
 console.log(JSON.stringify({kind:"esports_independent_zero_credit_coverage_v1",results,documentedMeteredEndpointsCalled:0,originalOffersVerified:0,rawRowsPublished:0,budgetPlan:capturePlan(results[1],clock)}));
 console.log(JSON.stringify(quotaEvidence(results,clock)));
 console.log(JSON.stringify(r));
 if(jobs.slice(0,2).some(x=>x.status==="unexpected_nonzero_charge"))process.exitCode=1;
}
if(require.main===module)main().catch(()=>{console.error("Public morning preflight failed");process.exitCode=1;});
module.exports={crosswalk,discovery,boardReadiness,boardClock,dayClock,morningCronSlot,actualMorningTrigger,externalRequested,externalMorningTrigger,externalEvidence,scheduledEvidence};
