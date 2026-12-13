"use strict";
// Classify every pending (unresolved) graded forecast. Counts only; never resolves or edits anything.
//  future_event        - game has not started, or started less than 6 hours ago (not yet expected final)
//  missing_final       - game should be final but no official final for the event is archived
//  identity_failure    - event final exists but the player ID is never seen in official finals, or the event ID is
//                        outside the official finals namespace
//  unresolved_settlement - event final exists and the player is known, but this market has no value
//                        (participation / void / zero-stat question) or the start clock disagrees. When the exact
//                        sport/market/event/player final does exist, the detail is player_in_game_final_available
//                        (a settlement gap, not a data gap). settlementMarkets and settlementStartDates break the
//                        unresolved rows down by market and by start date (aggregates only, no identities).
const dt=Date.parse;
const NS={NFL:/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/,NHL:/^\d{4}02\d{4}$/,NBA:{test:x=>/^\d{1,10}$/.test(x)&&x.padStart(10,"0").startsWith("002")}};
function classify(pending,finals,now){
 const t=dt(now),byKey=new Set(),events=new Map(),seen=new Set(),inEvent=new Set();
 for(const v of finals){if(v.officialFinal!==true||!(dt(v.availableAt)<=t))continue;
  byKey.add(JSON.stringify([v.sport,v.market,v.eventId,v.playerId]));events.set(v.sport+"|"+v.eventId,v.startAt);
  seen.add(v.sport+"|"+v.playerId);inEvent.add(v.sport+"|"+v.eventId+"|"+v.playerId);}
 const out={total:0,byReason:{},bySport:{},byPlatformTier:{},missingFinalEvents:{},settlementDetail:{},settlementMarkets:{},settlementStartDates:{}};
 const add=(r,reason,detail)=>{out.total++;out.byReason[reason]=(out.byReason[reason]??0)+1;
  const s=out.bySport[r.sport]??={};s[reason]=(s[reason]??0)+1;
  const pt=out.byPlatformTier[r.platform+"|"+(r.tier??"standard")]??={};pt[reason]=(pt[reason]??0)+1;
  if(detail){const d=out.settlementDetail[r.sport]??={};d[detail]=(d[detail]??0)+1;}
  if(reason==="unresolved_settlement"){const m=out.settlementMarkets[r.sport]??={},k=String(r.market)+"|"+detail;m[k]=(m[k]??0)+1;
   const sd=out.settlementStartDates[r.sport]??={},day=String(r.startAt).slice(0,10);sd[day]=(sd[day]??0)+1;}};
 for(const r of pending){
  if(!(dt(r.startAt)<t-6*3600000)){add(r,"future_event");continue;}
  const ns=NS[r.sport];
  if(ns&&!ns.test(String(r.eventId))){add(r,"identity_failure","event_id_outside_official_namespace");continue;}
  if(!events.has(r.sport+"|"+r.eventId)){add(r,"missing_final");const k=r.sport+"|"+String(r.startAt).slice(0,10);out.missingFinalEvents[k]=(out.missingFinalEvents[k]??0)+1;continue;}
  if(!seen.has(r.sport+"|"+r.playerId)){add(r,"identity_failure","player_never_seen_in_finals");continue;}
  if(dt(events.get(r.sport+"|"+r.eventId))!==dt(r.startAt)){add(r,"unresolved_settlement","start_clock_mismatch");continue;}
  add(r,"unresolved_settlement",!inEvent.has(r.sport+"|"+r.eventId+"|"+r.playerId)?"player_absent_from_game_final":
   byKey.has(JSON.stringify([r.sport,r.market,r.eventId,r.playerId]))?"player_in_game_final_available":"player_in_game_market_missing");
 }
 return out;
}
module.exports={classify};
