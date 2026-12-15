"use strict";
// Early esports prop watch (owner request 2026-12-14: forecast new props as soon as they drop). A lightweight poll of the
// same free partner endpoint as collect-partner-esports.cjs (one request per league, 20 s apart; a 429 gets up to two retries
// after Retry-After, 60-180 s, at most three per run, then the poll stops; 403 stops at once), never inside the 05:50-07:40 / 08:50-10:40 Pacific windows. For each league it compares the board with the
// previous watch observation and only when something changed it:
//  - writes a normal capture document (same key layout and shape, so the existing freeze steps accept it);
//  - writes a movement document: projections first seen now (first-seen line and clock), line or tier changes since the
//    previous observation (previous and new line), and projections removed;
//  - appends to the watch index (title, capture key, fingerprint, clock).
// The start league rotates by half-hour slot (Dec 15: COD was 4th and hit 429 on every run, so COD/LoL were never watched).
// Unchanged boards write nothing. The first observation of a title is labelled a baseline, not first-seen.
// Counts only in logs; immutable writes with readback.
const {createHash}=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const P=require("./collect-partner-esports.cjs");
const {nextIndex}=require("./collect-vlr-valorant.cjs");
const WATCH="morning/esports-partner-offers-v1/watch/";
const url=id=>"https://partner-api.prizepicks.com/projections?league_id="+id+"&per_page=250&single_stat=true";
function pacific(t){const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(t).map(x=>[x.type,x.value]));return {date:p.year+"-"+p.month+"-"+p.day,hhmm:p.hour+p.minute};}
const sig=r=>[r.projectionId,r.line,r.tier??"",r.stat??"",(r.maps??[]).join("-"),r.eventStartsAt??""].join("|");
const fingerprint=rows=>createHash("sha256").update(rows.map(sig).sort().join("\n")).digest("hex");
// Differences between two observations of one league (rows keyed by projection id).
function diff(prev,rows,at){
 const before=new Map((prev??[]).map(r=>[r.projectionId,r])),out={firstSeen:[],changed:[],removed:[]};
 for(const r of rows){const p=before.get(r.projectionId);
  if(!p)out.firstSeen.push({projectionId:r.projectionId,firstSeenAt:at,line:r.line,tier:r.tier??null,eventStartsAt:r.eventStartsAt,leadMinutes:Math.round((Date.parse(r.eventStartsAt)-Date.parse(at))/60000)});
  else if(p.line!==r.line||(p.tier??null)!==(r.tier??null))out.changed.push({projectionId:r.projectionId,observedAt:at,previousLine:p.line,line:r.line,previousTier:p.tier??null,tier:r.tier??null,eventStartsAt:r.eventStartsAt});
  before.delete(r.projectionId);}
 for(const p of before.values())out.removed.push({projectionId:p.projectionId,lastLine:p.line,eventStartsAt:p.eventStartsAt,startedBeforeObservation:Date.parse(p.eventStartsAt)<=Date.parse(at)});
 return out;
}
async function latest(a,title){const n=(await nextIndex(a,WATCH+title+"/index/"))-1;if(!n)return null;
 const ix=JSON.parse((await a.read(WATCH+title+"/index/"+n+".json")).toString());const cap=await a.read(ix.captureKey,{missingOk:true});
 return {...ix,rows:cap?JSON.parse(cap.toString()).rows:null};}
// Rotate the league order by half-hour slot so a rate limit late in the burst does not always drop the same titles.
const rotate=(leagues,t)=>{const k=Math.floor(t.getTime()/1800000)%leagues.length;return [...leagues.slice(k),...leagues.slice(0,k)];};
// Up to two retries per league and three per run (the 3-hourly collector needs 2 of 3 attempts on most runs;
// Dec 15 06:29Z a single retry still got 429 right after the sports :27 poll). Bounded so a poll stays a few minutes.
const MAX_LEAGUE_RETRIES=2,MAX_RUN_RETRIES=3;
const retryAfterMs=res=>{const h=Number(res.headers?.get?.("retry-after"));return Math.max(60000,Math.min(180000,Number.isFinite(h)&&h>0?h*1000:60000));};
async function watch(a,{client=fetch,now=()=>new Date(),pause=ms=>new Promise(r=>setTimeout(r,ms)),gapMs=20000,leagues=P.LEAGUES}={}){
 if(P.protectedWindow(now()))return {kind:"esports_new_prop_watch_v1",status:"skipped_protected_morning_window",requests:0,results:[]};
 const results=[];let requests=0,retries=0,stopped=null;const order=rotate(leagues,now());
 const get=l=>client(url(l.leagueId),{headers:{Accept:"application/json","User-Agent":"NHL-NFL-private-research-collector/1.0"},signal:AbortSignal.timeout(45000)});
 for(const [i,l] of order.entries()){
  if(stopped)break;if(i)await pause(gapMs);if(P.protectedWindow(now())){stopped="protected_window_reached";break;}
  requests++;let res;try{res=await get(l);}catch{results.push({title:l.title,status:"unavailable"});continue;}
  let tries=0,gone=false;
  while(res.status===429&&tries<MAX_LEAGUE_RETRIES&&retries<MAX_RUN_RETRIES){await pause(retryAfterMs(res));if(P.protectedWindow(now())){stopped="protected_window_reached";break;}
   tries++;requests++;retries++;try{res=await get(l);}catch{results.push({title:l.title,status:"unavailable"});gone=true;break;}}
  if(stopped)break;if(gone)continue;
  if([403,429].includes(res.status)){stopped="http_"+res.status;results.push({title:l.title,status:stopped});break;}
  if(!res.ok){results.push({title:l.title,status:"http_"+res.status});continue;}
  const body=Buffer.from(await res.arrayBuffer());let parsed;
  try{parsed=P.parse(JSON.parse(body.toString("utf8")),l.title);}catch(e){results.push({title:l.title,status:/^[a-z_]+$/.test(e.message)?e.message:"unparseable"});continue;}
  const at=now().toISOString(),fp=fingerprint(parsed.rows),prev=await latest(a,l.title);
  if(prev&&prev.fingerprint===fp){results.push({title:l.title,status:"unchanged",rows:parsed.rows.length});continue;}
  if(!parsed.rows.length&&!prev){results.push({title:l.title,status:"no_pregame_offers"});continue;}
  const c=pacific(new Date(at)),captureKey=P.PREFIX+c.date+"/"+c.hhmm+"-"+l.title+".json";
  const doc={kind:"restricted_partner_esports_offer_capture_v1",title:l.title,leagueId:l.leagueId,source:"partner-api.prizepicks.com",capturedAt:at,trigger:"new_prop_watch",
   sourceResponseSha256:createHash("sha256").update(body).digest("hex"),originalPlatformOffers:true,identityBoundToIndependentStats:false,rows:parsed.rows};
  try{await immutable(a,captureKey,Buffer.from(JSON.stringify(doc)+"\n"));}catch{results.push({title:l.title,status:"capture_key_taken"});continue;}
  const d=prev?.rows?diff(prev.rows,parsed.rows,at):null;
  const mv={kind:"restricted_partner_esports_line_movement_v1",title:l.title,observedAt:at,captureKey,previousCaptureKey:prev?.captureKey??null,previousObservedAt:prev?.at??null,
   baseline:!d,...(d??{baselineRows:parsed.rows.length})};
  const mkey=WATCH+l.title+"/movement/"+c.date+"/"+c.hhmm+".json";await immutable(a,mkey,Buffer.from(JSON.stringify(mv)+"\n"));
  await immutable(a,WATCH+l.title+"/index/"+(await nextIndex(a,WATCH+l.title+"/index/"))+".json",Buffer.from(JSON.stringify({captureKey,movementKey:mkey,fingerprint:fp,at})+"\n"));
  results.push({title:l.title,status:"changed_captured",key:captureKey,rows:parsed.rows.length,baseline:!d,firstSeen:d?.firstSeen.length??0,lineChanges:d?.changed.length??0,removed:d?.removed.length??0});
 }
 return {kind:"esports_new_prop_watch_v1",status:stopped?"stopped_"+stopped:"completed",requests,retries,order:order.map(l=>l.title),results,paidCredits:0,rawRowsPublished:0};
}
// Aggregate line movement for one title from the watch archive (counts and line deltas only).
async function movementSummary(a,title){
 const n=(await nextIndex(a,WATCH+title+"/index/"))-1,s={observations:n,baselines:0,firstSeen:0,lineChanges:0,up:0,down:0,meanAbsMove:0,leadMinutesFirstSeen:[]};let abs=0;
 for(let k=1;k<=n;k++){const ix=JSON.parse((await a.read(WATCH+title+"/index/"+k+".json")).toString());const m=JSON.parse((await a.read(ix.movementKey)).toString());
  if(m.baseline){s.baselines++;continue;}s.firstSeen+=m.firstSeen.length;for(const f of m.firstSeen)s.leadMinutesFirstSeen.push(f.leadMinutes);
  for(const c of m.changed)if(Number.isFinite(c.line)&&Number.isFinite(c.previousLine)&&c.line!==c.previousLine){s.lineChanges++;c.line>c.previousLine?s.up++:s.down++;abs+=Math.abs(c.line-c.previousLine);}}
 s.meanAbsMove=s.lineChanges?Math.round(abs/s.lineChanges*100)/100:null;const L=s.leadMinutesFirstSeen.sort((x,y)=>x-y);s.medianLeadMinutesFirstSeen=L.length?L[L.length>>1]:null;delete s.leadMinutesFirstSeen;
 return s;
}
if(require.main===module)(async()=>{
 const a=archiveFrom(process.env);
 if(process.argv[2]==="summary"){const out={};for(const l of P.LEAGUES)out[l.title]=await movementSummary(a,l.title);console.log(JSON.stringify(out));return;}
 const x=await watch(a);console.log(JSON.stringify(x));if(x.status==="stopped_http_429"||x.status==="stopped_http_403")process.exitCode=0;
})().catch(e=>{console.error(JSON.stringify({status:"esports_new_prop_watch_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={watch,diff,fingerprint,movementSummary,rotate,WATCH};
