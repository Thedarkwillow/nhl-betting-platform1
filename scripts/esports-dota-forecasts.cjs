"use strict";
// Dota 2 pregame forecast freezing and independent grading for bound Underdog offers (kills and Underdog fantasy
// points on exact listed maps). Restricted archive only; counts printed.
//  freeze: for bindings whose offer has not started, forecast from OpenDota maps that started before the forecast
//          clock, write an immutable document, append it to an index chain, and keep only rows whose archive readback
//          precedes the offer start (prospective). Anything later is not frozen and is counted as retrospective.
//  grade : exact independent organizer map ordinals (not chronological inference), event/team binding,
//          complete official map roster and OpenDota stat records. Missing order or terminal evidence stays pending.
//          Never treat elapsed time as a void; historical unverified grades remain immutable.
const crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const F=require("../src/esports-dota-forecast.cjs");
const PARTIAL=require("./esports-grade-row-receipts.cjs");
const {mapScore}=require("../src/esports-fantasy-scoring.cjs");
const BASE="morning/esports-forecast-v1",OD="https://api.opendota.com/api";
const dt=Date.parse,MIN_LEAD=15*60000,MARKETS={kills:"kills",underdogFantasyPoints:"fantasy"};
const revision=()=>crypto.createHash("sha256").update(Buffer.concat(["src/esports-dota-forecast.cjs","src/esports-fantasy-scoring.cjs","scripts/esports-dota-forecasts.cjs"].map(f=>fs.readFileSync(path.join(__dirname,"..",f))))).digest("hex").slice(0,16);
async function appendIndex(a,key,at){let n=1;while(await a.read(BASE+"/index/"+n+".json",{missingOk:true}))n++;await immutable(a,BASE+"/index/"+n+".json",Buffer.from(JSON.stringify({key,at})+"\n"));return n;}
async function readIndex(a,max=5000){const out=[];for(let n=1;n<=max;n++){const b=await a.read(BASE+"/index/"+n+".json",{missingOk:true});if(!b)break;out.push(JSON.parse(b.toString()));}return out;}
const offerSignature=r=>JSON.stringify([r.offerId,r.providerEventId,r.accountId,r.market,r.maps,r.line,r.startAt,r.tier??null,r.variant??null]);
async function archivedOfferSignatures(a){
 const seen=new Set();for(const ix of await readIndex(a)){if(typeof ix.key!=="string"||!ix.key.startsWith(BASE+"/"))continue;const raw=await a.read(ix.key,{missingOk:true});if(!raw||!ix.key.endsWith("-"+sha(raw).slice(0,24)+".json"))continue;
  const d=JSON.parse(raw);if(d.kind!=="restricted_esports_pregame_forecast_v1"||d.sport!=="DOTA2"||d.platform!=="Underdog"||!Array.isArray(d.rows)||!(dt(d.forecastAt)<=dt(ix.at)))continue;
  for(const r of d.rows)if(dt(ix.at)<dt(r.startAt)-MIN_LEAD)seen.add(offerSignature(r));}
 return seen;
}
async function freeze(a,records,docs,{now=()=>new Date(),date}){
 const seen=await archivedOfferSignatures(a);
 const t=dt(now().toISOString()),c={bindings:records.length,unsupportedMarket:0,alreadyStarted:0,insufficientHistory:0,alreadyFrozen:0,forecast:0,prospective:0,retrospectiveNotFrozen:0};
 const fits={kills:F.fit(F.mapRows(docs,t),"kills"),fantasy:F.fit(F.mapRows(docs,t),"fantasy")},rows=[];
 for(const b of records){const stat=MARKETS[b.offer?.market];if(!stat){c.unsupportedMarket++;continue;}
  if(!(dt(b.offer.startAt)>t+MIN_LEAD)){c.alreadyStarted++;continue;}
  const fit=fits[stat],f=fit&&F.forecast(fit,b.player.accountId,{maps:b.offer.maps,line:Number(b.offer.threshold),beforeMs:t});if(!f){c.insufficientHistory++;continue;}
  const row={offerId:b.offer.offerId,providerEventId:b.offer.providerEventId,market:b.offer.market,maps:b.offer.maps,line:Number(b.offer.threshold),startAt:b.offer.startAt,observedAt:b.offer.observedAt,
   accountId:b.player.accountId,teamId:b.team.id,opponentTeamId:b.opponent.id,tier:b.offer.tier??null,variant:b.offer.variant??null,...f,historicalFrequency:F.historicalFrequency(fit,b.player.accountId,{maps:b.offer.maps,line:Number(b.offer.threshold),beforeMs:t})};const sig=offerSignature(row);if(seen.has(sig)){c.alreadyFrozen++;continue;}seen.add(sig);rows.push(row);}
 c.forecast=rows.length;if(!rows.length)return {counts:c,key:null};
 const doc={kind:"restricted_esports_pregame_forecast_v1",sport:"DOTA2",platform:"Underdog",date,forecastAt:new Date(t).toISOString(),modelRevision:revision(),
  features:{kills:fits.kills&&{rho:fits.kills.rho,rhoPairs:fits.kills.rhoPairs,dispersion:fits.kills.disp},fantasy:fits.fantasy&&{rho:fits.fantasy.rho,rhoPairs:fits.fantasy.rhoPairs,dispersion:fits.fantasy.disp},historyDocs:docs.length},
  formula:"underdog_moba_fantasy_v1",rows};
 const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/"+date+"/DOTA2-"+sha(bytes).slice(0,24)+".json";
 await immutable(a,key,bytes);const readbackAt=dt(now().toISOString());
 c.prospective=rows.filter(r=>dt(r.startAt)>readbackAt+MIN_LEAD).length;c.retrospectiveNotFrozen=rows.length-c.prospective;
 await appendIndex(a,key,new Date(readbackAt).toISOString());
 return {counts:c,key,readbackAt:new Date(readbackAt).toISOString(),digest:sha(bytes)};
}
// A checked-in digest allowlist is deliberately empty: the reviewed BLAST evidence currently
// verifies just one ordinal, not a complete original-platform event/player crosswalk. Add only
// a separately reviewed immutable source receipt; never admit arbitrary self-asserted flags.
const REVIEWED_ORDER_RECEIPTS=Object.freeze({});
const pos=x=>Number.isSafeInteger(x)&&x>0,hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const pair=(a,b)=>[a,b].sort((x,y)=>x-y).join("|");
const orderPath=id=>BASE+"/ordered-series/"+sha(Buffer.from(String(id)));
const orderValid=(row,p,now)=>p?.kind==="restricted_dota_organizer_order_v1"&&String(p.providerEventId)===String(row.providerEventId)&&
 typeof row.providerEventId==="string"&&row.providerEventId.length>0&&p.startAt===row.startAt&&pos(row.teamId)&&pos(row.opponentTeamId)&&row.teamId!==row.opponentTeamId&&
 pos(p.teamId)&&pos(p.opponentTeamId)&&pair(p.teamId,p.opponentTeamId)===pair(row.teamId,row.opponentTeamId)&&
 pos(p.seriesId)&&pos(p.leagueId)&&typeof p.organizerEventId==="string"&&p.organizerEventId.length>0&&
 typeof p.sourceUrl==="string"&&/^https:\/\/blast\.tv\/dota\//.test(p.sourceUrl)&&
 Number.isFinite(dt(p.observedAt))&&dt(row.startAt)<dt(p.observedAt)&&dt(p.observedAt)<=now&&typeof p.terminal==="boolean"&&
 Array.isArray(p.maps)&&p.maps.length>0&&p.maps.length<=7&&new Set(p.maps.map(m=>m.matchId)).size===p.maps.length&&
 p.maps.every((m,i)=>m.ordinal===i+1&&pos(m.matchId)&&Number.isFinite(dt(m.startAt))&&dt(m.startAt)<dt(m.endAt)&&dt(m.endAt)<=dt(p.observedAt)&&
  (!i||dt(p.maps[i-1].endAt)<=dt(m.startAt)))&&dt(p.maps[0].startAt)>=dt(row.startAt)-30*60000&&dt(p.maps[0].startAt)<=dt(row.startAt)+4*3600000;
async function readOrderedProof(a,row,now,{reviewed=REVIEWED_ORDER_RECEIPTS}={}){
 if(typeof row.providerEventId!=="string"||!row.providerEventId)return null;
 const eventDigest=sha(Buffer.from(row.providerEventId)),expected=reviewed[eventDigest];
 if(!hex(expected))return null;
 const path=orderPath(row.providerEventId),rb=await a.read(path+"/receipt.json",{missingOk:true});
 if(!rb)return null;if(sha(rb)!==expected)throw Error("ordered_receipt_digest_invalid");
 const r=JSON.parse(rb.toString());if(r.kind!=="restricted_dota_organizer_order_receipt_v1"||!hex(r.proofDigest)||!hex(r.sourceDigest)||
    !Number.isFinite(dt(r.readbackAt)))throw Error("ordered_receipt_invalid");
 if(dt(r.readbackAt)>now)return null;
 const [pb,sb]=await Promise.all([a.read(path+"/proofs/"+r.proofDigest+".json",{missingOk:true}),a.read(path+"/sources/"+r.sourceDigest,{missingOk:true})]);
 if(!pb||!sb||sha(pb)!==r.proofDigest||sha(sb)!==r.sourceDigest)throw Error("ordered_proof_digest_invalid");
 const p=JSON.parse(pb.toString());if(p.sourceDigest!==r.sourceDigest||!orderValid(row,p,now)||dt(p.observedAt)>dt(r.readbackAt))throw Error("ordered_proof_identity_invalid");
 return {proof:p,proofDigest:r.proofDigest,receiptDigest:expected,readbackAt:r.readbackAt};
}
function orderedGradeVerified(row,result,order,now){
 const p=order?.proof;if(!orderValid(row,p,now)||!hex(order.proofDigest)||!hex(order.receiptDigest)||!(dt(p.observedAt)<=dt(order.readbackAt)&&dt(order.readbackAt)<=now))return false;
 const ids=row.maps.map(n=>p.maps[n-1]?.matchId);
 return ids.every(pos)&&JSON.stringify(ids)===JSON.stringify(result.matchIds)&&result.seriesId===p.seriesId&&result.leagueId===p.leagueId&&
  result.orderedProofDigest===order.proofDigest&&result.orderedReceiptDigest===order.receiptDigest;
}
// Exact source matching only: map numbers come from independently established organizer order.
function settle(row,matches,{now=Date.now(),order=null}={}){
 const start=dt(row.startAt),cand=matches.filter(m=>{const ts=new Set([m.radiantTeamId,m.direTeamId]);return ts.has(row.teamId)&&ts.has(row.opponentTeamId)&&dt(m.startTime)>=start-30*60000&&dt(m.startTime)<=start+12*3600000;});
 if(!Array.isArray(row.maps)||!row.maps.length||!row.maps.every(pos)||new Set(row.maps).size!==row.maps.length)return {status:"pending",reason:"invalid_map_scope"};
 if(cand.some(m=>!pos(m.matchId))||new Set(cand.map(m=>m.matchId)).size!==cand.length)return {status:"pending",reason:"duplicate_or_invalid_match_id"};
 if(new Set(cand.map(m=>dt(m.startTime))).size!==cand.length)return {status:"pending",reason:"ambiguous_map_start"};
 const series=new Map();for(const m of cand){if(!pos(m.seriesId))return {status:"pending",reason:"series_id_missing"};(series.get(m.seriesId)??series.set(m.seriesId,[]).get(m.seriesId)).push(m);}
 const opening=[...series.values()].map(s=>s.sort((x,y)=>dt(x.startTime)-dt(y.startTime))).filter(s=>dt(s[0].startTime)<=start+4*3600000);
 if(!opening.length)return {status:"pending",reason:now>start+24*3600000?"no_series_found_after_24h":"series_not_yet_found"};
 if(opening.length>1)return {status:"pending",reason:"ambiguous_series"};
 const s=opening[0];if(new Set(s.map(m=>m.leagueId)).size!==1)return {status:"pending",reason:"mixed_league"};
 const p=order?.proof;
 if(!orderValid(row,p,now)||!hex(order.proofDigest)||!hex(order.receiptDigest)||!(dt(p.observedAt)<=dt(order.readbackAt)&&dt(order.readbackAt)<=now))return {status:"pending",reason:"ordered_map_evidence_missing"};
 if(p.seriesId!==s[0].seriesId||p.leagueId!==s[0].leagueId||s.some(m=>!p.maps.some(x=>x.matchId===m.matchId&&dt(x.startAt)===dt(m.startTime)&&dt(x.endAt)===dt(m.startTime)+m.durationSeconds*1000)))return {status:"pending",reason:"ordered_map_evidence_conflict"};
 const by=new Map(s.map(m=>[m.matchId,m])),maps=[];
 for(const n of row.maps){
  const pmap=p.maps[n-1];if(!pmap)return p.terminal?{status:"void",reason:"listed_map_not_played_verified_terminal",seriesId:p.seriesId,orderedProofDigest:order.proofDigest,orderedReceiptDigest:order.receiptDigest}:{status:"pending",reason:"series_terminal_unverified"};
  const m=by.get(pmap.matchId);if(!m)return {status:"pending",reason:"listed_map_statistics_missing"};maps.push(m);
 }
 let total=0;
 for(const m of maps){
  if(!Array.isArray(m.players)||m.players.length!==10||new Set(m.players.map(x=>x.accountId)).size!==10||
     m.players.some(x=>!pos(x.accountId)||![m.radiantTeamId,m.direTeamId].includes(x.teamId))||
     m.players.filter(x=>x.teamId===m.radiantTeamId).length!==5)return {status:"pending",reason:"incomplete_map_roster"};
  const player=m.players.find(x=>x.accountId===row.accountId);
  if(!player)return {status:"void",reason:"player_not_on_verified_listed_map",seriesId:p.seriesId,orderedProofDigest:order.proofDigest,orderedReceiptDigest:order.receiptDigest};
  if(player.teamId!==row.teamId)return {status:"pending",reason:"player_team_conflict"};
  const v=row.market==="kills"?(Number.isSafeInteger(player.kills)&&player.kills>=0?player.kills:null):row.market==="underdogFantasyPoints"?mapScore(player):null;
  if(!Number.isFinite(v))return {status:"pending",reason:"incomplete_statistics"};total+=v;
 }
 total=Math.round(total*100)/100;
 return {status:"graded",actual:total,outcome:total>row.line?"higher":total<row.line?"lower":"push",seriesId:p.seriesId,leagueId:p.leagueId,matchIds:maps.map(m=>m.matchId),orderedProofDigest:order.proofDigest,orderedReceiptDigest:order.receiptDigest};
}
async function readArchivedMap(a,map,now){
 const root="morning/esports-opendota-pro-v1",b=await a.read(root+"/done/"+map.matchId+".json",{missingOk:true});
 if(!b)return null;
 const marker=JSON.parse(b.toString());if(marker.matchId===map.matchId&&typeof marker.rejected==="string")return null;
 const prefix=root+"/matches/"+map.startAt.slice(0,7)+"/"+map.matchId+"-";
 if(marker.matchId!==map.matchId||typeof marker.key!=="string"||!marker.key.startsWith(prefix)||!/^([a-f0-9]{16})\.json$/.test(marker.key.slice(prefix.length)))throw Error("map_archive_marker");
 const raw=await a.read(marker.key,{missingOk:true});
 if(!raw||!marker.key.endsWith("-"+sha(raw).slice(0,16)+".json"))throw Error("map_archive_digest");
 const d=JSON.parse(raw.toString());
 if(d.kind!=="opendota_pro_match_v1"||d.source!==OD||d.matchId!==map.matchId||dt(d.startTime)!==dt(map.startAt)||
    dt(d.startTime)+d.durationSeconds*1000!==dt(map.endAt)||!(dt(map.endAt)<=dt(d.observedAt)&&dt(d.observedAt)<=now)||typeof d.radiantWin!=="boolean")throw Error("map_archive_identity");
 return d;
}
async function grade(a,{now=()=>new Date(),readOrder=readOrderedProof}={}){
 const matchCache=new Map();
 const out={kind:"public_esports_dota_grading_receipt_v1",at:now().toISOString(),forecastDocs:0,rows:0,graded:{higher:0,lower:0,push:0},void:0,pending:{},written:0,partialWritten:0,partialRead:0,archiveMatched:0,archiveMissing:0,archiveInvalid:0,requests:0,paidRequests:0,
  performance:{n:0,correct:0,brier:0},performanceByTier:{}};
 for(const ix of await readIndex(a)){
  const gkey=BASE+"/grades/"+sha(Buffer.from(ix.key)).slice(0,32)+".json";if(await a.read(gkey,{missingOk:true}))continue;
  const raw=await a.read(ix.key,{missingOk:true});if(!raw||!ix.key.endsWith("-"+sha(raw).slice(0,24)+".json")){out.invalidForecast=(out.invalidForecast??0)+1;continue;}
  const doc=JSON.parse(raw.toString());
  if(doc.kind!=="restricted_esports_pregame_forecast_v1"||doc.sport!=="DOTA2"||doc.platform!=="Underdog"||!/^[a-f0-9]{16}$/.test(doc.modelRevision??"")||
     !(dt(doc.forecastAt)<=dt(ix.at)&&dt(ix.at)<=dt(out.at))||!Array.isArray(doc.rows)){out.invalidForecast=(out.invalidForecast??0)+1;continue;}out.forecastDocs++;
  const results=[];
  for(const row of doc.rows){out.rows++;
   if(!(Number.isFinite(dt(row.startAt))&&dt(row.observedAt)<=dt(doc.forecastAt))){
    results.push({offerId:row.offerId,status:"pending",reason:"original_offer_clock_unverified"});out.pending.original_offer_clock_unverified=(out.pending.original_offer_clock_unverified??0)+1;continue;
   }
   if(!(dt(row.startAt)>dt(ix.at)+MIN_LEAD)){results.push({offerId:row.offerId,status:"retrospective_excluded"});out.retrospectiveExcluded=(out.retrospectiveExcluded??0)+1;continue;}
   if(dt(row.startAt)>dt(out.at)){results.push({offerId:row.offerId,status:"pending",reason:"not_started"});out.pending.not_started=(out.pending.not_started??0)+1;continue;}
   const partialArgs={base:BASE,sport:"DOTA2",forecastKey:ix.key,raw,row};
   const prior=await PARTIAL.read(a,{...partialArgs,now:dt(out.at)});
   let s;
   let order=null,invalidOrder=false;try{order=await readOrder(a,row,dt(out.at));}catch{invalidOrder=true;}
   if(prior){
    if(orderedGradeVerified(row,prior.result,order,dt(prior.gradedAt))){s=prior.result;out.partialRead++;}
    else s={offerId:row.offerId,status:"pending",reason:"legacy_grade_order_unverified"};
   }
   else if(!order){s={offerId:row.offerId,status:"pending",reason:invalidOrder?"ordered_map_evidence_invalid":"ordered_map_evidence_missing"};}
   else {
    const ms=[];let invalid=false;
    // Ordered map IDs are known. Read existing native archive by exact ID;
    // no team/player endpoint rediscovery, new provider calls, or inferred map order.
    for(const map of order.proof.maps){
     try{
      if(!matchCache.has(map.matchId))matchCache.set(map.matchId,await readArchivedMap(a,map,dt(out.at)));
      const m=matchCache.get(map.matchId);
      if(m){ms.push(m);out.archiveMatched++;}else out.archiveMissing++;
     }catch{invalid=true;out.archiveInvalid++;}
    }
    const result=invalid?{status:"pending",reason:"map_archive_invalid"}:!ms.length?{status:"pending",reason:"listed_map_statistics_missing"}:settle(row,ms,{now:dt(out.at),order});
    s={offerId:row.offerId,line:row.line,market:row.market,maps:row.maps,tier:row.tier??null,variant:row.variant??null,pHigher:row.pHigher,pLower:row.pLower,...result,source:"opendota",resolvedAt:out.at};
   // Persist only independently decided numeric outcomes; unresolved/void rows retain legacy retry semantics.
   if(s.status==="graded"&&PARTIAL.identity("DOTA2",row)&&await PARTIAL.write(a,{...partialArgs,result:s,gradedAt:out.at}))out.partialWritten++;
   }
   results.push(s);
   // Scored per tier: Underdog alternates (priced multipliers) are never pooled with Standard; rows frozen before tiers
   // were recorded are their own group.
   if(s.status==="graded"){out.graded[s.outcome]++;if(s.outcome!=="push"){const p=row.pHigher/(row.pHigher+row.pLower),y=s.outcome==="higher"?1:0,g=out.performanceByTier[row.tier??"unlabelled_pre_tier"]??={n:0,correct:0,brier:0};
     for(const x of [out.performance,g]){x.n++;x.brier+=(p-y)**2;if((p>=0.5)===(y===1))x.correct++;}}}
   else if(s.status==="void")out.void++;else out.pending[s.reason]=(out.pending[s.reason]??0)+1;}
  // Preserve the legacy complete-document grade, but independently resolved rows are durable immediately.
  if(results.length&&results.every(r=>["graded","void","retrospective_excluded"].includes(r.status))){await immutable(a,gkey,Buffer.from(JSON.stringify({kind:"restricted_esports_grade_v1",forecastKey:ix.key,gradedAt:out.at,results})+"\n"));out.written++;}
 }
 for(const x of [out.performance,...Object.values(out.performanceByTier)])if(x.n)x.brier=Math.round(x.brier/x.n*1e4)/1e4;
 return out;
}
if(require.main===module)(async()=>{const mode=process.argv[2];if(mode!=="grade")throw Error("invalid_mode");console.log(JSON.stringify(await grade(archiveFrom(process.env))));})()
 .catch(e=>{console.error(JSON.stringify({status:"esports_dota_grading_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={freeze,settle,grade,revision,BASE,archivedOfferSignatures,offerSignature,readOrderedProof,orderedGradeVerified,orderPath,readArchivedMap};
