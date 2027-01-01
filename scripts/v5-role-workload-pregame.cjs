"use strict";
// Separate development-only matched-row challenger; read actual data already retained
// before the clock. No board/paid/API request, no mutation of V1-V5 forecasts.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const M=require("../src/lineup-conditioned-research.cjs"),A=require("./lineup-conditioned-receipts.cjs"),D=require("../src/nfl-depth-chart-context.cjs");
const dt=Date.parse,MIN=60000,sha=b=>createHash("sha256").update(b).digest("hex"),hash=x=>/^[a-f0-9]{64}$/.test(x??""),bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const MODEL="v5_role_workload",CONTROL="v5_role_parent",PREFIX="morning/challenger-pregame-v1",DEPTH="morning/nfl-depth-chart-research-v1",sports=["NBA","NHL","NFL"];
const key=x=>JSON.stringify([x.platform,x.offerId,x.asOf,x.sport,x.market,x.tier,x.line,dt(x.startAt)]);
const same=(x,y)=>String(x.playerId)===String(y.playerId)&&String(x.eventId)===String(y.eventId)&&x.team===y.team&&x.opponent===y.opponent;
const clamp=x=>Math.min(.99999,Math.max(.00001,x)),conditional=p=>p&&p.higher+p.lower>0?p.higher/(p.higher+p.lower):null;
const bump=(o,k)=>o[k]=(o[k]??0)+1;
function latestParents(docs,at,diag={}){
 const out=new Map(),cut=dt(at);
 Object.assign(diag,{documents:docs.length,validDocuments:0,rows:0,selected:0,conflictingKeys:0,documentRejected:{},rowRejected:{},bySport:Object.fromEntries(sports.map(s=>[s,{rows:0,selected:0,rejected:{}}]))});
 for(const d of docs){
  const dc=dt(d.clock),completed=dt(d.completedAt),readback=dt(d.readbackAt);
  const reason=d.kind!=="restricted_v5_pregame_rescore_v1"?"otherKind":!/^([a-f0-9]{16})$/.test(d.revisions?.v5_pregame??"")?"revision":!(dc<=completed&&completed<=readback)?"clock":!(readback<=cut)?"afterCutoff":null;
  if(reason){bump(diag.documentRejected,reason);continue;}
  diag.validDocuments++;
  for(const r of d.rows??[]){
   diag.rows++;const sport=sports.includes(r.sport)?diag.bySport[r.sport]:null,st=dt(r.startAt);
   if(sport)sport.rows++;
   const why=!sports.includes(r.sport)?"sport":typeof r.asOf!=="string"||!(dt(r.asOf)<=dc)?"offerClock":!Number.isFinite(st)?"startClock":!(st>cut+15*MIN)?"atOrInsideCutoff":!(st<=cut+180*MIN)?"beyondHorizon":!Number.isFinite(r.pHigher?.v5_pregame)||r.pHigher.v5_pregame<0||r.pHigher.v5_pregame>1?"probability":null;
   if(why){bump(diag.rowRejected,why);if(sport)bump(sport.rejected,why);continue;}
   const k=key(r),old=out.get(k),next={row:r,doc:d};
   if(!old||readback>dt(old.doc.readbackAt))out.set(k,next);
   else if(readback===dt(old.doc.readbackAt)&&(d.revisions.v5_pregame!==old.doc.revisions.v5_pregame||dc!==dt(old.doc.clock)||d.key!==old.doc.key||JSON.stringify(next.row)!==JSON.stringify(old.row)))out.set(k,{doc:d,row:null});
  }
 }
 const selected=[...out.values()].filter(x=>x.row);
 diag.selected=selected.length;diag.conflictingKeys=out.size-selected.length;
 for(const p of selected)diag.bySport[p.row.sport].selected++;
 return selected;
}
function uniqueOffers(rows){const out=new Map();for(const r of rows){const k=key(r),old=out.get(k);if(!out.has(k))out.set(k,r);else if(!old||!same(old,r))out.set(k,null);}return out;}
// The legacy parent writer does not retain player/event/team columns. Keep
// its unique exact freeze-key join separate from explicit parent ID proof,
// and reject any contradiction if the parent actually retains identity.
function bindParentOffers(parents,offered,diag={}){
 Object.assign(diag,{parents:parents.length,bound:0,legacyIdentityNotRetained:0,rejected:{}});
 const out=[];
 for(const p of parents){
  const k=key(p.row),g=offered.get(k);
  if(!g){bump(diag.rejected,offered.has(k)?"offerConflict":"offerMissing");continue;}
  const fields=["playerId","eventId","team","opponent"],ids=new Set(["playerId","eventId"]);
  if(fields.some(f=>p.row[f]!=null&&(ids.has(f)?String(p.row[f])!==String(g[f]):p.row[f]!==g[f]))){bump(diag.rejected,"identityConflict");continue;}
  if(fields.some(f=>p.row[f]==null))diag.legacyIdentityNotRetained++;
  out.push({...p,offer:g});
 }
 diag.bound=out.length;return out;
}
async function readDepth(a,date,at,{historical=false}={}){
 const found=new Map();
 for(let i=0;i<200;i++){
  const pointer=await a.read(DEPTH+"/"+date+"/index/"+i+".json",{missingOk:true});if(!pointer)break;
  const p=JSON.parse(pointer);if(!hash(p.digest)||!hash(p.receiptDigest)||p.receiptKey!==DEPTH+"/"+date+"/receipts/"+p.digest+".json")throw Error("depth_index_invalid");
  const rb=await a.read(p.receiptKey);if(sha(rb)!==p.receiptDigest)throw Error("depth_receipt_digest");
  const r=JSON.parse(rb);if(r.kind!=="restricted_nfl_depth_chart_research_receipt_v1"||r.digest!==p.digest||r.key!==DEPTH+"/"+date+"/predictions/"+p.digest+".json")throw Error("depth_receipt_contract");
  if(!(dt(r.readbackAt)<=dt(at)&&(historical||dt(at)-dt(r.readbackAt)<=75*MIN)))continue;
  const b=await a.read(r.key);if(sha(b)!==p.digest)throw Error("depth_packet_digest");
  const d=JSON.parse(b);if(d.kind!=="restricted_nfl_depth_chart_research_v1"||d.date!==date||!(dt(d.startedAt)<=dt(d.completedAt)&&dt(d.completedAt)<=dt(r.readbackAt)))throw Error("depth_packet_contract");
  for(const q of d.rows??[]){
   if(q.sport!=="NFL"||!q.source?.key||!hash(q.source.digest)||q.source.key!==DEPTH+"/"+date+"/sources/"+D.canon(q.team)+"/"+q.source.digest+".json"||!(dt(q.source.readbackAt)<=dt(d.completedAt)&&dt(r.readbackAt)<dt(q.startAt)-15*MIN))continue;
   const k=key(q),old=found.get(k);if(!old||dt(r.readbackAt)>dt(old.at))found.set(k,{row:q,at:r.readbackAt,digest:p.digest});
   else if(dt(r.readbackAt)===dt(old.at)&&JSON.stringify(q)!==JSON.stringify(old.row))found.set(k,{row:null,at:r.readbackAt});
  }
 }
 const checked=new Map();for(const [k,p] of found){
  if(!p.row)continue;const s=p.row.source;
  // Cache only immutable source facts, never the pass/fail of another row's
  // asserted receipt clock. Multiple offers can reference the same source.
  if(!checked.has(s.key)){const raw=await a.read(s.key,{missingOk:true});let verified=null;if(raw&&sha(raw)===s.digest){const d=JSON.parse(raw);if(d.kind==="team_published_unconfirmed_depth_chart"&&hash(d.sha256)&&Number.isFinite(dt(d.readAt)))verified={team:d.team,digest:s.digest,readAt:dt(d.readAt)};}checked.set(s.key,verified);}
  const verified=checked.get(s.key);
  if(!verified||verified.team!==D.canon(p.row.team)||verified.digest!==s.digest||!(verified.readAt<=dt(s.readbackAt)))found.delete(k);
 }
 return found;
}
const roleKey=r=>JSON.stringify([String(r.playerId),String(r.eventId),D.canon(r.team),dt(r.startAt)]);
const roleShape=d=>d?.status==="verified_listed_role"&&Number.isSafeInteger(d.rank)&&!d.coRank&&Array.isArray(d.assignments)&&d.assignments.length?JSON.stringify([d.rank,[...new Set(d.assignments.map(a=>a.position))].sort()]):null;
async function pastDepth(a,date,at,dayClock){
 const all=new Map(),cut=dt(at);
 // Retained pregame source only; no reconstructed historical depth rank.
 // Batch reads outside capture windows; charts previously unarchived remain missing.
 for(let i=1;i<=56;i+=7){
  const set=await Promise.all(Array.from({length:Math.min(7,57-i)},(_,j)=>readDepth(a,dayClock(cut-(i+j)*86400000).date,at,{historical:true})));
  for(const map of set)for(const p of map.values())if(p.row&&dt(p.row.startAt)<cut&&roleShape(p.row.depth)){
   const k=roleKey(p.row),old=all.get(k);if(!old||dt(p.at)>dt(old.at))all.set(k,p);
   else if(dt(p.at)===dt(old.at)&&roleShape(p.row.depth)!==roleShape(old.row?.depth))all.set(k,{row:null,at:p.at});
  }
 }
 return all;
}
function rankContrast(history,offer,at,current,roles){
 const shape=roleShape(current?.depth);if(!shape)return null;
 const own=D.priorRows(history,offer,at),same=[],other=[],digests=new Set();
 for(const r of own){const p=roles.get(roleKey(r));if(!p?.row||!roleShape(p.row.depth))continue;
  (roleShape(p.row.depth)===shape?same:other).push(r);digests.add(p.digest);digests.add(p.row.source.digest);}
 if(same.length<3||other.length<3)return null;
 const base=M.empirical(own,offer.line,r=>r.value),condition=M.empirical(same,offer.line,r=>r.value);
 const b=conditional(base),c=conditional(condition);if(!Number.isFinite(b)||!Number.isFinite(c))return null;
 const shrink=same.length/(same.length+8);
 return {kind:"nfl_exact_archived_listed_rank_split",delta:shrink*(c-b),matchedGames:same.length,otherGames:other.length,rank:current.depth.rank,sourceDigests:[...digests].sort(),baseline:b,conditioned:c};
}
function sportsSchedule(events,sport){return {games:events.filter(e=>e.sport===sport&&e.teams?.length===2&&e.teams.some(t=>t.homeAway==="home")&&e.teams.some(t=>t.homeAway==="away")).map(e=>({eventId:String(e.eventId),startAt:e.startAt,home:e.teams.find(t=>t.homeAway==="home").code,away:e.teams.find(t=>t.homeAway==="away").code,status:1}))};}
function adjustment(parent,context,depth,rank=null,shot=null){
 if(context?.status==="withheld_player_availability"||/^(out|inactive|doubtful|questionable|news_ruled_out)$/i.test(depth?.availability?.status??""))return {status:"availability_hold"};
 const ingredients=[];
 // Workload scenario contrasts are centered on their own neutral distribution,
 // so merely changing estimator cannot manufacture a movement in V5.
 if(context?.status==="scored"){
  const neutral=conditional(context.neutralWorkloadDistribution);
  for(const c of context.components??[]){const n=conditional(c.probability);if(Number.isFinite(n)&&Number.isFinite(neutral))ingredients.push({kind:c.kind,delta:.5*(n-neutral)});}
 }
 // Team depth chart is evidence of a listed role only. The independent
 // conditioned workload kernel measures opportunity changes, not a rank penalty.
 if(depth?.candidate?.status==="depth_and_workload_research_only"&&depth.depth?.status==="verified_listed_role"){
  const c=depth.candidate,base=conditional(c.baseline),next=conditional(c.context);
  if(Number.isFinite(base)&&Number.isFinite(next))ingredients.push({kind:"nfl_listed_depth_recent_workload_kernel",delta:.5*(next-base)});
 }
 if(rank&&Number.isFinite(rank.delta)){ingredients.push(rank);}
 // Separate source-backed tracking-zone adjustment, centered on the
 // identical unadjusted historical shot estimator (not a new base model).
 if(shot?.revision==="nba_tracking_zone_reconciled_shadow_v1"&&shot.researchOnly===true&&shot.approved===false&&shot.packets?.length&&shot.packets.every(hash)){
  const base=conditional(shot.neutralProbability),next=conditional(shot.probability);
  if([base,next].every(x=>Number.isFinite(x)&&x>=0&&x<=1))ingredients.push({kind:"nba_tracking_zone_defense_delta",delta:.5*(next-base)});
 }
 if(!ingredients.length)return {status:"no_supported_context"};
 const result=clamp(parent+ingredients.reduce((s,x)=>s+x.delta,0)/ingredients.length);
 return {status:"scored",result,ingredients,delta:result-parent};
}
// Preserve detached expected-starter research for V5 parent offers even
// when the separate fresh board lane is unavailable. Counts never certify
// confirmed participation, a score, or a usable model adjustment.
function expectedStarterCoverage({board,parents,events,history,inputs,claimsFor,now}){
 const E=require("../src/nba-expected-starter-research.cjs");
 const offers=parents.map(p=>p.offer).filter(o=>dt(o.startAt)>now+15*MIN);
 return E.diagnostics(E.audit({board,offers,events,history,historyRoles:inputs.nbaHistoryRoles??[],projectedRows:inputs.nbaProjectedRows??[],claimsFor}));
}
// Existing ESPN raw receipts only. Keep listed-starter research separate
// from A.bind and M.evaluate: in particular do not derive a bench, active or
// injury-free claim from absence. A verified official adverse report from
// any timely receipt conservatively holds the team, including conflicts
// suppressed by the normal latest-report lookup.
async function readListedEvidence(a,{board,parents,events,providerClaims=[],providerReadHeld=false,statuses=[],statusLookup,readListed}){
 const t=dt(board.observedAt),near=new Set(parents.map(p=>p.offer).filter(o=>o.sport==="NBA"&&dt(o.startAt)>t+15*MIN&&dt(o.startAt)<=t+75*MIN).map(o=>String(o.eventId)));
 const empty=(status)=>({status,claims:[],teams:0,officialReceipts:statuses.length,officialAdverseReports:0});
 if(!near.size)return empty("no_near_parent_games");
 if(providerReadHeld)return empty("provider_reports_read_held");
 const reports=[...providerClaims],official=new Set(),schedule=sportsSchedule(events,"NBA");
 for(const receipt of statuses){
  const lookup=statusLookup(board,[receipt],events,schedule);
  for(const e of events)if(e.sport==="NBA"&&near.has(String(e.eventId))&&dt(e.observedAt)<=t&&dt(e.startAt)>t+15*MIN&&e.teams?.length===2){
   for(const p of e.roster??[]){
    const opponent=e.teams.find(x=>x.code!==p.team)?.code;
    if(!opponent||!e.teams.some(x=>x.code===p.team))continue;
    const o={sport:"NBA",eventId:e.eventId,playerId:p.playerId,team:p.team,opponent,startAt:e.startAt},q=lookup(o),kind=String(q?.status??"").toLowerCase();
    if(!["out","doubtful","questionable"].includes(kind)||!hash(q.receiptDigest)||!(dt(q.reportPublishedAt)<=dt(q.availableAt)&&dt(q.availableAt)<=t))continue;
    const k=JSON.stringify([e.eventId,p.playerId,p.team,kind,q.receiptDigest]);
    if(!official.has(k)){official.add(k);reports.push({...o,kind,retainedAt:q.availableAt,digest:q.receiptDigest});}
   }
  }
 }
 const packet=await (readListed??require("./collect-free-lineups.cjs").listedStarters)(a,board.observedAt,reports);
 const claims=(packet.claims??[]).filter(q=>near.has(String(q.eventId)));
 const holds=Object.fromEntries(["five_incomplete","start_not_exact","event_not_unique","identity_clock","player_not_unique","conflicting_report"].filter(k=>Number.isSafeInteger(packet.holds?.[k])&&packet.holds[k]>=0).map(k=>[k,packet.holds[k]]));
 return {status:claims.length?"listed_source_readback":"no_verified_listed_claims",claims,teams:claims.length/5,holds,officialReceipts:statuses.length,officialAdverseReports:official.size};
}
function listedStarterCoverage({board,parents,events,history,inputs,evidence,claimsFor,now}){
 const E=require("../src/nba-expected-starter-research.cjs"),offers=parents.map(p=>p.offer).filter(o=>dt(o.startAt)>now+15*MIN);
 const result=E.diagnostics(E.audit({board,offers,events,history,historyRoles:inputs.nbaHistoryRoles??[],listedRows:evidence.claims,claimsFor}));
 return {...result,sourceReadStatus:evidence.status,sourceHolds:evidence.holds??{},officialReceipts:evidence.officialReceipts,officialAdverseReports:evidence.officialAdverseReports};
}
const unsupportedRoleStates=new Set(["no_archived_baseline","insufficient_workload_history","insufficient_power_play_workload_history","no_supported_current_condition","invalid_conditioned_distribution"]);
function roleDisposition(count,context,adjusted){
 const state=!adjusted?"elapsed_cutoff":adjusted.status==="scored"?"scored":adjusted.status==="availability_hold"?"availability_hold":unsupportedRoleStates.has(context?.status)?context.status:"other_unsupported_context";
 bump(count,state);
}
async function run(a,{clock=()=>Date.now(),root=path.join(__dirname,"..")}={}){
 const S=require("./challenger-pregame-snapshot.cjs"),V=require("./v5-pregame-rescore.cjs"),I=require("./current-independent-identity.cjs");
 const {dayClock}=require("./public-morning-readiness.cjs"),{immutable}=require("./morning-board-identity-join.cjs");
 const start=clock(),at=new Date(start).toISOString(),date=dayClock(start).date;if(S.protectedWindow(start))return {status:"protected_window_skip"};
 const parentSelection={},parentJoin={},previous=await V.readRescores(a,date),parents=latestParents(previous,at,parentSelection);
 if(!parents.length)return {status:"no_actual_parent_rows",date,parentSelection};
 const {events,digests}=await I.read(a,at);if(!digests.length)return {status:"identity_readback_missing",date,parentSelection};
 const offered=uniqueOffers(await S.todaysRows(a,date));
 // Feature evidence is retained independently even when no adjustment has
 // enough prospective validation. Never turn raw rates into a probability.
 const profileParents=bindParentOffers(parents,offered,parentJoin);
 let priorProfiles;
 try{priorProfiles=await require("./v5-prior-profile-evidence.cjs").capture(a,profileParents,events,at,{clock,protectedWindow:S.protectedWindow,immutable});}
 catch(e){priorProfiles={status:"prior_profile_evidence_failed",reason:/^[a-z_]+$/.test(e?.message??"")?e.message:"unclassified",paidRequests:0};}
 const {readStatuses,statusLookup}=require("./morning-prop-evidence-audit.cjs"),preview=require("./collect-independent-nhl-preview.cjs");
 const {history}=require("./morning-paper-research.cjs"),{readRoleHistory}=require("../src/nfl-lineup-role-source.cjs");
 const P=require("./lineup-position-history.cjs"),summary={},output=[];
 // The grading collector reads the exact existing index and recognizes
 // independent v5_* labels as development-only; matched control uses same rows.
 const seen=new Set(previous.filter(d=>d.kind==="restricted_role_workload_v5_rescore_v1").flatMap(d=>(d.rows??[]).filter(r=>dt(d.readbackAt)<dt(r.startAt)-15*MIN).map(key)));
 const depth=parents.some(p=>p.row.sport==="NFL")?await readDepth(a,date,at):new Map();
 const priorDepth=depth.size?await pastDepth(a,date,at,dayClock):new Map();
 for(const sport of sports){
  if(S.protectedWindow(clock()))return {status:"protected_window_skip",date};
  const pp=profileParents.filter(p=>p.row.sport===sport&&!seen.has(key(p.row)));
  const count=summary[sport]={selected:pp.length,sourceClaims:0,sourceDigests:0,changed:0,scored:0,held:0,noSupportedContext:0,depthRows:0,nbaStarterHistory:0,shotZoneSupported:0,nbaPickRollSupported:0,nbaPickRollDisposition:null,roleDispositions:{}};
  if(!pp.length)continue;
  const board={sport,date,observedAt:at};
  const statuses=await readStatuses(a,board),pv=sport==="NHL"?await preview.read(a,at):[];
  const rp=sport==="NFL"?null:await require("./morning-court-ice-role-shadow.cjs").readPacket(a,sport,at).catch(()=>null);
  const pnrDiagnostics={};const inputs=await P.prepare(a,sport,at,rp,events,{includeNhlHistory:pv.length>0,diagnostics:pnrDiagnostics});
  if(sport==="NBA")count.nbaPickRollDisposition=pnrDiagnostics.nbaPickRollDisposition??"unavailable";
  count.nbaStarterHistory=inputs.nbaHistoryRoles?.length??0;
  const roleEvidence=sport==="NFL"?await require("./collect-nfl-lineup-role-evidence.cjs").read(a,at):{claims:[]};
  count.powerPlayHistory=(inputs.lineupMarketRows??[]).filter(r=>r.workload?.unit==="power_play_minutes").length;
  count.startingQbHistory=roleEvidence.history?.doc.rows.length??0;count.snapHistory=inputs.nflSnapPacket?.rows.length??0;
  const bind=A.bind({board,events,statusFn:statusLookup(board,statuses,events,sportsSchedule(events,sport)),previewPackets:pv,previewLookup:preview.lookup,goalieClaims:inputs.goalieClaims,providerClaims:inputs.providerClaims,roleEvidence});
  const squads=new Set(pp.flatMap(p=>[p.offer.team,p.offer.opponent]).map(t=>sport==="NFL"?D.canon(t):t)),markets=new Set(pp.map(p=>p.offer.market));markets.add(sport==="NBA"?"points":sport==="NHL"?"sog":"passing_attempts");markets.add("__lineup_presence");
  const claims=new Map(),claimIds=new Set(),claimDigests=new Set();
  for(const p of pp){const c=bind(p.offer);claims.set(key(p.row),c);for(const x of c){claimIds.add(x.playerId);if(hash(x.digest))claimDigests.add(x.digest);}}
  count.sourceClaims=[...claims.values()].filter(x=>x.length).length;count.sourceDigests=claimDigests.size;
  let listedEvidence;
  if(sport==="NBA")try{listedEvidence=await readListedEvidence(a,{board,parents:pp,events,providerClaims:inputs.providerClaims,providerReadHeld:!!(pnrDiagnostics.propLineCombinedWithheld||pnrDiagnostics.propLineLineupReadFailed||pnrDiagnostics.dunkLineupReadFailed),statuses,statusLookup});}
  catch{listedEvidence={status:"listed_archive_read_held",claims:[],officialReceipts:statuses.length,officialAdverseReports:0};}
  const hist=[...history(root,at,{context:true,sport}),...(inputs.lineupPresenceRows??[]),...(inputs.lineupMarketRows??[])].filter(r=>markets.has(r.market)&&(squads.has(sport==="NFL"?D.canon(r.team):r.team)||claimIds.has(String(r.playerId))));
  if(sport==="NBA"){
   try{count.nbaExpectedStarterCoverage=expectedStarterCoverage({board,parents:pp,events,history:hist,inputs,claimsFor:o=>claims.get(key(o))??[],now:clock()});}
   catch{count.nbaExpectedStarterCoverage={status:"projection_research_unavailable",researchOnly:true,approved:false};}
   try{count.nbaListedStarterCoverage=listedStarterCoverage({board,parents:pp,events,history:hist,inputs,evidence:listedEvidence,claimsFor:o=>claims.get(key(o))??[],now:clock()});}
   catch{count.nbaListedStarterCoverage={status:"listed_research_unavailable",researchOnly:true,approved:false};}
  }
  const nflDocs=sport==="NFL"&&count.sourceClaims?readRoleHistory(root,at):[];
  const ix=M.index(hist,at,sport,{...inputs,nflDocs,qbRows:roleEvidence.history?.doc.rows??[]});
  for(const p of pp){
   if(!(dt(p.offer.startAt)>clock()+15*MIN)){roleDisposition(count.roleDispositions,null,null);continue;}
   const parent=p.row.pHigher.v5_pregame,ctx=claims.get(key(p.row))??[],dp=depth.get(key(p.row)),d=dp?.row&&String(dp.row.playerId)===String(p.offer.playerId)&&String(dp?.row?.eventId)===String(p.offer.eventId)&&dp.row.team===p.offer.team?dp.row:null;
   if(d)count.depthRows++;
   const base={higher:parent,lower:1-parent,tie:0};
   const contextual=M.evaluate(ix,{...p.offer,archivedContextShadow:{status:"paper_challenger",knownThrough:p.doc.clock,probability:base}},ctx,at,{allowEarlierBaseline:true});
   const rank=d?rankContrast(hist,p.offer,at,d,priorDepth):null;
   const shot=inputs.shotZoneLookup?.(p.offer)??null;if(shot)count.shotZoneSupported++;
   const pickRoll=inputs.nbaPickRollLookup?.(p.offer)??null;if(pickRoll)count.nbaPickRollSupported++;
   const adjusted=adjustment(parent,contextual,d,rank,shot);
   roleDisposition(count.roleDispositions,contextual,adjusted);
   if(adjusted.status==="availability_hold"){count.held++;continue;}
   if(adjusted.status!=="scored"){count.noSupportedContext++;continue;}
   const result=Math.round(adjusted.result*1e5)/1e5;
   count.scored++;if(Math.abs(result-parent)>1e-9)count.changed++;
   output.push({platform:p.row.platform,sport,market:p.row.market,tier:p.row.tier,offerId:p.row.offerId,asOf:p.row.asOf,startAt:p.row.startAt,line:p.row.line,
    playerId:p.offer.playerId,eventId:p.offer.eventId,pHigher:{[CONTROL]:parent,[MODEL]:result},sourceParent:p.doc.key,parentReadbackAt:p.doc.readbackAt,parentRevision:p.doc.revisions.v5_pregame,
    evidence:{identityDigests:digests,claimDigests:[...new Set(ctx.map(x=>x.digest))],depthDigest:d?dp.digest:null,depthSource:d?.source?.digest??null,startingQbHistoryDigest:roleEvidence.history?.digest??null,snapHistoryDigest:inputs.nflSnapPacket?.packetDigest??null,context:contextual,shotZone:shot,pickRollDefense:pickRoll,adjusted},approved:false,calibrated:false});
  }
 }
 if(S.protectedWindow(clock()))return {status:"protected_window_skip",date,summary};
 const done=clock(),kept=output.filter(r=>dt(r.startAt)>done+15*MIN);
 if(!kept.length)return {status:"no_supported_prospective_rows",date,summary,priorProfiles,parentSelection,parentJoin,paidRequests:0};
 let archived=0;const revisions=new Map();
 // Code and source parent version identify genuine comparator revisions.
 const own=sha(Buffer.concat([__filename,require.resolve("../src/lineup-conditioned-research.cjs"),require.resolve("../src/nfl-depth-chart-context.cjs"),require.resolve("./lineup-conditioned-receipts.cjs"),require.resolve("./lineup-position-history.cjs"),require.resolve("./nba-shot-zone-paper.cjs"),require.resolve("./propline-nba-shot-rotation.cjs"),require.resolve("./role-propline-archive-reader.cjs"),require.resolve("./dunk-nba-lineup-backup.cjs"),require.resolve("./nba-pick-roll-defense-archive.cjs"),require.resolve("../src/nba-pick-roll-defense.cjs"),require.resolve("../src/lineup-position-evidence.cjs"),require.resolve("../src/nfl-position-snap-evidence.cjs"),require.resolve("../src/nhl-power-play-evidence.cjs"),require.resolve("./collect-nhl-power-play-workload.cjs"),require.resolve("./nhl-pp-final-schedule.cjs")].map(f=>fs.readFileSync(f))));
 for(const r of kept){const a=revisions.get(r.parentRevision)??[];a.push(r);revisions.set(r.parentRevision,a);}
 for(const [parentRevision,rows] of revisions){
  if(S.protectedWindow(clock()))break;
  const revision=sha(own+parentRevision).slice(0,16),doc=bytes({kind:"restricted_role_workload_v5_rescore_v1",date,clock:at,completedAt:new Date(clock()).toISOString(),revisions:{[MODEL]:revision,[CONTROL]:revision},summary,researchOnly:true,approved:false,calibrated:false,rows:rows.filter(r=>dt(r.startAt)>clock()+15*MIN)});
  const digest=sha(doc),archiveKey=PREFIX+"/"+date+"/role-workload/"+digest+".json";await immutable(a,archiveKey,doc);
  const readbackAt=new Date(clock()).toISOString();let indexed=false;
  for(let i=0;i<500;i++){const k=PREFIX+"/"+date+"/v5-pregame-index/"+i+".json",pointer=bytes({key:archiveKey,digest,readbackAt});
   if(await a.putIfAbsent(k,pointer)){const b=await a.read(k);if(!b||sha(b)!==sha(pointer))throw Error("role_index_readback");indexed=true;break;}}
  if(!indexed)throw Error("role_index_capacity");
  archived+=JSON.parse(doc).rows.filter(r=>dt(r.startAt)>dt(readbackAt)+15*MIN).length;
 }
 return {status:"role_workload_archive_readback",date,summary,priorProfiles,parentSelection,parentJoin,timelyRows:archived,paidRequests:0,researchOnly:true};
}
if(require.main===module)run(require("./morning-board-identity-join.cjs").archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(JSON.stringify({status:"role_workload_failed",reason:/^[a-z_]+$/.test(e?.message??"")?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run,adjustment,latestParents,uniqueOffers,bindParentOffers,readDepth,rankContrast,expectedStarterCoverage,readListedEvidence,listedStarterCoverage,roleDisposition};

