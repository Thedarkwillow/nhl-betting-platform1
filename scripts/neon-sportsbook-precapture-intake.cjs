"use strict";
// Bounded read-only adapter over the existing restricted sportsbook pre-capture archive
// (morning/sportsbook-precapture-v1/<date>/<slot>/, written by sportsbook-precapture-prices.cjs, claude-models).
// No provider calls and no credits: it reads each slot's manifest and only the documents the manifest lists as captured,
// verifies every document against its manifest sha256, and emits normalized rows for migration 008. Rows stay
// sportsbook quotes; nothing here creates or implies a PrizePicks/Underdog offer.
const {createHash}=require("node:crypto");
const {writeFileSync}=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {PREFIX,SPORTS}=require("./sportsbook-precapture-prices.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
const PROVIDER="The Odds API";
const BOOKS=new Set(["draftkings","fanduel","betmgm","caesars","espnbet","fanatics","betrivers"]);
const SLOTS=["06","09"];
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const clock=x=>typeof x==="string"&&/Z$/.test(x)&&Number.isFinite(Date.parse(x));
const label=x=>typeof x==="string"&&x===x.trim()&&x.length>=1&&x.length<=80&&!/[\u0000-\u001f]/.test(x);
const price=x=>Number.isFinite(x)&&x>1&&x<1000;
const line=x=>Number.isFinite(x)&&Math.abs(x)<1000&&Math.abs(Math.round(x*100)-x*100)<1e-6;
function requireThat(ok,code){if(!ok)throw Error(code);}
function validDate(date){return typeof date==="string"&&/^20\d{2}-\d{2}-\d{2}$/.test(date)&&new Date(date+"T00:00:00Z").toISOString().slice(0,10)===date;}
function manifestOf(date,slot,bytes){
 const d=JSON.parse(bytes.toString("utf8"));
 requireThat(d.kind==="restricted_sportsbook_precapture_manifest_v1"&&d.date===date&&d.slot===slot&&Array.isArray(d.entries),"manifest_identity");
 return {key:PREFIX+"/"+date+"/"+slot+"/manifest.json",sha256:sha(bytes),entries:d.entries};
}
function validate(date,slot,manifest,entry,bytes,now=Date.now()){
 requireThat(Buffer.isBuffer(bytes),"archive_missing");
 requireThat(hex(entry.sha256)&&sha(bytes)===entry.sha256,"archive_digest");
 const d=JSON.parse(bytes.toString("utf8")),e=d.event??{},s=SPORTS[d.sport];
 requireThat(d.kind==="restricted_sportsbook_precapture_v1"&&d.date===date&&d.slot===slot&&s&&d.source===PROVIDER,"source_identity");
 requireThat(entry.sport===d.sport&&entry.eventId===e.id&&entry.key===PREFIX+"/"+date+"/"+slot+"/"+d.sport+"-"+e.id+".json","manifest_mismatch");
 requireThat(typeof e.id==="string"&&/^[a-z0-9]{8,64}$/.test(e.id)&&e.sport_key===s.key,"event_identity");
 requireThat(label(e.home_team)&&label(e.away_team)&&e.home_team.length>=2&&e.away_team.length>=2&&e.home_team!==e.away_team,"event_teams");
 requireThat(clock(d.observedAt)&&clock(e.commence_time)&&Date.parse(d.observedAt)<=now&&Date.parse(d.observedAt)<Date.parse(e.commence_time),"source_clock");
 requireThat(entry.observedAt===d.observedAt,"manifest_mismatch");
 requireThat(Array.isArray(d.requestedMarkets)&&d.requestedMarkets.length>0&&d.requestedMarkets.length<=10&&
  new Set(d.requestedMarkets).size===d.requestedMarkets.length&&d.requestedMarkets.every(m=>s.markets.includes(m)),"requested_markets");
 requireThat(Array.isArray(d.rows)&&d.rows.length>0&&entry.rows===d.rows.length,"row_count");
 const seen=new Set(),rows=[];
 for(const r of d.rows){
  requireThat(BOOKS.has(r.book)&&Array.isArray(d.books)&&d.books.includes(r.book),"invalid_book");
  requireThat(d.requestedMarkets.includes(r.market),"invalid_market");
  requireThat(label(r.player),"invalid_player");
  requireThat(line(r.line),"invalid_line");
  requireThat(price(r.overPrice)&&price(r.underPrice),"invalid_price");
  const up=Date.parse(r.sourceUpdatedAt),at=Date.parse(d.observedAt);
  requireThat(clock(r.sourceUpdatedAt)&&up<=at&&at-up<=6*3600000,"quote_clock");
  const k=JSON.stringify([r.book,r.market,r.player,r.line]);
  requireThat(!seen.has(k),"duplicate_quote");seen.add(k);
  rows.push({bookmaker:r.book,market:r.market,player_name:r.player,line:r.line,over_price:r.overPrice,under_price:r.underPrice,source_updated_at:r.sourceUpdatedAt});
 }
 return {archive_key:entry.key,archive_sha256:entry.sha256,manifest_key:manifest.key,manifest_sha256:manifest.sha256,capture_date:date,capture_slot:slot,
  sport:d.sport,sport_key:e.sport_key,event_id:e.id,home_team:e.home_team,away_team:e.away_team,commence_time:e.commence_time,observed_at:d.observedAt,
  requested_markets:d.requestedMarkets,quote_rows:rows.length,provider:PROVIDER,quotes:rows};
}
async function readBatch(a,{date,offset=0,limit=100,now=Date.now()}={}){
 requireThat(validDate(date)&&Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>0&&limit<=100,"invalid_batch");
 const result={kind:"restricted_neon_sportsbook_precapture_batch_v1",date,offset,nextOffset:offset,manifests:0,capturedInManifests:0,scanned:0,
  eligible:0,quoteRows:0,bySport:{},rejected:{},paidRequests:0,records:[]};
 const listed=[];
 for(const slot of SLOTS){
  const bytes=await a.read(PREFIX+"/"+date+"/"+slot+"/manifest.json",{missingOk:true});
  if(!bytes)continue;
  let m;try{m=manifestOf(date,slot,bytes);}catch{result.rejected.manifest_identity=(result.rejected.manifest_identity??0)+1;continue;}
  result.manifests++;
  for(const entry of m.entries)if(entry?.status==="captured")listed.push({slot,m,entry});
 }
 listed.sort((x,y)=>String(x.entry.key).localeCompare(String(y.entry.key)));
 result.capturedInManifests=listed.length;
 for(const {slot,m,entry} of listed.slice(offset,offset+limit)){
  result.scanned++;result.nextOffset++;
  try{
   requireThat(typeof entry.key==="string"&&entry.key.startsWith(PREFIX+"/"+date+"/"+slot+"/"),"manifest_mismatch");
   const r=validate(date,slot,m,entry,await a.read(entry.key,{missingOk:true}),now);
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
module.exports={validate,readBatch,manifestOf};
