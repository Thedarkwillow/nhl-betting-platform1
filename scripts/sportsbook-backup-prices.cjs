"use strict";
// Free backup for sportsbook prop prices (owner request: do not depend on PropLine alone). SportsGameOdds' free plan
// returns NBA, NHL and NFL player props; each game returned uses one of the plan's 2,500 monthly objects, so a run reads
// each of the next day's games once. It runs only on the free plan and stops at a reserve. Restricted storage; counts
// only in the log; read by scripts/v5-sportsbook-context.cjs next to the existing quotes, never published.
const {dayClock}=require("./public-morning-readiness.cjs"),{NHL_STAT_TO_MARKET}=require("../src/sgo-nhl-contract.cjs");
const dt=Date.parse,HOUR=3600000,BASE="morning/sportsbook-backup-v1",API="https://api.sportsgameodds.com/v2/events",KIND="restricted_sportsbook_backup_v1";
const BOOKS=["draftkings","fanduel","betmgm","caesars","espnbet","bovada","unibet","pointsbet","williamhill"];
const RUN_MAX=45,MONTH_MAX=2400,docKey=(date,i)=>BASE+"/"+date+"/"+i+".json";
const NHL={goals:"goals",points:"points",assists:"assists",shotsOnGoal:"shots_on_goal",blockedShots:"blocked_shots",saves:"total_saves"};
// Provider statistic -> the market names the existing quote reader understands. Anything else is left out.
const MARKETS={
 NBA:{points:"points",rebounds:"rebounds",assists:"assists",threePointersMade:"threes",steals:"steals",blocks:"blocks",turnovers:"turnovers","points+rebounds+assists":"points_rebounds_assists","points+rebounds":"points_rebounds","points+assists":"points_assists","rebounds+assists":"rebounds_assists","blocks+steals":"blocks_steals"},
 NHL:{...Object.fromEntries(Object.entries(NHL_STAT_TO_MARKET).filter(([,m])=>NHL[m]).map(([s,m])=>[s,NHL[m]])),hits:"hits","powerPlay_goals+assists":"power_play_points",faceOffs_won:"faceoffs_won"},
 NFL:{passing_yards:"pass_yds",passing_attempts:"pass_attempts",passing_completions:"pass_completions",passing_touchdowns:"pass_tds",passing_interceptions:"pass_interceptions",passing_longestCompletion:"pass_longest_completion",rushing_yards:"rush_yds",rushing_attempts:"rush_attempts",rushing_longestRush:"rush_longest",receiving_yards:"reception_yds",receiving_receptions:"receptions",receiving_longestReception:"reception_longest","rushing+receiving_yards":"rush_reception_yds","passing+rushing_yards":"pass_rush_yds",fieldGoals_made:"field_goals",kicking_totalPoints:"kicking_points",extraPoints_kicksMade:"pats"}};
const decimal=x=>{const s=String(x??"").trim();if(!/^[+-]?\d{3,5}$/.test(s))return null;const n=Number(s);return Math.abs(n)<100?null:n>0?1+n/100:1+100/-n;};
// Two-sided full-game player props, each side available and updated within six hours before the read.
function normalize(sport,e,observedAt){
 const at=dt(observedAt),start=dt(e?.status?.startsAt),home=e?.teams?.home?.names?.long,away=e?.teams?.away?.names?.long;
 if(e?.leagueID!==sport||!e.eventID||!home||!away||!(start>at)||e.status.started||e.status.cancelled)return null;
 const pairs=new Map(),bad=new Set();
 for(const o of Object.values(e.odds??{})){
  if(o?.periodID!=="game"||o.betTypeID!=="ou"||!["over","under"].includes(o.sideID)||o.started||o.ended||o.cancelled)continue;
  const market=MARKETS[sport][o.statID],player=e.players?.[o.playerID]?.name;if(!market||!player)continue;
  for(const book of BOOKS){const q=o.byBookmaker?.[book];if(q?.available!==true)continue;
   const updated=dt(q.lastUpdatedAt),line=q.overUnder===""||q.overUnder==null?NaN:Number(q.overUnder),price=decimal(q.odds);
   if(!(updated<=at&&at-updated<=6*HOUR)||!(line>=0)||!price)continue;
   const k=JSON.stringify([o.playerID,market,line,book]),p=pairs.get(k)??{book,market:"player_"+market,player,line,sourceUpdatedAt:q.lastUpdatedAt},side=o.sideID==="over"?"overPrice":"underPrice";
   if(p[side]!==undefined&&p[side]!==price)bad.add(k);p[side]=price;pairs.set(k,p);}
 }
 const rows=[...pairs].filter(([k,p])=>!bad.has(k)&&p.overPrice&&p.underPrice).map(([,p])=>p);
 return {sport,observedAt,source:"SportsGameOdds",event:{id:e.eventID,home_team:home,away_team:away,commence_time:new Date(start).toISOString()},rows};
}
async function run(a,{env=process.env,fetcher=fetch,now=Date.now,protectedWindow=require("./challenger-pregame-snapshot.cjs").protectedWindow,usage=require("./check-provider-api-quotas.cjs").querySportsGameOdds,
 withinMinutes=22*60,runMax=RUN_MAX,paced=false}={}){
 const t=now(),{date}=dayClock(t),out={kind:"sportsbook_backup_status_v1",date,requests:0,events:0,rows:0,bySport:{},status:null};
 if(protectedWindow(t))return {...out,status:"protected_window"};
 const key=env.SPORTSGAMEODDS_API_KEY;if(!key)return {...out,status:"missing_key"};
 out.requests++;const u=await usage(key,(x,o)=>fetcher(x,{...o,redirect:"error"})),month=u.limits?.["per-month"];
 if(u.status!=="ok"||!u.isActive||u.tier!=="amateur"||!Number.isFinite(month?.currentObjects))return {...out,status:"free_plan_not_verified"};
 out.objectsUsedBefore=month.currentObjects;
 // Extra reads close to a start (a closing price) stay inside the month's even pace, so the morning reads never run out.
 const at=new Date(t),share=paced?at.getUTCDate()/new Date(Date.UTC(at.getUTCFullYear(),at.getUTCMonth()+1,0)).getUTCDate():1;
 let left=Math.floor(Math.min(runMax,MONTH_MAX*share-month.currentObjects));
 if(left<=0)return {...out,status:month.currentObjects>=MONTH_MAX?"monthly_reserve_reached":"ahead_of_monthly_pace"};
 const docs=[];
 for(const sport of ["NBA","NHL","NFL"]){
  if(left<=0||protectedWindow(now()))break;
  const url=new URL(API);for(const [k,v] of Object.entries({leagueID:sport,oddsAvailable:"true",started:"false",startsAfter:new Date(now()+15*60000).toISOString(),startsBefore:new Date(now()+withinMinutes*60000).toISOString(),limit:String(Math.min(16,left)),bookmakerID:BOOKS.join(",")}))url.searchParams.set(k,v);
  try{out.requests++;const r=await fetcher(url,{headers:{"x-api-key":key,accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error("http_"+r.status);
   const j=await r.json(),observedAt=new Date(now()).toISOString();if(j?.success!==true||!Array.isArray(j.data))throw Error("provider_contract");
   left-=j.data.length;const got=j.data.map(e=>normalize(sport,e,observedAt)).filter(d=>d?.rows.length),rows=got.reduce((s,d)=>s+d.rows.length,0);
   docs.push(...got);out.bySport[sport]={games:j.data.length,priced:got.length,rows};out.events+=got.length;out.rows+=rows;
  }catch(e){const k=/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unavailable";out.bySport[sport]={status:k};if(/^http_(401|403|429)$/.test(k))break;}
 }
 if(!docs.length)return {...out,status:"no_priced_props"};
 if(protectedWindow(now()))return {...out,status:"protected_window"};
 const b=Buffer.from(JSON.stringify({kind:KIND,date,observedAt:new Date(now()).toISOString(),docs})+"\n");
 for(let i=0;i<50;i++)if(await a.putIfAbsent(docKey(date,i),b)){const got=await a.read(docKey(date,i));if(!got||!b.equals(got))throw Error("readback_mismatch");return {...out,status:"captured"};}
 throw Error("backup_slots");
}
async function readDate(a,date){
 const docs=[];for(let i=0;i<50;i++){const b=await a.read(docKey(date,i),{missingOk:true});if(!b)break;const d=JSON.parse(b);if(d.kind===KIND&&Array.isArray(d.docs))docs.push(...d.docs);}
 return docs;
}
module.exports={normalize,run,readDate,decimal,MARKETS};
if(require.main===module)run(require("./morning-board-identity-join.cjs").archiveFrom(process.env)).then(o=>console.log(JSON.stringify(o))).catch(e=>{console.error("Sportsbook backup stopped safely:",/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified");process.exitCode=1;});
