"use strict";
const {createHash}=require("node:crypto");
const fmt=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"});
const utc=v=>typeof v==="string"&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(v)?Date.parse(v):NaN;
const digest=v=>createHash("sha256").update(v).digest("hex");
const id=v=>typeof v==="string"&&/^[A-Za-z0-9_:.\-]{1,160}$/.test(v);
const nonempty=v=>typeof v==="string"&&v.trim().length!==0;
const providers={PrizePicks:{source:"prizepicks",sides:new Set(["more","less"]),tiers:new Set(["standard","goblin","demon","unknown"])},
 Underdog:{source:"underdog",sides:new Set(["higher","lower"]),tiers:new Set(["standard","boosted","discounted","unknown"])}};
function sameSlot(value,date,slot){
 const n=utc(value);
 if(!Number.isFinite(n)||!/^\d{4}-\d\d-\d\d$/.test(date)||!["06","09"].includes(slot))return false;
 const p=Object.fromEntries(fmt.formatToParts(new Date(n)).map(x=>[x.type,x.value]));
 return date===p.year+"-"+p.month+"-"+p.day&&slot===p.hour;
}
function check({platform,league,date,slot,pages,coverage}){
 const policy=Object.hasOwn(providers,platform)?providers[platform]:null;
 if(!policy||!["NBA","NFL","NHL"].includes(league)||!Array.isArray(pages)||!pages.length||
    pages.length>100||!Number.isSafeInteger(coverage?.count)||coverage.count<0||!Number.isFinite(utc(coverage.observedAt)))throw Error("invalid_scope");
 const data=[], observations=new Set(), cursors=new Set(), offers=new Set(), selectionKeys=new Set();
 let cursor=null, previous=-Infinity;
 for(const [i,p] of pages.entries()){
  if(!sameSlot(p?.readAt,date,slot)||utc(p.readAt)<previous||p.requestCursor!==cursor)throw Error("invalid_slot_or_cursor_chain");
  previous=utc(p.readAt);
  const {meta:m,data:rows}=p.response??{};
  const sourceAt=utc(m?.observed_at);
  if(!m||m.mode!=="live"||m.is_demo===true||m.plan_limit!=null||!["fresh","live","recent"].includes(m.source_status)||
     !(sourceAt<=previous&&previous-sourceAt<=15*60000)||!Array.isArray(rows)||m.count!==rows.length)throw Error("unverified_page");
  observations.add(sourceAt);
  if(observations.size!==1)throw Error("board_refreshed_during_paging");
  cursor=m.next_cursor;
  if(cursor===null&&i!==pages.length-1||
     cursor!==null&&(!nonempty(cursor)||cursor.length>2048||cursors.has(cursor)||!rows.length))throw Error("invalid_continuation");
  if(cursor!==null)cursors.add(cursor);
  for(const r of rows){
   if(!r||(r.league??r.sport)!==league||(r.sport!=null&&r.sport!==league)||r.status!=="active"||
      r.is_demo===true||r.source!==policy.source||!id(r.id)||!id(r.source_projection_id)||
      (platform==="Underdog"&&!id(r.line_id))||!id(r.player?.id)||!id(r.event?.id)||
      !(utc(r.event.starts_at)>previous)||!nonempty(r.market?.stat)||!nonempty(r.market?.period)||
      !Number.isFinite(r.line)||!(utc(r.observed_at)<=previous&&previous-utc(r.observed_at)<=15*60000)||
      !Array.isArray(r.selections)||r.selections.length===0)throw Error("unverified_offer");
   const offerKey=platform==="PrizePicks"?r.id:JSON.stringify([r.id,r.line_id]);
   if(offers.has(offerKey))throw Error("duplicate_provider_offer");
   offers.add(offerKey);
   let available=0;
   for(const s of r.selections){
    if(!s||!policy.sides.has(s.side)||typeof s.available!=="boolean"||
       !policy.tiers.has(s.tier)||s.available&&s.tier==="unknown")throw Error("unverified_selection");
    const k=JSON.stringify([r.source_projection_id,r.line,s.side]);
    if(selectionKeys.has(k))throw Error("duplicate_original_selection");
    selectionKeys.add(k);
    if(s.available)available++;
   }
   if(!available)throw Error("no_available_side");
   data.push(r);
  }
 }
 if(cursor!==null||data.length!==coverage.count||!observations.has(utc(coverage.observedAt)))throw Error("partial_or_count_mismatch");
 return {kind:"public_morning_restricted_board_v1",platform,league,date,slot,
  sourceObservedAt:new Date([...observations][0]).toISOString(),firstReadAt:pages[0].readAt,
  lastReadAt:pages.at(-1).readAt,rows:data};
}
async function persist(scope,archive,{clock=()=>new Date().toISOString()}={}){
 const body=check(scope);
 if(typeof archive?.putIfAbsent!=="function"||typeof archive?.read!=="function")throw Error("restricted_archive_unconfigured");
 const key=["morning",body.date,body.slot,body.platform.toLowerCase(),body.league+".json"].join("/");
 if(!sameSlot(clock(),body.date,body.slot))throw Error("archive_outside_slot");
 const bytes=Buffer.from(JSON.stringify(body)+"\n"), sha256=digest(bytes);
 if(!(await archive.putIfAbsent(key,bytes)))throw Error("archive_write_conflict");
 const returned=await archive.read(key);
 const archivedAt=clock();
 if(!sameSlot(archivedAt,body.date,body.slot))throw Error("archive_readback_outside_slot");
 if(!Buffer.isBuffer(returned)||digest(returned)!==sha256)throw Error("archive_readback_mismatch");
 return {kind:"public_morning_archive_readback_v1",platform:body.platform,league:body.league,date:body.date,
  slot:body.slot,sourceObservedAt:body.sourceObservedAt,
  firstReadAt:body.firstReadAt,lastReadAt:body.lastReadAt,archiveReadbackAt:archivedAt,offers:body.rows.length,
  sha256,archiveReadbackVerified:true,authenticatedAppAvailability:false,rawRowsPublished:0};
}
module.exports={sameSlot,check,persist};
