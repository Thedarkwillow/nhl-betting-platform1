"use strict";
// Reuse original source captures; review packets are never manufactured from labels.
const {immutable,sha}=require("./morning-board-identity-join.cjs");
const {fetchPacket}=require("./collect-authorized-esports-export.cjs");
const {originalScope,variantStatus}=require("../src/underdog-original-market-scope.cjs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const model=require("../src/esports-research-v1.cjs");
const root="morning/esports-paper/v1",titles=Object.keys(model.TITLES);
const dt=Date.parse,bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const read=async(a,k)=>{const b=await a.read(k,{missingOk:true});return b?JSON.parse(b):null;};
async function retain(a,kind,doc,clock){
 const b=bytes(doc),k=sha(b);
 await immutable(a,root+"/inputs/"+kind+"/"+k+".json",b);
 const key=root+"/input-receipts/"+kind+"/"+k+".json";
 if(!await read(a,key))await immutable(a,key,bytes({kind:"esports_paper_input_readback_v1",type:kind,digest:k,observedAt:clock()}));
 const r=await read(a,key);
 if(r?.kind!=="esports_paper_input_readback_v1"||r.type!==kind||r.digest!==k||!(dt(r.observedAt)<=dt(clock())))throw Error("invalid_bridge_receipt");
 return {doc,digest:k,knownAt:r.observedAt};
}
async function reviewedBindings(a,clock){
 const m=await read(a,root+"/native-bindings/latest.json");
 if(!m)return {status:"missing_independent_binding_manifest",rows:[]};
 if(m.kind!=="esports_native_independent_binding_index_v1"||!Array.isArray(m.sha256)||m.sha256.length>30||
  !m.sha256.every(digest)||new Set(m.sha256).size!==m.sha256.length)throw Error("invalid_binding_manifest");
 const rows=[];let laterPackets=0;
 for(const k of m.sha256){
  const b=await a.read(root+"/native-bindings/"+k+".json");
  if(!Buffer.isBuffer(b)||b.length>4e6||sha(b)!==k)throw Error("binding_digest_mismatch");
  const d=JSON.parse(b);
  if(d.kind!=="esports_native_independent_binding_v1"||d.independentReviewVerified!==true||d.sourceAuthorized!==true||
     !Array.isArray(d.rows)||d.rows.length>5000||!Number.isFinite(dt(d.reviewedAt)))throw Error("invalid_binding_packet");
  if(dt(d.reviewedAt)>dt(clock())){laterPackets++;continue;}
  for(const row of d.rows)rows.push({...row,bindingDigest:k,reviewedAt:d.reviewedAt});
 }
 return {status:rows.length?"reviewed_binding_readback":laterPackets?"no_as_of_reviewed_bindings":"empty_reviewed_binding_manifest",rows,laterPackets};
}
function bindingReadiness(doc,archiveDigest,bindings,clock){
 const {matchupLabel}=require("./underdog-native-morning.cjs");
 const counts={rows:0,matchupLabelPresent:0,playerLabelPresent:0,exactOfferScope:0,neutralTwoSided:0,exactOriginalBindingKey:0,bindingReviewedByClock:0};
 const keys=new Map();for(const b of bindings){if(b.platform!=="Underdog"||b.title!==doc.sport||b.offerArchiveDigest!==archiveDigest)continue;const k=JSON.stringify([b.offerId,b.operatorPlayerId,b.operatorEventId]);const list=keys.get(k)??[];list.push(b);keys.set(k,list);}
 for(const r of doc.rows){counts.rows++;const n=r.native;if(!n)continue;
  if(matchupLabel(doc.sport,n.eventLabel))counts.matchupLabelPresent++;
  if(typeof n.player==="string"&&n.player.trim())counts.playerLabelPresent++;
  if(originalScope(doc.sport,n.sourceMarket,n.displayMarket)?.offerScopeOnly)counts.exactOfferScope++;
  if(variantStatus(n)==="neutral_two_sided")counts.neutralTwoSided++;
  const candidates=keys.get(JSON.stringify([r.offerId,r.providerPlayerId,r.providerEventId]))??[];
  if(candidates.length===1){counts.exactOriginalBindingKey++;if(dt(candidates[0].reviewedAt)<=dt(clock))counts.bindingReviewedByClock++;}
 }
 return {...counts,labelOnlyNotIdentity:true,providerRequests:0};
}
function bindNative(doc,archiveDigest,bindings,clock){
 const out=[],excluded={},scopeLabels={};const reject=k=>excluded[k]=(excluded[k]??0)+1;
 // Market labels (never player data) of offers whose scope is not mapped, so unsupported scopes can be reviewed.
 const label=n=>[n?.sourceMarket,n?.displayMarket].map(x=>String(x??"").replace(/[^\p{L}\p{N} +_.:/()-]/gu,"").slice(0,60)).join(" | ");
 for(const r of doc.rows){
  const n=r.native,scope=n&&originalScope(doc.sport,n.sourceMarket,n.displayMarket);
  // Underdog alternates (priced multipliers, or one priced side) enter research under their own tier with the original
  // multipliers; only unpriced lines are rejected. Standard stays the balanced line with both multipliers at 1.
  const tv=n&&require("./esports-binding-manifest.cjs").underdogTier(n);
  if(!scope?.offerScopeOnly||!tv||tv.tier==="Underdog unpriced"||
   !Number.isFinite(n.threshold)||!(dt(n.updatedAt)<=dt(doc.at)+2000)||
   (n.expiresAt!==null&&!(dt(n.expiresAt)>dt(clock)+120000))){reject("unsupported_or_unverified_scope");
   const why=!scope?.offerScopeOnly?"scope_not_mapped":!tv||tv.tier==="Underdog unpriced"?"variant_unpriced":!Number.isFinite(n.threshold)?"no_threshold":!(dt(n.updatedAt)<=dt(doc.at)+2000)?"updated_after_capture":"expiring";
   reject("scope_detail_"+why);
   if(why==="scope_not_mapped"&&Object.keys(scopeLabels).length<40){const k=label(n);scopeLabels[k]=(scopeLabels[k]??0)+1;}
   continue;}
  const matches=bindings.filter(b=>b.platform==="Underdog"&&b.title===doc.sport&&b.offerId===r.offerId&&
   b.operatorPlayerId===r.providerPlayerId&&b.operatorEventId===r.providerEventId&&b.offerArchiveDigest===archiveDigest&&
   b.line===n.threshold&&dt(b.startAt)===dt(n.startAt)&&JSON.stringify(b.maps)===JSON.stringify(scope.maps)&&
   b.market===scope.market&&JSON.stringify(b.sideIds?.slice().sort())===JSON.stringify(n.sides.map(x=>x.id).sort())&&
   [b.bindingDigest,b.rosterEvidenceSha256,b.eventEvidenceSha256,b.scopeEvidenceSha256,b.rulesEvidenceSha256].every(digest)&&
   [b.rosterEvidenceSha256,b.eventEvidenceSha256,b.scopeEvidenceSha256,b.rulesEvidenceSha256].every(x=>x!==archiveDigest&&x!==doc.sourceDigest)&&
   b.independentIdentityVerified===true&&b.independentScopeVerified===true&&b.rulesVerified===true&&
   dt(b.reviewedAt)<=dt(clock)&&dt(clock)+900000<=dt(n.startAt));
  if(matches.length!==1){reject("missing_or_ambiguous_independent_binding");continue;}
  const b=matches[0],market=scope.market==="headshots"?"headshotKills":scope.market;
  const o={platform:"Underdog",title:doc.sport,offerId:r.offerId,playerId:b.playerId,teamId:b.teamId,opponentId:b.opponentId,
   seriesId:b.seriesId,market,maps:scope.maps,line:n.threshold,tier:tv.tier,payoutMultipliers:tv.variant.multipliers,lineType:tv.variant.lineType,ruleset:b.ruleset,ruleVersion:b.ruleVersion,
   sourceId:r.offerId,sourceUrl:doc.source,capturedAt:doc.at,seriesStartAt:n.startAt,sides:n.sides.map(x=>x.side==="higher"?"Higher":"Lower"),
   identityVerified:true,scopeVerified:true,originalPlatformOfferVerified:true,authorizedExportVerified:false,
   nativeOriginalVerified:true,independentBindingDigest:b.bindingDigest,originalSideIds:n.sides.map(x=>x.id)};
  if(!model.validOffer(o)){reject("canonical_contract_invalid");continue;}out.push(o);
 }
 return {rows:out,excluded,scopeLabels};
}
async function nativePacket(a,date,slot,title,bindings,clock){
 const base="morning/"+date+"/"+slot+"/underdog-native/scheduled/",r=await read(a,base+title+"-receipt.json");
 if(!r)return {report:{title,status:"no_scheduled_native_receipt"},packet:null};
 if(r.kind!=="underdog_scheduled_esports_observation_v1"||r.sport!==title||r.date!==date||r.slot!==slot||
    !digest(r.archiveDigest)||!digest(r.sourceDigest)||!Number.isSafeInteger(r.rows)||r.rows<=0||r.rows>25000||
    ![r.at,r.readbackAt].every(t=>sameSlot(t,date,slot))||!(dt(r.at)<=dt(r.readbackAt)&&dt(r.readbackAt)<=dt(clock())))throw Error("native_receipt_invalid");
 const b=await a.read(base+title+"-"+r.archiveDigest+".json");
 if(!Buffer.isBuffer(b)||sha(b)!==r.archiveDigest)throw Error("native_board_digest");
 const d=JSON.parse(b);
 if(d.kind!=="restricted_underdog_native_research_v1"||d.source!=="https://api.underdogfantasy.com/v1/over_under_lines"||
   d.platform!=="Underdog"||d.sport!==title||d.date!==date||d.slot!==slot||(d.trigger!=="schedule"&&!(d.trigger==="workflow_dispatch"&&d.triggerIdentification==="external_in_hour_dispatch"&&r.trigger===d.trigger&&r.triggerIdentification===d.triggerIdentification))||
   d.at!==r.at||d.sourceDigest!==r.sourceDigest||!Number.isFinite(dt(d.httpDate))||Math.abs(dt(d.httpDate)-dt(d.at))>120000||
   !Array.isArray(d.rows)||d.rows.length!==r.rows)throw Error("native_board_contract");
 const x=bindNative(d,r.archiveDigest,bindings,clock());
 return {report:{title,status:x.rows.length?"independently_bound_native_offers":"native_offers_unqualified",originalRows:r.rows,accepted:x.rows.length,excluded:x.excluded,bindingReadiness:bindingReadiness(d,r.archiveDigest,bindings,clock())},
  packet:x.rows.length?{kind:"reviewed_native_esports_offer_packet_v1",platform:"Underdog",sourceResponseSha256:r.sourceDigest,
    archiveDigest:r.archiveDigest,capturedAt:d.at,receivedAt:clock(),rows:x.rows}:null};
}
async function historicalPackets(a,clock){
 const base="esports/authorized-finals/v1",m=await read(a,base+"/latest.json");
 if(!m)return {status:"no_authorized_final_batches",packets:[],batches:0};
 if(m.kind!=="restricted_esports_authorized_final_index_v1"||!Array.isArray(m.sha256)||m.sha256.length>30||
    new Set(m.sha256).size!==m.sha256.length||!m.sha256.every(digest))throw Error("final_manifest_invalid");
 const packets=[];let mapEnvelopes=0;
 for(const k of m.sha256){
  const b=await a.read(base+"/batches/"+k+".json");
  if(!Buffer.isBuffer(b)||b.length>4e6||sha(b)!==k)throw Error("final_batch_digest");
  const d=JSON.parse(b);
  if(d.kind!=="authorized_esports_final_result_batch_v1"||d.sourceAuthorized!==true||
    !Array.isArray(d.offers)||!Array.isArray(d.finals))throw Error("final_batch_invalid");
  // Only full independently reviewed normalized map envelopes may cross this
  // boundary. Legacy offer-result records lack the model's history contract.
  for(const doc of Array.isArray(d.mapStatistics)?d.mapStatistics:[]){
   if(doc.kind!=="authorized_esports_map_statistics_v1"||doc.sourceAuthorized!==true||
     doc.independentReviewVerified!==true||!digest(doc.sourceDocumentSha256)||
     !Array.isArray(doc.rows)||doc.rows.length>50000)continue;
   mapEnvelopes++;packets.push(await retain(a,"maps",doc,clock));
  }
 }
 return {status:packets.length?"reviewed_history_connected":"final_batches_without_reviewed_history",packets,batches:m.sha256.length,mapEnvelopes};
}
async function bridge(a,{clock,env,date,slot,mode,fetcher=fetchPacket}){
 const report={native:[],exports:[],paidRequests:0,rawRowsPublished:0},packets=[];
 // Read-only audit on push/grade; never request provider data unless the explicit no-charge approval is configured.
 const b=await reviewedBindings(a,clock);report.bindings=b.status;
 if(["06","09"].includes(slot))for(const title of titles){
  try{const x=await nativePacket(a,date,slot,title,b.rows,clock);report.native.push(x.report);
   if(x.packet&&mode==="freeze")packets.push(await retain(a,"offers",x.packet,clock));
  }catch{report.native.push({title,status:"native_receipt_or_binding_invalid"});}
 }
 for(const [platform,u,k] of [["PrizePicks","PP_ESPORTS_EXPORT_URL","PP_ESPORTS_EXPORT_TOKEN"],["Underdog","UD_ESPORTS_EXPORT_URL","UD_ESPORTS_EXPORT_TOKEN"]]){
  const configured=!!(env[u]&&env[k]),approved=env.ESPORTS_NO_METERED_EXPORT_APPROVED==="1";
  if(mode!=="freeze"||!configured||!approved){report.exports.push({platform,configured,approved,status:"not_called"});continue;}
  try{const x=await fetcher(platform,env[u],env[k],undefined,clock);report.exports.push(x.report);
   if(x.packet)packets.push(await retain(a,"offers",x.packet,clock));
  }catch{report.exports.push({platform,status:"source_or_contract_failed"});}
 }
 const history=await historicalPackets(a,clock);
 report.history={status:history.status,batches:history.batches,mapEnvelopes:history.mapEnvelopes??0};
 return {report,packets,mapPackets:history.packets};
}
module.exports={retain,reviewedBindings,bindingReadiness,bindNative,nativePacket,historicalPackets,bridge};
