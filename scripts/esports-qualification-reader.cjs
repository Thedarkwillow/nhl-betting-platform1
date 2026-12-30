"use strict";
// Counts-only research bridge (proposed by ChatGPT in #1052, integrated by claude-models): archived title-specific
// esports model outputs are not V1–V5. Reads digest-checked original immutable pregame forecast documents and their
// terminal grade documents, checks timing, exact offer keys, outcome consistency, settlement source and the historical
// baseline, and evaluates separate per-title slices with the shared evaluator. No esports revision has been frozen with
// an approved reserve, so every slice is research-only and never qualified.
const {createHash}=require("node:crypto");
const Q=require("../src/model-qualification.cjs");
const PARTIAL=require("./esports-grade-row-receipts.cjs");
const {readOrderedProof,orderedGradeVerified}=require("./esports-dota-forecasts.cjs");
const hash=x=>createHash("sha256").update(x).digest("hex");
const dt=Date.parse;
// Rows frozen before tier labelling (#1035) may be Underdog alternates: their own group, never pooled with Standard.
const tiers=new Set(["standard","goblin","demon","native_variant","unlabelled_pre_tier"]);
// The native Underdog binder retains original display tier labels. Normalize only
// explicitly recognized two-sided labels for the research grouping; do not
// silently pool one-sided or unpriced variants with Standard or alternates.
const tierOf=(x,sport)=>sport==="DOTA2"&&x.tier==="Standard"?"standard":
 sport==="DOTA2"&&x.tier==="Underdog alternate"?"native_variant":x.tier??"unlabelled_pre_tier";
const exactIdentity=(sport,x)=>{const eventId=sport==="DOTA2"?x.providerEventId:sport==="CS2"?x.providerGameId:x.bp?.matchId,playerId=sport==="DOTA2"?x.accountId:x.bp?.playerId;
 if(!["string","number"].includes(typeof eventId)||!["string","number"].includes(typeof playerId)||!String(eventId).trim()||!String(playerId).trim())return null;
 return {eventId:String(eventId),playerId:String(playerId),period:"maps:"+x.maps.join("-")};};
const ratio=(h,l)=>Number.isFinite(h)&&Number.isFinite(l)&&h>=0&&l>=0&&h<=1&&l<=1&&h+l>0&&h+l<=1.001?h/(h+l):null;
// Per-title archive contracts (from the writers: scripts/esports-cod-offers.cjs, esports-valorant-offers.cjs,
// esports-dota-forecasts.cjs, esports-cs2-offers.cjs, esports-lol-offers.cjs).
const positiveId=x=>Number.isSafeInteger(x)&&x>0;
const nonemptyId=x=>(typeof x==="string"&&x.trim().length>0)||positiveId(x);
const lolKey=o=>hash(["LOL",o.projectionId,o.line,o.tier??""].join("|")).slice(0,32);
async function lolOriginal(a,d){
 if(d.source!=="partner-api.prizepicks.com"||typeof d.captureKey!=="string"||!/^morning\/esports-partner-offers-v1\/\d{4}-\d{2}-\d{2}\/\d{4}-LOL\.json$/.test(d.captureKey)||!/^[a-f0-9]{64}$/.test(d.captureSha256??""))return null;
 try{
  const raw=await read(a,d.captureKey);if(!raw||hash(raw)!==d.captureSha256)return null;
  const cap=JSON.parse(raw);if(cap.kind!=="restricted_partner_esports_offer_capture_v1"||cap.title!=="LOL"||!Array.isArray(cap.rows)||!(dt(cap.capturedAt)<=dt(d.forecastAt)))return null;
  const index=new Map(),conflicts=new Set();
  for(const o of cap.rows){if(!nonemptyId(o?.projectionId)||!Number.isFinite(o.line))continue;const k=lolKey(o);if(index.has(k))conflicts.add(k);else index.set(k,o);}
  return {cap,index,conflicts};
 }catch{return null;}
}
function lolOfferVerified(x,original){
 if(!original||!nonemptyId(x.projectionId)||!nonemptyId(x.providerGameId)||!nonemptyId(x.providerPlayerId)||x.offerKey!==lolKey(x)||original.conflicts.has(x.offerKey))return false;
 const o=original.index.get(x.offerKey);if(!o)return false;
 return x.capturedAt===original.cap.capturedAt&&o.projectionId===x.projectionId&&o.providerGameId===x.providerGameId&&o.providerPlayerId===x.providerPlayerId&&
  o.stat===x.stat&&o.market===x.market&&o.line===x.line&&(o.tier??null)===(x.tier??null)&&o.eventStartsAt===x.startAt&&(o.lineUpdatedAt??null)===(x.lineUpdatedAt??null)&&
  (x.lineUpdatedAt==null||dt(x.lineUpdatedAt)<=dt(x.capturedAt))&&Array.isArray(o.maps)&&Array.isArray(x.maps)&&o.maps.length===x.maps.length&&o.maps.every((m,i)=>m===x.maps[i]);
}
const TITLES={
 COD:{base:"morning/esports-cod-forecast-v1",platform:"PrizePicks",source:"breakingpoint_match_games",id:"offerKey",
  rowOk:x=>x.stat==="kills",model:x=>ratio(x.forecast?.model?.pHigher,x.forecast?.model?.pLower),hist:x=>ratio(x.forecast?.historicalFrequency?.pHigher,x.forecast?.historicalFrequency?.pLower),
  // Mode mismatch is post-game information: counted (modeMismatch) but never used to drop a forecast (no hindsight selection).
  modeMismatch:y=>y.modeMatch===false,gradeOk:()=>true},
 VALORANT:{base:"morning/esports-valorant-forecast-v1",platform:"PrizePicks",source:"vlr_match_page",id:"offerKey",
  rowOk:x=>x.stat==="kills",model:x=>ratio(x.forecast?.model?.pHigher,x.forecast?.model?.pLower),hist:x=>ratio(x.forecast?.historicalFrequency?.pHigher,x.forecast?.historicalFrequency?.pLower),gradeOk:()=>true,
  // Same binding rule as the grader (#1075): documents frozen before the VLR.gg clock fix stored Eastern wall time read as
  // UTC, so normalize them; a binding more than 90 minutes from the offer start is excluded before any grade lookup, and a
  // malformed clock fails closed. Frozen forecasts are never changed.
  clock:(d,x)=>{const raw=x.bp?.matchStartAt;if(typeof raw!=="string")return "clockInvalid";
   const v=d.vlrClock==="utc_from_eastern"?dt(raw):dt(require("./collect-vlr-valorant.cjs").normalizeClock({match:{datetime:raw}}).match.datetime);
   if(!Number.isFinite(v)||!Number.isFinite(dt(x.startAt)))return "clockInvalid";return Math.abs(v-dt(x.startAt))<=90*60000?null:"clockExcluded";}},
 DOTA2:{base:"morning/esports-forecast-v1",platform:"Underdog",source:"opendota",id:"offerId",
  rowOk:x=>["kills","underdogFantasyPoints"].includes(x.market),model:x=>ratio(x.pHigher,x.pLower),hist:x=>ratio(x.historicalFrequency?.pHigher,x.historicalFrequency?.pLower),gradeOk:()=>true},
 CS2:{base:"morning/esports-cs2-forecast-v1",platform:"PrizePicks",source:"kaggle:ektarr/counter-strike-pro-matches",id:"offerKey",
  rowOk:x=>x.stat==="kills"&&x.bp?.rule==="recent_team_rosters_exact_name",model:x=>ratio(x.forecast?.model?.pHigher,x.forecast?.model?.pLower),hist:x=>ratio(x.forecast?.historicalFrequency?.pHigher,x.forecast?.historicalFrequency?.pLower),gradeOk:y=>Number.isSafeInteger(y.matchId)&&Number.isSafeInteger(y.datasetVersion)&&y.datasetVersion>0},
 LOL:{base:"morning/esports-lol-forecast-v1",platform:"PrizePicks",source:"grid_series_state",id:"offerKey",original:lolOriginal,offerVerified:lolOfferVerified,
  rowOk:x=>x.stat==="kills"&&x.bp?.source==="grid"&&x.bp.rule==="grid_fixture_current_rosters_exact_name"&&[x.bp.matchId,x.bp.playerId,x.bp.teamId,x.bp.opponentId,x.bp.golggPlayerId].every(positiveId)&&x.bp.teamId!==x.bp.opponentId&&Array.isArray(x.maps)&&x.maps.every(m=>Number.isSafeInteger(m)&&m>0&&m<=7),
  model:x=>ratio(x.forecast?.model?.pHigher,x.forecast?.model?.pLower),hist:x=>ratio(x.forecast?.historicalFrequency?.pHigher,x.forecast?.historicalFrequency?.pLower),
  clock:(_d,x,ix)=>{const v=dt(x?.bp?.matchStartAt),s=dt(x?.startAt),r=dt(ix.at);if(![v,s,r].every(Number.isFinite))return "clockInvalid";
   return Math.abs(v-s)<=90*60000&&r<Math.min(v,s)-900000?null:"clockExcluded";},
  gradeOk:(y,x,g)=>g?.sport==="LOL"&&Number.isSafeInteger(y.actual)&&y.actual>=0&&dt(y.resolvedAt)===dt(g.gradedAt)&&dt(y.resolvedAt)>Math.max(dt(x.startAt),dt(x.bp.matchStartAt))}};
async function read(a,key){const b=await a.read(key,{missingOk:true});return b?Buffer.from(b):null;}
// New CS2 Underdog writer freezes a full SHA-256 revision and exact native
// board digest. Its roster-only pairing and 12-hour dataset settlement do
// NOT independently establish the organizer fixture or ordered played maps.
// Count and verify the source lane, but never add these rows to Q.evaluate.
const CS2_UD_BASE="morning/esports-cs2-underdog-forecast-v1",CS2_UD_SOURCE="https://api.underdogfantasy.com/v1/over_under_lines";
async function cs2UnderdogBoard(a,d,date,cache){
 const k=JSON.stringify([date,d.boardSha256,d.boardObservedAt,d.forecastAt]);
 if(cache.has(k))return cache.get(k);
 const {nativeScheduled}=require("./multisport-board-model-intake.cjs"),{offerOf}=require("./esports-binding-manifest.cjs");
 let result=null;
 for(const slot of ["06","09"])try{
  const b=await nativeScheduled(a,date,slot,"CS2",d.forecastAt);
  if(!b||b.r.sha256!==d.boardSha256||b.r.observedAt!==d.boardObservedAt||b.d.source!==CS2_UD_SOURCE)continue;
  const by=new Map();
  for(const r of b.d.rows)if(r.native){
   const o=offerOf(r,b.r.observedAt,"CS2"),line=o.threshold===null||o.threshold===""?NaN:Number(o.threshold);
   if(o.market!=="kills"||!Number.isFinite(line)||!Array.isArray(o.maps)||!o.maps.length||!Array.isArray(o.matchup?.sides)||o.matchup.sides.length!==2)continue;
   const id=hash(["CS2","Underdog",o.offerId,line].join("|")).slice(0,32);
   if(by.has(id)){by.set(id,null);continue;}
   by.set(id,{...o,line,lineUpdatedAt:r.native.updatedAt??null});
  }
  result={by,observedAt:b.r.observedAt};break;
 }catch{/* original receipt unavailable or unverified; never substitute */}
 // Keep at most one verified normalized source board in memory; repeated
 // documents within that exact board/cutoff reuse its lookup.
 cache.clear();cache.set(k,result);return result;
}
function cs2UnderdogOriginal(x,b){
 const o=b?.by.get(x.offerKey);
 return Boolean(o&&nonemptyId(x.offerId)&&nonemptyId(x.providerGameId)&&nonemptyId(x.providerPlayerId)&&
 x.offerId===o.offerId&&x.providerGameId===o.providerEventId&&x.providerPlayerId===o.providerPlayerId&&x.stat==="kills"&&x.market===o.market&&
 x.line===o.line&&x.startAt===o.startAt&&x.tier===o.tier&&JSON.stringify(x.variant)===JSON.stringify(o.variant)&&
 x.capturedAt===b.observedAt&&(x.lineUpdatedAt??null)===o.lineUpdatedAt&&
 (x.lineUpdatedAt==null||dt(x.lineUpdatedAt)<=dt(x.capturedAt))&&Array.isArray(x.maps)&&x.maps.length===o.maps.length&&x.maps.every((n,i)=>Number.isSafeInteger(n)&&n>0&&n===o.maps[i])&&new Set(x.maps).size===x.maps.length);
}
async function cs2UnderdogCoverage(a,now,maxIndex){
 const c={status:"no_forecast_archive",documents:0,rows:0,duplicateDocuments:0,duplicates:0,invalidEvidence:0,late:0,originalOfferVerified:0,originalOfferUnverified:0,eventAndOrderedMapProofMissing:0,missingGrade:0,invalidGradeEvidence:0,unverifiedDecidedGrade:0,unverifiedNonDecidedGrade:0,matched:0,byTier:{}};
 const docs=new Set(),offers=new Set(),cache=new Map();
 for(let i=1;i<=maxIndex;i++){
  const ib=await read(a,CS2_UD_BASE+"/index/"+i+".json");if(!ib)break;
  let ix;try{ix=JSON.parse(ib);}catch{c.invalidEvidence++;continue;}
  const m=typeof ix?.key==="string"&&ix.key.startsWith(CS2_UD_BASE+"/")&&/^(\d{4}-\d\d-\d\d)\/CS2-[a-f0-9]{24}\.json$/.exec(ix.key.slice(CS2_UD_BASE.length+1));
  if(!m||!(dt(ix.at)<=now)){c.invalidEvidence++;continue;}
  if(docs.has(ix.key)){c.duplicateDocuments++;continue;}docs.add(ix.key);
  const raw=await read(a,ix.key);if(!raw||!ix.key.endsWith("-"+hash(raw).slice(0,24)+".json")){c.invalidEvidence++;continue;}
  let d;try{d=JSON.parse(raw);}catch{c.invalidEvidence++;continue;}
  if(d?.kind!=="restricted_esports_pregame_forecast_v1"||d.sport!=="CS2"||d.platform!=="Underdog"||d.source!==CS2_UD_SOURCE||
   !/^[a-f0-9]{64}$/.test(d.modelRevision??"")||!/^[a-f0-9]{64}$/.test(d.boardSha256??"")||
   !(dt(d.boardObservedAt)<=dt(d.forecastAt)&&dt(d.forecastAt)<=dt(ix.at))||!Array.isArray(d.rows)||d.rows.length>25000){c.invalidEvidence++;continue;}
  c.documents++;c.rows+=d.rows.length;
  const board=await cs2UnderdogBoard(a,d,m[1],cache),gb=await read(a,CS2_UD_BASE+"/grades/"+hash(ix.key).slice(0,32)+".json");
  let g=null,invalid=false;
  if(gb)try{g=JSON.parse(gb);if(g.kind!=="restricted_esports_grade_v1"||g.sport!=="CS2"||g.forecastKey!==ix.key||!(dt(g.gradedAt)<=now)||!Array.isArray(g.results)||g.results.length>25000||g.results.some(r=>!r||typeof r!=="object"||!nonemptyId(r.offerKey)))throw Error("grade_contract");}catch{invalid=true;}
  const by=new Map(),conflicts=new Set();if(g&&!invalid)for(const r of g.results){if(by.has(r.offerKey))conflicts.add(r.offerKey);else by.set(r.offerKey,r);}
  for(const x of d.rows){
   if(!x||typeof x.startAt!=="string"||!Number.isFinite(dt(x.startAt))){c.invalidEvidence++;continue;}
   if(!(dt(ix.at)<dt(x.startAt)-900000)){c.late++;continue;}
   if(!cs2UnderdogOriginal(x,board)){c.originalOfferUnverified++;continue;}
   if(offers.has(x.offerKey)){c.duplicates++;continue;}offers.add(x.offerKey);
   c.originalOfferVerified++;c.eventAndOrderedMapProofMissing++;
   const tier=["Standard","Underdog alternate","Underdog one-sided","Underdog unpriced"].includes(x.tier)?x.tier:"unknown";
   c.byTier[tier]=(c.byTier[tier]??0)+1;
   if(invalid||conflicts.has(x.offerKey)){c.invalidGradeEvidence++;continue;}
   let y=by.get(x.offerKey),gradeAt=g?.gradedAt;
   if(!g)try{const part=await PARTIAL.read(a,{base:CS2_UD_BASE,sport:"CS2",forecastKey:ix.key,raw,row:x,now});if(part){y=part.result;gradeAt=part.gradedAt;}}catch{c.invalidGradeEvidence++;continue;}
   if(!y){c.missingGrade++;continue;}
   if(!(dt(gradeAt)>dt(x.startAt))||y.source!=="kaggle:ektarr/counter-strike-pro-matches"||!positiveId(y.datasetVersion)||!(dt(y.resolvedAt)>dt(x.startAt)&&dt(y.resolvedAt)<=dt(gradeAt))){c.invalidGradeEvidence++;continue;}
   if(y.status==="graded"){
    if(!positiveId(y.matchId)||!Number.isSafeInteger(y.actual)||y.actual<0||(y.actual>x.line?"higher":y.actual<x.line?"lower":"push")!==y.outcome){c.invalidGradeEvidence++;continue;}
    if(y.outcome==="push")c.unverifiedNonDecidedGrade++;else c.unverifiedDecidedGrade++;
   }else if(y.status==="void")c.unverifiedNonDecidedGrade++;else c.invalidGradeEvidence++;
  }
 }
 if(c.documents)c.status="independent_event_and_ordered_map_proof_required";else if(c.invalidEvidence)c.status="archive_unverified";
 return c;
}
async function run(a,{now=Date.now(),maxIndex=5000,readDotaOrder=readOrderedProof}={}){
 const snapshots=[],grades=[],coverage={};
 for(const [sport,T] of Object.entries(TITLES)){
  if(!T){coverage[sport]={status:"no_forecast_archive"};continue;}
  const c=coverage[sport]={documents:0,rows:0,matched:0,...(T.clock?{clockExcluded:0,clockInvalid:0}:{}),...(sport==="DOTA2"?{orderUnverified:0,invalidOrderEvidence:0,legacyOrderMissingBaseline:0,originalOfferClockUnverified:0}:{}),...(sport==="CS2"?{changedTeamIdHeld:0}:{}),...(T.original?{originalOfferUnverified:0}:{}),modeMismatch:0,unlabelledTier:0,missingGrade:0,invalidEvidence:0,late:0,nonDecided:0,missingBaseline:0,duplicates:0,otherSport:0};
  const seen=new Set();
  for(let i=1;i<=maxIndex;i++){
   const ib=await read(a,T.base+"/index/"+i+".json");if(!ib)break;
   let ix;try{ix=JSON.parse(ib);}catch{c.invalidEvidence++;continue;}
   if(typeof ix.key!=="string"||!ix.key.startsWith(T.base+"/")||!/^\d{4}-\d\d-\d\d\/[A-Z0-9]+-[a-f0-9]{24}\.json$/.test(ix.key.slice(T.base.length+1))||!(dt(ix.at)<=now)){c.invalidEvidence++;continue;}
   const raw=await read(a,ix.key);if(!raw||!ix.key.endsWith("-"+hash(raw).slice(0,24)+".json")){c.invalidEvidence++;continue;}
   let d;try{d=JSON.parse(raw);}catch{c.invalidEvidence++;continue;}
   if(d.kind==="restricted_esports_pregame_forecast_v1"&&d.sport!==sport){c.otherSport++;continue;}
   if(d.kind!=="restricted_esports_pregame_forecast_v1"||d.platform!==T.platform||!/^[a-f0-9]{16}$/.test(d.modelRevision)||!(dt(d.forecastAt)<=dt(ix.at))||!Array.isArray(d.rows)){c.invalidEvidence++;continue;}
   c.documents++;c.rows+=d.rows.length;
   // Clock gate first: excluded rows never count as missing grades and never reuse a prior grade result.
   const live=T.clock?d.rows.filter(x=>{const why=T.clock(d,x,ix);if(why)c[why]++;return !why;}):d.rows;
   const original=T.original?await T.original(a,d):null;
   const gb=await read(a,T.base+"/grades/"+hash(ix.key).slice(0,32)+".json");
   let g=null;if(gb){try{g=JSON.parse(gb);}catch{c.invalidEvidence++;continue;}
   if(g.kind!=="restricted_esports_grade_v1"||(g.sport!=null&&g.sport!==sport)||g.forecastKey!==ix.key||!(dt(g.gradedAt)<=now)||!Array.isArray(g.results)){c.invalidEvidence++;continue;}}
   const by=new Map(),conflicts=new Set();
   for(const r of g?.results??[]){const k=r[T.id];if(by.has(k))conflicts.add(k);else by.set(k,r);}
   const rs=[];
   for(const x of live){
    const id=x[T.id];let y=by.get(id),gradeAt=g?.gradedAt;
    if(!(dt(ix.at)<dt(x.startAt)-900000)){c.late++;continue;}
    if(T.offerVerified&&!T.offerVerified(x,original)){c.originalOfferUnverified++;continue;}
    if(!g&&["DOTA2","CS2"].includes(sport)){try{const p=await PARTIAL.read(a,{base:T.base,sport,forecastKey:ix.key,raw,row:x,now});if(p){y=p.result;gradeAt=p.gradedAt;}}catch{c.invalidEvidence++;continue;}}
    if(!y){c.missingGrade++;continue;}
    if(conflicts.has(id)||typeof id!=="string"&&typeof id!=="number"||!tiers.has(tierOf(x,sport))||!T.rowOk(x)||typeof x.market!=="string"||!Number.isFinite(x.line)||!Array.isArray(x.maps)||!x.maps.length||!x.maps.every(n=>Number.isSafeInteger(n)&&n>0)||new Set(x.maps).size!==x.maps.length||y.source!==T.source||!(dt(gradeAt)>dt(x.startAt))){c.invalidEvidence++;continue;}
    if(y.status!=="graded"||!["higher","lower"].includes(y.outcome)){c.nonDecided++;continue;}
    // Results matched after the source renumbered both teams rest on lineups, not on organizer evidence. Hold them out of the
    // research slices until that evidence exists; the archived grades stay unchanged. Counts decided rows only.
    if(sport==="CS2"&&y.teamIdentity!=null&&y.teamIdentity.changedTeamId!==false){c.changedTeamIdHeld++;continue;}
    if(!Number.isFinite(y.actual)||(y.actual>x.line?"higher":y.actual<x.line?"lower":"push")!==y.outcome||!T.gradeOk(y,x,g)){c.invalidEvidence++;continue;}
    const identity=exactIdentity(sport,x);if(!identity){c.invalidEvidence++;continue;}
    const p=T.model(x),h=T.hist(x);
    if(sport==="DOTA2"){
     let order=null;try{order=await readDotaOrder(a,x,dt(gradeAt));}catch{c.invalidOrderEvidence++;}
     if(!orderedGradeVerified(x,y,order,dt(gradeAt))){c.orderUnverified++;if(p===null||h===null){c.missingBaseline++;c.legacyOrderMissingBaseline++;}continue;}
     if(!(dt(x.observedAt)<=dt(d.forecastAt))){c.originalOfferClockUnverified++;continue;}
    }
    if(p===null||h===null){c.missingBaseline++;continue;}
    const offerId=sport+":"+id;if(seen.has(offerId)){c.duplicates++;continue;}seen.add(offerId);
    if(T.modeMismatch?.(y))c.modeMismatch++;if(x.tier==null)c.unlabelledTier++;
    const row={platform:d.platform,sport,tier:tierOf(x,sport),market:x.market,line:x.line,offerId,asOf:d.forecastAt,startAt:x.startAt,...identity};
    rs.push({...row,pHigher:{esports_model:p}});grades.push({...row,outcome:y.outcome,actual:y.actual,officialFinalAt:gradeAt,baseline:{higher:h,lower:1-h}});c.matched++;
   }
   if(rs.length)snapshots.push({rows:rs,readbackAt:ix.at,revisions:{esports_model:d.modelRevision}});
  }
  if(sport==="LOL"&&c.documents===0&&c.invalidEvidence===0&&c.otherSport===0)coverage[sport]={status:"no_forecast_archive"};
 }
 coverage.CS2.underdog=await cs2UnderdogCoverage(a,now,maxIndex);
 const ev=Q.evaluate(snapshots,grades),slices=ev.map(s=>({...s,frozen:false,qualified:false}));
 return {researchOnly:true,coverage,rejected:ev.rejected,slices};
}
module.exports={run,TITLES};
