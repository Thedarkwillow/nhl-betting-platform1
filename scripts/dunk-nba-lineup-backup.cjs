"use strict";
// Independent NBA pregame fallback. Documented POST, two credits per date-wide call.
// No league endpoint, paid plan, retries, or raw public publication.
const {createHash}=require("node:crypto");
const dt=Date.parse,M=60000,Q=15*M,H=60*M,sha=b=>createHash("sha256").update(b).digest("hex");
const valid=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const URL="https://mcp.dunkapi.com/v1/get_starting_lineups";
const ROOT="morning/dunk-nba-lineup-backup-v1/",KIND="restricted_dunk_nba_lineups_v1";
const RECEIPT="restricted_dunk_nba_lineup_receipt_v1",CLAIM="restricted_dunk_nba_free_claim_v1",QUOTA="restricted_dunk_nba_free_quota_v1";
const et=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
const pt=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hourCycle:"h23",hour:"2-digit",minute:"2-digit"});
const day=t=>et.format(new Date(t)),slot=t=>ROOT+new Date(Math.floor(dt(t)/Q)*Q).toISOString().slice(0,16).replace("T","/").replace(":","/");
const team=x=>typeof x==="string"&&/^[A-Z]{2,4}$/.test(x)?(({NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",UTAH:"UTA",WSH:"WAS",PHO:"PHX",BRK:"BKN"})[x]??x):null;
const name=x=>typeof x==="string"?x.normalize("NFC").trim().replace(/\s+/g," ").toLowerCase():null;
const scalarId=x=>typeof x==="string"||typeof x==="number"&&Number.isSafeInteger(x)&&x>0;
const eid=x=>scalarId(x)&&/^\d{1,12}$/.test(String(x))&&Number(x)>0?String(x).replace(/^0+/,""):null;
const pid=x=>scalarId(x)&&/^[1-9]\d{0,12}$/.test(String(x))?String(x):null;
const clock=x=>typeof x==="string"&&/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x)?dt(x):NaN;
function protectedWindow(t){const p=Object.fromEntries(pt.formatToParts(new Date(t)).map(x=>[x.type,x.value]));const m=+p.hour*60+ +p.minute;return m>=350&&m<=460||m>=530&&m<=640;}
function current(events,at){return (events??[]).filter(e=>e.sport==="NBA"&&eid(e.eventId)&&e.teams?.length===2&&e.teams.every(t=>team(t?.code))&&e.teams.filter(t=>t.homeAway==="home").length===1&&e.teams.filter(t=>t.homeAway==="away").length===1&&team(e.teams[0].code)!==team(e.teams[1].code)&&Array.isArray(e.roster)&&Array.isArray(e.identityProofs)&&e.identityProofs.every(valid)&&new Set(e.identityProofs).size>=2&&clock(e.observedAt)<=dt(at)&&dt(at)-clock(e.observedAt)<=36*H&&clock(e.startAt)>dt(at)+15*M&&clock(e.startAt)<=dt(at)+6*H);}
function normalize(raw,events,at,date){
 const d=raw?.data;
 if(!d||d.date!==date||!Array.isArray(d.games)||d.games.length>20||d.count!==d.games.length)throw Error("dunk_lineup_schema");
 const stats={games:d.games.length,matchedGames:0,confirmedTeams:0,expectedTeams:0,heldTeams:0},rows=[];
 const targets=current(events,at);
 for(const g of d.games){
  if(!g||g.date!==date||!eid(g.nba_game_id)||!Number.isFinite(clock(g.starts_at))||!Array.isArray(g.teams)||g.teams.length!==2)continue;
  const matches=targets.filter(e=>eid(e.eventId)===eid(g.nba_game_id)&&clock(e.startAt)===clock(g.starts_at)&&day(clock(e.startAt))===date&&team(e.teams.find(t=>t.homeAway==="home")?.code)===team(g.home)&&team(e.teams.find(t=>t.homeAway==="away")?.code)===team(g.away));
  if(matches.length!==1||d.games.filter(x=>eid(x?.nba_game_id)===eid(g.nba_game_id)).length!==1)continue;
  const e=matches[0];stats.matchedGames++;
  const sides=e.teams.map(t=>team(t.code));
  if(new Set(g.teams.map(x=>team(x?.team))).size!==2||!g.teams.every(x=>sides.includes(team(x?.team))))continue;
  for(const t of g.teams){
   if(t.lineup_status==="Expected"){stats.expectedTeams++;continue;}
   const tm=team(t.team),sourceClock=clock(t.confirmed_at);
   // No backdating, late final, unverified dates or silently accepting an
   // undocumented nested player schema: retain raw only until identified.
   if(t.lineup_status!=="Confirmed"||!Number.isFinite(sourceClock)||sourceClock>dt(at)||dt(at)-sourceClock>75*M||sourceClock>=clock(e.startAt)-15*M||!Array.isArray(t.starters)||t.starters.length!==5){stats.heldTeams++;continue;}
   const bound=t.starters.map(p=>{
    // NBA native ID must be explicit; provider/ESPN IDs are not interchangeable.
    const id=pid(p?.nba_player_id),n=name(p?.player_name??p?.name);
    const found=e.roster.filter(x=>pid(x.playerId)===id&&team(x.team)===tm&&name(x.name)===n);
    return id&&n&&found.length===1&&e.roster.filter(x=>pid(x.playerId)===id).length===1?found[0]:null;
   });
   if(bound.some(x=>!x)||new Set(bound.map(x=>String(x.playerId))).size!==5){stats.heldTeams++;continue;}
   // Inactives are not accepted from this backup; never infer bench or
   // availability from absence in the published five.
   stats.confirmedTeams++;
   for(const p of bound)rows.push({sport:"NBA",eventId:String(e.eventId),startAt:e.startAt,team:tm,playerId:String(p.playerId),position:p.position??null,providerRole:"starter",providerStatus:"confirmed",kind:"nba_published_starter",role:"starter",positivePregameRosterVerified:true,positiveParticipationVerified:false,reportedAt:new Date(sourceClock).toISOString(),observedAt:at,identityDigests:e.identityProofs,source:"DunkAPI"});
  }
 }
 return {rows,stats};
}
const sameTeam=x=>JSON.stringify([String(x.eventId),dt(x.startAt),team(x.team)]);
// Primary evidence wins for the whole team: never splice different fives.
function fallback(primary,backup){
 const p=new Set(primary.filter(x=>x.providerStatus==="confirmed"&&!x.reportScope).map(sameTeam));
 const adverse=new Set(primary.filter(x=>["out","doubtful"].includes(x.kind)).map(x=>sameTeam(x)+"|"+x.playerId));
 const groups=new Map();for(const x of backup){const k=sameTeam(x);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x);}
 return [...groups].flatMap(([k,rs])=>!p.has(k)&&rs.length===5&&new Set(rs.map(x=>x.playerId)).size===5&&!rs.some(x=>adverse.has(k+"|"+x.playerId))?rs:[]);
}
async function read(a,at){
 // Newest immutable observation supersedes older evidence for the same
 // event, including an expected/held five. A later disjoint request does
 // not erase a timely confirmed five for another still-pregame event.
 const seenEvents=new Set(),rows=[];
 for(let i=0;i<6;i++){
  const k=slot(new Date(dt(at)-i*Q).toISOString()),rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;
  const r=JSON.parse(rb);
  if(r.kind!==RECEIPT||!valid(r.digest)||!valid(r.quotaDigest)||!Number.isFinite(clock(r.retainedAt)))throw Error("dunk_lineup_receipt");
  if(clock(r.retainedAt)>dt(at))continue;
  if(dt(at)-clock(r.retainedAt)>75*M)break;
  const qb=await a.read(k+"/quota.json");if(!qb||sha(qb)!==r.quotaDigest)throw Error("dunk_lineup_quota_digest");
  const q=JSON.parse(qb);if(q.kind!==QUOTA||![0,2].includes(q.creditsUsed)||!Number.isSafeInteger(q.creditsRemaining)||q.creditsRemaining<0||q.creditsRemaining>500||!(clock(q.observedAt)<=clock(r.retainedAt)))throw Error("dunk_lineup_quota_contract");
  const b=await a.read(k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest)throw Error("dunk_lineup_digest");
  const p=JSON.parse(b);if(p.kind!==KIND||p.sourceUrl!==URL||!valid(p.sourceDigest)||!Array.isArray(p.events)||p.positiveParticipationVerified!==false||!(clock(p.observedAt)<=clock(r.retainedAt))||slot(p.observedAt)!==k)throw Error("dunk_lineup_packet");
  const raw=await a.read(k+"/raw-"+p.sourceDigest+".json");if(!raw||sha(raw)!==p.sourceDigest)throw Error("dunk_lineup_raw_digest");
  const result=normalize(JSON.parse(raw),p.events,p.observedAt,p.date);
  if(JSON.stringify(result.rows)!==JSON.stringify(p.rows))throw Error("dunk_lineup_replay_mismatch");
  const ids=p.events.map(e=>eid(e?.eventId));
  if(ids.some(id=>!id))throw Error("dunk_lineup_event_contract");
  rows.push(...result.rows.filter(x=>!seenEvents.has(eid(x.eventId))&&dt(at)<clock(x.startAt)-15*M&&clock(r.retainedAt)<clock(x.startAt)-15*M&&dt(at)-clock(x.reportedAt)<=75*M).map(x=>({...x,retainedAt:r.retainedAt,digest:r.digest})));
  for(const id of ids)seenEvents.add(id);
 }
 return rows;
}
// An owner-confirmed remaining FREE allowance for this calendar month, with
// no paid wallet or paid plan. At most four two-credit date-wide calls/day;
// atomically reserve both daily and monthly credits even on uncertain responses.
function approved(env,at){return env.NBA_DUNK_LINEUPS_FREE_ONLY_CONFIRMED==="1"&&env.NBA_DUNK_LINEUPS_FREE_MONTH===day(dt(at)).slice(0,7)&&/^\d+$/.test(env.NBA_DUNK_LINEUPS_FREE_REMAINING??"")&&Number(env.NBA_DUNK_LINEUPS_FREE_REMAINING)>=2&&Number(env.NBA_DUNK_LINEUPS_FREE_REMAINING)<=500;}
// Automatic fallback is justified by a retained primary access/quota hold,
// OR by an actual recent primary expected-five receipt for this exact game.
// A successful primary request can still lack confirmed starters. Absence,
// stale or partial expected lineups are not evidence of a missing five.
async function primaryFallbackReason(a,events,at){
 const base="morning/propline-lineups-v1/",utc=at.slice(0,10);
 const [global,daily]=await Promise.all([a.read(base+"source_access_hold.json",{missingOk:true}),a.read(base+"quota_hold/"+utc+".json",{missingOk:true})]);
 const holds=[global,daily].filter(Boolean).map(x=>JSON.parse(x));
 if(holds.some(x=>clock(x.observedAt)<=dt(at)&&([401,403].includes(x.status)||["free_quota_unverified",429].includes(x.status)&&x.observedAt.slice(0,10)===utc)))return "primary_verified_hold";
 const projectedRows=[],diagnostics={};
 const primary=await require("./role-propline-archive-reader.cjs").readPrimaryLineups(a,"NBA",at,{diagnostics,projectedRows});
 if(diagnostics.propLineLineupReceiptVerified!==1)return null;
 const confirmed=new Set(primary.filter(x=>x.providerStatus==="confirmed"&&!x.reportScope).map(sameTeam));
 for(const e of current(events,at)){
  if(clock(e.startAt)-dt(at)>45*M||clock(e.startAt)-dt(at)<19*M)continue;
  for(const t of e.teams){
   const tm=team(t.code),k=sameTeam({eventId:e.eventId,startAt:e.startAt,team:tm});
   if(confirmed.has(k))continue;
   const rows=projectedRows.filter(x=>sameTeam(x)===k&&clock(x.observedAt)>=clock(e.startAt)-32*M&&clock(x.retainedAt)<=dt(at)&&dt(at)-clock(x.retainedAt)<=15*M);
   if(rows.length!==5||new Set(rows.map(x=>String(x.playerId))).size!==5||new Set(rows.map(x=>x.digest)).size!==1||!valid(rows[0].digest))continue;
   if(rows.every(x=>{const id=pid(x.playerId);return id!==null&&e.roster.filter(p=>pid(p.playerId)===id).length===1&&e.roster.some(p=>pid(p.playerId)===id&&team(p.team)===tm);}))return "primary_expected_five";
  }
 }
 return null;
}
async function collect(a,{clock:now=()=>new Date().toISOString(),env=process.env,client=fetch,events=null,primary=null,protect=protectedWindow,requirePrimaryEvidence=false}={}){
 const at=now(),out={status:"not_attempted",requests:0,maxFreeCreditsReserved:0,paidRequests:0,rawRowsPublished:0};
 if(protect(dt(at)))return {...out,status:"protected_window_skip"};
 if(!approved(env,at)||!env.NBA_DUNKAPI_API_KEY)return {...out,status:"free_allowance_or_credential_unverified"};
 events??=(await require("./current-independent-identity.cjs").read(a,at)).events;
 const near=current(events,at).filter(e=>clock(e.startAt)-dt(at)<=(requirePrimaryEvidence?21:45)*M&&clock(e.startAt)-dt(at)>=19*M&&day(clock(e.startAt))===day(dt(at)));
 if(!near.length)return {...out,status:"no_near_verified_nba_events"};
 // The shared role-source workflow calls collect directly, unlike runNear.
 // Require the same verified primary trigger before any free reservation;
 // an earlier ordinary role prewarm must not bypass the T-21 backup window.
 if(requirePrimaryEvidence){
  let triggerReason;try{triggerReason=await primaryFallbackReason(a,near,at);}catch{return {...out,status:"primary_evidence_read_failed"};}
  if(!triggerReason)return {...out,status:"primary_hold_not_verified"};
  out.triggerReason=triggerReason;
 }
 primary??=await require("./role-propline-archive-reader.cjs").readPrimaryLineups(a,"NBA",at).catch(()=>null);
 if(primary===null)return {...out,status:"primary_lineup_read_failed"};
 const existing=await read(a,at).catch(()=>null);if(existing===null)return {...out,status:"backup_archive_read_failed"};
 const seen=new Set([...primary,...existing].filter(x=>x.providerStatus==="confirmed"&&!x.reportScope).map(sameTeam));
 if(near.every(e=>e.teams.every(t=>seen.has(sameTeam({eventId:e.eventId,startAt:e.startAt,team:t.code})))))return {...out,status:"primary_or_backup_already_covers"};
 const date=day(dt(at)),k=slot(at),budgetRoot=ROOT+"budget-month/"+date.slice(0,7);
 const automaticStillTimely=t=>!requirePrimaryEvidence||near.every(e=>clock(e.startAt)-dt(t)>=19*M);
 if(!automaticStillTimely(now()))return {...out,status:"primary_trigger_window_elapsed"};
 if(await a.read(budgetRoot+"/hold.json",{missingOk:true}))return {...out,status:"unverified_free_quota_hold"};
 if(!await a.putIfAbsent(k+"/claim.json",bytes({kind:CLAIM,at,date,maxFreeCredits:2})))return {...out,status:"slot_already_claimed"};
 let reserved=false;
 for(let i=0;i<4;i++){if(await a.putIfAbsent(ROOT+"budget/"+date+"/"+i+".json",bytes({kind:CLAIM,at,date,slot:k,maxFreeCredits:2}))){reserved=true;break;}}
 if(!reserved)return {...out,status:"daily_free_budget_exhausted"};
 let monthly=null;const limit=Math.min(124,Math.floor(Number(env.NBA_DUNK_LINEUPS_FREE_REMAINING)/2));
 for(let i=0;i<limit;i++){
  const mk=budgetRoot+"/"+i,b=bytes({kind:CLAIM,at,date,slot:k,maxFreeCredits:2});
  if(await a.putIfAbsent(mk+".json",b)){monthly={mk,digest:sha(b)};break;}
  // A prior reservation without a verified provider outcome might still be
  // in flight or have charged. Do not skip ahead to another budget token.
  const [c,r]=await Promise.all([a.read(mk+".json"),a.read(mk+".response.json",{missingOk:true})]);
  let q;try{q=JSON.parse(r??"null");}catch{}
  if(!c||q?.kind!==QUOTA||q.claimDigest!==sha(c)||![0,2].includes(q.creditsUsed)||!Number.isSafeInteger(q.creditsRemaining)||q.creditsRemaining<2||q.creditsRemaining>500||!(clock(q.observedAt)<=dt(at)))return {...out,status:"prior_free_quota_unverified_or_depleted"};
 }
 if(!monthly)return {...out,status:"monthly_free_budget_exhausted"};
 const beforeRequest=now();
 if(protect(dt(beforeRequest))||day(dt(beforeRequest))!==date||slot(beforeRequest)!==k||!automaticStillTimely(beforeRequest))return {...out,status:"clock_changed_after_reservation",maxFreeCreditsReserved:2};
 out.requests=1;out.maxFreeCreditsReserved=2;
 const hold=async reason=>{try{await a.putIfAbsent(budgetRoot+"/hold.json",bytes({kind:"restricted_dunk_free_quota_hold_v1",observedAt:now(),reason}));}catch{}return {...out,status:reason};};
 try{
  const response=await client(URL,{method:"POST",headers:{"x-api-key":env.NBA_DUNKAPI_API_KEY,Accept:"application/json","Content-Type":"application/json"},redirect:"error",signal:AbortSignal.timeout(15000),body:JSON.stringify({date})});
  if(!response.ok)return hold("provider_http_"+response.status);
  const used=response.headers?.get("x-credits-used"),remaining=response.headers?.get("x-credits-remaining");
  if(!/^(0|2)$/.test(used??"")||!/^\d+$/.test(remaining??"")||Number(remaining)>500)return hold("free_quota_response_unverified");
  const quota=bytes({kind:QUOTA,observedAt:now(),claimDigest:monthly.digest,creditsUsed:Number(used),creditsRemaining:Number(remaining)});
  const quotaDigest=sha(quota);if(!await a.putIfAbsent(k+"/quota.json",quota)||!quota.equals(await a.read(k+"/quota.json"))||!await a.putIfAbsent(monthly.mk+".response.json",quota)||!quota.equals(await a.read(monthly.mk+".response.json")))return hold("free_quota_readback_unverified");
  out.actualFreeCreditsUsed=Number(used);out.reportedRemainingCredits=Number(remaining);
  if(Number(remaining)<2)await a.putIfAbsent(budgetRoot+"/hold.json",bytes({kind:"restricted_dunk_free_quota_hold_v1",observedAt:now(),reason:"insufficient_remaining_credits"}));
  if(Number(response.headers?.get("content-length")??0)>2e6)return {...out,status:"response_too_large"};
  const raw=Buffer.from(await response.arrayBuffer());if(raw.length>2e6)return {...out,status:"response_too_large"};
  const observedAt=now();if(slot(observedAt)!==k||protect(dt(observedAt)))return {...out,status:"response_clock_changed"};
  const normalized=normalize(JSON.parse(raw),near,observedAt,date);
  const sourceDigest=sha(raw),packet=bytes({kind:KIND,sourceUrl:URL,sourceDigest,date,observedAt,events:near,rows:normalized.rows,positiveParticipationVerified:false}),digest=sha(packet);
  for(const [key,b] of [[k+"/raw-"+sourceDigest+".json",raw],[k+"/"+digest+".json",packet]]){
   await a.putIfAbsent(key,b);const got=await a.read(key);if(!got||!b.equals(got))throw Error("dunk_lineup_readback");
  }
  const retainedAt=now();if(slot(retainedAt)!==k||protect(dt(retainedAt))||!near.some(e=>dt(retainedAt)<clock(e.startAt)-15*M))return {...out,status:"receipt_cutoff"};
  const rb=bytes({kind:RECEIPT,digest,retainedAt,quotaDigest});
  if(!await a.putIfAbsent(k+"/receipt.json",rb)||!rb.equals(await a.read(k+"/receipt.json")))throw Error("dunk_lineup_receipt_readback");
  return {...out,status:"backup_readback_verified",...normalized.stats,rows:normalized.rows.length,admittedRows:normalized.rows.filter(x=>dt(retainedAt)<clock(x.startAt)-15*M).length};
 }catch{return hold("request_attempted_outcome_unverified");}
}
async function runNear(a,{now=()=>Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),env=process.env,identity=null,pull=collect,requireHold=env.GITHUB_EVENT_NAME==="workflow_run"}={}){
 const initial=new Date(now()).toISOString(),out={status:"not_attempted",requests:0,paidRequests:0,freeCreditsReserved:0,pulls:[]};
 if(protectedWindow(now()))return {...out,status:"protected_window_skip"};
 if(!approved(env,initial)||!env.NBA_DUNKAPI_API_KEY)return {...out,status:"free_allowance_or_credential_unverified"};
 identity??=async at=>(await require("./current-independent-identity.cjs").read(a,at)).events;
 // The ordinary primary near-game pull targets 24 minutes before tipoff.
 // Delay backup until 21 minutes before tipoff, then look for a fresh
 // verified primary receipt. Existing 19-minute request and 15-minute
 // readback boundaries, free-only budget and primary precedence remain.
 const stop=now()+50*M,done=new Set();
 let missingPrimaryEvidence=false;
 while(now()<stop&&!protectedWindow(now())){
  const at=new Date(now()).toISOString(),events=await identity(at);
  const next=current(events,at).filter(e=>!done.has(dt(e.startAt))&&dt(e.startAt)-now()>=19*M&&Math.max(now(),dt(e.startAt)-21*M)<stop).sort((a,b)=>dt(a.startAt)-dt(b.startAt))[0];
  if(!next)break;const when=Math.max(now(),dt(next.startAt)-21*M);
  if(protectedWindow(when))break;if(when>now())await sleep(when-now());
  done.add(dt(next.startAt));
  if(protectedWindow(now())||now()>stop)break;
  let currentAt=new Date(now()).toISOString(),fresh=await identity(currentAt);
  let triggerReason="manual";
  if(requireHold){
   const check=()=>primaryFallbackReason(a,fresh.filter(e=>dt(e.startAt)===dt(next.startAt)),currentAt);
   try{
    triggerReason=await check();
    // A primary source request may be complete but its immutable readback
    // can arrive slightly after T-21. One archive-only recheck at T-20
    // leaves the original T-19 request and T-15 receipt deadlines intact.
    const recheckAt=dt(next.startAt)-20*M;
    if(!triggerReason&&now()<recheckAt&&recheckAt<stop&&!protectedWindow(recheckAt)){
     await sleep(recheckAt-now());
     if(protectedWindow(now())||now()>=stop||now()>dt(next.startAt)-19*M)break;
     currentAt=new Date(now()).toISOString();fresh=await identity(currentAt);
     triggerReason=await check();
    }
   }catch{return {...out,status:"primary_evidence_read_failed"};}
   if(!triggerReason){missingPrimaryEvidence=true;continue;}
  }
  const r=await pull(a,{clock:()=>new Date(now()).toISOString(),env,events:fresh});
  out.pulls.push({...r,triggerReason});out.requests+=r.requests??0;out.freeCreditsReserved+=r.maxFreeCreditsReserved??0;
 }
 return {...out,status:out.pulls.length?"backup_attempts_completed":missingPrimaryEvidence?"primary_hold_not_verified":"no_near_verified_nba_events"};
}
if(require.main===module)runNear(require("./morning-board-identity-join.cjs").archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error("NBA backup failed closed");process.exitCode=1;});
module.exports={normalize,read,collect,fallback,approved,slot,protectedWindow,runNear,primaryFallbackReason};

