"use strict";
const fs=require("node:fs"),path=require("node:path"),{spawnSync}=require("node:child_process");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {verifiedMap}=require("./esports-prospective-archive.cjs");
const root="morning/esports-paper/v1/datasportsapi",date=x=>x.slice(0,10),now=()=>new Date().toISOString();
const day=(x,i)=>date(new Date(Date.parse(x)-i*86400000).toISOString());
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),dt=Date.parse,bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const read=async(a,k)=>{const b=await a.read(k,{missingOk:true});return b?JSON.parse(b):null;};
function validate(d){
 if(d?.kind!=="datasportsapi_restricted_game_archive_v1"||d.source!=="DataSportsAPI"||d.publicRedistributionAllowed!==false||
  !Number.isFinite(dt(d.observedAt))||d.report?.paidEndpointsCalled!==0||!Array.isArray(d.rows)||d.rows.length>1000||
  !Array.isArray(d.pendingLineups))throw Error("invalid_provider_archive");
 return d;
}
async function persist(a,raw,clock){
 if(!Buffer.isBuffer(raw)||raw.length>8e6)throw Error("archive_bound");
 const d=validate(JSON.parse(raw)),t=clock(),dayKey=root+"/"+date(d.observedAt),k=sha(raw);
 if(!(dt(d.observedAt)<=dt(t))||date(d.observedAt)!==date(t))throw Error("archive_clock");
 await immutable(a,dayKey+"/"+k+".json",raw);
 const receipt={kind:"datasportsapi_restricted_receipt_v1",sha256:k,readbackAt:clock()};
 await immutable(a,dayKey+"/receipt.json",bytes(receipt));
 return {status:"restricted_provider_readback",games:d.rows.length,playerRows:d.rows.reduce((s,r)=>s+(r.players?.length??0),0),digest:k,rawRowsPublished:0,paidRequests:0};
}
async function recent(a,t){
 const out=[];
 for(let i=0;i<14;i++){
  const k=root+"/"+day(t,i),r=await read(a,k+"/receipt.json");
  if(!r)continue;
  if(r.kind!=="datasportsapi_restricted_receipt_v1"||!digest(r.sha256)||!Number.isFinite(dt(r.readbackAt))||dt(r.readbackAt)>dt(t))throw Error("invalid_provider_receipt");
  const b=await a.read(k+"/"+r.sha256+".json");
  if(!Buffer.isBuffer(b)||b.length>8e6||sha(b)!==r.sha256)throw Error("provider_digest");
  const d=validate(JSON.parse(b));if(date(d.observedAt)!==day(t,i)||dt(d.observedAt)>dt(r.readbackAt))throw Error("provider_clock");
  out.push({doc:d,digest:r.sha256,knownAt:r.readbackAt,raw:b});
 }
 return out;
}
function qualified(native,review,reviewDigest,at){
 if(review?.kind!=="datasportsapi_independent_map_review_v1"||review.sourceAuthorized!==true||
   review.independentReviewVerified!==true||!digest(reviewDigest)||!digest(review.nativeArchiveDigest)||
   !digest(review.sourceDocumentSha256)||review.sourceDocumentSha256===review.nativeArchiveDigest||
   !Array.isArray(review.rows)||review.rows.length>10000||!(dt(review.reviewedAt)<=dt(at)))return null;
 const n=native.find(x=>x.digest===review.nativeArchiveDigest);
 if(!n||dt(n.knownAt)>dt(review.reviewedAt))return null;
 const rows=[],seen=new Set();
 for(const r of review.rows){
  const x=r.map;
  if(!verifiedMap(x)||x.sourceDocumentSha256!==review.sourceDocumentSha256||dt(x.observedAt)>dt(review.reviewedAt)||
   ![r.rosterEvidenceSha256,r.eventEvidenceSha256,r.ordinalEvidenceSha256].every(k=>digest(k)&&k!==n.digest&&k!==reviewDigest))continue;
  const maps=n.doc.rows.filter(g=>g.title===x.title&&String(g.providerFixtureId)===r.providerFixtureId&&String(g.providerGameId)===r.providerGameId&&g.providerCompleted===true&&g.mapOrdinal===x.mapIndex&&dt(g.startsAt)===dt(x.startAt)&&dt(g.startsAt)+1000*g.durationSeconds===dt(x.endAt));
  if(maps.length!==1)continue;
  const ps=maps[0].players.filter(p=>String(p.providerPlayerId)===r.providerPlayerId&&String(p.providerTeamId)===r.providerTeamId);
  if(ps.length!==1)continue;
  const p=ps[0],stats={kills:p.kills,deaths:p.deaths,assists:p.assists,headshotKills:p.headshots,lastHits:p.last_hits,creepScore:p.creep_score};
  const entries=Object.entries(x.stats);
  if(!entries.length||!entries.every(([k,v])=>Number.isSafeInteger(stats[k])&&stats[k]===v))continue;
  const k=JSON.stringify([x.title,x.seriesId,x.mapIndex,x.playerId]);if(seen.has(k))return null;seen.add(k);rows.push(x);
 }
 return rows.length?{kind:"authorized_esports_map_statistics_v1",sourceAuthorized:true,independentReviewVerified:true,sourceDocumentSha256:review.sourceDocumentSha256,nativeArchiveDigest:n.digest,reviewDigest,rows}:null;
}
async function reviewed(a,clock){
 const t=clock(),native=await recent(a,t),m=await read(a,root+"/reviews/latest.json"),packets=[];
 const report={nativeArchives:native.length,nativeGames:native.reduce((s,x)=>s+x.doc.rows.length,0),reviewedMapRows:0,status:"missing_independent_review_manifest"};
 if(!m)return {report,packets};
 if(m.kind!=="datasportsapi_independent_map_review_index_v1"||!Array.isArray(m.sha256)||m.sha256.length>30||!m.sha256.every(digest)||new Set(m.sha256).size!==m.sha256.length)throw Error("invalid_review_manifest");
 const {retain}=require("./esports-paper-input-bridge.cjs");
 for(const k of m.sha256){
  const b=await a.read(root+"/reviews/"+k+".json");if(!Buffer.isBuffer(b)||b.length>8e6||sha(b)!==k)throw Error("review_digest");
  const p=qualified(native,JSON.parse(b),k,t);if(!p)continue;
  packets.push(await retain(a,"maps",p,clock));report.reviewedMapRows+=p.rows.length;
 }
 report.status=packets.length?"reviewed_provider_history_connected":"no_qualified_independent_map_review";
 return {report,packets};
}
async function run(a,env,clock=now){
 const t=clock(),old=await recent(a,t);
 if(env.GITHUB_EVENT_NAME!=="schedule"||env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_RUN_ATTEMPT!=="1")
  return {status:"readback_only",nativeArchives:old.length,requests:0,paidRequests:0,rawRowsPublished:0};
 const hour=Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",hourCycle:"h23"}).format(new Date(t)));
 if([6,9].includes(hour))return {status:"protected_morning_window",requests:0,paidRequests:0,rawRowsPublished:0};
 const k=root+"/"+date(t);
 if(old.some(x=>date(x.doc.observedAt)===date(t))||await read(a,k+"/claim.json"))
  return {status:"already_claimed_or_archived",requests:0,paidRequests:0,rawRowsPublished:0};
 if(!env.DATASPORTSAPI_API_KEY)return {status:"missing_key",requests:0,paidRequests:0,rawRowsPublished:0};
 if(!await a.putIfAbsent(k+"/claim.json",bytes({kind:"datasportsapi_daily_claim_v1",at:t})))return {status:"already_claimed",requests:0,paidRequests:0,rawRowsPublished:0};
 const dir=fs.mkdtempSync(path.join(env.RUNNER_TEMP,"datasportsapi-r2-")),target=path.join(env.RUNNER_TEMP,"datasportsapi-r2-"+date(t)+".json");
 try{
  for(const x of old)fs.writeFileSync(path.join(dir,x.digest+".json"),x.raw,{mode:0o600,flag:"wx"});
  const r=spawnSync("python3",["scripts/datasportsapi_restricted_history.py"],{env:{...env,DATASPORTS_PREVIOUS_ARCHIVE:dir,DATASPORTS_HISTORY_DAYS:"2",DATASPORTS_RESTRICTED_OUTPUT:target},encoding:"utf8",timeout:450000,maxBuffer:1000000});
  if(r.status!==0)throw Error("provider_collector_failed");
  const result=JSON.parse(r.stdout.trim());
  if(result.rawRowsPublished!==0||result.paidEndpointsCalled!==0)throw Error("provider_report_contract");
  if(fs.existsSync(target))return {...result,...await persist(a,fs.readFileSync(target),clock)};
  return result;
 }finally{fs.rmSync(dir,{recursive:true,force:true});fs.rmSync(target,{force:true});}
}
if(require.main===module)run(archiveFrom(process.env),process.env).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error("DataSportsAPI restricted intake failed safely");process.exitCode=1;});
module.exports={persist,recent,qualified,reviewed,run};
