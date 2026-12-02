"use strict";
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {integrate,matchEvent}=require("./odds-dfs-model-input.cjs");
const {collect}=require("./odds-dfs-independent-identity.cjs");
const {load:history}=require("./dfs-research-history.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const manifest=require("../research/odds-dfs-replay/2026-12-01-09.json");
const dt=Date.parse;
const pinnedIdentities=["29db9dfb31362e0df0f588e2292cd81234275486b08b08d67616cab4e304fa21","7ddacc32f297e094cd1895740a5fe85fd5a620c08f9f109c885576df8f41186a"];
async function cachedIdentities(a,m){const events=[],proofs=[];for(const digest of pinnedIdentities){const b=await a.read("morning/"+m.date+"/"+m.targetSlot+"/odds-dfs/replay-identity-"+digest+".json");if(sha(b)!==digest)throw Error("identity_digest_mismatch");const d=JSON.parse(b);if(d.kind!=="independent_dfs_identity_replay_context_v1"||d.sourceRun!==m.sourceRun||!Array.isArray(d.events)||!Array.isArray(d.sourceProofs)||!Number.isFinite(dt(d.computedAt)))throw Error("identity_contract");for(const e of d.events){if(!(dt(e.observedAt)<=dt(d.computedAt)&&dt(e.observedAt)<dt(e.startAt)-900000)||!Array.isArray(e.identityProofs)||e.identityProofs.length<2||!e.identityProofs.every(x=>/^[a-f0-9]{64}$/.test(x)))continue;events.push(e);}proofs.push(...d.sourceProofs);}return {events,sourceProofs:proofs,requests:0,failures:0,reusedIdentityDigests:pinnedIdentities};}
// Only add identities for still-unmatched, pregame archived events. Preserve
// prior matched evidence; receipt clocks cannot become original offer clocks.
function reuseCurrent(cached,docs,packet,at){
 const events=[...cached.events],matches=d=>matchEvent(d,d.sport,events,{allowLaterIdentity:true,identityCutoff:at});
 const used=new Set();for(const d of docs){
  if(!(dt(d.event.commence_time)>dt(at)+900000)||matches(d))continue;
  const e=matchEvent(d,d.sport,packet.events,{allowLaterIdentity:true,identityCutoff:at});
  if(!e||events.some(x=>x.sport===e.sport&&x.eventId===e.eventId))continue;
  events.push(e);used.add(e.sport+"|"+e.eventId);
 }
 return {...cached,events,reusedCurrentIdentityDigests:used.size?packet.digests:[],reusedCurrentIdentityEvents:used.size};
}
async function recoverMissing(a,m,docs,{now=()=>new Date().toISOString(),refresh=collect,readCurrent=require("./current-independent-identity.cjs").read}={}){
 let cached=await cachedIdentities(a,m),at=now();
 const missing=()=>docs.filter(d=>dt(d.event.commence_time)>dt(at)+900000&&!matchEvent(d,d.sport,cached.events,{allowLaterIdentity:true,identityCutoff:at}));
 if(!missing().length)return cached;
 try{const packet=await readCurrent(a,at);cached=reuseCurrent(cached,docs,packet,at);}catch{}
 const unmatched=missing();if(!unmatched.length)return cached;
 const fresh=await refresh(unmatched);
 return {...cached,events:[...cached.events,...fresh.events],sourceProofs:[...cached.sourceProofs,...fresh.sourceProofs],requests:fresh.requests,failures:fresh.failures,failureKinds:fresh.failureKinds,byStage:{...fresh.byStage,targetedUnmatchedEvents:unmatched.length}};
}
async function replay(m,a,{identity=docs=>recoverMissing(a,m,docs),prior=at=>history(ROOT,at),original=at=>build(ROOT,at).events,clock=()=>new Date().toISOString()}={}){
 if(m.kind!=="odds_dfs_replay_manifest_v1"||m.date!=="2026-12-01"||m.targetSlot!=="09"||m.archiveLane!=="odds-dfs"||m.sourceRun!==46724091869||m.events.length!==31||m.events.reduce((n,e)=>n+e.rows,0)!==19924)throw Error("unexpected manifest");
 const docs=[],verified=[],failures=[];
 for(const e of m.events){
  if(!["NBA","NHL","NFL"].includes(e.sport)||!/^[a-f0-9]{32}$/.test(e.eventId)||!/^[a-f0-9]{64}$/.test(e.sha256)||!Number.isSafeInteger(e.rows))throw Error("manifest contract");
  try{
   const root=["morning",m.date,m.targetSlot,m.archiveLane,e.sport,e.eventId].join("/"),b=await a.read(root+".json"),p=JSON.parse(await a.read(root+"-receipt.json")),d=JSON.parse(b);
   if(sha(b)!==e.sha256||p.sha256!==e.sha256||p.eventId!==e.eventId||p.rows!==e.rows||d.rows?.length!==e.rows||d.kind!=="restricted_odds_dfs_event_v1"||d.source!=="The Odds API"||d.event?.id!==e.eventId||d.date!==m.date||d.targetSlot!==m.targetSlot||d.observedAt!==p.observedAt||!(dt(d.observedAt)<=dt(p.readbackAt)&&dt(p.readbackAt)<dt(d.event.commence_time)))throw Error("archive contract");
   docs.push({...d,sport:e.sport});verified.push(e);
  }catch{failures.push({sport:e.sport,status:"archive_not_verified"});}
 }
 const context=await identity(docs),identityCutoff=clock(),bytes=Buffer.from(JSON.stringify({kind:"independent_dfs_identity_replay_context_v1",computedAt:identityCutoff,events:context.events,sourceProofs:context.sourceProofs,sourceRun:m.sourceRun})+"\n"),digest=sha(bytes);
 await immutable(a,"morning/"+m.date+"/"+m.targetSlot+"/odds-dfs/replay-identity-"+digest+".json",bytes);
 // Cache history through the latest original observation; evaluator retains only facts available by each original clock.
 const last=docs.map(d=>d.observedAt).sort().at(-1);let hist=[];try{if(last)hist=prior(last);}catch{}
 const r=await integrate({...m,events:verified},a,{identities:at=>{try{return original(at);}catch{return [];}},prior:()=>hist,laterEvents:context.events,identityCutoff});
 const bySport={};for(const e of r.events){const s=bySport[e.sport]??={events:0,matchedEvents:0,researchRows:0,sourceRows:0,excluded:{}};s.events++;s.matchedEvents+=Number(e.eventMatched===true);s.researchRows+=e.researchRows??0;s.sourceRows+=e.sourceRows??0;s.context??={};for(const [k,n] of Object.entries(e.contextCounts??{}))if(Number.isFinite(n))s.context[k]=(s.context[k]??0)+n;for(const [k,n] of Object.entries(e.excluded??{})){if(Number.isFinite(n))s.excluded[k]=(s.excluded[k]??0)+n;else if(k==="unmappedByMarket"){s.unmappedByMarket??={};for(const [m,v] of Object.entries(n))s.unmappedByMarket[m]=(s.unmappedByMarket[m]??0)+v;}}}
 return {kind:"odds_dfs_zero_credit_identity_replay_v1",sourceRun:m.sourceRun,sourceRows:m.sourceRows,verifiedSourceRows:verified.reduce((n,e)=>n+e.rows,0),verifiedArchives:verified.length,archiveFailures:failures,independentIdentityEvents:context.events.length,identityDigest:digest,identityArchiveReadbackVerified:true,reusedIdentityDigests:context.reusedIdentityDigests??[],reusedCurrentIdentityDigests:context.reusedCurrentIdentityDigests??[],reusedCurrentIdentityEvents:context.reusedCurrentIdentityEvents??0,freeSourceRequests:context.requests,freeSourceFailures:context.failures,sourceFailureKinds:context.failureKinds??{},identityStages:context.byStage??{},paidCredits:0,operatorBoardRequests:0,prospectiveFreeze:false,modelApproved:false,rawRowsPublished:0,researchRows:r.researchRows,bySport,events:r.events,status:r.researchRows>0?"restricted_research_rows_verified":"no_research_rows_verified"};
}
if(require.main===module){replay(manifest,archiveFrom(process.env)).then(r=>{console.log(JSON.stringify(r));if(r.status!=="restricted_research_rows_verified")process.exitCode=1;}).catch(()=>{console.error(JSON.stringify({status:"zero_credit_replay_failed",paidCredits:0,rawRowsPublished:0}));process.exitCode=1;});}
module.exports={replay,cachedIdentities,recoverMissing,reuseCurrent};
