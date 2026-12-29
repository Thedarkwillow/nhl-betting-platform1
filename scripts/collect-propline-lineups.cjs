"use strict";
// Documented FREE lineups, injuries and current conventional sportsbook odds.
// Shared immutable quota ledger. Never access paid or redacted history/projection routes.
const {createHash}=require("node:crypto"),S=require("../src/propline-lineup-source.cjs");
const C=require("../src/propline-consensus.cjs");
const dt=Date.parse,H=3600000,now=()=>new Date().toISOString(),sha=b=>createHash("sha256").update(b).digest("hex"),bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),valid=x=>/^[a-f0-9]{64}$/.test(x??"");
const Q=15*60000,prefix="morning/propline-lineups-v1/",slot=(s,t)=>prefix+s+"/"+new Date(Math.floor(dt(t)/Q)*Q).toISOString().slice(0,16).replace("T","/").replace(":","/");
const endpoint=(s,kind="lineups")=>kind==="odds"?C.endpoint(s):"https://api.prop-line.com/v1/sports/"+S.sportKeys[s]+"/"+kind;
const captureSlot=(s,t,kind="lineups")=>kind==="lineups"?slot(s,t):slot(s,t).replace("propline-lineups-v1",kind==="odds"?"propline-sportsbook-odds-v1":"propline-injuries-v1");
const day=t=>new Date(dt(t)).toISOString().slice(0,10);
const protectedWindow=t=>{
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(dt(t))).map(x=>[x.type,x.value])),m=60*Number(p.hour)+Number(p.minute);
 return (m>=340&&m<=460)||(m>=520&&m<=640);
};
async function nflDocs(at){
 const {ROOT,readDocs}=require("./build-current-prop-nfl-rush-context.cjs"),d=new Date(dt(at)),year=d.getUTCFullYear()-(d.getUTCMonth()<2?1:0);
 return readDocs(ROOT,[year],{allowMissing:true,notAfter:at});
}
// Fixed, counts-only failure codes: no header value or provider body is
// logged or accepted as proof. Preserve the same numerical quota contract.
const quotaFailureReasons=new Set(["header_missing","header_not_integer","unexpected_daily_limit","invalid_quota_counts","quota_arithmetic_mismatch","reset_outside_window","reset_changed","usage_not_increased","remaining_not_decreased","utc_day_changed"]);
function inspectQuota(h,at){
 const values=["x-daily-limit","x-daily-used","x-daily-remaining","x-daily-reset"].map(k=>h.get(k));
 const fail=reason=>({value:null,reason});
 if(values.some(x=>x===null||x===undefined))return fail("header_missing");
 if(values.some(x=>!/^\d+$/.test(x)))return fail("header_not_integer");
 const [limit,used,left,reset]=values.map(Number);
 if(limit!==1000)return fail("unexpected_daily_limit");
 if(!Number.isSafeInteger(used)||!Number.isSafeInteger(left)||used<1||left<0)return fail("invalid_quota_counts");
 if(used+left!==limit)return fail("quota_arithmetic_mismatch");
 if(!(reset*1000>dt(at)&&reset*1000<=dt(at)+24*H))return fail("reset_outside_window");
 return {value:{limit,used,left,reset},reason:null};
}
function quota(h,at){return inspectQuota(h,at).value;}
function quotaFailure(check,prior,observedAt,started,checkDay){
 if(!check.value)return check.reason;
 if(prior&&check.value.reset!==prior.reset)return "reset_changed";
 // The provider does not count every free call: an identical, internally consistent receipt means zero usage, not an
 // unknown one. A receipt that shows less usage than before still stops the day (run 51868387664 held all lineups,
 // odds and tracking for 24 hours over one uncounted historical call).
 if(prior&&check.value.used<prior.used)return "usage_not_increased";
 if(prior&&check.value.left>prior.left)return "remaining_not_decreased";
 return checkDay&&day(observedAt)!==day(started)?"utc_day_changed":null;
}
function retainedQuotaFailure(raw){
 try{
  const doc=JSON.parse(raw),f=doc?.quotaFailure;
  if(doc.status==="free_quota_unverified"&&["NBA","NFL","NHL"].includes(f?.sport)&&["lineups","injuries","odds","historical_shot_rotation"].includes(f.sourceKind)&&quotaFailureReasons.has(f.reason))return {sport:f.sport,sourceKind:f.sourceKind,reason:f.reason};
 }catch{}
 return null;
}
// The retained marker always blocks, even if its contents cannot be
// classified. Report only fixed reasons and a validated marker clock; this
// is an archive read, not authorization to retry or release a hold.
function retainedHold(raw,scope,at){
 const unknown={scope,reason:"unclassified"};
 try{
  const doc=JSON.parse(raw),t=dt(doc?.observedAt);
  if(typeof doc?.observedAt!=="string"||!Number.isFinite(t)||!(t<=dt(at)))return unknown;
  const observedAt=new Date(t).toISOString();
  if(doc.observedAt!==observedAt&&doc.observedAt!==observedAt.replace(".000Z","Z"))return unknown;
  if(scope==="global_access"&&[401,403].includes(doc.status))return {scope,reason:"http_"+doc.status,observedAt};
  if(scope==="utc_day"&&day(observedAt)===day(at)){
   if(doc.status===429)return {scope,reason:"http_429",observedAt};
   if(doc.status==="free_quota_unverified")return {scope,reason:"free_quota_unverified",observedAt};
  }
 }catch{}
 return unknown;
}
// NBA's full slate can exceed the former 32 MiB cap. Bound that one
// existing response at 64 MiB, below the R2 whole-object 256 MB guard.
// The same request, markets, books and quota claim are not changed.
const payloadLimit=(sport,kind)=>kind==="odds"?(sport==="NBA"?64:32)*1024*1024:5e6;
async function boundedBody(response,limit){
 const declared=response.headers.get("content-length"),declaredBytes=declared!==null&&/^\d+$/.test(declared)&&Number.isSafeInteger(Number(declared))?Number(declared):null;
 const tooLarge=read=>Object.assign(Error("payload_too_large"),{payloadDeclaredBytes:declaredBytes,payloadReadBytes:read});
 if(declaredBytes!==null&&declaredBytes>limit){await response.body?.cancel?.().catch(()=>{});throw tooLarge(0);}
 if(!response.body?.getReader){const b=Buffer.from(await response.arrayBuffer());if(!b.length)throw Error("payload_empty");if(b.length>limit)throw tooLarge(b.length);return b;}
 const reader=response.body.getReader(),parts=[];let size=0;
 try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel().catch(()=>{});throw tooLarge(size);}parts.push(Buffer.from(value));}}
 finally{reader.releaseLock();}
 if(!size)throw Error("payload_empty");
 return Buffer.concat(parts,size);
}
async function collect(a,{clock=now,client=fetch,key=process.env.PROPLINE_API_KEY||process.env.PROPLINEAPI,identity=async at=>(await require("./current-independent-identity.cjs").read(a,at)).events,nfl=nflDocs,store=null,autoBootstrap=process.env.PROPLINE_AUTO_BOOTSTRAP==="1",includeInjuries=process.env.PROPLINE_INJURIES==="1",includeOdds=process.env.PROPLINE_CONSENSUS==="1",includeShotZones=process.env.PROPLINE_NBA_SHOT_ZONES==="1",earlyNBAInjuriesOnly=false}={}){
 const started=clock(),summary={status:"completed",requests:0,paidRequests:0,rawRowsPublished:0,sports:{},injuries:{}};
 // A separately opted-in early-only caller may not expand to another
 // endpoint if identity changes between planning and collection.
 if(earlyNBAInjuriesOnly){includeInjuries=true;includeOdds=false;includeShotZones=false;}
 const sports=earlyNBAInjuriesOnly?["NBA"]:Object.keys(S.sportKeys);
 if(includeOdds)summary.odds={};
 if(protectedWindow(started))return {...summary,status:"protected_window_skip"};
 if(!key)return {...summary,status:"credential_missing"};
 store??=require("./morning-board-identity-join.cjs").immutable;
 const deny=prefix+"source_access_hold.json",daily=prefix+"quota_hold/"+day(started)+".json";
 const accessHold=await a.read(deny,{missingOk:true});
 if(accessHold)return {...summary,status:"provider_hold",holdDiagnostics:retainedHold(accessHold,"global_access",started)};
 const held=await a.read(daily,{missingOk:true});
 if(held){const failure=retainedQuotaFailure(held);return {...summary,status:"provider_hold",holdDiagnostics:retainedHold(held,"utc_day",started),...(failure?{quotaFailure:failure}:{})};}
 const ledger=prefix+"quota/"+day(started),seedKey=ledger+"/operator-seed.json";
 // A dashboard-observed remaining count can authorize a bounded first call.
 // It is never a provider receipt and cannot establish production model approval.
 const seed={remaining:Number(process.env.PROPLINE_QUOTA_SEED_REMAINING),observedAt:process.env.PROPLINE_QUOTA_SEED_OBSERVED_AT};
 if(!await a.read(ledger+"/bootstrap/claim.json",{missingOk:true})&&Number.isSafeInteger(seed.remaining)&&seed.remaining>100&&seed.remaining<=1000&&dt(seed.observedAt)<=dt(started)&&dt(started)-dt(seed.observedAt)<=15*60000&&day(seed.observedAt)===day(started)){
  const b=bytes({kind:"operator_dashboard_quota_observation_v1",day:day(started),remaining:seed.remaining,observedAt:seed.observedAt,providerVerified:false});
  if(await a.putIfAbsent(seedKey,b)){const rb=await a.read(seedKey);if(!rb||sha(rb)!==sha(b))throw Error("quota_seed_readback");}
 }
 const existing=await a.read(seedKey,{missingOk:true});
 const bootstrapKey=ledger+"/bootstrap", bootstrapClaimKey=bootstrapKey+"/claim.json",bootstrapReceiptKey=bootstrapKey+"/response.json";
 let observation, priorQuota,index=0;
 if(existing){
  observation=JSON.parse(existing);
  if(observation.kind!=="operator_dashboard_quota_observation_v1"||observation.day!==day(started)||observation.providerVerified!==false||!Number.isSafeInteger(observation.remaining)||observation.remaining>1000||observation.remaining<=100||day(observation.observedAt)!==day(started)||!(dt(observation.observedAt)<=dt(started)))return {...summary,status:"quota_seed_invalid"};
  priorQuota={left:observation.remaining,used:1000-observation.remaining,reset:Date.parse(day(started)+"T00:00:00Z")/1000+86400};
 }else{
  // The provider documents /sports as free and every authenticated
  // successful response carries the actual UTC quota. One atomic daily
  // claim permits only one initial request: never guess remaining quota.
  // Do not retry a missing/invalid receipt or an unknown response.
  if(!autoBootstrap)return {...summary,status:"quota_seed_required"};
  let cb=await a.read(bootstrapClaimKey,{missingOk:true}),rb=await a.read(bootstrapReceiptKey,{missingOk:true});
  if(!cb){
   const eligible=await identity(started);
   if(!eligible.some(e=>sports.includes(e.sport)&&(!earlyNBAInjuriesOnly&&S.eligibleWindow(e,e.sport,started)||includeInjuries&&S.eligibleWindow(e,e.sport,started,"injuries"))))return {...summary,status:"no_upcoming_identity"};
   if(protectedWindow(clock())||day(clock())!==day(started))return {...summary,status:"protected_window_skip"};
   cb=bytes({kind:"free_provider_bootstrap_claim_v1",day:day(started),startedAt:clock(),endpoint:"https://api.prop-line.com/v1/sports"});
   if(!await a.putIfAbsent(bootstrapClaimKey,cb))return {...summary,status:"quota_bootstrap_conflict"};
   const cr=await a.read(bootstrapClaimKey);if(!cr||sha(cr)!==sha(cb))throw Error("quota_bootstrap_claim_readback");
   let response;try{summary.requests++;response=await client("https://api.prop-line.com/v1/sports",{headers:{"X-API-Key":key,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});}catch{return {...summary,status:"quota_bootstrap_transport_failed"};}
   const observedAt=clock();
   if(!response.ok){
    if([401,403].includes(response.status))await a.putIfAbsent(deny,bytes({status:response.status,observedAt}));
    if(response.status===429)await a.putIfAbsent(daily,bytes({status:response.status,observedAt}));
    return {...summary,status:"quota_bootstrap_http_"+response.status};
   }
   const checked=inspectQuota(response.headers,observedAt),q=checked.value,reason=quotaFailure(checked,null,observedAt,started,true);
   if(reason)return {...summary,status:"quota_bootstrap_unverified",quotaFailure:{sport:null,sourceKind:"bootstrap",reason}};
   rb=bytes({kind:"free_provider_bootstrap_receipt_v1",claimDigest:sha(cb),observedAt,quota:q});
   await store(a,bootstrapReceiptKey,rb);
  }
  if(!rb)return {...summary,status:"quota_bootstrap_prior_call_unverified"};
  const c=JSON.parse(cb),v=JSON.parse(rb),q=v.quota;
  if(c.kind!=="free_provider_bootstrap_claim_v1"||c.day!==day(started)||c.endpoint!=="https://api.prop-line.com/v1/sports"||
   v.kind!=="free_provider_bootstrap_receipt_v1"||v.claimDigest!==sha(cb)||q?.limit!==1000||!Number.isSafeInteger(q.used)||!Number.isSafeInteger(q.left)||q.used<1||q.left<0||q.used+q.left!==1000||q.reset!==Date.parse(day(started)+"T00:00:00Z")/1000+86400||!(dt(c.startedAt)<=dt(v.observedAt)&&dt(v.observedAt)<=dt(clock())))return {...summary,status:"quota_bootstrap_invalid"};
  priorQuota=q;summary.bootstrapQuotaRemaining=q.left;
 }
 // All workflow calls are serialized across sports and runs. Unknown in-flight
 // consumption halts the day (never reuse a missing or unverifiable receipt).
 while(index<900){
  const base=ledger+"/"+index,claim=await a.read(base+"/claim.json",{missingOk:true});if(!claim)break;
  const r=await a.read(base+"/response.json",{missingOk:true});if(!r)return {...summary,status:"quota_prior_call_unverified"};
  const v=JSON.parse(r),c=JSON.parse(claim);
  if(v.kind!=="provider_quota_readback_v1"||v.claimDigest!==sha(claim)||!Number.isSafeInteger(v.quota?.left)||!Number.isSafeInteger(v.quota?.used)||v.quota.limit!==1000||v.quota.left+v.quota.used!==1000||v.quota.used<priorQuota.used||v.quota.left>priorQuota.left||v.quota.reset!==priorQuota.reset||!(dt(c.startedAt)<=dt(v.observedAt)&&dt(v.observedAt)<=dt(started)))return {...summary,status:"quota_prior_call_unverified"};
  priorQuota=v.quota;index++;
 }
 if(index===900||priorQuota.left<=100)return {...summary,status:"daily_reserve"};
 if(observation&&index===0&&dt(started)-dt(observation.observedAt)>15*60000)return {...summary,status:"quota_seed_stale"};
 const games=await identity(started),docs=!earlyNBAInjuriesOnly&&games.some(e=>e.sport==="NFL")?await nfl(started):[];
 for(const kind of (earlyNBAInjuriesOnly?["injuries"]:["lineups",...(includeInjuries?["injuries"]:[]),...(includeOdds?["odds"]:[])]))for(const sport of sports){
  if(summary.status!=="completed"&&summary.status!=="source_schema_unverified")break;
  const results=kind==="lineups"?summary.sports:kind==="injuries"?summary.injuries:summary.odds;
  const before=clock(),k=captureSlot(sport,before,kind);if(protectedWindow(before)||day(before)!==day(started))break;
  if(!games.some(e=>S.eligibleWindow(e,sport,before,kind))){results[sport]={status:"no_upcoming_identity"};continue;}
  if(priorQuota.left<=100||index>=900){summary.status="daily_reserve";break;}
  if(!await a.putIfAbsent(k+"/claim.json",bytes({startedAt:before,source:"PropLine",sport,kind}))){results[sport]={status:"already_claimed"};continue;}
  const qk=ledger+"/"+index,claim=bytes({kind:"prop_line_quota_claim_v1",startedAt:before,sport,sourceKind:kind,priorRemaining:priorQuota.left});
  if(!await a.putIfAbsent(qk+"/claim.json",claim)){summary.status="quota_claim_conflict";break;}
  const cr=await a.read(qk+"/claim.json");if(!cr||sha(cr)!==sha(claim))throw Error("quota_claim_readback");
  let r;try{summary.requests++;r=await client(endpoint(sport,kind),{headers:{"X-API-Key":key,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});}catch{results[sport]={status:"transport_failed"};summary.status="source_transport_failed";break;}
  const observedAt=clock();
  if(!r.ok){
   results[sport]={status:"http_"+r.status};summary.status="provider_http_"+r.status;
   if([401,403].includes(r.status))await a.putIfAbsent(deny,bytes({status:r.status,observedAt}));
   if(r.status===429)await a.putIfAbsent(daily,bytes({status:r.status,observedAt}));
   break;
  }
  const checked=inspectQuota(r.headers,observedAt),nextQuota=checked.value,reason=quotaFailure(checked,priorQuota,observedAt,started,false);
  if(reason){
   summary.status="free_quota_unverified";summary.quotaFailure={sport,sourceKind:kind,reason};results[sport]={status:summary.status,reason};
   await a.putIfAbsent(daily,bytes({status:summary.status,observedAt,quotaFailure:summary.quotaFailure}));break;
  }
  await store(a,qk+"/response.json",bytes({kind:"provider_quota_readback_v1",claimDigest:sha(claim),observedAt,quota:nextQuota}));priorQuota=nextQuota;index++;
  let result,raw,parsed;
  try{
   // A whole NBA slate with seven books and alternate ladders can exceed
   // the earlier lineup-size guard. Keep a separate bounded odds limit.
   raw=await boundedBody(r,payloadLimit(sport,kind));
   try{parsed=JSON.parse(raw);}catch{throw Error("payload_invalid_json");}
   const lineup=kind==="odds"&&sport==="NBA"?await require("./read-propline-consensus.cjs").readLineupEvidence(a,k,observedAt):null;
   result=(kind==="lineups"?S.normalize:kind==="injuries"?S.normalizeInjuries:C.normalize)(parsed,sport,games,docs,observedAt,{lineup});
  }catch(e){results[sport]={status:"schema_unverified",reason:/^(payload_(too_large|empty|invalid_json)|propline_(odds_schema|schema|injury_schema))$/.test(e.message)?e.message:"payload_transport_or_contract",payloadBytes:raw?.length??null,...(e.message==="payload_too_large"?{payloadLimitBytes:payloadLimit(sport,kind),payloadDeclaredBytes:e.payloadDeclaredBytes??null,payloadReadBytes:e.payloadReadBytes??0}:{})};summary.status="source_schema_unverified";continue;}
  if(protectedWindow(clock()))break;
  const rows=result.rows.filter(x=>dt(clock())<dt(x.startAt)-900000);
  const sourceDigest=sha(raw);await store(a,k+"/raw-"+sourceDigest+".json",raw);
  if(protectedWindow(clock()))break;
  const doc={kind:kind==="lineups"?"restricted_propline_lineups_v1":kind==="injuries"?"restricted_propline_injuries_v1":"restricted_propline_sportsbook_odds_v1",sport,observedAt,sourceUrl:endpoint(sport,kind),sourceDigest,rows,quota:priorQuota,positiveParticipationVerified:false,sourceRights:"internal_modeling_only"};
  const b=bytes(doc),digest=sha(b);await store(a,k+"/"+digest+".json",b);
  const retainedAt=clock();if(protectedWindow(retainedAt)||!(dt(observedAt)<=dt(retainedAt)))break;
  await store(a,k+"/receipt.json",bytes({kind:kind==="lineups"?"restricted_propline_lineup_receipt_v1":kind==="injuries"?"restricted_propline_injury_receipt_v1":"restricted_propline_sportsbook_odds_receipt_v1",digest,retainedAt}));
  results[sport]={status:"readback_verified",payloadBytes:raw.length,sourceGames:result.sourceGames,sourcePlayers:result.sourcePlayers??null,matchedGames:result.matched,rows:rows.length,actionable:rows.filter(x=>x.kind&&x.kind!=="available"&&dt(retainedAt)<dt(x.startAt)-900000).length,expected:rows.filter(x=>x.providerStatus==="expected").length,explicitPregameRoster:rows.filter(x=>x.positivePregameRosterVerified===true).length,quotaRemaining:priorQuota.left,diagnostics:{...result.diagnostics,normalizedRows:result.rows.length,retainedPregameRows:rows.length}};
 }
 if(includeShotZones&&["completed","source_schema_unverified"].includes(summary.status)&&games.some(e=>e.sport==="NBA"&&dt(e.startAt)>dt(clock())+900000&&dt(e.startAt)<=dt(clock())+6*H)){
  // Same atomic ledger and reserve as the current board, with an explicit
  // URL allowlist of documented free historical endpoints.
  const request=async url=>{
   if(!/^https:\/\/api\.prop-line\.com\/v1\/sports\/basketball_nba\/(scores\?date_from=\d{4}-\d{2}-\d{2}&date_to=\d{4}-\d{2}-\d{2}|events\/\d+\/(plays|stats))$/.test(url))throw Error("historical_endpoint_denied");
   const before=clock();
   if(protectedWindow(before)||day(before)!==day(started)||index>=900||priorQuota.left<=100)throw Error("historical_quota_or_window");
   const qk=ledger+"/"+index,claim=bytes({kind:"prop_line_quota_claim_v1",startedAt:before,sport:"NBA",sourceKind:"historical_shot_rotation",priorRemaining:priorQuota.left});
   if(!await a.putIfAbsent(qk+"/claim.json",claim))throw Error("historical_quota_claim_conflict");
   const cr=await a.read(qk+"/claim.json");if(!cr||sha(cr)!==sha(claim))throw Error("historical_claim_readback");
   summary.requests++;
   let r;try{r=await client(url,{headers:{"X-API-Key":key,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});}catch{throw Error("historical_transport_failed");}
   const observedAt=clock();
   if(!r.ok){
    if([401,403].includes(r.status))await a.putIfAbsent(deny,bytes({status:r.status,observedAt}));
    if(r.status===429)await a.putIfAbsent(daily,bytes({status:r.status,observedAt}));
    throw Error("historical_http_"+r.status);
   }
   const checked=inspectQuota(r.headers,observedAt),q=checked.value,reason=quotaFailure(checked,priorQuota,observedAt,started,true);
   if(reason){
    summary.quotaFailure={sport:"NBA",sourceKind:"historical_shot_rotation",reason};
    await a.putIfAbsent(daily,bytes({status:"free_quota_unverified",observedAt,quotaFailure:summary.quotaFailure}));throw Error("historical_quota_unverified");
   }
   await store(a,qk+"/response.json",bytes({kind:"provider_quota_readback_v1",claimDigest:sha(claim),observedAt,quota:q}));priorQuota=q;index++;
   return boundedBody(r,8e6);
  };
  try{summary.nbaShotRotation=await require("./propline-nba-shot-rotation.cjs").collect(a,{request,store,clock,events:games,protectedWindow});}
  catch(e){summary.nbaShotRotation={status:"historical_source_unverified",reason:/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified"};}
 }
 return summary;
}
async function read(a,sport,at){
 // Most recent verified packet, including empty snapshots: never revive an
 // earlier confirmed starter when the source's newer snapshot removes them.
 // The bounded preceding claim slot can contain a still-fresh observation
 // and receipt after a quarter-hour rollover. Never extend 75-minute age.
 for(let i=0;i<=6;i++){
  const k=slot(sport,new Date(dt(at)-i*Q).toISOString()),rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;
  const r=JSON.parse(rb);
  // The same supersession rule applies to the standalone reader: a
  // malformed receipt must not be treated as a missing or late snapshot.
  if(!r||r.kind!=="restricted_propline_lineup_receipt_v1"||!valid(r.digest)||!Number.isFinite(dt(r.retainedAt)))throw Error("propline_lineup_receipt_invalid");
  if(!(dt(r.retainedAt)<=dt(at)&&dt(at)-dt(r.retainedAt)<=75*60000))continue;
  const b=await a.read(k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest)throw Error("propline_digest");
  const p=JSON.parse(b);if(p.kind!=="restricted_propline_lineups_v1"||p.sport!==sport||p.sourceUrl!==endpoint(sport)||!valid(p.sourceDigest)||p.positiveParticipationVerified!==false||!Array.isArray(p.rows)||!(dt(p.observedAt)<=dt(r.retainedAt)))throw Error("propline_contract");
  if(i===6){
   if(dt(at)-dt(p.observedAt)>75*60000)continue;
   const raw=await a.read(k+"/raw-"+p.sourceDigest+".json",{missingOk:true});
   if(!raw||sha(raw)!==p.sourceDigest)throw Error("propline_raw_digest");
  }
  return p.rows.filter(x=>x.sport===sport&&x.providerStatus==="confirmed"&&["out","available","nba_published_starter","nba_not_listed_starter","announced_qb","announced_starter","confirmed_goalie"].includes(x.kind)&&x.identityDigests?.length>=2&&x.identityDigests.every(valid)&&new Set(x.identityDigests).size>=2&&(sport!=="NFL"||valid(x.nflIdentityDigest))&&x.observedAt===p.observedAt&&dt(x.reportedAt)<=dt(x.observedAt)&&dt(r.retainedAt)<dt(x.startAt)-900000&&dt(at)<dt(x.startAt)-900000).map(x=>({...x,retainedAt:r.retainedAt,digest:r.digest}));
 }
 return [];
}
if(require.main===module)collect(require("./morning-board-identity-join.cjs").archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error("PropLine lineup source failed");process.exitCode=1;});
module.exports={collect,read,quota,protectedWindow,slot,boundedBody,payloadLimit};

