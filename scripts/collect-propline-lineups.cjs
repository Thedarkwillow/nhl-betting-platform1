"use strict";
// Use only PropLine's documented FREE lineup endpoint. Never use prop/odds
// endpoints. Existing lineup source workflow; bounded by immutable claim.
const {createHash}=require("node:crypto"),S=require("../src/propline-lineup-source.cjs");
const dt=Date.parse,H=3600000,now=()=>new Date().toISOString(),sha=b=>createHash("sha256").update(b).digest("hex"),bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),valid=x=>/^[a-f0-9]{64}$/.test(x??"");
const Q=15*60000,prefix="morning/propline-lineups-v1/",slot=(s,t)=>prefix+s+"/"+new Date(Math.floor(dt(t)/Q)*Q).toISOString().slice(0,16).replace("T","/").replace(":","/");
const endpoint=s=>"https://api.prop-line.com/v1/sports/"+S.sportKeys[s]+"/lineups";
const day=t=>new Date(dt(t)).toISOString().slice(0,10);
const protectedWindow=t=>{
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(dt(t))).map(x=>[x.type,x.value])),m=60*Number(p.hour)+Number(p.minute);
 return (m>=340&&m<=460)||(m>=520&&m<=640);
};
async function nflDocs(at){
 const {ROOT,readDocs}=require("./build-current-prop-nfl-rush-context.cjs"),d=new Date(dt(at)),year=d.getUTCFullYear()-(d.getUTCMonth()<2?1:0);
 return readDocs(ROOT,[year],{allowMissing:true,notAfter:at});
}
function quota(h,at){
 const num=k=>/^\d+$/.test(h.get(k)??"")?Number(h.get(k)):null,limit=num("x-daily-limit"),used=num("x-daily-used"),left=num("x-daily-remaining"),reset=num("x-daily-reset");
 return limit===1000&&Number.isSafeInteger(used)&&Number.isSafeInteger(left)&&used+left===limit&&used>=1&&left>=0&&reset*1000>dt(at)&&reset*1000<=dt(at)+24*H?{limit,used,left,reset}:null;
}
async function collect(a,{clock=now,client=fetch,key=process.env.PROPLINE_API_KEY||process.env.PROPLINEAPI,identity=async at=>(await require("./current-independent-identity.cjs").read(a,at)).events,nfl=nflDocs,store=null}={}){
 const started=clock(),summary={status:"completed",requests:0,paidRequests:0,rawRowsPublished:0,sports:{}};
 if(protectedWindow(started))return {...summary,status:"protected_window_skip"};
 if(!key)return {...summary,status:"credential_missing"};
 store??=require("./morning-board-identity-join.cjs").immutable;
 const deny=prefix+"source_access_hold.json",daily=prefix+"quota_hold/"+day(started)+".json";
 if(await a.read(deny,{missingOk:true})||await a.read(daily,{missingOk:true}))return {...summary,status:"provider_hold"};
 const ledger=prefix+"quota/"+day(started),seedKey=ledger+"/operator-seed.json";
 // A dashboard-observed remaining count can authorize a bounded first call.
 // It is never a provider receipt and cannot establish production model approval.
 const seed={remaining:Number(process.env.PROPLINE_QUOTA_SEED_REMAINING),observedAt:process.env.PROPLINE_QUOTA_SEED_OBSERVED_AT};
 if(Number.isSafeInteger(seed.remaining)&&seed.remaining>100&&seed.remaining<=1000&&dt(seed.observedAt)<=dt(started)&&dt(started)-dt(seed.observedAt)<=15*60000&&day(seed.observedAt)===day(started)){
  const b=bytes({kind:"operator_dashboard_quota_observation_v1",day:day(started),remaining:seed.remaining,observedAt:seed.observedAt,providerVerified:false});
  if(await a.putIfAbsent(seedKey,b)){const rb=await a.read(seedKey);if(!rb||sha(rb)!==sha(b))throw Error("quota_seed_readback");}
 }
 const existing=await a.read(seedKey,{missingOk:true});
 if(!existing)return {...summary,status:"quota_seed_required"};
 const observation=JSON.parse(existing);
 if(observation.kind!=="operator_dashboard_quota_observation_v1"||observation.day!==day(started)||observation.providerVerified!==false||!Number.isSafeInteger(observation.remaining)||observation.remaining>1000||observation.remaining<=100||day(observation.observedAt)!==day(started)||!(dt(observation.observedAt)<=dt(started)))return {...summary,status:"quota_seed_invalid"};
 let priorQuota={left:observation.remaining,used:1000-observation.remaining,reset:Date.parse(day(started)+"T00:00:00Z")/1000+86400},index=0;
 // All workflow calls are serialized across sports and runs. Unknown in-flight
 // consumption halts the day (never reuse a missing or unverifiable receipt).
 while(index<900){
  const base=ledger+"/"+index,claim=await a.read(base+"/claim.json",{missingOk:true});if(!claim)break;
  const r=await a.read(base+"/response.json",{missingOk:true});if(!r)return {...summary,status:"quota_prior_call_unverified"};
  const v=JSON.parse(r),c=JSON.parse(claim);
  if(v.kind!=="provider_quota_readback_v1"||v.claimDigest!==sha(claim)||!Number.isSafeInteger(v.quota?.left)||!Number.isSafeInteger(v.quota?.used)||v.quota.limit!==1000||v.quota.left+v.quota.used!==1000||v.quota.used<=priorQuota.used||v.quota.left>=priorQuota.left||v.quota.reset!==priorQuota.reset||!(dt(c.startedAt)<=dt(v.observedAt)&&dt(v.observedAt)<=dt(started)))return {...summary,status:"quota_prior_call_unverified"};
  priorQuota=v.quota;index++;
 }
 if(index===900||priorQuota.left<=100)return {...summary,status:"daily_reserve"};
 if(index===0&&dt(started)-dt(observation.observedAt)>15*60000)return {...summary,status:"quota_seed_stale"};
 const games=await identity(started),docs=games.some(e=>e.sport==="NFL")?await nfl(started):[];
 for(const sport of Object.keys(S.sportKeys)){
  const before=clock(),k=slot(sport,before);if(protectedWindow(before)||day(before)!==day(started))break;
  if(!games.some(e=>e.sport===sport&&dt(e.startAt)>dt(before)+900000&&dt(e.startAt)<=dt(before)+6*H)){summary.sports[sport]={status:"no_upcoming_identity"};continue;}
  if(priorQuota.left<=100||index>=900){summary.status="daily_reserve";break;}
  if(!await a.putIfAbsent(k+"/claim.json",bytes({startedAt:before,source:"PropLine",sport}))){summary.sports[sport]={status:"already_claimed"};continue;}
  const qk=ledger+"/"+index,claim=bytes({kind:"prop_line_quota_claim_v1",startedAt:before,sport,priorRemaining:priorQuota.left});
  if(!await a.putIfAbsent(qk+"/claim.json",claim)){summary.status="quota_claim_conflict";break;}
  const cr=await a.read(qk+"/claim.json");if(!cr||sha(cr)!==sha(claim))throw Error("quota_claim_readback");
  let r;try{summary.requests++;r=await client(endpoint(sport),{headers:{"X-API-Key":key,Accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(12000)});}catch{summary.sports[sport]={status:"transport_failed"};summary.status="source_transport_failed";break;}
  const observedAt=clock();
  if(!r.ok){
   summary.sports[sport]={status:"http_"+r.status};summary.status="provider_http_"+r.status;
   if([401,403].includes(r.status))await a.putIfAbsent(deny,bytes({status:r.status,observedAt}));
   if(r.status===429)await a.putIfAbsent(daily,bytes({status:r.status,observedAt}));
   break;
  }
  const nextQuota=quota(r.headers,observedAt);
  if(!nextQuota||nextQuota.reset!==priorQuota.reset||nextQuota.used<=priorQuota.used||nextQuota.left>=priorQuota.left){summary.status="free_quota_unverified";await a.putIfAbsent(daily,bytes({status:summary.status,observedAt}));break;}
  await store(a,qk+"/response.json",bytes({kind:"provider_quota_readback_v1",claimDigest:sha(claim),observedAt,quota:nextQuota}));priorQuota=nextQuota;index++;
  let result,raw;try{raw=Buffer.from(await r.arrayBuffer());if(!raw.length||raw.length>5e6)throw Error("size");result=S.normalize(JSON.parse(raw),sport,games,docs,observedAt);}catch{summary.sports[sport]={status:"schema_unverified"};summary.status="source_schema_unverified";continue;}
  if(protectedWindow(clock()))break;
  const rows=result.rows.filter(x=>dt(clock())<dt(x.startAt)-900000);
  const sourceDigest=sha(raw);await store(a,k+"/raw-"+sourceDigest+".json",raw);
  if(protectedWindow(clock()))break;
  const doc={kind:"restricted_propline_lineups_v1",sport,observedAt,sourceUrl:endpoint(sport),sourceDigest,rows,quota:priorQuota,positiveParticipationVerified:false,sourceRights:"internal_modeling_only"};
  const b=bytes(doc),digest=sha(b);await store(a,k+"/"+digest+".json",b);
  const retainedAt=clock();if(protectedWindow(retainedAt)||!(dt(observedAt)<=dt(retainedAt)))break;
  await store(a,k+"/receipt.json",bytes({kind:"restricted_propline_lineup_receipt_v1",digest,retainedAt}));
  summary.sports[sport]={status:"readback_verified",sourceGames:result.sourceGames,matchedGames:result.matched,rows:rows.length,actionable:rows.filter(x=>x.kind&&x.kind!=="available"&&dt(retainedAt)<dt(x.startAt)-900000).length,expected:rows.filter(x=>x.providerStatus==="expected").length,explicitPregameRoster:rows.filter(x=>x.positivePregameRosterVerified===true).length,quotaRemaining:priorQuota.left};
 }
 return summary;
}
async function read(a,sport,at){
 // Most recent verified packet, including empty snapshots: never revive an
 // earlier confirmed starter when the source's newer snapshot removes them.
 for(let i=0;i<6;i++){
  const k=slot(sport,new Date(dt(at)-i*Q).toISOString()),rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;
  const r=JSON.parse(rb);if(r.kind!=="restricted_propline_lineup_receipt_v1"||!valid(r.digest)||!(dt(r.retainedAt)<=dt(at)&&dt(at)-dt(r.retainedAt)<=75*60000))continue;
  const b=await a.read(k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest)throw Error("propline_digest");
  const p=JSON.parse(b);if(p.kind!=="restricted_propline_lineups_v1"||p.sport!==sport||p.sourceUrl!==endpoint(sport)||!valid(p.sourceDigest)||p.positiveParticipationVerified!==false||!Array.isArray(p.rows)||!(dt(p.observedAt)<=dt(r.retainedAt)))throw Error("propline_contract");
  return p.rows.filter(x=>x.sport===sport&&x.providerStatus==="confirmed"&&["out","available","nba_published_starter","nba_not_listed_starter","announced_qb","announced_starter","confirmed_goalie"].includes(x.kind)&&x.identityDigests?.length>=2&&x.identityDigests.every(valid)&&new Set(x.identityDigests).size>=2&&(sport!=="NFL"||valid(x.nflIdentityDigest))&&x.observedAt===p.observedAt&&dt(x.reportedAt)<=dt(x.observedAt)&&dt(r.retainedAt)<dt(x.startAt)-900000&&dt(at)<dt(x.startAt)-900000).map(x=>({...x,retainedAt:r.retainedAt,digest:r.digest}));
 }
 return [];
}
if(require.main===module)collect(require("./morning-board-identity-join.cjs").archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(()=>{console.error("PropLine lineup source failed");process.exitCode=1;});
module.exports={collect,read,quota,protectedWindow,slot};
