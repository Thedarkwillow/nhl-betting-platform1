'use strict';
const API='https://api.the-odds-api.com/v4', BOOKS=['prizepicks','underdog'], RESERVE=350, MAX=6;
const sports={NBA:['basketball_nba','player_points'],NHL:['icehockey_nhl','player_shots_on_goal'],NFL:['americanfootball_nfl','player_reception_yds']};
const h=(headers,key)=>{const s=headers.get(key);return typeof s==='string'&&/^\d{1,10}$/.test(s)?Number(s):null;};
const clock=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\dT.*Z$/.test(s)?Date.parse(s):NaN;
const countable=n=>typeof n==='number'&&Number.isFinite(n);
const names=new Set(['over','under','higher','lower']);
function inspect(data,event,markets,now){
 if(!data||data.id!==event.id||clock(data.commence_time)!==clock(event.commence_time)||!Array.isArray(data.bookmakers))
  return {status:'event_or_shape_mismatch',books:[]};
 const result=[];
 for(const book of BOOKS){
  const matches=data.bookmakers.filter(b=>b.key===book);
  const out={book,status:matches.length===1?'sampled':matches.length?'ambiguous_book':'not_returned',rows:0,exactLineRows:0,
   validTimestampRows:0,freshTimestampRows:0,payoutMultiplierFieldRows:0,encodedMultiplierLabelRows:0,normalizedPriceRows:0,
   providerSelectionIdRows:0,alternateRows:0,marketTimestamps:[]};
  if(matches.length===1)for(const m of matches[0].markets??[]){
   if(!markets.includes(m.key)||!Array.isArray(m.outcomes))continue;
   const observed=clock(m.last_update),valid=Number.isFinite(observed)&&observed<=now, fresh=valid&&now-observed<=15*60000;
   if(valid)out.marketTimestamps.push({market:m.key,sourceObservedAt:m.last_update,fresh});
   for(const o of m.outcomes){
    if(!o||typeof o.name!=='string')continue;
    out.rows++;
    const label=o.name.trim(),side=label.toLowerCase().split(/\s+|\(/)[0];
    const encoded=/^(?:over|under|higher|lower)\s*(?:\(\s*)?(?:x\s*[0-9]+(?:\.[0-9]+)?|[0-9]+(?:\.[0-9]+)?\s*x)\s*\)?$/i.test(label);
    if(names.has(side)&&typeof o.description==='string'&&o.description.trim()&&countable(o.point)&&o.point>=0)out.exactLineRows++;
    if(valid)out.validTimestampRows++;
    if(fresh)out.freshTimestampRows++;
    if([o.multiplier,o.payout_multiplier,o.payoutMultiplier].some(v=>countable(v)&&v>0))out.payoutMultiplierFieldRows++;
    if(encoded)out.encodedMultiplierLabelRows++;
    if(countable(o.price))out.normalizedPriceRows++;
    if(typeof o.sid==='string'&&o.sid.trim())out.providerSelectionIdRows++;
    if(m.key.endsWith('_alternate'))out.alternateRows++;
   }
  }
  result.push(out);
 }
 return {status:'sampled_provider_event',books:result};
}
async function run(key,{client=fetch,now=()=>Date.now(),canRequest=()=>true,archiveSample=null}={}){
 const out={kind:'dfs_backup_field_probe_v1',creditsCharged:0,oddsCalls:0,maxCredits:MAX,scopes:[],
  rawOffersPublished:0,originalPlatformVerification:false,failoverEnabled:false};
 if(!key)return {...out,status:'missing_ODDS_API_KEY'};
 async function get(path,query={}){
  const url=new URL(API+path);for(const [k,v] of Object.entries(query))url.searchParams.set(k,v);url.searchParams.set('apiKey',key);
  try{
   const r=await client(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
   const info={ok:r.ok,http:r.status,remaining:h(r.headers,'x-requests-remaining'),cost:h(r.headers,'x-requests-last')};
   if(!r.ok)return info;
   try{return {...info,data:await r.json()};}catch{return info;}
  }catch{return {ok:false,http:null,remaining:null,cost:null};}
 }
 const pre=await get('/sports');
 if(!pre.ok||!Array.isArray(pre.data)||pre.remaining===null||pre.remaining<RESERVE+MAX||pre.cost!==0)
  return {...out,status:'quota_preflight_blocked'};
 let remaining=pre.remaining;out.remainingBefore=remaining;
 for(const [sport,[sportKey,market]] of Object.entries(sports)){
  const list=await get('/sports/'+sportKey+'/events');
  if(!list.ok||!Array.isArray(list.data)||list.cost!==0){out.scopes.push({sport,status:'event_discovery_unavailable'});continue;}
  const time=now(),event=list.data.filter(e=>e&&/^[a-z0-9]{12,64}$/i.test(e.id)&&clock(e.commence_time)>time&&clock(e.commence_time)-time<=72*3600000)
    .sort((a,b)=>clock(a.commence_time)-clock(b.commence_time))[0];
  if(!event){out.scopes.push({sport,status:'no_upcoming_event_within_72h'});continue;}
  remaining=list.remaining;
  if(remaining===null||remaining<RESERVE+2||out.creditsCharged+2>MAX)return {...out,status:'quota_guard_blocked'};
  if(!canRequest())return {...out,status:"outside_authorized_slot"};
  const markets=[market,market+'_alternate'];
  out.oddsCalls++;
  const r=await get('/sports/'+sportKey+'/events/'+event.id+'/odds',{bookmakers:BOOKS.join(','),markets:markets.join(','),oddsFormat:'american',includeSids:'true'});
  if(Number.isSafeInteger(r.cost))out.creditsCharged+=r.cost;
  if(r.cost===null||r.cost>2||r.remaining===null||r.remaining<RESERVE){
   out.scopes.push({sport,status:'unknown_or_unexpected_charge',http:r.http});return {...out,status:'stopped_on_quota_anomaly'};
  }
  remaining=r.remaining;
  const evidence=r.ok?inspect(r.data,event,markets,now()):{status:'odds_unavailable',http:r.http};
  const scope={sport,eventStartAt:event.commence_time,checkedAt:new Date(now()).toISOString(),...evidence};
  if(archiveSample&&evidence.status==='sampled_provider_event'){
   try{scope.researchArchive=await archiveSample({sport,scope,response:r.data});}
   catch{scope.researchArchive={status:'archive_unverified'};}
  }
  out.scopes.push(scope);
 }
 return {...out,status:out.oddsCalls?'bounded_probe_completed':'no_sampled_events',remainingAfter:remaining};
}
if(require.main===module)run(process.env.ODDS_API_KEY).then(doc=>console.log(JSON.stringify(doc))).catch(()=>{console.error('DFS backup probe failed closed');process.exitCode=1;});
module.exports={run,inspect};
