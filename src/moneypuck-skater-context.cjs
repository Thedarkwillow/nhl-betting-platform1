"use strict";
// Strict comparison to separately retained official NHL finals. Raw provider rows never leave restricted intake.
const {createHash}=require("node:crypto"),dt=Date.parse;
const sha=b=>createHash("sha256").update(b).digest("hex"),h=s=>/^[a-f0-9]{64}$/.test(s??""),n=x=>Number.isSafeInteger(x)&&x>=0,q=x=>Number.isFinite(x)&&x>=0;
const pt=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
const key=(g,p)=>g+"|"+p,instant=t=>Number.isFinite(dt(t));
const BASE="morning/moneypuck-skater-context-v1/";
function reconcile(source,docs,{canonical,now}){
 if(source?.kind!=="restricted_moneypuck_source_candidate_v1"||![2024,2025,2026].includes(source.season)||source.attribution!=="MoneyPuck.com"||!h(source.sourceSha256)||!n(source.sourceBytes)||source.sourceBytes===0||source.historicalSourcePublicationClockVerified!==false||!instant(source.observedAt)||dt(source.observedAt)>now||!Array.isArray(source.rows)||source.rows.length===0)throw Error("source_contract");
 const finals=new Map(),conflicts=new Set();
 for(const d of docs){
  if(d.kind!=="nhl_official_recent_final_stats_v1"||!instant(d.observedAt)||dt(d.observedAt)>now)continue;
  for(const g of d.games??[]){
   const e=g.event;
   if(e?.namespace!=="nhl:official"||e.status!=="post"||e.completed!==true||!new RegExp("^"+source.season+"02\\d{4}$").test(String(e.eventId))||!h(g.sourceDigest)||!(dt(e.startAt)<dt(g.observedAt)&&dt(g.observedAt)<=dt(d.observedAt))||!Array.isArray(e.teams)||e.teams.length!==2)continue;
   const teams=e.teams.map(t=>canonical(t.abbr));if(!teams[0]||!teams[1]||teams[0]===teams[1])continue;
   for(const p of g.rows??[]){
    const team=canonical(p.team),opponent=teams.find(t=>t!==team),m=/^(\d{1,2}):([0-5]\d)$/.exec(p.toi??"");
    if(p.appeared!==true||!teams.includes(team)||!m||!n(p.stats?.sog)||!n(p.stats?.goals)||p.stats.goals>p.stats.sog||!/^\d{7}$/.test(String(p.playerId)))continue;
    const v={team,opponent,sog:p.stats.sog,goals:p.stats.goals,toi:Number(m[1])*60+Number(m[2]),startAt:new Date(dt(e.startAt)).toISOString(),officialObservedAt:g.observedAt,officialDigest:g.sourceDigest};
    const k=key(e.eventId,p.playerId),prior=finals.get(k);
    if(prior&&["team","opponent","sog","goals","toi","startAt"].some(f=>prior[f]!==v[f])){conflicts.add(k);continue;}
    if(!prior||dt(v.officialObservedAt)<dt(prior.officialObservedAt))finals.set(k,v);
   }
  }
 }
 const counts={sourceRows:source.rows.length,officialFinalRows:finals.size,sourceGames:0,matchedRows:0,matchedGames:0,missingOfficial:0,officialConflict:0,identityMismatch:0,statMismatch:0,invalidSource:0,duplicateSources:0,defensiveXgRows:0,defensiveHighDangerRows:0};
 const seen=new Set(),matched=[],sourceGames=new Set(),matchedGames=new Set(),duplicates=new Set();
 for(const x of source.rows){const k=key(x.gameId,x.playerId);if(seen.has(k))duplicates.add(k);seen.add(k);}
 for(const x of source.rows){
  const k=key(x.gameId,x.playerId),team=canonical(x.team),opponent=canonical(x.opponent);
  if(duplicates.has(k)){counts.duplicateSources++;continue;}
  if(!new RegExp("^"+source.season+"02\\d{4}$").test(x.gameId)||!/^\d{7}$/.test(x.playerId)||!team||!opponent||team===opponent||!n(x.toi)||x.toi<=0||x.toi>3900||!n(x.sog)||!n(x.goals)||x.goals>x.sog||!q(x.xg)||!q(x.xOnGoal)||!n(x.highDanger)||!/^\d{4}-\d{2}-\d{2}$/.test(x.gameDate)){counts.invalidSource++;continue;}
  sourceGames.add(x.gameId);
  if(conflicts.has(k)){counts.officialConflict++;continue;}
  const v=finals.get(k);if(!v){counts.missingOfficial++;continue;}
  if(v.team!==team||v.opponent!==opponent||pt.format(new Date(v.startAt))!==x.gameDate){counts.identityMismatch++;continue;}
  if(v.sog!==x.sog||v.goals!==x.goals||v.toi!==x.toi){counts.statMismatch++;continue;}
  matchedGames.add(x.gameId);if(q(x.onIceAgainstXg))counts.defensiveXgRows++;if(q(x.onIceAgainstHighDanger))counts.defensiveHighDangerRows++;
  matched.push({gameId:x.gameId,playerId:x.playerId,team,opponent,gameDate:x.gameDate,startAt:v.startAt,officialObservedAt:v.officialObservedAt,officialDigest:v.officialDigest,toi:x.toi,sog:x.sog,goals:x.goals,xg:x.xg,xOnGoal:x.xOnGoal,highDanger:x.highDanger,onIceAgainstXg:q(x.onIceAgainstXg)?x.onIceAgainstXg:null,onIceAgainstHighDanger:q(x.onIceAgainstHighDanger)?x.onIceAgainstHighDanger:null});
 }
 counts.sourceGames=sourceGames.size;counts.matchedGames=matchedGames.size;counts.matchedRows=matched.length;
 return {kind:"restricted_moneypuck_skater_context_v1",season:source.season,source:source.source,sourceSha256:source.sourceSha256,attribution:"MoneyPuck.com",sourceObservedAt:source.observedAt,retrospectiveSourcePublicationUnverified:true,ownerReportedInternalPermission:true,productionWeightsApproved:false,independentXgTruthVerified:false,counts,rows:matched};
}
async function write(a,result,{clock=()=>new Date().toISOString(),immutable,protectedWindow}){
 if(!result.rows.length)return {status:"no_exact_official_matches",counts:result.counts,paidRequests:0};
 if(protectedWindow(dt(clock())))return {status:"protected_window_skip",paidRequests:0,counts:result.counts};
 const payload=Buffer.from(JSON.stringify(result)+"\n"),digest=sha(payload),prefix=BASE+result.season+"/"+result.sourceSha256+"/";
 const k=prefix+digest+".json";await immutable(a,k,payload);
 const existing=await a.read(prefix+"receipts/"+digest+".json",{missingOk:true});
 if(existing){const r=JSON.parse(existing);if(r.kind!=="restricted_moneypuck_skater_context_receipt_v1"||r.digest!==digest||r.key!==k||!(dt(result.sourceObservedAt)<=dt(r.readbackAt))||!(dt(r.readbackAt)<=dt(clock())))throw Error("archive_receipt_conflict");}
 else {if(protectedWindow(dt(clock())))throw Error("protected_before_receipt");const receipt={kind:"restricted_moneypuck_skater_context_receipt_v1",key:k,digest,readbackAt:clock()};if(!(dt(result.sourceObservedAt)<=dt(receipt.readbackAt)))throw Error("archive_clock");await immutable(a,prefix+"receipts/"+digest+".json",Buffer.from(JSON.stringify(receipt)+"\n"));}
 return {status:"restricted_moneypuck_context_readback_verified",season:result.season,sourceSha256:result.sourceSha256,normalizedDigest:digest,counts:result.counts,paidRequests:0,independentXgTruthVerified:false,productionWeightsApproved:false};
}
// The two completed legacy archives predate the global guard. Do not redownload them.
// A new authorized refresh would require a reviewed scope/revision rather than resetting a claim.
const LEGACY_COMPLETED=Object.freeze({2025:"2026-12-22",2026:"2026-12-21"});
const SEASONS=[2024,2025,2026];
async function claimDownload(a,season,{clock=()=>Date.now(),protectedWindow}){
 if(!SEASONS.includes(season))throw Error("invalid_season");
 const now=clock(),date=pt.format(new Date(now));
 const held=reason=>({claimed:false,reason,date});
 const safe=()=>{const t=clock();return !protectedWindow(t)&&pt.format(new Date(t))===date;};
 if(!safe())return held("protected_or_day_changed");
 if(Object.hasOwn(LEGACY_COMPLETED,season))return held("season_archive_already_verified");
 const seasonKey=BASE+"attempts-v2/seasons/"+season+".json";
 if(await a.read(seasonKey,{missingOk:true}))return held("season_already_attempted");
 // The legacy main job is serialized with this job, and could have consumed today's
 // budget before deployment. Read all admitted legacy season keys for this date.
 if(Object.values(LEGACY_COMPLETED).includes(date))return held("legacy_day_already_claimed");
 for(const s of SEASONS)if(await a.read(BASE+"attempts/"+s+"/"+date+".json",{missingOk:true}))return held("legacy_day_already_claimed");
 if(!safe())return held("protected_or_day_changed");
 const payload=Buffer.from(JSON.stringify({kind:"restricted_moneypuck_download_claim_v2",season,date,observedAt:new Date(now).toISOString()})+"\n");
 if(!await a.putIfAbsent(BASE+"attempts-v2/days/"+date+".json",payload))return held("day_already_claimed");
 if(!safe())return held("protected_or_day_changed");
 if(!await a.putIfAbsent(seasonKey,payload))return held("season_already_attempted");
 if(!safe())return held("protected_or_day_changed");
 return {claimed:true,date,reason:"source_attempt_claimed"};
}
module.exports={reconcile,write,claimDownload};
