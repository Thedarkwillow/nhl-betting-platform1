"use strict";
// Read-only field census of the free PrizePicks partner board (NHL league 8, NFL league 9; NBA excluded per
// AGENTS.md). One request per league, no retries, no auth, no paid use. Logs only attribute KEY NAMES, value
// types, presence counts and, for low-cardinality non-identifying fields, distinct values. Never logs names,
// IDs, lines or raw records. Purpose: check whether the feed carries any payout / multiplier / odds signal.
const LEAGUES=[["NHL",8],["NFL",9]];
const SIGNAL=/odd|pay|mult|price|boost|discount|promo|flash|refund|wager|reward|bonus|tier|adjust|rate|value/i;
const SAFE_VALUES=new Set(["odds_type","adjusted_odds","is_promo","refundable","projection_type","status","allowed_wager_types","is_live","in_game","today","flash_sale_line_score_present","event_type","hr_20","rank_present","stat_type","group_key_present","discount_name","discount_percentage","odds_type_display"]);
function blocked(){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 const m=Number(p.hour)*60+Number(p.minute);
 return (m>=350&&m<460)||(m>=530&&m<640);
}
const type=v=>v===null?"null":Array.isArray(v)?"array":typeof v;
function census(records){
 const keys={};
 for(const r of records){
  for(const [k,v] of Object.entries(r?.attributes??{})){
   const e=keys[k]??={present:0,types:{},values:{}};
   e.present++;e.types[type(v)]=(e.types[type(v)]??0)+1;
   if((SAFE_VALUES.has(k)||(SIGNAL.test(k)&&typeof v!=="string"))&&(v===null||typeof v!=="object")){
    const s=String(v).slice(0,40);if(Object.keys(e.values).length<25||s in e.values)e.values[s]=(e.values[s]??0)+1;
   }
  }
 }
 for(const [k,e] of Object.entries(keys)){e.signalName=SIGNAL.test(k);if(!Object.keys(e.values).length)delete e.values;}
 return keys;
}
(async()=>{
 if(blocked()){console.log(JSON.stringify({status:"skipped_protected_window"}));return;}
 for(const [sport,id] of LEAGUES){
  let doc;
  try{
   const r=await fetch("https://partner-api.prizepicks.com/projections?league_id="+id+"&per_page=250&single_stat=true",{headers:{Accept:"application/json","User-Agent":"research-field-census/1.0"},redirect:"error",signal:AbortSignal.timeout(20000)});
   if(!r.ok){console.log(JSON.stringify({sport,status:"http_"+r.status}));continue;}
   doc=await r.json();
  }catch(e){console.log(JSON.stringify({sport,status:"fetch_failed",error:String(e?.name)}));continue;}
  const data=Array.isArray(doc?.data)?doc.data:[],inc=Array.isArray(doc?.included)?doc.included:[];
  const byType={};for(const x of inc)(byType[x?.type]??=[]).push(x);
  const relKeys={};for(const r of data)for(const k of Object.keys(r?.relationships??{}))relKeys[k]=(relKeys[k]??0)+1;
  const pm={};
  for(const r of data){const a=r?.attributes??{};if(typeof a.probability_of_more!=="number")continue;
   const k=String(a.odds_type)+"|"+String(a.allowed_wager_types??"missing");(pm[k]??=[]).push(a.probability_of_more);}
  const q=(xs,f)=>xs[Math.min(xs.length-1,Math.floor(f*(xs.length-1)))];
  const probabilityOfMore=Object.fromEntries(Object.entries(pm).map(([k,xs])=>{xs.sort((a,b)=>a-b);
   const hist={};for(const x of xs){const b=(Math.floor(x*20)/20).toFixed(2);hist[b]=(hist[b]??0)+1;}
   return [k,{n:xs.length,distinct:new Set(xs).size,min:xs[0],p10:q(xs,.1),p25:q(xs,.25),median:q(xs,.5),p75:q(xs,.75),p90:q(xs,.9),max:xs[xs.length-1],
    decimals:Math.max(...xs.map(x=>(String(x).split(".")[1]??"").length)),hist}];}));
  console.log(JSON.stringify({sport,probabilityOfMore}));
  console.log(JSON.stringify({sport,status:"ok",topLevelKeys:Object.keys(doc??{}),metaKeys:Object.keys(doc?.meta??{}),projections:data.length,relationshipKeys:relKeys,
   projectionAttributes:census(data),
   included:Object.fromEntries(Object.entries(byType).map(([t,xs])=>[t,{count:xs.length,attributeKeys:Object.fromEntries(Object.entries(census(xs)).map(([k,e])=>[k,{present:e.present,types:e.types,signalName:e.signalName,...(e.signalName&&e.values?{values:e.values}:{})}]))}]))},null,1));
 }
})();
