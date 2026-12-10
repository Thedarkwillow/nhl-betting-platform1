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
const {frozenRows,latestSnapshots,statusFor,protectedWindow}=require("./context-holds.cjs");
const PREFIX="morning/pregame-reforecast-v1",dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const pH=p=>p&&(p.higher+p.lower)>0?p.higher/(p.higher+p.lower):null;
function implied(sides){
 const h=sides.find(x=>x.side==="higher"),l=sides.find(x=>x.side==="lower");
 if(!(h?.payoutMultiplier>0&&l?.payoutMultiplier>0)||h.payoutMultiplier===l.payoutMultiplier)return null;
 return (1/h.payoutMultiplier)/((1/h.payoutMultiplier)+(1/l.payoutMultiplier));
}
// offers: identity-resolved current Underdog entries [{sport,eventId,playerId,market,line,lineType,sides}]
function reforecast(row,offers,injury){
 const same=offers.filter(o=>o.sport===row.sport&&String(o.eventId)===String(row.eventId)&&String(o.playerId)===String(row.playerId)&&o.market===row.market);
 const model=pH(row.probability);
 if(injury&&/out|doubtful|suspend|inactive|injured reserve/i.test(injury))return {action:"abstain",reason:"availability_out_or_doubtful",model,pregame:null};
 const exact=same.filter(o=>o.line===row.line).map(o=>implied(o.sides)).filter(x=>x!=null);
 if(exact.length)return {action:"reforecast",source:"underdog_variant_implied",model,pregame:exact.reduce((s,x)=>s+x,0)/exact.length,offers:exact.length};
 const bal=same.filter(o=>o.lineType==="balanced").map(o=>o.line);
 if(bal.length===1&&bal[0]!==row.line)return {action:"carry",source:"frozen_model",model,pregame:model,lineMove:bal[0]-row.line,lineMoveSignal:bal[0]>row.line?"higher":"lower"};
 return {action:"carry",source:"frozen_model",model,pregame:model,lineMove:bal.length===1?0:null};
}
async function run(a,{now=()=>Date.now(),identities,readSource=require("./underdog-native-morning.cjs").readSource}={}){
 const t=now(),{date,hour}=dayClock(t);
 if(protectedWindow(t))return {status:"protected_window_skip"};
 const open=(await frozenRows(a,date)).filter(r=>dt(r.startAt)>t+30*60000&&dt(r.startAt)<=t+3*3600000);
 if(!open.length)return {status:"no_rows_starting_within_3h",date};
 const src=await readSource(),offers=[];
 for(const sport of ["NBA","NHL","NFL"]){
  const entries=(src.decoded.groups[sport]??[]).filter(e=>e.identity&&e.scope?.period==="full_game");
  if(!entries.length)continue;
  const events=await identities(src.at,sport).catch(()=>[]);
  const {resolved}=rosterJoin(sport,entries,events,src.at),byOffer=new Map(entries.map(e=>[e.offerId,e]));
  for(const m of resolved){const e=byOffer.get(m.offerId);offers.push({sport,eventId:m.eventId,playerId:m.playerId,market:e.scope.market,line:e.native.threshold,lineType:e.native.lineType,sides:e.native.sides});}
 }
 const snaps=await latestSnapshots(a,date,t),cache=new Map(),rows=[],counts={open:open.length,underdogOffersResolved:offers.length,reforecast:0,abstain:0,carry:0,lineMoved:0};
 for(const r of open){
  const ck=r.sport+"|"+r.asOf;if(!cache.has(ck))cache.set(ck,await identities(r.asOf,r.sport).catch(()=>[]));
  const ev=cache.get(ck).find(e=>String(e.eventId)===String(r.eventId)),p=ev?.roster?.find(x=>String(x.playerId)===String(r.playerId));
  const team=ev?.teams?.find(x=>x.code===r.team),aliases=team?[team.code,...(team.aliases??[])].map(norm):[];
  const inj=p?statusFor(snaps,r.sport,p.name,r.team,aliases):null;
  const f=reforecast(r,offers,inj?.known?inj.status:null);counts[f.action]++;if(f.lineMove)counts.lineMoved++;
  rows.push({platform:r.platform,sport:r.sport,slot:r.slot,offerId:r.offerId,asOf:r.asOf,startAt:r.startAt,market:r.market,line:r.line,...f});
 }
 const decidedAt=new Date(t).toISOString(),doc=Buffer.from(JSON.stringify({kind:"restricted_pregame_reforecast_v1",date,decidedAt,underdogObservedAt:src.at,underdogDigest:src.sourceDigest,rows})+"\n");
 const key=PREFIX+"/"+date+"/pregame-"+hour+"-"+sha(doc).slice(0,16)+".json";await immutable(a,key,doc);
 for(let i=0;i<200;i++)if(await a.putIfAbsent(PREFIX+"/"+date+"/index/"+i+".json",Buffer.from(JSON.stringify({key,digest:sha(doc),decidedAt})+"\n")))break;
 return {status:"pregame_reforecast_frozen",date,...counts};
}
async function readReforecasts(a,date){
 const out=[];for(let i=0;i<200;i++){const b=await a.read(PREFIX+"/"+date+"/index/"+i+".json",{missingOk:true});if(!b)break;const x=JSON.parse(b),d=await a.read(x.key,{missingOk:true});if(d&&sha(d)===x.digest)out.push(JSON.parse(d));}
 return out;
}
module.exports={reforecast,implied,run,readReforecasts};
if(require.main===module)(async()=>{
 const a=archiveFrom(process.env),{build}=require("./build-current-prop-identity-context.cjs"),{ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
 const identities=async(at,sport)=>(await require("./current-independent-identity.cjs").asOfIdentity(a,at,{local:()=>build(ROOT,at,{sport}).events})).events;
 console.log(JSON.stringify(await run(a,{identities})));
})().catch(e=>{console.error(JSON.stringify({status:"pregame_reforecast_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
