(function(root){
"use strict";
const fields={
 NBA:{points:"points",rebounds:"rebounds",assists:"assists",steals:"steals",blocks:"blocks",turnovers:"turnovers",
  threePointersMade:"threePointersMade",pra:"pointsReboundsAssists",pr:"pointsRebounds",pa:"pointsAssists",ra:"reboundsAssists"},
 NHL:{shotsOnGoal:"sog",points:"points",goals:"goals",assists:"assists",hits:"hits",blockedShots:"blockedShots",
  saves:"saves",goalsAgainst:"goalsAgainst"}
};
const esports=new Set(["CS2","VALORANT","DOTA2","LOL","COD"]);
const sources={NBA:"NBA official final box scores",NHL:"NHL official final box scores"};
const valid=x=>typeof x==="string"&&x.length>0&&x.length<=160&&x.trim()===x;
const key=(...x)=>JSON.stringify(x);
const rules=(sport,market)=>sport.toLowerCase()+"_full_stat_"+market+"_v1";
const ts=Date.parse;
function terms(doc,sport,offers){
 if(doc?.kind!=="current_prop_native_history_v1"||doc.sport!==sport||!Array.isArray(doc.rows)||doc.rows.length>60000)
  throw Error("Invalid native history packet.");
 const ice=sport==="NHL", court=sport==="NBA";
 const req=new Map();
 for(const o of offers){
  if(o?.sport!==sport||!valid(o.playerId))continue;
  const k=key(o.playerId,o.market,o.period,o.rulesId,o.segment?.kind??null,o.segment?.ordinalScope??null,o.segment?.map??null,o.segment?.mode??null,o.segment?.edition??null);
  const old=req.get(k);
  // A shared scope may serve several offers. Match the earliest offer clock
  // so that history never arrives from after any observation sharing it.
  if(!old||ts(o.observedAt)<ts(old.observedAt))req.set(k,o);
 }
 const out=[];
 if(ice||court){
  const order=Object.keys(fields[sport]);
  if(JSON.stringify(doc.markets)!==JSON.stringify(order))throw Error("Invalid native market order.");
  for(const r of doc.rows){
   if(!Array.isArray(r)||r.length!==9)continue;
   const [playerId,eventId,opponent,season,eventAt,availableAt,venue,minutes,values]=r;
   if(!Array.isArray(values)||values.length!==order.length)continue;
   for(const [i,market] of order.entries()){
    const rulesId=rules(sport,market),period="full_game";
    const o=req.get(key(playerId,market,period,rulesId,null,null,null,null,null)),value=values[i];
    if(!o||!Number.isInteger(value)||value<0||!Number.isFinite(minutes)||minutes<=0||!(ts(eventAt)<ts(availableAt)&&ts(availableAt)<=ts(o.observedAt)))continue;
    out.push({sport,market,rulesId,period,source:sources[sport],playerId,eventId,opponent,season,eventAt,availableAt,venue,status:"played",value,
     workload:{metric:ice?"recorded_ice_time":"recorded_minutes",unit:"minute",value:minutes}});
   }
  }
 }else if(esports.has(sport)){
  for(const r of doc.rows){
   if(r?.sport!==sport||!valid(r.source)||!/^[a-f0-9]{64}$/.test(r.evidenceSha256??"")||
    r.finalVerified!==true||!["map","map_span","mode"].includes(r.segment?.kind)||
    ![r.playerId,r.eventId,r.opponent,r.season,r.market,r.period,r.rulesId,r.segment.id,r.segment.ordinalScope].every(valid)||
    (sport==="COD"&&(!valid(r.segment.mode)||!valid(r.segment.edition)))||!Number.isSafeInteger(r.value)||r.value<0)continue;
   const o=req.get(key(r.playerId,r.market,r.period,r.rulesId,r.segment.kind,r.segment.ordinalScope,r.segment.map??null,r.segment.mode??null,r.segment.edition??null));
   if(!o||!(ts(r.eventAt)<ts(r.availableAt)&&ts(r.availableAt)<=ts(o.observedAt)))continue;
   const {workload}=r;
   const use=valid(workload?.metric)&&valid(workload?.unit)&&Number.isFinite(workload.value)&&workload.value>=0;
   out.push({sport,source:r.source,playerId:r.playerId,eventId:r.eventId,opponent:r.opponent,season:r.season,
    market:r.market,period:r.period,rulesId:r.rulesId,segment:r.segment,eventAt:r.eventAt,availableAt:r.availableAt,
    status:"played",value:r.value,...(use?{workload}: {})});
  }
 }
 return out;
}
const api={fields,rules,terms,esports};
if(typeof module==="object"&&module.exports)module.exports=api;
if(root)root.CurrentPropNativeHistory=api;
})(typeof window==="object"?window:null);
