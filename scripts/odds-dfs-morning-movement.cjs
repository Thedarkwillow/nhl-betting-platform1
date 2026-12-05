"use strict";
// Compare only independently archived same-day scheduled snapshots, never infer removal from absence.
const {sha,immutable}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,hash=x=>/^[a-f0-9]{64}$/.test(x??""),id=x=>/^[a-f0-9]{32}$/.test(x??"");
const books=new Set(["prizepicks","underdog"]),sports=new Set(["NBA","NHL","NFL","CS2","VALORANT","DOTA2","LOL","COD"]);
const inHour=(at,date,slot)=>Number.isFinite(dt(at))&&dayClock(dt(at)).date===date&&dayClock(dt(at)).hour===slot;
function comparison(a,b){
 const key=r=>JSON.stringify([r.book,r.player,r.market,r.side]);
 const group=rows=>{const m=new Map();for(const r of rows){if(!books.has(r.book)||typeof r.player!=="string"||!/^player_[a-z0-9_]+$/.test(r.market)||!["Over","Under"].includes(r.side)||!Number.isFinite(r.line))throw Error("bad_source_row");const k=key(r),v=m.get(k)??new Map();if(v.has(r.line))throw Error("ambiguous_selection");v.set(r.line,r);m.set(k,v);}return m;};
 const x=group(a.rows),y=group(b.rows),changes=[],counts={comparableGroups:0,exactThresholdComparisons:0,observedLineChanges:0,priceChanges:0,multiplierChanges:0,laterOnlyThresholds:0,earlierOnlyThresholds:0,ambiguousVariantGroups:0};
 for(const k of new Set([...x.keys(),...y.keys()])){
  const first=x.get(k)??new Map(),second=y.get(k)??new Map();
  if(first.size&&second.size)counts.comparableGroups++;
  for(const [line,r] of second){const old=first.get(line);if(!old){counts.laterOnlyThresholds++;continue;}counts.exactThresholdComparisons++;const price=Number.isFinite(r.price)&&Number.isFinite(old.price)&&r.price!==old.price,multiplier=Number.isFinite(r.multiplier)&&Number.isFinite(old.multiplier)&&r.multiplier!==old.multiplier;if(price)counts.priceChanges++;if(multiplier)counts.multiplierChanges++;if(price||multiplier)changes.push({key:k,line,oldPrice:old.price,newPrice:r.price,oldMultiplier:old.multiplier,newMultiplier:r.multiplier});}
  for(const line of first.keys())if(!second.has(line))counts.earlierOnlyThresholds++;
  if(first.size===1&&second.size===1&&!JSON.parse(k)[2].endsWith("_alternate")){const old=[...first.values()][0],r=[...second.values()][0];if(old.line!==r.line){counts.observedLineChanges++;changes.push({key:k,oldLine:old.line,newLine:r.line,identityScope:"provider_group_not_original_offer"});}}
  else if(first.size&&second.size&&(first.size>1||second.size>1))counts.ambiguousVariantGroups++;
 }
 return {counts,changes};
}
async function snapshot(a,date,slot){
 const base=["morning",date,slot,"odds-dfs-scheduled"].join("/"),raw=await a.read(base+"/run-receipt.json",{missingOk:true});if(!raw)return null;
 const run=JSON.parse(raw);if(run.kind!=="odds_api_dfs_scheduled_capture_v1"||run.date!==date||run.targetSlot!==slot||(run.trigger!=="schedule"&&!(run.trigger==="workflow_dispatch"&&run.triggerIdentification==="external_in_hour_dispatch"))||run.scheduledCaptureVerified!==true||!inHour(run.startedAt,date,slot)||!Array.isArray(run.events))throw Error("invalid_run_receipt");
 const events=new Map();for(const e of run.events){if(!e.archiveReadbackVerified||e.scheduledCaptureVerified!==true)continue;if(!sports.has(e.sport)||!id(e.eventId)||!hash(e.sha256))throw Error("invalid_event_receipt");
  const root=base+"/"+e.sport+"/"+e.eventId,b=await a.read(root+".json"),p=JSON.parse(await a.read(root+"-receipt.json")),d=JSON.parse(b);
  if(sha(b)!==e.sha256||p.sha256!==e.sha256||p.kind!=="odds_dfs_event_receipt_v1"||p.eventId!==e.eventId||p.date!==date||p.targetSlot!==slot||p.scheduledCaptureVerified!==true||p.trigger!==run.trigger||(run.trigger==="workflow_dispatch"&&p.triggerIdentification!==run.triggerIdentification)||d.kind!=="restricted_odds_dfs_event_v1"||d.source!=="The Odds API"||d.event?.id!==e.eventId||d.date!==date||d.targetSlot!==slot||d.observedAt!==p.observedAt||!inHour(d.observedAt,date,slot)||!inHour(p.readbackAt,date,slot)||!(dt(d.observedAt)<=dt(p.readbackAt)&&dt(p.readbackAt)<dt(d.event.commence_time))||d.rows?.length!==p.rows)throw Error("event_readback_unverified");
  const key=e.sport+":"+e.eventId;if(events.has(key))throw Error("duplicate_event");events.set(key,{sport:e.sport,d,digest:e.sha256});
 }
 return {events,digest:sha(raw)};
}
async function compare(a,date){
 if(!/^\d{4}-\d\d-\d\d$/.test(date))throw Error("date");
 const [open,later]=await Promise.all([snapshot(a,date,"06"),snapshot(a,date,"09")]);const out={kind:"odds_dfs_morning_movement_v1",date,paidCredits:0,originalOfferIdsVerified:false,rawRowsPublished:0,completeAppBoardVerified:false};
 if(!open||!later)return {...out,status:"missing_verified_slot",openingAvailable:!!open,laterAvailable:!!later};
 const result=[],details=[];let unmatched=0;
 for(const [key,y] of later.events){const x=open.events.get(key);if(!x){unmatched++;continue;}if(x.d.event.home_team!==y.d.event.home_team||x.d.event.away_team!==y.d.event.away_team||dt(x.d.event.commence_time)!==dt(y.d.event.commence_time)||dt(x.d.observedAt)>=dt(y.d.observedAt)){unmatched++;continue;}
  const c=comparison(x.d,y.d);result.push({sport:y.sport,earlierDigest:x.digest,laterDigest:y.digest,counts:c.counts});details.push({eventId:y.d.event.id,...c});
 }
 const body=Buffer.from(JSON.stringify({...out,openingDigest:open.digest,laterDigest:later.digest,details})+"\n"),digest=sha(body);await immutable(a,"morning/"+date+"/09/odds-dfs-scheduled/movement-"+digest+".json",body);
 return {...out,status:result.length?"verified_comparable_source_events":"no_comparable_source_events",openingEvents:open.events.size,laterEvents:later.events.size,comparableEvents:result.length,laterEventsWithoutComparableBaseline:unmatched,archiveReadbackVerified:true,digest,events:result};
}
module.exports={compare,comparison,snapshot};
