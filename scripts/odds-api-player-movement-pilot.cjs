"use strict";
const API="https://api.the-odds-api.com/v4";
const MARKET="player_shots_on_goal", SPORT="icehockey_nhl";
const START="2026-11-28T21:00:00Z";
const REQUESTS=["2026-11-28T18:00:00Z","2026-11-28T20:59:00Z"];
const RESERVE=350, CAP=21;
const clock=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v)?Date.parse(v):NaN;
const header=(r,name)=>{const s=r.headers.get(name);return s&&/^\d{1,10}$/.test(s)?Number(s):null;};
function parse(body,event,requested){
 const t=clock(body?.timestamp), start=clock(event.commence_time), limit=clock(requested);
 const pregameCutoff=Math.min(start,clock(START));
 const d=body?.data;
 if(!(t<=limit&&limit-t<=5*60000&&t<pregameCutoff)||d?.id!==event.id||
    clock(d.commence_time)!==start||d.home_team!==event.home_team||d.away_team!==event.away_team||
    !Array.isArray(d.bookmakers))return null;
 const groups=new Map(), books=new Set(), duplicateBooks=new Set();
 for(const b of d.bookmakers){
  if(typeof b.key!=="string"||!Array.isArray(b.markets))continue;
  if(books.has(b.key))duplicateBooks.add(b.key);
  books.add(b.key);
  for(const m of b.markets){
   const updated=clock(m.last_update);
   if(m.key!==MARKET||!(updated<=t&&t-updated<=45*60000)||!Array.isArray(m.outcomes))continue;
   for(const o of m.outcomes){
    if(typeof o.description!=="string"||!o.description.trim()||
       !["Over","Under"].includes(o.name)||!Number.isFinite(o.point)||o.point<0||
       !Number.isFinite(o.price)||Math.abs(o.price)<100)continue;
    const key=JSON.stringify([b.key,o.description.trim().normalize("NFC")]);
    const pair=groups.get(key)||{book:b.key};
    if(pair[o.name])pair.ambiguous=true;
    pair[o.name]={line:o.point,price:o.price};
    groups.set(key,pair);
   }
  }
 }
 for(const [key,r] of groups)if(duplicateBooks.has(r.book)||r.ambiguous||!r.Over||!r.Under||
    r.Over.line!==r.Under.line)groups.delete(key);
 return {timestamp:body.timestamp,groups};
}
function summarize(a,b){
 if(!(clock(a.timestamp)<clock(b.timestamp)))return null;
 let matched=0,lineChanged=0,sameLinePriceChanged=0,unchanged=0;
 const books=new Set();
 for(const [k,u] of a.groups){
  const v=b.groups.get(k);
  if(!v)continue;
  matched++;books.add(u.book);
  if(u.Over.line!==v.Over.line)lineChanged++;
  else if(u.Over.price!==v.Over.price||u.Under.price!==v.Under.price)sameLinePriceChanged++;
  else unchanged++;
 }
 return {matched,books:books.size,lineChanged,sameLinePriceChanged,unchanged,
  earlierPairs:a.groups.size,nearStartPairs:b.groups.size};
}
async function run(key,{client=fetch}={}){
 const out={kind:"odds_api_player_movement_pilot_v1",sport:SPORT,market:MARKET,eventStartsAt:START,
  maxCredits:CAP,confirmedCredits:0,requests:0,stopsOnQuotaAnomaly:true,officialCloseVerified:false,
  rawRowsPublished:0,rawArchiveVerified:false,productionModelChanged:false,boardCapture:false,snapshots:[]};
 if(!key)return {...out,status:"missing_ODDS_API_KEY"};
 let balance;
 async function call(path,query,bound){
  if(bound&&(!Number.isInteger(balance)||balance<RESERVE+bound||out.confirmedCredits+bound>CAP))
   return {stop:"quota_reserve"};
  const u=new URL(API+path);
  for(const [k,v] of Object.entries({...query,apiKey:key}))u.searchParams.set(k,v);
  out.requests++;
  try{
   const r=await client(u,{redirect:"error",signal:AbortSignal.timeout(20000)});
   const cost=header(r,"x-requests-last"), remaining=header(r,"x-requests-remaining");
   if(cost!==null)out.confirmedCredits+=cost;
   if(cost===null||cost>bound||remaining===null)return {stop:"quota_unverifiable",http:r.status};
   balance=remaining;out.remainingCredits=remaining;
   if(!r.ok)return {stop:"provider_rejected",http:r.status};
   try{return {data:await r.json()};}catch{return {stop:"invalid_payload"};}
  }catch{return {stop:"provider_unreachable_charge_unknown"};}
 }
 const pre=await call("/sports",{},0);
 if(pre.stop||!Array.isArray(pre.data)||balance<RESERVE+CAP)return {...out,status:pre.stop||"quota_preflight_blocked",http:pre.http};
 const base="/historical/sports/"+SPORT+"/events";
 const lookupAt="2026-11-28T20:30:00Z";
 const list=await call(base,{date:lookupAt,
  commenceTimeFrom:"2026-11-28T20:45:00Z",commenceTimeTo:"2026-11-28T21:15:00Z"},1);
 if(list.stop)return {...out,status:list.stop,http:list.http};
 const t=clock(list.data?.timestamp), requested=clock(lookupAt);
 const events=Array.isArray(list.data?.data)?list.data.data:[];
 const named=events.filter(e=>e?.home_team==="Vegas Golden Knights"&&e.away_team==="Montreal Canadiens");
 const current=t<=requested&&requested-t<=5*60000;
 out.discovery={snapshotAt:current?list.data.timestamp:null,eventRows:events.length,
  exactTeamRows:named.length};
 const matches=current?named.filter(e=>Math.abs(clock(e.commence_time)-clock(START))<=15*60000&&
   typeof e.id==="string"&&/^[a-f0-9]{32}$/i.test(e.id)):[];
 if(matches.length!==1)return {...out,status:"event_not_uniquely_verified"};
 const event=matches[0], pairs=[];
 out.providerEventStartsAt=event.commence_time;
 const safeCutoff=Math.min(clock(START),clock(event.commence_time));
 const laterRequest=safeCutoff===clock(START)?REQUESTS[1]:new Date(safeCutoff-60000).toISOString();
 for(const date of [REQUESTS[0],laterRequest]){
  const s=await call(base+"/"+event.id+"/odds",{date,regions:"us",markets:MARKET,oddsFormat:"american"},10);
  if(s.stop)return {...out,status:s.stop,http:s.http};
  const p=parse(s.data,event,date);
  if(!p)return {...out,status:"snapshot_unverified"};
  pairs.push(p);out.snapshots.push({requestedAt:date,providerSnapshotAt:p.timestamp,pairedBookPlayerRows:p.groups.size});
 }
 const movement=summarize(...pairs);
 return {...out,status:movement?.matched?"verified_snapshot_comparison":"no_comparable_pairs",movement};
}
if(require.main===module)run(process.env.ODDS_API_KEY).then(r=>console.log(JSON.stringify(r))).catch(()=>{
 console.error("Odds API pilot failed without publishing raw diagnostics");process.exitCode=1;
});
module.exports={run,parse,summarize};
