"use strict";
// Early-line picks (owner request 2026-12-26: publish picks as props drop, all covered sports and markets). Pure rules
// only: no network, no archive. The input is the frozen V1 forecast the early-line scorer already archived at the
// first-seen line; nothing here changes a forecast, a model or a qualification gate.
//
// A pick is V1's side of a genuine opening line when V1 is at least 10 points from 50%, that side is offered, the line
// is unchanged and, where the platform states the payout, V1's own probability clears that payout's break-even.
// Every pick is labelled research unless its slice passes the whole gate (record gate on settled slates, better than a
// coin flip, and an approved independent calibration). Limits below are fixed so one sport or game cannot flood a channel.
const {createHash}=require("node:crypto");
const {splitVerifiedAlternateSides}=require("./archived-tier-threshold-research.cjs");
const dt=Date.parse,J=JSON.stringify,hash=x=>createHash("sha256").update(x).digest("hex");
const MODEL="v1",REVISION="bfc753a139e7ba6e",RULE="early-line-picks-v1";
const STRONG=0.1,PER_MESSAGE=5,PER_GAME={standard:2,goblin:1,native_variant:1};
const tierEnabled=(platform,tier)=>platform==="PrizePicks"?["standard","goblin"].includes(tier):platform==="Underdog"&&["standard","native_variant"].includes(tier);
const MAX_AGE_MS=6*3600000,MIN_LEAD_MS=45*60000,MIN_RECORD=50;
// Break-even per pick at full payout: 5-pick PrizePicks Flex, and Underdog's lowest Standard figure
// (docs/development-reports/2026-12-26-sellable-hit-rate-plan.md).
const BREAK_EVEN={PrizePicks:0.543,Underdog:0.535};
const safe=x=>typeof x==="string"&&x.trim().length>0&&x.length<=60&&!/[\x00-\x1f<>@`]/.test(x);
const clean=x=>x.replace(/[_*~|\\]/g," ").trim();
const offerKey=o=>J([o.platform,o.sport,o.offerId]);
const gameKey=p=>J([p.platform,p.sport,p.eventId]);
const pct=x=>Math.round(100*x)+"%";

// Where the slice behind a pick stands in the published qualification report. Missing evidence is never a pass.
function gate(report,{platform,tier,sport,market}){
 const s=(report?.kind==="public_model_qualification_v1"&&Array.isArray(report.slices)?report.slices:[])
  .find(x=>x.model===MODEL&&x.modelRevision===REVISION&&x.platform===platform&&x.tier===tier&&x.sport===sport&&x.market===market);
 const lean=s?.offeredLean,record=Number.isSafeInteger(lean?.rows)&&lean.rows>=MIN_RECORD&&Number.isFinite(lean.hitRate)?{rows:lean.rows,hitRate:lean.hitRate}:null;
 const passed=s?.frozen===true&&s.qualified===true&&s.qualifiedOnSettledSlates===true&&s.beatsNeutral===true;
 return {status:passed?(s.independentCalibration?.calibratedProbabilityApproved===true?"qualified":"record_passed"):"not_passed",record};
}

// One forecast row plus the original offer it was made for -> a candidate pick, or the reason there is none.
// offer is the same conversion the scorer used (fromPartner / Underdog offers) of the archived first-seen event.
function candidate(row,event,offer,{now,qualification}){
 const no=reason=>({reason});
 if(row.newFamily!==true||row.afterGapMinutes!=null||event?.newFamily!==true||event.afterGapMinutes!=null)return no("not_an_opening_line");
 if(!offer?.identity||offer.offerId!==row.offerId||offer.line!==row.line||offer.market!==row.market||offer.tier!==row.tier||dt(event.startAt)!==dt(offer.identity.startAt))return no("offer_mismatch");
 if(row.v5Abstain===true)return no("player_ruled_out");
 if(!(now-dt(row.firstSeenAt)<=MAX_AGE_MS&&dt(row.firstSeenAt)<=dt(row.asOf)&&dt(row.asOf)<=now))return no("too_old");
 if(!(dt(row.startAt)>now+MIN_LEAD_MS))return no("starts_soon");
 const p=row.pHigher?.[MODEL];
 if(!Number.isFinite(p)||p<0||p>1)return no("no_forecast");
 if(Math.abs(p-0.5)<STRONG-1e-9)return no("lean_too_small");
 const side=p>0.5?"Higher":"Lower",probability=side==="Higher"?p:1-p;
 if(!offer.sides?.includes(side))return no("side_not_offered");
 let tier=row.tier,multiplier=null;
 if(row.platform==="PrizePicks"){
  if(row.tier==="standard")multiplier=1;
  else{
   // Lower on a Goblin line is a Demon pick and the reverse; the converter verified each offered side's tier.
   const split=splitVerifiedAlternateSides({...offer,sport:row.sport,platform:"PrizePicks"},event.observedAt);
   if(split){const verified=split.find(x=>x.sides[0]===side);if(!verified)return no("side_not_offered");tier=verified.tier;}else if(side!=="Higher")return no("side_not_offered");
  }
 }else{
  multiplier=offer.nativeOffer?.selections?.find(s=>s.side===side.toLowerCase())?.payoutMultiplier;
  if(!(Number.isFinite(multiplier)&&multiplier>0))return no("payout_unverified");
 }
 if(!tierEnabled(row.platform,tier))return no("tier_not_enabled");
 const needed=multiplier===null?null:BREAK_EVEN[row.platform]/multiplier;
 if(needed!==null&&!(probability>=needed))return no("below_break_even");
 const id=offer.identity;
 if(![id.player,row.market].every(safe))return no("unsafe_display");
 const matchup=safe(id.team)&&safe(id.opponent)&&id.team!==id.opponent?[id.team,id.opponent]:null;
 const g=gate(qualification,{...row,tier});
 return {pick:{rule:RULE,model:MODEL,modelRevision:REVISION,platform:row.platform,sport:row.sport,offerId:row.offerId,playerId:row.playerId,eventId:row.eventId,
  player:id.player,matchup,market:row.market,boardTier:row.tier,tier,line:row.line,side,probability:Math.round(probability*1e4)/1e4,multiplier,needed:needed===null?null:Math.round(needed*1e4)/1e4,
  gate:g.status,record:g.record,firstSeenAt:row.firstSeenAt,lineObservedAt:row.lineObservedAt,forecastAt:row.asOf,gameStartAt:row.startAt}};
}

// Choose at most PER_MESSAGE new picks per platform and sport. `taken` holds earlier picks for games still ahead:
// `offers` were frozen before (never picked twice), `open` still count toward a game's limits.
function select(candidates,taken={offers:[],open:[]}){
 const used=new Set(taken.offers.map(offerKey)),players=new Set(),slots=new Map(),out=new Map();
 const player=p=>J([gameKey(p),p.playerId]),slot=p=>J([gameKey(p),p.tier]);
 for(const p of taken.open){players.add(player(p));slots.set(slot(p),(slots.get(slot(p))??0)+1);}
 const rank=p=>p.gate==="qualified"?0:p.gate==="record_passed"?1:2,queues=new Map();
 for(const p of [...candidates].sort((x,y)=>rank(x)-rank(y)||y.probability-x.probability||offerKey(x).localeCompare(offerKey(y)))){
  if(!tierEnabled(p.platform,p.tier))continue;
  const k=p.platform+"|"+p.sport,q=queues.get(k)??queues.set(k,new Map()).get(k);(q.get(p.tier)??q.set(p.tier,[]).get(p.tier)).push(p);
 }
 // Take turns between tiers: Goblins always show the highest probabilities and would otherwise fill every message.
 for(const [k,tiers] of queues){
  const group=[],order=Object.keys(PER_GAME).filter(t=>tiers.has(t)).map(t=>tiers.get(t));out.set(k,group);
  while(group.length<PER_MESSAGE&&order.some(q=>q.length))for(const q of order){
   if(group.length>=PER_MESSAGE)break;
   while(q.length){const p=q.shift();
    if(used.has(offerKey(p))||players.has(player(p))||(slots.get(slot(p))??0)>=PER_GAME[p.tier])continue;
    used.add(offerKey(p));players.add(player(p));slots.set(slot(p),(slots.get(slot(p))??0)+1);group.push(p);break;}
  }
 }
 return [...out.values()].filter(g=>g.length);
}

const fmt=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",weekday:"short",hour:"numeric",minute:"2-digit"});
const pt=at=>fmt.format(new Date(at))+" PT";
const TIER={standard:"Standard",goblin:"Goblin",demon:"Demon",native_variant:"changed payout"};
const MARKET={sog:"shots on goal",powerPlayPoints:"power play points",threePointersMade:"threes made",pra:"points + rebounds + assists",pr:"points + rebounds",pa:"points + assists",ra:"rebounds + assists"};
const marketName=m=>MARKET[m]??clean(m.replaceAll("_"," "));
const payout=p=>p.multiplier===null?"payout unknown, check the app":"pays "+p.multiplier+"x, needs "+pct(p.needed);
const GATE={qualified:"passed every model gate",record_passed:"record gate passed, calibration pending",not_passed:"not passed"};
function line(p){
 return "**"+clean(p.player)+" "+p.side+" "+p.line+" "+marketName(p.market)+"** · "+TIER[p.tier]+
  "\n"+(p.matchup?p.matchup.map(clean).join(" vs ")+" · ":"")+pt(p.gameStartAt)+" · first seen "+pt(p.firstSeenAt)+
  "\nV1 "+pct(p.probability)+" · market record "+(p.record?pct(p.record.hitRate)+" of "+p.record.rows:"under "+MIN_RECORD+" graded")+" · "+payout(p)+" · gate: "+GATE[p.gate];
}
function message(picks,checkedAt){
 const {platform,sport}=picks[0];
 return "🆕 **Early-line picks (research) — "+platform+" "+sport+"**\n\n"+picks.map(line).join("\n\n")+
  "\n\nResearch only, not a recommendation: V1's number is not independently calibrated. Record is V1's side at the 6 and 9 AM lines. Line last checked "+pt(checkedAt)+"; lineup and injuries unconfirmed.";
}
// Results of confirmed picks. A hit rate always carries what it needs, or that the payout is unknown.
function tally(graded){
 const out={};
 for(const g of graded){const t=out[g.tier]??={hit:0,miss:0,push:0,void:0,pending:0,paid:0,priced:0};
  t[g.outcome]++;
  if(g.multiplier!==null&&(g.outcome==="hit"||g.outcome==="miss")){t.priced++;if(g.outcome==="hit")t.paid+=g.multiplier;}}
 return out;
}
const PENDING={not_started:"game not finished",awaiting_final:"waiting for official stats",final_overdue:"official stats overdue",grading_error:"grading problem"};
function results(platform,slate,graded,totals){
 const rows=t=>Object.entries(t).sort(([a],[b])=>a.localeCompare(b)).map(([tier,x])=>{const n=x.hit+x.miss;
  return TIER[tier]+": "+x.hit+"-"+x.miss+(n?" ("+pct(x.hit/n)+(x.priced===n?", "+pct(x.paid/n)+" after payout, needs "+pct(BREAK_EVEN[platform]):", payout unknown")+")":"")+(x.push?", "+x.push+" push":"")+(x.void?", "+x.void+" void":"");});
 const pending={};for(const g of graded)if(g.outcome==="pending"){const k=PENDING[g.pendingKind]??PENDING.grading_error;pending[k]=(pending[k]??0)+1;}
 const wait=Object.entries(pending).map(([k,n])=>n+" "+k).join(", ");
 return "📊 **Early-line results (research) — "+platform+" "+slate+(wait?" so far":" final")+"**\n"+rows(tally(graded)).join("\n")+(wait?"\nPending: "+wait+".":"")+
  "\n\n**All early-line picks since launch**\n"+rows(totals).join("\n")+"\nEvery posted pick is counted, at the line it was posted.";
}
const mergeTally=xs=>{const out={};for(const x of xs)for(const [tier,t] of Object.entries(x)){const o=out[tier]??={hit:0,miss:0,push:0,void:0,pending:0,paid:0,priced:0};for(const k of Object.keys(o))o[k]+=t[k];}return out;};
module.exports={MODEL,REVISION,RULE,PER_GAME,PER_MESSAGE,BREAK_EVEN,tierEnabled,offerKey,gate,candidate,select,message,results,tally,mergeTally,hash};

