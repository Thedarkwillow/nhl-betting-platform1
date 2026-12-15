"use strict";
// Bounded read-only adapter over the existing restricted Odds API DFS-region archive
// (morning/<date>/<slot>/odds-dfs-scheduled/, written by odds-dfs-board-recovery.cjs). No provider calls and no credits:
// it reads each slot's immutable run-receipt, then only the events that receipt lists as archived and read back, verifies
// each document against both its per-event receipt and the run receipt sha256, and emits normalized rows for migration 009.
// Rows stay provider-reported quotes; nothing here creates or implies a PrizePicks/Underdog native offer, tier or payout.
const {createHash}=require("node:crypto");
const {writeFileSync}=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
const PROVIDER="The Odds API",LANE="odds-dfs-scheduled",SLOTS=["06","09"];
const BOOKS=new Set(["prizepicks","underdog"]);
const KEYS={NBA:"basketball_nba",NHL:"icehockey_nhl",NFL:"americanfootball_nfl"};
const ESPORTS=new Set(["CS2","VALORANT","DOTA2","LOL","COD"]);
const ARCHIVED=new Set(["captured","reused_verified_archive"]);
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const clock=x=>typeof x==="string"&&/Z$/.test(x)&&Number.isFinite(Date.parse(x));
const label=(x,min=1)=>typeof x==="string"&&x===x.trim()&&x.length>=min&&x.length<=120&&!/[\u0000-\u001f]/.test(x);
const positive=x=>Number.isFinite(x)&&x>0&&x<1000;
const line=x=>Number.isFinite(x)&&Math.abs(x)<10000&&Math.abs(Math.round(x*100)-x*100)<1e-6;
const market=x=>typeof x==="string"&&/^player_[a-z0-9_]{1,90}$/.test(x);
function requireThat(ok,code){if(!ok)throw Error(code);}
function validDate(date){return typeof date==="string"&&/^20\d{2}-\d{2}-\d{2}$/.test(date)&&new Date(date+"T00:00:00Z").toISOString().slice(0,10)===date;}
const prefix=(date,slot)=>"morning/"+date+"/"+slot+"/"+LANE;
function runReceiptOf(date,slot,bytes){
 const d=JSON.parse(bytes.toString("utf8"));
 requireThat(d.kind==="odds_api_dfs_scheduled_capture_v1"&&d.archiveLane===LANE&&d.date===date&&d.targetSlot===slot&&
  d.scheduledCaptureVerified===true&&d.status==="dfs_source_observations_archived"&&d.originalOfferIdsVerified===false&&Array.isArray(d.events),"run_receipt_identity");
 return {key:prefix(date,slot)+"/run-receipt.json",sha256:sha(bytes),events:d.events};
}
function validate(date,slot,run,ev,bytes,receiptBytes,now=Date.now()){
 const root=prefix(date,slot)+"/"+ev.sport+"/"+ev.eventId;
 requireThat(Buffer.isBuffer(receiptBytes),"receipt_missing");
 const p=JSON.parse(receiptBytes.toString("utf8"));
 requireThat(p.kind==="odds_dfs_event_receipt_v1"&&p.date===date&&p.targetSlot===slot&&p.eventId===ev.eventId&&hex(p.sha256)&&
  p.sha256===ev.sha256&&p.rows===ev.rows&&p.observedAt===ev.observedAt&&p.scheduledCaptureVerified===true,"receipt_mismatch");
 requireThat(Buffer.isBuffer(bytes),"archive_missing");
 requireThat(sha(bytes)===p.sha256,"archive_digest");
 const d=JSON.parse(bytes.toString("utf8")),e=d.event??{};
 requireThat(d.kind==="restricted_odds_dfs_event_v1"&&d.date===date&&d.targetSlot===slot&&d.source===PROVIDER&&d.originalOfferIdsVerified===false,"source_identity");
 requireThat((KEYS[ev.sport]||ESPORTS.has(ev.sport))&&typeof e.id==="string"&&/^[a-f0-9]{32}$/.test(e.id)&&e.id===ev.eventId&&
  typeof e.sport_key==="string"&&/^[a-z0-9_]{2,60}$/.test(e.sport_key)&&(!KEYS[ev.sport]||e.sport_key===KEYS[ev.sport]),"event_identity");
 requireThat(label(e.home_team)&&label(e.away_team)&&e.home_team!==e.away_team,"event_teams");
 requireThat(clock(d.observedAt)&&d.observedAt===p.observedAt&&clock(e.commence_time)&&Date.parse(d.observedAt)<=now&&
  Date.parse(d.observedAt)<Date.parse(e.commence_time)&&Date.parse(e.commence_time)===Date.parse(ev.eventStartsAt),"source_clock");
 requireThat(Array.isArray(d.requestedMarkets)&&d.requestedMarkets.length>0&&d.requestedMarkets.length<=200&&
  new Set(d.requestedMarkets).size===d.requestedMarkets.length&&d.requestedMarkets.every(market),"requested_markets");
 requireThat(Array.isArray(d.rows)&&d.rows.length>0&&d.rows.length===p.rows,"row_count");
 const seen=new Set(),rows=[];let pp=0,ud=0;
 for(const r of d.rows){
  requireThat(BOOKS.has(r.book),"invalid_book");
  requireThat(d.requestedMarkets.includes(r.market),"invalid_market");
  requireThat(label(r.player),"invalid_player");
  requireThat(r.side==="Over"||r.side==="Under","invalid_side");
  requireThat(line(r.line),"invalid_line");
  requireThat(positive(r.price)&&(r.multiplier===null||positive(r.multiplier)),"invalid_price");
  const up=Date.parse(r.sourceUpdatedAt),at=Date.parse(d.observedAt);
  requireThat(clock(r.sourceUpdatedAt)&&up<=at&&at-up<=1800000,"quote_clock");
  const k=JSON.stringify([r.book,r.market,r.player,r.side,r.line]);
  requireThat(!seen.has(k),"duplicate_quote");seen.add(k);
  if(r.book==="prizepicks")pp++;else ud++;
  rows.push({provider_book:r.book,market:r.market,player_name:r.player,side:r.side,line:r.line,price:r.price,multiplier:r.multiplier,source_updated_at:r.sourceUpdatedAt});
 }
 requireThat((p.prizepicks===undefined||p.prizepicks===pp)&&(p.underdog===undefined||p.underdog===ud),"row_count");
 return {archive_key:root+".json",archive_sha256:p.sha256,receipt_key:root+"-receipt.json",receipt_sha256:sha(receiptBytes),
  run_receipt_key:run.key,run_receipt_sha256:run.sha256,capture_date:date,capture_slot:slot,sport:ev.sport,sport_key:e.sport_key,event_id:e.id,
  home_team:e.home_team,away_team:e.away_team,commence_time:e.commence_time,observed_at:d.observedAt,requested_markets:d.requestedMarkets,
  quote_rows:rows.length,prizepicks_rows:pp,underdog_rows:ud,provider:PROVIDER,native_offer_verified:false,quotes:rows};
}
async function readBatch(a,{date,offset=0,limit=100,now=Date.now()}={}){
 requireThat(validDate(date)&&Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>0&&limit<=100,"invalid_batch");
 const result={kind:"restricted_neon_odds_dfs_batch_v1",date,offset,nextOffset:offset,runReceipts:0,archivedInReceipts:0,scanned:0,
  eligible:0,quoteRows:0,bySport:{},rejected:{},paidRequests:0,records:[]};
 const listed=[];
 for(const slot of SLOTS){
  const bytes=await a.read(prefix(date,slot)+"/run-receipt.json",{missingOk:true});
  if(!bytes)continue;
  let run;try{run=runReceiptOf(date,slot,bytes);}catch{result.rejected.run_receipt_identity=(result.rejected.run_receipt_identity??0)+1;continue;}
  result.runReceipts++;
  for(const ev of run.events)if(ev?.archiveReadbackVerified===true&&ARCHIVED.has(ev.status))listed.push({slot,run,ev});
 }
 listed.sort((x,y)=>(x.slot+x.ev.sport+x.ev.eventId).localeCompare(y.slot+y.ev.sport+y.ev.eventId));
 result.archivedInReceipts=listed.length;
 for(const {slot,run,ev} of listed.slice(offset,offset+limit)){
  result.scanned++;result.nextOffset++;
  try{
   requireThat(typeof ev.sport==="string"&&/^[A-Z0-9]{2,10}$/.test(ev.sport)&&typeof ev.eventId==="string"&&/^[a-f0-9]{32}$/.test(ev.eventId)&&hex(ev.sha256),"run_receipt_entry");
   const root=prefix(date,slot)+"/"+ev.sport+"/"+ev.eventId;
   const r=validate(date,slot,run,ev,await a.read(root+".json",{missingOk:true}),await a.read(root+"-receipt.json",{missingOk:true}),now);
   result.records.push(r);
   const b=result.bySport[r.sport]??={documents:0,quoteRows:0};b.documents++;b.quoteRows+=r.quote_rows;
  }catch(e){const code=/^[a-z_]+$/.test(e.message)?e.message:"invalid_archive";result.rejected[code]=(result.rejected[code]??0)+1;}
 }
 result.eligible=result.records.length;result.quoteRows=result.records.reduce((n,x)=>n+x.quote_rows,0);
 return result;
}
if(require.main===module)(async()=>{
 const args=process.argv.slice(2),date=args[0],offset=Number(args[1]||0),limit=Number(args[2]||100),output=args[3];
 const t=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date()).map(x=>[x.type,x.value])),minute=+t.hour*60+ +t.minute;
 if(minute>=350&&minute<=460||minute>=530&&minute<=640)throw Error("protected_window");
 const r=await readBatch(archiveFrom(process.env),{date,offset,limit});
 const {records,...summary}=r;
 if(output)writeFileSync(output,JSON.stringify(r),{mode:0o600,flag:"wx"});
 console.log(JSON.stringify(summary));
 if(Object.keys(r.rejected).length)process.exitCode=1;
})().catch(()=>{console.error('{"status":"archive_intake_failed","paidRequests":0}');process.exitCode=1;});
module.exports={validate,readBatch,runReceiptOf};
