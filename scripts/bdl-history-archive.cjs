"use strict";
const {gzipSync,gunzipSync}=require("node:zlib");
const {createHash}=require("node:crypto");
const {setTimeout:pause}=require("node:timers/promises");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex"),BASE="morning/bdl-history/v1",seasons=[2026,2025,2024,2023];
const OWNER_TRIAL_STOP=Date.parse("2026-12-08T03:00:00Z"),DAY=86400000;
const HOLD=BASE+"/owner-trial-dec2026-hold.json";
const RECOVERABLE_HOLD=/^source_http_(500|502|503|504)$/;
const pacificHour=x=>Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",hourCycle:"h23"}).format(x));
const protectedWindow=x=>{const h=pacificHour(x);return h>=5&&h<=10;};
const multi=require("../src/bdl-multisport-history.cjs"),aux=require("../src/bdl-auxiliary-history.cjs"),lab=require("../src/bdl-lab-research-benchmark.cjs");
const rowList=(p,d)=>p.aux?aux.rows(p,d):d.data;
const rowId=(p,x)=>p.aux?x.id:p.sport?multi.rowIdentity(p,x):x.id;
const int=x=>Number.isSafeInteger(x)&&x>0;
const pageKey=(p,i)=>BASE+"/"+p.id+"/page-"+String(i).padStart(5,"0")+".json";
function partition(kind,season,ids=[],type=null){
 if(!seasons.includes(season)||!["games","shots","defense","matchups","stats","lineups","tracking","shooting","lineupstats","advanced"].includes(kind)||!Array.isArray(ids)||ids.some(x=>!int(x))||ids.length>20)throw Error("partition_scope");
 if(kind==="lineups"&&season<2025)throw Error("lineup_history_unavailable");
 if(kind!=="games"&&!ids.length)throw Error("partition_requires_game_ids");
 if(kind==="defense"&&!["overall","2_pointers","3_pointers","less_than_6ft","less_than_10ft","greater_than_15ft"].includes(type))throw Error("defense_scope");
 if(kind==="tracking"&&!["passing","drives","possessions","rebounding","speeddistance","elbowtouch","posttouch","painttouch","catchshoot","pullupshot"].includes(type))throw Error("tracking_scope");
 if(kind==="shooting"&&!["defender_distance","dribbles","touch_time"].includes(type))throw Error("shooting_scope");
 const sorted=[...new Set(ids)].sort((a,b)=>a-b);if(sorted.length!==ids.length)throw Error("duplicate_game_scope");
 return {kind,season,ids:sorted,type,id:[season,kind,type??"all",sorted.length?sha(JSON.stringify(sorted)).slice(0,24):"season"].join("/")};
}
function urlFor(p,cursor){
 if(p.aux)return aux.route(p).url;
 if(p.sport)return multi.urlFor(p,cursor);
 const paths={games:"/nba/v1/games",shots:"/nba/v1/shot_charts",defense:"/nba/v1/stats/defense",matchups:"/nba/v1/matchups",stats:"/nba/v1/stats",tracking:"/nba/v1/stats/tracking",shooting:"/nba/v1/stats/shooting",lineupstats:"/nba/v1/lineup_stats",advanced:"/nba/v2/stats/advanced",lineups:"/nba/v1/lineups"};
 const u=new URL(paths[p.kind],"https://api.balldontlie.io");u.searchParams.set("per_page","100");
 if(p.kind==="games")u.searchParams.append("seasons[]",String(p.season));
 else for(const id of p.ids)u.searchParams.append(p.kind==="lineups"?"game_ids":"game_ids[]",String(id));
 if(p.type)u.searchParams.set("type",p.type);if(p.kind==="advanced")u.searchParams.set("period","0");if(cursor!==null)u.searchParams.set("cursor",String(cursor));return u;
}
function validate(p,doc,cursor){
 if(p.aux){if(cursor!==null)throw Error("cursor_invalid");aux.rows(p,doc);return null;}
 if(p.sport)return multi.validate(p,doc,cursor);
 if(!Array.isArray(doc.data)||doc.data.length>100||!doc.meta||typeof doc.meta!=="object")throw Error("page_schema");
 const next=doc.meta.next_cursor??null;
 if(next!==null&&(!int(next)||next===cursor||!doc.data.length))throw Error("cursor_invalid");
 const seen=new Set();
 for(const x of doc.data){
  if(!int(x.id)||seen.has(x.id))throw Error("row_id");seen.add(x.id);
  if(p.kind==="games"){if(x.season!==p.season)throw Error("season_mismatch");}
  else {const g=x.game_id??x.game?.id;if(!p.ids.includes(g))throw Error("game_scope_mismatch");}
  if(["tracking","shooting","defense"].includes(p.kind)&&(x.type!==p.type||!int(x.player_id)||!x.stats||typeof x.stats!=="object"))throw Error("advanced_scope");
  if(p.kind==="shots"&&(!int(x.player_id)||!int(x.team_id)||x.season!==p.season||typeof x.made!=="boolean"||![2,3].includes(x.shot_value)))throw Error("shot_scope");
 }
 return next;
}
function decode(p,b,i,cursor,prior){
 const e=JSON.parse(b);
 if(e.kind!=="bdl_archive_page_v1"||e.partition!==p.id||e.index!==i||e.cursor!==cursor||e.previousDigest!==prior||typeof e.observedAt!=="string"||!Number.isFinite(Date.parse(e.observedAt)))throw Error("archive_chain");
 const raw=gunzipSync(Buffer.from(e.gzipBase64,"base64"),{maxOutputLength:4000000});
 if(sha(raw)!==e.rawSha256)throw Error("archive_digest");
 const doc=JSON.parse(raw),next=validate(p,doc,cursor);
 if(next!==e.nextCursor||e.rows!==rowList(p,doc).length)throw Error("archive_metadata");return {doc,e,digest:sha(b)};
}
async function scan(archive,p,{visit=()=>{}}={}){
 let cursor=null,prior=null,i=0,rows=0,ids=new Set(),cursors=new Set();
 while(i<20000){const b=await archive.read(pageKey(p,i),{missingOk:true});if(!b)return {cursor,prior,i,rows,complete:false,ids,cursors};
  const q=decode(p,b,i,cursor,prior);for(const x of rowList(p,q.doc)){const id=rowId(p,x);if(ids.has(id))throw Error("duplicate_across_pages");ids.add(id);}
  await visit(q.doc,q.e,b);rows+=q.e.rows;prior=q.digest;cursor=q.e.nextCursor;i++;
  if(cursor===null)return {cursor,prior,i,rows,complete:true,ids,cursors};
  if(cursors.has(cursor))throw Error("cursor_cycle");cursors.add(cursor);
 }throw Error("partition_page_cap");
}
function accountEvidence(d,clock,{ownerTrialWindow=false}={}){
 const entries=Array.isArray(d?.data)?d.data:[];
 const known=(x,values)=>values.includes(x)?x:x==null?null:"unrecognized";
 const details=entries.slice(0,50).map(x=>({product:known(x?.sport,["nba","all_access_v3","nfl","nhl","cs2","valorant","dota2","lol"]),tier:known(x?.tier,["free","paid","paid_plus"]),status:known(x?.status,["active","trialing","past_due","canceled","incomplete","unpaid"]),conversion:known(x?.trial_conversion_status,["active","cancel_scheduled","converting","payment_pending","converted","cancelled","failed"]),cancelAtPeriodEnd:typeof x?.cancel_at_period_end==="boolean"?x.cancel_at_period_end:null,trialEndValid:typeof x?.trial_end==="string"&&Number.isFinite(Date.parse(x.trial_end)),trialFuture:typeof x?.trial_end==="string"&&Date.parse(x.trial_end)>clock()+120000}));
 const candidates=entries.filter(x=>["nba","all_access_v3"].includes(x?.sport)&&x.tier==="paid_plus"&&["trialing","active"].includes(x.status)&&["active","cancel_scheduled"].includes(x.trial_conversion_status)&&typeof x.trial_end==="string"&&Date.parse(x.trial_end)>clock()+120000);
 const valid=candidates.filter(x=>x.trial_conversion_status==="cancel_scheduled"&&x.cancel_at_period_end!==false);
 const temporary=ownerTrialWindow&&clock()<OWNER_TRIAL_STOP?entries.filter(x=>x?.sport==="all_access_v3"&&x.tier==="paid_plus"&&x.status==="trialing"&&x.trial_conversion_status==null&&x.cancel_at_period_end===false&&typeof x.trial_end==="string"&&Date.parse(x.trial_end)>clock()+DAY):[];
 const relevant=entries.filter(x=>["nba","all_access_v3"].includes(x?.sport)&&x.tier==="paid_plus"&&["active","trialing","past_due","unpaid","incomplete"].includes(x.status));
 const t=valid.length===1?valid[0]:null;
 const o=!t&&valid.length===0&&temporary.length===1&&relevant.length===1?temporary[0]:null;
 const selected=t??o;
 const stop=selected?Math.min(Date.parse(selected.trial_end)-DAY,ownerTrialWindow?OWNER_TRIAL_STOP:Infinity):NaN;
 const eligible=selected&&Number.isFinite(stop)&&clock()<stop;
 return {trial:eligible?{product:selected.sport,tier:selected.tier,endsAt:selected.trial_end,cancelScheduled:!!t,ownerTrialWindow:!!o,stopAt:new Date(stop).toISOString()}:null,diagnostic:{arrayPresent:Array.isArray(d?.data),count:entries.length,entries:details,eligibleCount:eligible?1:0,reason:eligible?(o?"owner_approved_trial_only":"verified"):valid.length>1?"ambiguous_trials":candidates.length?"cancellation_unverified":"no_eligible_trial"}};
}
async function readTrial(key,request,clock,ownerTrialWindow){
 return accountEvidence(await request(new URL("https://api.balldontlie.io/account/v1/subscriptions"),true),clock,{ownerTrialWindow});
}
async function collect({key,archive,client=fetch,wait=pause,clock=Date.now,maxRequests=8,ownerTrialWindow=false,protectMorning=false,labResearch=false,laneCaps=null,partitions=seasons.map(y=>partition("games",y))}){
 if(!key)throw Error("missing_secret");if(!Number.isInteger(maxRequests)||maxRequests<2||maxRequests>80)throw Error("request_cap");
 let requests=0,trial=null,accountDiagnostic=null;const results=[],laneUsed={},auxSkipped=[],historySkipped=[],held=new Map();let labResult=null;
 const request=async(u,bearer=false,rawResponse=false,{method="GET",body}={})=>{if(requests>=maxRequests)throw Error("request_cap");
  if(requests)await wait(16000);if((ownerTrialWindow&&clock()+20000>=OWNER_TRIAL_STOP)||(trial&&clock()+20000>=Date.parse(trial.stopAt)))throw Error("trial_deadline");
  if(protectMorning&&(protectedWindow(clock())||protectedWindow(clock()+20000)))throw Error("protected_morning_window");
  requests++;const resp=await client(u,{method,headers:{Authorization:bearer?"Bearer "+key:key,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!resp.ok)throw Error("source_http_"+resp.status);
  if(Number(resp.headers.get("content-length"))>4000000)throw Error("page_size");
  const raw=Buffer.from(await resp.arrayBuffer());if(raw.length>4000000)throw Error("page_size");return bearer&&!rawResponse?JSON.parse(raw):raw;
 };
 const summary=(status)=>({kind:"bdl_historical_archive_receipt_v1",status,requests,trial,accountDiagnostic,results,auxSkipped,historySkipped,labResult,rawRowsPublished:0,modelApproved:false});
 try{
  // Verify destination access before requesting provider data.
  await immutable(archive,BASE+"/destination-probe-v2.json",Buffer.from(JSON.stringify({kind:"bdl_archive_destination_fixture_v2",synthetic:true})+"\n"));
  const evidence=await readTrial(key,request,clock,ownerTrialWindow);trial=evidence.trial;accountDiagnostic=evidence.diagnostic;
  if(!trial||(!trial.cancelScheduled&&!trial.ownerTrialWindow))return summary("trial_or_cancellation_unverified");
  for(const p of partitions){
   const lane=p.aux?(p.kind==="lab_factors"?"LAB":"STORIES"):p.sport??"NBA";
   if(laneCaps&&(laneUsed[lane]??0)>=(laneCaps[lane]??0))continue;
   let holdKey=p.aux?BASE+"/aux-holds/"+p.id+".json":BASE+"/history-holds/"+lane+"/"+p.kind+"/"+(p.type??"all")+".json";
// Only the documented NFL missing-row-ID schema defect may be re-evaluated once.
// Preserve the original immutable hold and keep all HTTP/other schema denials blocked.
   if(p.sport==="NFL"&&p.kind==="stats"){
    const old=await archive.read(holdKey,{missingOk:true});
    if(!old||JSON.parse(old).status==="row_id")holdKey=holdKey.replace(/\.json$/,"-native-game-player-v2.json");
   }
   // Re-evaluate only a legacy Valorant page-schema hold after correcting the documented nonpaged response.
   // Do not reopen HTTP denials, final-status, identity, cursor, or other schema holds.
   if(p.sport==="VALORANT"&&p.kind==="map_stats"){
    const old=await archive.read(holdKey,{missingOk:true});
    if(!old||JSON.parse(old).status==="page_schema")holdKey=holdKey.replace(/\.json$/,"-nonpaged-v2.json");
   }
   if(!held.has(holdKey))held.set(holdKey,!!await archive.read(holdKey,{missingOk:true}));if(held.get(holdKey))continue;
   const s=await scan(archive,p);const record={partition:p.id,previousPages:s.i,newPages:0,rows:s.rows,complete:s.complete,lastDigest:s.prior};results.push(record);
   if(s.complete)continue;
   while(requests<maxRequests&&(!laneCaps||(laneUsed[lane]??0)<(laneCaps[lane]??0))){
    let raw,doc,next;
    laneUsed[lane]=(laneUsed[lane]??0)+1;
    try{raw=await request(urlFor(p,s.cursor),p.aux&&aux.route(p).bearer,true);doc=JSON.parse(raw);next=validate(p,doc,s.cursor);}
    catch(e){const optional=p.aux?["source_http_403","source_http_404","source_http_400","aux_schema"]:["source_http_403","source_http_404","source_http_400","game_scope_mismatch","match_date_scope","map_scope","advanced_scope","season_mismatch","shot_scope","row_id","page_schema","cursor_invalid"];if(!optional.includes(e.message))throw e;
     await immutable(archive,holdKey,Buffer.from(JSON.stringify({status:e.message,observedAt:new Date(clock()).toISOString()})+"\n"));held.set(holdKey,true);(p.aux?auxSkipped:historySkipped).push({partition:p.id,status:e.message,endpointHeld:!p.aux});break;}
    for(const x of rowList(p,doc)){const id=rowId(p,x);if(s.ids.has(id))throw Error("duplicate_across_pages");s.ids.add(id);}
    if(next!==null&&s.cursors.has(next))throw Error("cursor_cycle");
    const e={kind:"bdl_archive_page_v1",partition:p.id,index:s.i,cursor:s.cursor,nextCursor:next,previousDigest:s.prior,observedAt:new Date(clock()).toISOString(),rawSha256:sha(raw),rows:rowList(p,doc).length,gzipBase64:gzipSync(raw).toString("base64")};
    const bytes=Buffer.from(JSON.stringify(e)+"\n");s.prior=await immutable(archive,pageKey(p,s.i),bytes);s.i++;s.cursor=next;record.newPages++;record.rows+=rowList(p,doc).length;record.lastDigest=s.prior;
    if(next===null){record.complete=true;break;}s.cursors.add(next);
   }
   if(requests>=maxRequests)break;
  }
  if(labResearch&&trial.product==="all_access_v3"&&requests<maxRequests)labResult=await lab.run({archive,scan,request,immutable,remaining:()=>maxRequests-requests,clock});
  return summary("archive_checkpoint_verified");
 }catch(e){return summary(/^(source_http_\d+|trial_deadline|protected_morning_window|r2_[a-z_]+|request_cap|archive_[a-z_]+|page_[a-z_]+|cursor_[a-z_]+|duplicate_across_pages|immutable_readback_mismatch|game_scope_mismatch|match_date_scope|map_scope|advanced_scope|season_mismatch|shot_scope|row_id)$/.test(e.message)?e.message:"archive_collection_stopped");}
}
async function plan(archive){
 const out=[];
 // Schedules are the authoritative provider-ID discovery step, not official league IDs.
 for(const season of seasons){
  const p=partition("games",season),games=[];
  const s=await scan(archive,p,{visit:d=>{for(const g of d.data)if(g.status_state==="final"&&g.postseason===false&&g.postponed===false&&g.ist_stage!=="Championship")games.push(g.id);}});
  if(!s.complete){out.push(p);continue;}
  games.sort((a,b)=>a-b);
  for(let i=0;i<games.length;i+=20){const ids=games.slice(i,i+20);
   for(const kind of ["shots","stats","defense","matchups","tracking","shooting","lineupstats","advanced",...(season>=2025?["lineups"]:[])]){if(kind==="defense")for(const type of ["overall","2_pointers","3_pointers","less_than_6ft","less_than_10ft","greater_than_15ft"])out.push(partition(kind,season,ids,type));else if(kind==="tracking")for(const type of ["passing","drives","possessions","rebounding","speeddistance","elbowtouch","posttouch","painttouch","catchshoot","pullupshot"])out.push(partition(kind,season,ids,type));else if(kind==="shooting")for(const type of ["defender_distance","dribbles","touch_time"])out.push(partition(kind,season,ids,type));else out.push(partition(kind,season,ids));}
  }
 }
 // Finish schedules first, then collect complete game-scoped batches.
 const priority={games:0,stats:1,advanced:2,defense:3,shots:4,matchups:5,shooting:6,tracking:7,lineups:8,lineupstats:9};
 return out.sort((a,b)=>priority[a.kind]-priority[b.kind]);
}
function interleaveNba(parts,now){
 // Until the owner trial ends (2026-12-08T03:00Z), the classes the research needs come first (box scores with FGA/FTA/TOV/minutes, then
 // advanced usage inputs, then shot charts and defense zones alternating); remaining classes follow in fixed order once those are
 // complete (complete partitions cost no requests). Unlisted kinds sort last, never first.
 const fixed=["stats","advanced","lineups"],rot=["shots","defense"],tail=["matchups","shooting","tracking","lineupstats"];
 // Box scores (FGA/FTA/TOV/minutes) and advanced usage inputs are collected first and in full; shot charts and defense zones
 // alternate afterwards, so neither starves the other once the first two are complete.
 const r=Math.floor(now/1800000)%rot.length;
 const sequence=[...fixed,...rot.slice(r),...rot.slice(0,r),...tail];
 const rank=new Map(sequence.map((x,i)=>[x,i]));
 return [...parts].sort((a,b)=>(rank.get(a.kind)??99)-(rank.get(b.kind)??99));
}
// Every third actual half-hour, favor one current-season shot partition whose exact
// box partner is already complete. This consumes the existing NBA lane, never adds requests.
async function prioritizeNbaShotPair(parts,now,scanPart){
 if(Math.floor(now/1800000)%3!==0||parts.some(p=>p.kind==="games"))return parts;
 const candidates=parts.filter(p=>p.kind==="shots"&&p.season===2026).slice(0,8);
 let partialPair=null,readyShot=null;
 for(const shot of candidates){
  const box=partition("stats",shot.season,shot.ids);
  if(!parts.some(p=>p.id===box.id))continue;
  const pair=await scanPart(box),shotState=await scanPart(shot);
  if(pair.complete&&shotState.complete)continue;
  // Prefer finishing a pair that already has verified pages on BOTH sides,
  // or a shot partition with a box partner missing even its first page.
  // Order the incomplete exact pair together within the EXISTING NBA quota.
  if(pair.complete){if(shotState.rows>0)return [shot,...parts.filter(p=>p.id!==shot.id)];readyShot??=shot;continue;}
  if(shotState.complete||shotState.rows>0||pair.rows>0){
   const front=shotState.complete?[box]:[box,shot];
   const weight=(shotState.complete?8:0)+(shotState.rows>0?4:0)+(pair.rows>0?2:0);
   if(!partialPair||weight>partialPair.weight)partialPair={front,weight};
  }
 }
 const front=partialPair?.front??(readyShot?[readyShot]:[]);
 if(!front.length)return parts;
 const ids=new Set(front.map(p=>p.id));
 return [...front,...parts.filter(p=>!ids.has(p.id))];
}
async function claimBulkWindow(archive,{clock,trigger,runId,upstreamRun=null}){
 const at=clock();
 if(!["schedule","push","workflow_dispatch","workflow_run"].includes(trigger)||!/^\d+$/.test(runId??"")||
  trigger==="workflow_run"&&!/^\d+$/.test(upstreamRun??""))throw Error("untrusted_bulk_trigger");
 const slot=Math.floor(at/1800000),key=BASE+"/bulk-window-claims/"+slot+".json";
 const body=Buffer.from(JSON.stringify({kind:"bdl_bulk_window_claim_v1",actualAt:new Date(at).toISOString(),slot,trigger,runId,upstreamRun})+"\n");
 if(!await archive.putIfAbsent(key,body))return {claimed:false,slot};
 const retained=await archive.read(key);
 if(!retained||sha(retained)!==sha(body))throw Error("immutable_readback_mismatch");
 return {claimed:true,slot};
}
async function runWindow({archive,key,scheduled=false,clock=Date.now,client=fetch,wait=pause,maxRequests=scheduled?60:8,trigger="local",runId=null,upstreamRun=null}){
 if(clock()+20000>=OWNER_TRIAL_STOP)return {status:"trial_deadline",requests:0};
 if(protectedWindow(clock())||protectedWindow(clock()+20000))return {status:"protected_morning_window",requests:0};
 const priorHold=await archive.read(HOLD,{missingOk:true});
 // Bounded recovery from a transient server-side hold (HTTP 500, 502, 503, 504) only. One immutable claim per hold
 // record; the recovery run is capped at 8 requests and passes the normal fresh account and trial gates. Success needs
 // readback-verified new pages; any other outcome records a permanent failure for that hold. Access denials (401, 403),
 // rate limits (429) and integrity holds are never reopened.
 let recovery=null;
 if(priorHold){try{const h=JSON.parse(priorHold);if(h.kind==="bdl_trial_hold_v1"&&RECOVERABLE_HOLD.test(String(h.status))){
  const id=require("node:crypto").createHash("sha256").update(priorHold).digest("hex").slice(0,32),k=BASE+"/hold-recovery/"+id;
  if(await archive.read(k+"-failed.json",{missingOk:true}))return {status:"prior_collection_hold",holdReason:h.status,recovery:"exhausted",requests:0};
  if(await archive.read(k+"-cleared.json",{missingOk:true}))recovery={id,key:k,cleared:true};
  else if(await archive.putIfAbsent(k+"-claim.json",Buffer.from(JSON.stringify({kind:"bdl_hold_recovery_claim_v1",holdStatus:h.status,claimedAt:new Date(clock()).toISOString(),runId,trigger})+"\n")))recovery={id,key:k,cleared:false};
  else return {status:"prior_collection_hold",holdReason:h.status,recovery:"claimed_by_another_run",requests:0};
 }}catch{}}
 if(priorHold&&!recovery){let holdReason="unverified_hold_record";try{const h=JSON.parse(priorHold);if(h.kind==="bdl_trial_hold_v1"&&typeof h.status==="string"&&/^(source_http_\d{3}|trial_or_cancellation_unverified|archive_collection_stopped|request_cap|r2_[a-z_]+|archive_[a-z_]+|page_[a-z_]+|cursor_[a-z_]+|duplicate_across_pages|immutable_readback_mismatch|game_scope_mismatch|match_date_scope|map_scope|advanced_scope|season_mismatch|shot_scope|row_id)$/.test(h.status))holdReason=h.status;}catch{}return {status:"prior_collection_hold",holdReason,requests:0};}
 if(scheduled){const p=partition("games",2026),b=await archive.read(pageKey(p,0),{missingOk:true});
  if(!b||decode(p,b,0,null,null).e.rows===0)return {status:"pilot_readback_required",requests:0};
 }
 let claim=null;
 if(scheduled&&trigger!=="local"){
  claim=await claimBulkWindow(archive,{clock,trigger,runId,upstreamRun});
  if(!claim.claimed)return {status:"bulk_window_already_claimed",requests:0,trigger,upstreamRun,bulkWindow:claim.slot};
 }
 const nba=await plan(archive);
 const lanes=await Promise.all(["NHL","NFL",...multi.esports].map(sport=>multi.planSport(sport,(p,o)=>scan(archive,p,o))));
 // All lanes use ONE paced account/session, never concurrent provider calls.
 // The first non-scheduled main run tests one request per lane; scheduled runs reserve most for NBA.
 const auxiliary=await aux.plan(archive,scan);
 const laneCaps=scheduled?{NBA:48,NHL:3,NFL:3,CS2:1,VALORANT:1,DOTA2:1,LOL:1,LAB:1,STORIES:1}:{NBA:1,NHL:1,NFL:1,CS2:0,VALORANT:0,DOTA2:0,LOL:0,LAB:1,STORIES:1};
 // Reserve a slice for each major NBA data class once schedules are discovered.
 // A complete partition costs no API calls. The shared NBA lane still enforces its total cap.
 const pendingSchedules=nba.filter(p=>p.kind==="games");
 const rotatedNba=pendingSchedules.length?nba:interleaveNba(nba,clock());
 const orderedNba=await prioritizeNbaShotPair(rotatedNba,clock(),p=>scan(archive,p));
 const parts=[...orderedNba,...lanes.flatMap(x=>x.pending),...auxiliary.pending];
 const r=await collect({key,archive,client,wait,clock,partitions:parts,maxRequests:recovery&&!recovery.cleared?Math.min(maxRequests,8):maxRequests,ownerTrialWindow:true,protectMorning:true,laneCaps,labResearch:!(recovery&&!recovery.cleared)});
 r.coverageBeforeRun=lanes.map(x=>x.coverage);
 r.fullCoverageVerified=false;r.trigger=trigger;r.upstreamRun=upstreamRun;r.bulkWindow=claim?.slot??null;r.bulkMode=scheduled;
 if(recovery&&!recovery.cleared){
  const newPages=(r.results??[]).reduce((a,x)=>a+(x.newPages??0),0),ok=r.status==="archive_checkpoint_verified"&&newPages>0;
  await immutable(archive,recovery.key+(ok?"-cleared.json":"-failed.json"),Buffer.from(JSON.stringify({kind:"bdl_hold_recovery_result_v1",ok,status:r.status,newPages,requests:r.requests,at:new Date(clock()).toISOString()})+"\n"));
  r.recovery={ok,newPages};return r;
 }
 if(recovery&&recovery.cleared&&!["archive_checkpoint_verified","trial_deadline","protected_morning_window"].includes(r.status)){
  // A failure after a cleared recovery stops collection for good (the original hold record is immutable).
  await immutable(archive,recovery.key+"-failed.json",Buffer.from(JSON.stringify({kind:"bdl_hold_recovery_result_v1",ok:false,afterClear:true,status:r.status,at:new Date(clock()).toISOString()})+"\n"));
  return r;
 }
 if(!["archive_checkpoint_verified","trial_deadline","protected_morning_window"].includes(r.status)&&!priorHold){
  await immutable(archive,HOLD,Buffer.from(JSON.stringify({kind:"bdl_trial_hold_v1",status:r.status,observedAt:new Date(clock()).toISOString()})+"\n"));
 }
 return r;
}
if(require.main===module)(async()=>{const r=await runWindow({archive:archiveFrom(process.env),key:process.env.BALLDONTLIE,scheduled:process.env.BDL_SCHEDULED==="true",trigger:process.env.GITHUB_EVENT_NAME??"local",runId:process.env.GITHUB_RUN_ID??null,upstreamRun:process.env.BDL_FALLBACK_UPSTREAM??null});console.log(JSON.stringify(r));if(!["archive_checkpoint_verified","trial_deadline","protected_morning_window","pilot_readback_required","prior_collection_hold","bulk_window_already_claimed"].includes(r.status))process.exitCode=1;})().catch(()=>{console.error("BDL history stopped before verified archive");process.exitCode=1;});
module.exports={accountEvidence,partition,urlFor,validate,decode,scan,collect,plan,pageKey,seasons,runWindow,protectedWindow,interleaveNba,prioritizeNbaShotPair,claimBulkWindow};
