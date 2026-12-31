"use strict";
// Classify every pending (unresolved) graded forecast. Counts only; never resolves or edits anything.
//  future_event        - game has not started, or started less than 6 hours ago (not yet expected final)
//                        notOverdueClockDetail splits these rows by their start clock alone: future_scheduled_start (start
//                        after now), recent_scheduled_start (start reached, within 6 hours; not proof of play) and
//                        unverified_start_clock (start or audit clock is not a readable time)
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
 const out={total:0,byReason:{},bySport:{},byPlatformTier:{},missingFinalEvents:{},settlementDetail:{},settlementMarkets:{},settlementStartDates:{},
  notOverdueClockDetail:{totals:{},bySport:{},byPlatformTier:{}}};
 const notOverdue=r=>{const s=typeof r.startAt==="string"?dt(r.startAt):NaN,d=out.notOverdueClockDetail;
  const k=!Number.isFinite(s)||!Number.isFinite(t)?"unverified_start_clock":s>t?"future_scheduled_start":"recent_scheduled_start";
  for(const g of [d.totals,d.bySport[r.sport]??={},d.byPlatformTier[r.platform+"|"+(r.tier??"standard")]??={}])g[k]=(g[k]??0)+1;};
 const add=(r,reason,detail)=>{out.total++;out.byReason[reason]=(out.byReason[reason]??0)+1;
  const s=out.bySport[r.sport]??={};s[reason]=(s[reason]??0)+1;
  const pt=out.byPlatformTier[r.platform+"|"+(r.tier??"standard")]??={};pt[reason]=(pt[reason]??0)+1;
  if(detail){const d=out.settlementDetail[r.sport]??={};d[detail]=(d[detail]??0)+1;}
  if(reason==="unresolved_settlement"){const m=out.settlementMarkets[r.sport]??={},k=String(r.market)+"|"+detail;m[k]=(m[k]??0)+1;
   const sd=out.settlementStartDates[r.sport]??={},day=String(r.startAt).slice(0,10);sd[day]=(sd[day]??0)+1;}};
 for(const r of pending){
  if(!(dt(r.startAt)<t-6*3600000)){add(r,"future_event");notOverdue(r);continue;}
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

// Diagnostic only: use the actual immutable morning grader, without writing
// or replacing any assessment, to distinguish exact-key presence from a
// currently gradeable result. Narrow finals to the exact overdue keys before
// grading; no new archive reads, provider calls or participation inference.
function auditExactFinals(pending,finals,now){
 const {grade,isSport}=require("./morning-paper-calibration.cjs");
 const parse=x=>typeof x==="string"?dt(x):NaN,t=parse(now),key=v=>JSON.stringify([v.sport,v.market,v.eventId,v.playerId]);
 if(!Number.isFinite(t))throw Error("invalid_pending_audit_clock");
 const out={rule:"Read-only current official grader readiness, not a published settlement; exact keys, clocks and terminal conflicts checked.",rows:0,counts:{},bySport:{},byMarket:{},byPlatformTier:{},byStartDate:{}};
 const add=(r,reason)=>{
  out.rows++;out.counts[reason]=(out.counts[reason]??0)+1;
  for(const [group,k] of [[out.bySport,r.sport],[out.byMarket,r.sport+"|"+r.market],[out.byPlatformTier,r.sport+"|"+r.platform+"|"+(r.tier??"standard")],[out.byStartDate,r.sport+"|"+(Number.isFinite(parse(r.startAt))?new Date(parse(r.startAt)).toISOString().slice(0,10):"invalid")]]){
   const v=group[k]??={};v[reason]=(v[reason]??0)+1;
  }
 };
 const candidates=[],wanted=new Set();
 for(const r of pending){
  const start=parse(r.startAt),asOf=parse(r.asOf);
  if(!Number.isFinite(start)){add(r,"invalid_forecast_clock_or_line");continue;}
  if(start>=t-6*3600000){add(r,"future_or_recent_event");continue;}
  if(!isSport(r.sport,r.market)){add(r,"unsupported_market");continue;}
  if(!NS[r.sport]?.test(String(r.eventId))||r.playerId===null||r.playerId===undefined||String(r.playerId)===""){add(r,"invalid_identity");continue;}
  if(!Number.isFinite(asOf)||asOf>=start||!Number.isFinite(r.line)){add(r,"invalid_forecast_clock_or_line");continue;}
  candidates.push(r);wanted.add(key(r));
 }
 const exact=new Map(),eligible=[];
 for(const v of finals){
  const k=key(v);if(!wanted.has(k)||v.officialFinal!==true||!(parse(v.availableAt)<=t))continue;
  const x=exact.get(k)??{usable:0,signature:null,conflict:false,earliest:null};
  if(v.disposition==="verified_void"||Number.isSafeInteger(v.value)){
   // Identical to the official grade() fingerprint; duplicates with an
   // earlier availability clock are evidence, not terminal conflicts.
   const sig=JSON.stringify([v.value,v.disposition,v.startAt]);x.usable++;eligible.push(v);
   if(x.signature!==null&&x.signature!==sig)x.conflict=true;
   if(x.signature===null)x.signature=sig;
   if(!x.earliest||parse(v.availableAt)<parse(x.earliest.availableAt))x.earliest=v;
  }
  exact.set(k,x);
 }
 const graded=grade({rows:candidates},eligible,now);
 for(let i=0;i<candidates.length;i++){
  const r=candidates[i],g=graded[i],x=exact.get(key(r));
  let reason;
  if(g.outcome==="higher"||g.outcome==="lower")reason="ready_decided";
  else if(g.outcome==="tie")reason="ready_tie";
  else if(g.outcome==="void")reason="ready_verified_void";
  else if(!x)reason="missing_exact_official_final";
  else if(!x.usable)reason="invalid_exact_final_value";
  else if(x.conflict)reason="conflicting_exact_finals";
  else if(parse(x.earliest.startAt)!==parse(r.startAt))reason="exact_start_clock_mismatch";
  else if(!(parse(r.asOf)<parse(x.earliest.startAt)&&parse(x.earliest.startAt)<parse(x.earliest.availableAt)))reason="exact_final_timing_rule";
  else reason="grader_pending_unclassified";
  add(r,reason);
 }
 return out;
}
module.exports={classify,auditExactFinals};
