"use strict";
// Private, read-only input contracts; only immutable aggregates may leave the runner.
// A reviewed source envelope is a claim requiring independent source review,
// not a substitute for platform settlement. No network calls in this script.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),{execFileSync}=require("node:child_process");
const model=require("../src/esports-research-v1.cjs");
const at=Date.parse,sha=x=>crypto.createHash("sha256").update(x).digest("hex"),hash=x=>sha(JSON.stringify(x));
const dirs={offers:"outputs/esports/authorized-original-offers",maps:"outputs/esports/authorized-map-statistics",freeze:"outputs/esports/prospective-frozen"};
const realRoot=path.resolve(__dirname,"..");
function r2Provenance(root){
 if(process.env.RESTRICTED_STORAGE!=="r2")return null;
 const f=path.join(root,".r2-provenance.json");
 if(!fs.existsSync(f))throw Error("r2 provenance required");
 const d=JSON.parse(fs.readFileSync(f,"utf8"));if(d.kind!=="esports_r2_provenance_v1"||typeof d.files!=="object")throw Error("r2 provenance invalid");return d;
}
function load(root,dir){
 const base=path.join(root,dir),out=[],counts={read:0,rejected:0},r2=r2Provenance(root);
 if(!fs.existsSync(base))return {out,counts};
 const git=a=>execFileSync("git",a,{cwd:root,encoding:"utf8",timeout:15000,maxBuffer:12*1024*1024}).trim();
 for(const name of fs.readdirSync(base).filter(x=>/^[A-Za-z0-9_-]{1,120}\.json$/.test(x)).sort().slice(-200)){
  const rel=dir+"/"+name;
  try{
   const p=path.join(root,rel);if(fs.lstatSync(p).isSymbolicLink()||fs.statSync(p).size>8_000_000)throw Error("file");
   if(r2){
    // R2 chain provenance: the first chain entry that contained this file, attributed to its independent readback receipt clock.
    const pv=r2.files[rel];if(!pv||!pv.receiptAt||pv.entry===undefined)throw Error("no receipt");
    const raw=fs.readFileSync(p,"utf8");
    if(!Number.isFinite(at(pv.receiptAt)))throw Error("clock");
    out.push({doc:JSON.parse(raw),first:pv.receiptAt,digest:sha(raw),commit:"r2-chain-entry-"+pv.entry});counts.read++;continue;
   }
   const commits=git(["log","--format=%H","--",rel]).split("\n").filter(Boolean);
   if(commits.length!==1||git(["status","--porcelain","--",rel]))throw Error("not immutable");
   const first=git(["show","-s","--format=%cI",commits[0]]),raw=git(["show",commits[0]+":"+rel]);
   if(!Number.isFinite(at(first)))throw Error("clock");
   out.push({doc:JSON.parse(raw),first,digest:sha(raw),commit:commits[0]});counts.read++;
  }catch{counts.rejected++;}
 }
 return {out,counts};
}
const sourceHash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const verifiedMap=r=>model.validMap(r)&&r.sourceAuthorized===true&&r.officialFinalVerified===true&&r.scoringContractVerified===true&&sourceHash(r.sourceDocumentSha256)&&r.scheduleDispositionVerified===true&&r.chronobreakResolved===true&&r.forfeit===false&&(["CS2","VALORANT"].includes(r.title)?r.overtimeIncluded===true&&r.participationThresholdVerified===true:r.playedFullMap===true);
function collectMaps(files){
 const rows=[];
 for(const x of files){
  const d=x.doc;
  if(d?.kind!=="authorized_esports_map_statistics_v1"||d.sourceAuthorized!==true||d.independentReviewVerified!==true||!sourceHash(d.sourceDocumentSha256)||!Array.isArray(d.rows)||d.rows.length>50000)continue;
  for(const r of d.rows)if(verifiedMap(r)&&r.sourceDocumentSha256===d.sourceDocumentSha256&&at(r.observedAt)<=at(x.first))rows.push({...r,archiveFirstGitAt:x.first,archiveDigest:x.digest});
 }
 // Identical copies may recur; conflicting semantic records cannot be selected.
 const dedup=new Map(),bad=new Set();
 for(const r of rows){const k=JSON.stringify([r.title,r.seriesId,r.mapIndex,r.playerId]);const semantic=hash([r.title,r.seriesId,r.mapIndex,r.mapId,r.playerId,r.teamId,r.opponentId,r.ruleset,r.startAt,r.endAt,r.exposure,r.exposureUnit,r.stats,r.edition,r.mode,r.mapName,r.role,r.patch,r.rosterId,r.lan,r.opponentTier]);const prev=dedup.get(k);
  if(prev&&prev.semantic!==semantic){bad.add(k);continue;}if(!prev||at(r.archiveFirstGitAt)<at(prev.r.archiveFirstGitAt))dedup.set(k,{r,semantic});
 }
 return [...dedup].filter(([k])=>!bad.has(k)).map(([,x])=>x.r);
}
const identity=o=>hash([o.platform,o.title,o.offerId,o.seriesId,o.playerId,o.market,o.maps,o.line,o.tier,o.ruleVersion,o.ruleset]);
const validSourceOffer=o=>model.validOffer(o)&&o.originalPlatformOfferVerified===true&&o.authorizedExportVerified===true;
function originalOffers(files){
 const out=[];
 for(const x of files){
  const d=x.doc;
  if(d?.kind!=="authorized_esports_original_offer_export_v1"||d.authenticatedExportTransport!==true||d.isDemo!==false||!sourceHash(d.sourceResponseSha256)||!Array.isArray(d.rows)||d.rows.length>5000)continue;
  for(const o of d.rows)if(validSourceOffer(o)&&o.platform===d.platform&&at(o.capturedAt)<=at(d.capturedAt)&&at(d.capturedAt)<=at(d.receivedAt)&&at(d.receivedAt)<=at(x.first)&&at(x.first)+900000<=at(o.seriesStartAt))out.push({offer:o,offerDigest:x.digest,offerFirstGitAt:x.first,sourceResponseSha256:d.sourceResponseSha256});
 }
 return out;
}
function build(offers,maps,previous,now,rev){
 const rows=[],excluded={staleOrLate:0,duplicate:0,noHistory:0,noOfferedDirection:0};
 const existing=new Set(previous.flatMap(x=>x.doc?.kind==="esports_prospective_frozen_v2"&&Array.isArray(x.doc.rows)?x.doc.rows.map(r=>r.key):[]));
 for(const x of offers.sort((a,b)=>at(a.offer.capturedAt)-at(b.offer.capturedAt))){
  const o=x.offer,key=identity(o);
  if(at(x.offerFirstGitAt)>at(now)||at(o.capturedAt)>at(now)||at(now)-at(o.capturedAt)>900000||at(now)+900000>at(o.seriesStartAt)){excluded.staleOrLate++;continue;}
  if(existing.has(key)){excluded.duplicate++;continue;}
  const eligible=maps.filter(r=>at(r.archiveFirstGitAt)<=at(o.capturedAt)&&at(r.observedAt)<=at(o.capturedAt));
  const p=model.predict(o,eligible);
  if(p.status!=="research_only"){excluded.noHistory++;continue;}
  const b=p.baseline,side=b.higher>b.lower?"Higher":b.lower>b.higher?"Lower":null;
  if(!side||!o.sides.includes(side)){excluded.noOfferedDirection++;continue;}
  existing.add(key);
  rows.push({key,offer:o,forecast:p,frozenDirection:side,offerDigest:x.offerDigest,offerFirstGitAt:x.offerFirstGitAt,mapArchiveDigests:[...new Set(eligible.filter(r=>r.title===o.title&&r.playerId===o.playerId&&p.priorSeriesIds.includes(r.seriesId)).map(r=>r.archiveDigest))].sort()});
 }
 return {kind:"esports_prospective_frozen_v2",generatedAt:now,modelRevision:rev,rows,excluded,researchOnly:true,platformSettlementVerified:false,modelPromoted:false};
}
// Diagnostic bins use frozen probabilities only; no fit on the evaluation outcomes.
function calibration(){return {n:0,brier3Sum:0,logLoss3Sum:0,bins:Array.from({length:10},()=>({n:0,pSum:0,ySum:0}))};}
function addCalibration(a,p,outcome){
 const actual={higher:Number(outcome==="Higher"),lower:Number(outcome==="Lower"),push:Number(outcome==="Push")};
 a.n++;a.brier3Sum+=["higher","lower","push"].reduce((n,k)=>n+(p[k]-actual[k])**2,0);
 a.logLoss3Sum-=Math.log(Math.max(1e-15,p[outcome.toLowerCase()]));
 const den=p.higher+p.lower;
 if(outcome!=="Push"&&den>0){const q=p.higher/den,b=a.bins[Math.min(9,Math.floor(q*10))];b.n++;b.pSum+=q;b.ySum+=actual.higher;}
}
function summarizeCalibration(a){
 const bins=a.bins.map((b,i)=>({lower:i/10,upper:(i+1)/10,n:b.n,meanProbability:b.n?b.pSum/b.n:null,observedHigherRate:b.n?b.ySum/b.n:null}));
 const n=a.bins.reduce((s,b)=>s+b.n,0);
 return {resolved:a.n,threeOutcomeBrier:a.n?a.brier3Sum/a.n:null,threeOutcomeLogLoss:a.n?a.logLoss3Sum/a.n:null,conditionalHigherECE:n?a.bins.reduce((s,b)=>s+Math.abs(b.pSum-b.ySum),0)/n:null,reliabilityBins:bins,calibrationApproved:false};
}
// Frozen-batch conservative paper portfolios, not payout/EV or a joint probability estimate.
// All candidates (including pending and pushes) enter ranking BEFORE outcomes are examined.
function paperAudit(batches){
 const totals={};for(let n=2;n<=6;n++)totals[n]={registered:0,pending:0,pushOrVoidUnresolved:0,decided:0,allCorrect:0,notAllCorrect:0,insufficientCandidates:0};
 for(const batch of Object.values(batches)){
  const sorted=[...batch].sort((a,b)=>b.p-a.p||a.key.localeCompare(b.key)),selected=[],used=new Set();
  for(const x of sorted){
   const ids=[x.series,x.player,x.team,x.opponent];
   if(ids.some(k=>used.has(k)))continue;
   ids.forEach(k=>used.add(k));selected.push(x);if(selected.length===6)break;
  }
  for(let n=2;n<=6;n++){
   const s=totals[n];if(selected.length<n){s.insufficientCandidates++;continue;}
   const legs=selected.slice(0,n);s.registered++;
   if(legs.some(x=>x.outcome===null)){s.pending++;continue;}
   if(legs.some(x=>x.outcome==="Push")){s.pushOrVoidUnresolved++;continue;}
   s.decided++;if(legs.every(x=>x.side===x.outcome))s.allCorrect++;else s.notAllCorrect++;
  }
 }
 return {selection:"same frozen file/platform/UTC slate, distinct series/player/team/opponent, highest marginal side probability",overlappingSizesNotIndependent:true,payoutVerified:false,jointProbabilityVerified:false,researchOnly:true,bySize:totals};
}
const armList=['exposure','opponent','mapPool','rolePatch','lanTier'];
const clock=x=>typeof x==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(x)?at(x):NaN;
const safeReceipt=x=>typeof x==='string'&&/^https:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?$/.test(x);
// The original offer identifies its opponent, but other context requires a
// separately reviewed receipt and must have been known before offer capture.
function contextApproved(o,arm,offerSource){
 if(arm==='opponent')return true;
 const c=o.context;
 return c?.independentEvidenceVerified===true&&sourceHash(c.sourceDocumentSha256)&&
  c.sourceDocumentSha256!==offerSource&&c.sourceDocumentSha256!==o.sourceDocumentSha256&&safeReceipt(c.sourceUrl)&&
  Number.isFinite(clock(c.knownAt))&&clock(c.knownAt)<=clock(o.capturedAt);
}
function contextPair(o,frozen,replayed,arm,offerSource){
 if(!armList.includes(arm)||!contextApproved(o,arm,offerSource))return null;
 const pick=x=>arm==='exposure'?x.exposureChallenger:x.contextChallengers?.[arm];
 const a=pick(frozen),b=pick(replayed),p=a?.probabilities;
 if(!a||!b||hash(a)!==hash(b)||!Number.isSafeInteger(a.n)||a.n<12||
  !p||![p.higher,p.lower,p.push].every(x=>Number.isFinite(x)&&x>=0&&x<=1)||
  Math.abs(p.higher+p.lower+p.push-1)>1e-8||p.higher+p.lower<=0)return null;
 return p.higher/(p.higher+p.lower);
}
const pairGroup=(o,arm)=>JSON.stringify([o.title,o.market,o.maps,o.platform,o.tier,o.ruleset,o.ruleVersion,
 o.title==='COD'?o.edition:null,o.title==='COD'?o.mode:null,arm]);
const measures=['candidate','incumbent','neutral50'];
const error=(p,y)=>({brier:(p-y)**2,logLoss:-Math.log(Math.max(1e-15,y?p:1-p))});
function matchedContext(groups,o,arm,candidate,incumbent,y){
 const key=pairGroup(o,arm),g=groups[key]??={series:new Map(),dates:new Set()};
 const s=g.series.get(o.seriesId)||{n:0,scores:Object.fromEntries(measures.map(k=>[k,{brier:0,logLoss:0}]))};
 for(const [k,p] of Object.entries({candidate,incumbent,neutral50:.5})){
  const e=error(p,y);s.scores[k].brier+=e.brier;s.scores[k].logLoss+=e.logLoss;
 }
 s.n++;g.series.set(o.seriesId,s);g.dates.add(o.seriesStartAt.slice(0,10));
}
function contextSummary(groups){
 return Object.fromEntries(Object.entries(groups).map(([k,g])=>{
  const bySeries=[...g.series.values()],n=bySeries.reduce((s,x)=>s+x.n,0);
  const score=(metric,equalSeries)=>Object.fromEntries(measures.map(arm=>[arm,
   bySeries.reduce((s,x)=>s+x.scores[arm][metric]/(equalSeries?x.n:1),0)/(equalSeries?bySeries.length:n)]));
  return [k,{n,distinctSeries:bySeries.length,distinctUtcDates:g.dates.size,brier:score('brier',false),
   logLoss:score('logLoss',false),seriesEqualBrier:score('brier',true),seriesEqualLogLoss:score('logLoss',true),
   evidenceMinimumMet:n>=100&&bySeries.length>=30&&g.dates.size>=10,approved:false}];
 }));
}
function grade(files,maps,offers=[]){
 const offerProof=new Map();for(const x of offers){const k=JSON.stringify([identity(x.offer),x.offerDigest,x.offerFirstGitAt]);offerProof.set(k,x);}
 const group={},seen=new Set(),counts={registered:0,decided:0,pending:0,push:0,lateOrInvalid:0,duplicate:0};let totalBrier=0;const challenger={},contexts={},cal=calibration(),batches={};
 for(const f of files){
  const d=f.doc;if(d?.kind!=="esports_prospective_frozen_v2"||!Array.isArray(d.rows)||!Number.isFinite(at(d.generatedAt))||at(d.generatedAt)>at(f.first)||!/^[a-f0-9]{40}$/.test(d.modelRevision||""))continue;
  for(const r of d.rows){
   const o=r.offer,p=r.forecast?.baseline;
   if(!validSourceOffer(o)||r.key!==identity(o)||!sourceHash(r.offerDigest)||!Array.isArray(r.mapArchiveDigests)||!r.mapArchiveDigests.length||!r.mapArchiveDigests.every(sourceHash)||!p||![p.higher,p.lower,p.push].every(x=>Number.isFinite(x)&&x>=0&&x<=1)||Math.abs(p.higher+p.lower+p.push-1)>1e-8||at(r.offerFirstGitAt)>at(d.generatedAt)||at(f.first)+900000>at(o.seriesStartAt)){counts.lateOrInvalid++;continue;}
   const proof=offerProof.get(JSON.stringify([r.key,r.offerDigest,r.offerFirstGitAt])),original=proof?.offer;
   const prior=maps.filter(x=>at(x.archiveFirstGitAt)<=at(o.capturedAt)&&at(x.observedAt)<=at(o.capturedAt));
   const check=original?model.predict(original,prior):null;
   const expected=p.higher>p.lower?"Higher":p.lower>p.higher?"Lower":null;
   const digests=[...new Set(prior.filter(x=>x.title===o.title&&x.playerId===o.playerId&&check?.priorSeriesIds?.includes(x.seriesId)).map(x=>x.archiveDigest))].sort();
   if(!original||hash(original)!==hash(o)||check?.status!=="research_only"||hash(check.baseline)!==hash(p)||hash(check.priorSeriesIds)!==hash(r.forecast.priorSeriesIds)||hash(digests)!==hash([...r.mapArchiveDigests].sort())||!expected||r.frozenDirection!==expected||!o.sides.includes(expected)){counts.lateOrInvalid++;continue;}
   const actualStarts=maps.filter(x=>x.title===o.title&&x.seriesId===o.seriesId&&o.maps.includes(x.mapIndex)).map(x=>at(x.startAt));
   if(actualStarts.some(x=>x<at(f.first)+900000)){counts.lateOrInvalid++;continue;}
   if(seen.has(r.key)){counts.duplicate++;continue;}seen.add(r.key);counts.registered++;
   const k=JSON.stringify([o.title,o.market,o.maps,o.platform,o.tier]),g=group[k]??={registered:0,pending:0,push:0,decided:0,wins:0,higher:0,brierSum:0,cal:calibration(),series:new Set(),dates:new Set()};g.registered++;
   const final=model.grade(o,maps),outcome=final.status==="statistical_result_only"&&["Higher","Lower","Push"].includes(final.outcome)?final.outcome:null;
   const batchKey=JSON.stringify([f.digest||f.first,d.generatedAt,o.platform,o.seriesStartAt.slice(0,10)]);
   const prefix=o.title+":";
   (batches[batchKey]??=[]).push({key:r.key,p:p[r.frozenDirection.toLowerCase()],side:r.frozenDirection,outcome,series:prefix+"series:"+o.seriesId,player:prefix+"player:"+o.playerId,team:prefix+"team:"+o.teamId,opponent:prefix+"team:"+o.opponentId});
   if(outcome){addCalibration(cal,p,outcome);addCalibration(g.cal,p,outcome);}
   if(outcome===null){counts.pending++;g.pending++;continue;}
   if(final.outcome==="Push"){counts.push++;g.push++;continue;}
   const den=p.higher+p.lower;if(!den){counts.pending++;g.pending++;continue;}
   const y=Number(final.outcome==="Higher"),q=p.higher/den;
   counts.decided++;g.decided++;g.higher+=y;g.wins+=Number(r.frozenDirection===final.outcome);g.brierSum+=(q-y)**2;totalBrier+=(q-y)**2;g.series.add(o.seriesId);g.dates.add(o.seriesStartAt.slice(0,10));
   const alt=r.forecast.lolCountChallenger;if(o.title==="LOL"&&alt&&check.lolCountChallenger&&hash(alt)===hash(check.lolCountChallenger)&&[alt.higher,alt.lower,alt.push].every(x=>Number.isFinite(x)&&x>=0&&x<=1)&&Math.abs(alt.higher+alt.lower+alt.push-1)<1e-8&&alt.higher+alt.lower>0){const v=alt.higher/(alt.higher+alt.lower),z=challenger[k]??={n:0,baselineBrierSum:0,countBrierSum:0,baselineWins:0,countWins:0};z.n++;z.baselineBrierSum+=(q-y)**2;z.countBrierSum+=(v-y)**2;z.baselineWins+=Number(Number(q>.5)===y);z.countWins+=Number(Number(v>.5)===y);}
   for(const arm of armList){const v=contextPair(original,r.forecast,check,arm,proof.sourceResponseSha256);if(v!==null)matchedContext(contexts,o,arm,v,q,y);}
  }
 }
 // Only groups by market/platform/scope; no players, offers, or private IDs.
 return {counts,calibration:summarizeCalibration(cal),paperLineups:paperAudit(batches),contextMatched:contextSummary(contexts),lolCountMatched:Object.fromEntries(Object.entries(challenger).map(([k,z])=>[k,{n:z.n,baselineBrier:z.baselineBrierSum/z.n,countBrier:z.countBrierSum/z.n,baselineWins:z.baselineWins,countWins:z.countWins,approved:false}])),brier:counts.decided?totalBrier/counts.decided:null,groups:Object.fromEntries(Object.entries(group).map(([k,g])=>[k,{registered:g.registered,pending:g.pending,push:g.push,decided:g.decided,wins:g.wins,hitRate:g.decided?g.wins/g.decided:null,alwaysHigher:g.decided?g.higher/g.decided:null,alwaysLower:g.decided?1-g.higher/g.decided:null,brier:g.decided?g.brierSum/g.decided:null,calibration:summarizeCalibration(g.cal),distinctSeries:g.series.size,dates:g.dates.size,evidenceMinimumMet:g.decided>=100&&g.series.size>=30&&g.dates.size>=10,approved:false}]))};
}
function main(){
 const [rootArg,mode]=process.argv.slice(2),root=fs.realpathSync(rootArg);
 if(root===realRoot||!(fs.existsSync(path.join(root,".git"))||process.env.RESTRICTED_STORAGE==="r2")||!["audit","freeze"].includes(mode))throw Error("restricted archive required");
 const a=load(root,dirs.offers),m=load(root,dirs.maps),f=load(root,dirs.freeze),maps=collectMaps(m.out),offers=originalOffers(a.out);
 const now=new Date().toISOString(),rev=execFileSync("git",["rev-parse","HEAD"],{cwd:realRoot,encoding:"utf8"}).trim(),next=build(offers,maps,f.out,now,rev);
 if(mode==="freeze"&&next.rows.length){
  const dest=path.join(root,dirs.freeze);fs.mkdirSync(dest,{recursive:true,mode:0o700});
  fs.writeFileSync(path.join(dest,now.replace(/[-:.]/g,"")+".json"),JSON.stringify(next)+"\n",{flag:"wx",mode:0o600});
 }
 const out={kind:"esports_prospective_archive_audit_v2",offerFiles:a.counts,mapFiles:m.counts,frozenFiles:f.counts,eligibleOffers:offers.length,verifiedMapRows:maps.length,freezeCandidates:next.rows.length,freezeExcluded:next.excluded,grade:grade(f.out,maps,offers),paidRequests:0,rawRowsPublished:0,platformSettlementVerified:false,modelPromoted:false};
 console.log(JSON.stringify(out));
}
if(require.main===module){try{main()}catch{console.error("Restricted prospective evidence audit failed closed");process.exitCode=1;}}
module.exports={build,grade,collectMaps,originalOffers,verifiedMap,identity,paperAudit,calibration,addCalibration,summarizeCalibration};
