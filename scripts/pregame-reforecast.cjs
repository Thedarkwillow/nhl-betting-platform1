"use strict";
// Pregame re-forecast (research only; the original 6/9 AM forecasts are never modified or replaced).
// For open frozen Standard forecasts starting in the next 3 hours, read the current Underdog board (one free request)
// and freeze a new pregame probability before the game:
//   - Underdog variant at the exact frozen line with two payout multipliers -> market-implied P(Higher)
//     (the market absorbs late news: injuries, lineups, goalie changes). This beat the frozen model on graded rows.
//   - otherwise the frozen model probability is carried, with a line-move signal when Underdog's balanced line for
//     the same player and market has moved since the freeze (direction only; no invented probability).
//   - availability: latest decision's injury status; Out/Doubtful -> abstain.
const {createHash}=require("node:crypto");
const {archiveFrom,immutable,rosterJoin}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {frozenRows,latestSnapshots,statusFor,protectedWindow,windowException,freshness,goalieCheck}=require("./context-holds.cjs");
const PREFIX="morning/pregame-reforecast-v1",dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const pH=p=>p&&(p.higher+p.lower)>0?p.higher/(p.higher+p.lower):null;
function implied(sides){
 const h=sides.find(x=>x.side==="higher"),l=sides.find(x=>x.side==="lower");
 if(!(h?.payoutMultiplier>0&&l?.payoutMultiplier>0)||h.payoutMultiplier===l.payoutMultiplier)return null;
 return (1/h.payoutMultiplier)/((1/h.payoutMultiplier)+(1/l.payoutMultiplier));
}
// offers: identity-resolved current Underdog entries [{sport,eventId,playerId,market,line,lineType,sides}]
// Market-implied and model probabilities are kept in separate fields; the pregame probability names its source.
function reforecast(row,offers,injury){
 const same=offers.filter(o=>o.sport===row.sport&&String(o.eventId)===String(row.eventId)&&String(o.playerId)===String(row.playerId)&&o.market===row.market);
 const modelProbability=pH(row.probability);
 const exact=same.filter(o=>o.line===row.line).map(o=>implied(o.sides)).filter(x=>x!=null);
 const marketImpliedProbability=exact.length?exact.reduce((s,x)=>s+x,0)/exact.length:null;
 const bal=same.filter(o=>o.lineType==="balanced").map(o=>o.line),balancedLine=bal.length===1?bal[0]:null;
 const base={modelProbability,marketImpliedProbability,marketOffers:exact.length,balancedLine,
  lineMove:balancedLine==null?null:balancedLine-row.line,lineMoveSignal:balancedLine!=null&&balancedLine!==row.line?(balancedLine>row.line?"higher":"lower"):null};
 if(injury&&/out|doubtful|suspend|inactive|injured reserve/i.test(injury))return {...base,action:"abstain",reason:"availability_out_or_doubtful",pregameProbability:null,pregameProbabilitySource:null,independentModel:null};
 if(marketImpliedProbability!=null)return {...base,action:"reforecast",pregameProbability:marketImpliedProbability,pregameProbabilitySource:"underdog_multiplier_implied",independentModel:false};
 return {...base,action:"carry",pregameProbability:modelProbability,pregameProbabilitySource:"frozen_independent_model",independentModel:true};
}
// Re-forecast only when context meaningfully changed since this offer's last pregame record.
function changed(prev,cur){
 if(!prev)return "first_pregame_record";
 if(prev.availabilityStatus!==cur.availabilityStatus)return "availability_changed";
 if(prev.goalieStatus!==cur.goalieStatus)return "goalie_changed";
 if((prev.newsSinceFreeze??null)!==(cur.newsSinceFreeze??null))return "news_changed";
 if(prev.action!==cur.action)return "action_changed";
 if(prev.balancedLine!==cur.balancedLine)return "line_moved";
 if((prev.marketImpliedProbability==null)!==(cur.marketImpliedProbability==null)||Math.abs((prev.marketImpliedProbability??0)-(cur.marketImpliedProbability??0))>=0.02)return "market_price_changed";
 if(prev.contextStatus!==cur.contextStatus)return "freshness_changed";
 return null;
}
async function run(a,{now=()=>Date.now(),identities,readSource=require("./underdog-native-morning.cjs").readSource}={}){
 const startedAt=now(),{date,hour}=dayClock(startedAt);
 if(protectedWindow(startedAt)&&!windowException(startedAt,process.env.CONTEXT_WINDOW_EXCEPTION,"followup"))return {status:"protected_window_skip"};
 // Optional hard stop (Sunday isolated refresh): never start network reads after this Pacific minute.
 const stop=Number(process.env.REFORECAST_STOP_MINUTE_PT);
 const minute=t=>Number(dayClock(t).hour)*60+Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",minute:"2-digit"}).format(new Date(t)));
 if(Number.isFinite(stop)&&minute(startedAt)>=stop)return {status:"past_stop_minute"};
 const open=(await frozenRows(a,date)).filter(r=>dt(r.startAt)>startedAt+30*60000&&dt(r.startAt)<=startedAt+3*3600000);
 if(!open.length)return {status:"no_rows_starting_within_3h",date};
 if(Number.isFinite(stop)&&minute(now())>=stop)return {status:"past_stop_minute"};
 const src=await readSource(),offers=[];
 for(const sport of ["NBA","NHL","NFL"]){
  const entries=(src.decoded.groups[sport]??[]).filter(e=>e.identity&&e.scope?.period==="full_game");
  if(!entries.length)continue;
  const events=await identities(src.at,sport).catch(()=>[]);
  const {resolved}=rosterJoin(sport,entries,events,src.at),byOffer=new Map(entries.map(e=>[e.offerId,e]));
  for(const m of resolved){const e=byOffer.get(m.offerId);offers.push({sport,eventId:m.eventId,playerId:m.playerId,market:e.scope.market,line:e.native.threshold,lineType:e.native.lineType,sides:e.native.sides});}
 }
 const prior=new Map();for(const d of await readReforecasts(a,date))for(const x of d.rows)prior.set(JSON.stringify([x.platform,x.offerId,x.asOf]),x);
 const snaps=await latestSnapshots(a,date,startedAt),cache=new Map(),rows=[];
 const counts={open:open.length,underdogOffersResolved:offers.length,unchanged:0,reforecast:0,abstain:0,carry:0,lineMoved:0,degraded:0,droppedStartedOrImminent:0};
 for(const r of open){
  const ck=r.sport+"|"+r.asOf;if(!cache.has(ck))cache.set(ck,await identities(r.asOf,r.sport).catch(()=>[]));
  const ev=cache.get(ck).find(e=>String(e.eventId)===String(r.eventId)),p=ev?.roster?.find(x=>String(x.playerId)===String(r.playerId));
  const al=c=>{const t=ev?.teams?.find(x=>x.code===c);return t?[t.code,...(t.aliases??[])].map(norm):[];};
  const inj=p?statusFor(snaps,r.sport,p.name,r.team,al(r.team),{since:r.asOf,opponent:r.opponent,startAt:r.startAt}):null;
  const goalie=p&&r.sport==="NHL"?goalieCheck(r,p.name,snaps.NHLGoalies??null,al(r.team),al(r.opponent),{starts:snaps.NHLGoalieStarts?.starts??null,playerId:r.playerId,variant:snaps.NHLGoalieStarts?.variant}).status:null;
  const f={...reforecast(r,offers,inj?.known?inj.status:null),availabilityStatus:inj?.status??"identity_name_unavailable",newsSinceFreeze:inj?.news?.status??null,goalieStatus:goalie,...freshness(snaps,r.sport,startedAt)};
  const why=changed(prior.get(JSON.stringify([r.platform,r.offerId,r.asOf])),f);
  if(!why){counts.unchanged++;continue;}
  counts[f.action]++;if(f.lineMoveSignal)counts.lineMoved++;if(f.contextStatus==="degraded")counts.degraded++;
  rows.push({platform:r.platform,sport:r.sport,slot:r.slot,offerId:r.offerId,asOf:r.asOf,startAt:r.startAt,market:r.market,line:r.line,changeReason:why,...f});
 }
 const completedAt=now(),final=rows.filter(x=>dt(x.startAt)>completedAt+15*60000);counts.droppedStartedOrImminent=rows.length-final.length;
 if(!final.length)return {status:"no_changed_context",date,...counts};
 const doc=Buffer.from(JSON.stringify({kind:"restricted_pregame_reforecast_v2",date,startedAt:new Date(startedAt).toISOString(),completedAt:new Date(completedAt).toISOString(),
  decidedAt:new Date(completedAt).toISOString(),underdogObservedAt:src.at,underdogDigest:src.sourceDigest,
  contextObservedAt:Object.fromEntries(Object.entries(snaps).map(([k,d])=>[k,d.observedAt])),rows:final})+"\n");
 const key=PREFIX+"/"+date+"/pregame-"+hour+"-"+sha(doc).slice(0,16)+".json";await immutable(a,key,doc);
 const readbackAt=new Date(now()).toISOString();
 for(let i=0;i<500;i++)if(await a.putIfAbsent(PREFIX+"/"+date+"/index/"+i+".json",Buffer.from(JSON.stringify({key,digest:sha(doc),decidedAt:new Date(completedAt).toISOString(),readbackAt})+"\n")))break;
 return {status:"pregame_reforecast_frozen",date,...counts,frozenRows:final.length,readbackAt};
}
async function readReforecasts(a,date){
 const out=[];for(let i=0;i<500;i++){const b=await a.read(PREFIX+"/"+date+"/index/"+i+".json",{missingOk:true});if(!b)break;const x=JSON.parse(b),d=await a.read(x.key,{missingOk:true});if(d&&sha(d)===x.digest)out.push({...JSON.parse(d),readbackAt:x.readbackAt??x.decidedAt});}
 return out;
}
module.exports={reforecast,changed,implied,run,readReforecasts};
if(require.main===module)(async()=>{
 const a=archiveFrom(process.env),{build}=require("./build-current-prop-identity-context.cjs"),{ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
 const identities=async(at,sport)=>(await require("./current-independent-identity.cjs").asOfIdentity(a,at,{local:()=>build(ROOT,at,{sport}).events})).events;
 console.log(JSON.stringify(await run(a,{identities})));
})().catch(e=>{console.error(JSON.stringify({status:"pregame_reforecast_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
