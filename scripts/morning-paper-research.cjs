"use strict";
const fs=require("node:fs");
const {archiveFrom,immutable,rosterJoin,providerRow}=require("./morning-board-identity-join.cjs");
const {readUnderdogPaper}=require("./morning-underdog-paper-input.cjs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {ROOT,readDocs,nflSeason}=require("./build-current-prop-nfl-rush-context.cjs");
const {archive}=require("./report-native-workload-matchup.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {LEAGUES,fetchLeague}=require("./collect-live-partner-nhl-nfl.cjs");
const {COLUMNS,offeredSides,sideTier}=require("../src/partner-prizepicks-board.cjs");
const {classify}=require("../src/operator-prop-research-scope.cjs");
const {hash,dt,MODEL,categories,isSport,frame,grade,organize,fit,evaluate}=require("../src/morning-paper-calibration.cjs");
const {values:marketValues,operatorLabel}=require("../src/morning-prop-market-history.cjs");
const {makeRoleShadow}=require("./morning-nfl-role-shadow.cjs");
const courtIce=require("./morning-court-ice-role-shadow.cjs");
const shotPaper=require("./nba-shot-zone-paper.cjs");
const rushPaper=require("./morning-nfl-rush-forward.cjs");
const weatherPaper=require("./morning-nfl-weather-paper.cjs");
const teamPaper=require("./morning-team-matchup-paper.cjs");
const goaliePaper=require("./morning-goalie-saves-shadow.cjs");
const parity=require("../src/model-parity-context.cjs");
const sports=["NFL","NHL","NBA"],iso=x=>new Date(dt(x)).toISOString(),now=()=>new Date().toISOString();
const safeRowList=x=>Array.isArray(x)&&x.length<=25000;
const archBase="morning/paper-cal-v1";
const mapping=m=>m==="shotsOnGoal"?"sog":m;
const cutoffDate=(t,days)=>dayClock(dt(t)-days*86400000).date;
// Per-process memo of the parsed final archives. history() is called once per freeze clock (about 46 times in one
// challenger snapshot), and every call re-read ~4,000 files with one git process each (~40 s per call). NBA/NHL files are
// content-addressed at HEAD (name = sha256, verified on read), so the memo is keyed by HEAD; NFL season files are keyed
// by name, size and mtime. The docs are only read here, never mutated, so outputs are identical to uncached calls.
const archiveMemo=new Map(),nflFileMemo=new Map();
function finalArchive(root,sport){
 const head=require("node:child_process").execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim(),k=[root,sport,head].join("\0");
 if(!archiveMemo.has(k))archiveMemo.set(k,archive(root,sport));
 return archiveMemo.get(k);
}
// retainFiles:false suits a process that reads one cutoff once: NFL season files that lose the as-of selection are released
// instead of all being kept for the next cutoff. The selected documents and rows are the same either way.
function history(root,at,{context=false,sport=null,retainFiles=true}={}){
 if(sport!==null&&!['NBA','NHL','NFL'].includes(sport))throw Error('history_sport');
 const out=[];
 const add=(sport,market,playerId,eventId,startAt,availableAt,value,details)=>{
  if(Number.isSafeInteger(value)&&Number.isFinite(dt(startAt))&&dt(startAt)<dt(availableAt)&&dt(availableAt)<=dt(at))
   out.push({sport,market,playerId:String(playerId),eventId:String(eventId),startAt:iso(startAt),availableAt:iso(availableAt),value,officialFinal:true,...(context?details:{})});
 };
 const active=nflSeason(at);
 if(!sport||sport==='NFL')for(const {doc:d} of readDocs(root,[active-3,active-2,active-1,active],{notAfter:at,allowMissing:true,cache:retainFiles?nflFileMemo:null})){
  const games=new Map(d.games.filter(g=>g.completedScoreObserved===true).map(g=>[g.gameId,g]));
  for(const p of d.playerRows){
   const g=games.get(p.gameId);
   if(!g||p.gameStartAt!==g.startAt||p.team===p.opponent||![[g.home,g.away],[g.away,g.home]].some(([a,b])=>a===p.team&&b===p.opponent))continue;
   // A recorded on-field opportunity establishes participation. A missing or
   // all-zero stat-only row is not proof of a graded zero or a void.
   for(const [m,v] of Object.entries(marketValues("NFL",p))){
    const unit=m.startsWith("passing_")?"attempts":m.startsWith("rushing_")?"carries":
      m.startsWith("receiving_")||m==="receptions"?"targets":m.startsWith("fg_")?"fg_att":m.startsWith("pat_")?"pat_att":null;
    const n=unit&&p.stats?.[unit];
    add("NFL",m,p.playerId,g.gameId,g.startAt,d.observedAt,v,context?{opponent:p.opponent,team:p.team,
      venue:g.neutralSite===true?null:p.team===g.home?"home":p.team===g.away?"away":null,season:d.season,
      workload:Number.isSafeInteger(n)&&n>=0?{unit,value:n}:null}:null);
   }
  }
 }
 if(!sport||sport==="NBA")for(const d of finalArchive(root,"NBA")){
  if(d.kind!=="nba_official_web_final_history_v1"||d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true||
    !String(d.gameId).padStart(10,"0").startsWith("002")||!/^[a-f0-9]{64}$/.test(d.sourceResponseSha256??""))continue;
  // venueV2 (challenger v2 only; a separate field the frozen model never reads): the official box row's home flag (observed).
  // Fallback when absent: nba.com box URLs read /game/{away}-vs-{home}-{gameId}, which agreed with the home flag on all
  // 28,755 archived rows and with the official schedule's explicit home/away on 34/34 overlapping games (derived).
  const ord=/\/game\/([a-z]{2,4})-vs-([a-z]{2,4})-(\d{10})(?:[/?#]|$)/.exec(String(d.sourceUrl??""));
  const venueOfTeam=t=>ord&&Number(ord[3])===Number(d.gameId)&&t?(String(t).toLowerCase()===ord[2]?"home":String(t).toLowerCase()===ord[1]?"away":null):null;
  for(const p of d.rows??[])if(p.gameId===d.gameId&&p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true)
   for(const [m,v] of Object.entries(marketValues("NBA",p)))add("NBA",m,p.playerId,d.gameId,d.startAt,d.capturedAt,v,context?{opponent:p.opponent,team:p.team??null,
    workload:Number.isFinite(p.minutes)&&p.minutes>0?{unit:"minutes",value:p.minutes}:null,venueV2:typeof p.home==="boolean"?(p.home?"home":"away"):venueOfTeam(p.team)}:null);
 }
 const pp=(!sport||sport==="NHL")?require("../src/nhl-power-play-history.cjs").index(root,at):null;
 if(!sport||sport==="NHL")for(const d of finalArchive(root,"NHL")){
  if(d.kind!=="nhl_official_recent_final_stats_v1"||dt(d.observedAt)>dt(at))continue;
  for(const g of d.games??[]){
   const e=g.event;
   if(e?.namespace!=="nhl:official"||e.status!=="post"||e.completed!==true||!/^\d{4}02\d{4}$/.test(String(e.eventId))||
    !/^[a-f0-9]{64}$/.test(g.sourceDigest??"")||dt(g.observedAt)>dt(d.observedAt))continue;
   const proof=pp(g);
   if(proof&&dt(g.observedAt)<=dt(proof.observedAt))for(const p of proof.skaters){
    const time=/^(\d{1,2}):([0-5]\d)$/.exec(p.toi??""),v=proof.values[p.playerId];
    if(!time||!(+time[1]*60+ +time[2]>0)||!Number.isSafeInteger(v)||v<0||!e.teams.some(t=>t.abbr===p.team))continue;
    const details=context?{team:p.team,
     opponent:e.teams.find(t=>t.abbr!==p.team)?.abbr,workload:{unit:"ice_minutes",value:+time[1]+ +time[2]/60}}:null;
    add("NHL","powerPlayPoints",p.playerId,e.eventId,e.startAt,proof.observedAt,v,details);
    if(!g.rows.some(x=>x.playerId===p.playerId)&&Number.isSafeInteger(p.assists)&&p.assists>=0)
     add("NHL","assists",p.playerId,e.eventId,e.startAt,proof.observedAt,p.assists,details);
   }
   for(const p of g.rows??[])if(p.appeared===true&&e.teams?.some(t=>t.abbr===p.team))
    for(const [m,v] of Object.entries(marketValues("NHL",p))){
     const time=context?/^(\d{1,2}):([0-5]\d)$/.exec(p.toi??""):null;
     add("NHL",m,p.playerId,e.eventId,e.startAt,g.observedAt,v,context?{opponent:e.teams.find(t=>t.abbr!==p.team)?.abbr,team:p.team,
      workload:time?{unit:"ice_minutes",value:Number(time[1])+Number(time[2])/60}:null,
      venueV2:["home","away"].includes(e.teams.find(t=>t.abbr===p.team)?.homeAway)?e.teams.find(t=>t.abbr===p.team).homeAway:null,
      // positionV2 (challenger v2 only): explicit listed position groups; a missing position is never inferred.
      positionV2:["C","L","R"].includes(p.listedGamePosition)?"F":p.listedGamePosition==="G"?"G":null}:null);
    }
  }
 }
 return out;
}
function fromPartner(sport,rows,at,{allTiers=false}={}){
 return rows.map(tuple=>{
  if(!Array.isArray(tuple)||tuple.length!==COLUMNS.length)return {};
  const r=Object.fromEntries(COLUMNS.map((k,i)=>[k,tuple[i]]));
  const c=classify({sport,platform:"PrizePicks",market:operatorLabel(sport,r.market),period:r.period,participantCount:r.combo===true?2:1});
  if(c.status!=="mapped_scope"||c.segment!=="full_game"||!isSport(sport,mapping(c.market))||
   (!allTiers?r.tier!=="standard":!["standard","goblin","demon"].includes(r.tier)||!offeredSides(r.tier,r.offeredWagerTypes,at).length||r.combo!==false||!Number.isFinite(r.line)||!Number.isInteger(r.line*2))||r.status!=="pre_game"||r.inGame===true||r.isLive===true||
   ![r.projectionId,r.providerPlayerId,r.providerGameId].every(x=>typeof x==="string"&&x)||!Number.isFinite(dt(r.eventStartsAt))||!Number.isFinite(dt(r.lineUpdatedAt))||dt(r.lineUpdatedAt)>dt(at))return {};
  const sides=offeredSides(r.tier,r.offeredWagerTypes,at);
  // A two-sided alternate pays a different tier per side (Lower on a Goblin line is a Demon pick).
  const sideTiers=sides.includes("Lower")&&r.tier!=="standard"?{sideTiers:Object.fromEntries(sides.map(s=>[s,sideTier(r.tier,s)]))}:{};
  return {offerId:r.projectionId,providerPlayerId:r.providerPlayerId,providerEventId:r.providerGameId,
   identity:{sport,player:r.player,team:r.team,opponent:r.opponent,position:r.position??undefined,startAt:iso(r.eventStartsAt),observedAt:at},
   market:mapping(c.market),period:c.segment,line:r.line,tier:r.tier,sides,...sideTiers};
 });
}
function fromArchive(sport,rows,at){
 return rows.map(r=>{
  const z=r?.market?{...r,market:{...r.market,stat:operatorLabel(sport,r.market.stat)}}:r;
  const q=providerRow("PrizePicks",sport,z,at),c=q.scope;
  if(!q.identity||!c||c.period!=="full_game"||!isSport(sport,mapping(c.market)))return {};
  const sides=(r.selections??[]).filter(s=>s.available===true&&s.tier==="standard").map(s=>s.side==="more"?"Higher":s.side==="less"?"Lower":null);
  return {...q,market:mapping(c.market),period:c.period,line:r.line,tier:"standard",sides};
 });
}
function exactOffers(offers,sport,identities,at,platform="PrizePicks"){
 const eligible=offers.filter(x=>x.identity&&isSport(sport,x.market));
 const nativeOffers=new Map(eligible.map(x=>[x.offerId,x]));
 if(nativeOffers.size!==eligible.length)throw Error("duplicate_original_offer_id");
 return rosterJoin(sport,eligible,identities,at).resolved.map(m=>{
  const r=nativeOffers.get(m.offerId);
  return {offerId:m.offerId,providerPlayerId:m.providerPlayerId,providerEventId:m.providerEventId,platform,sport,
   playerId:m.playerId,eventId:m.eventId,team:m.team,opponent:m.opponent,startAt:m.startAt??r.identity.startAt,...(m.listedStartAt?{listedStartAt:m.listedStartAt}:{}),market:r.market,
   period:r.period,line:r.line,tier:r.tier,sides:r.sides,...(r.sideTiers?{sideTiers:r.sideTiers}:{}),...(r.nativeOffer?{nativeOffer:r.nativeOffer}:{})};
 });
}
const decode=b=>b?JSON.parse(b):null;
// Settlement documents can exceed the 256 MB whole-object read guard; these read them as bounded ranges.
const {readSettlement,immutableSettlement,settlementBytes,settlementDocument,gradeKey}=require("../src/settlement-archive.cjs");
const settlement=async(a,k)=>(await readSettlement(a,k))?.doc??null;
const bytes=d=>Buffer.from(JSON.stringify(d)+"\n");
const get=async(a,k)=>a.read(k,{missingOk:true});
function nativeOfferValid(row,at){
 if(row.platform!=="Underdog")return true;
 const v=row.nativeOffer;
 if(row.tier==="native_variant")
  return typeof v?.lineType==="string"&&v.lineType.length>0&&(v.expiresAt===null||dt(v.expiresAt)>dt(at))&&
   Array.isArray(v.selections)&&v.selections.length>=1&&v.selections.length<=2&&new Set(v.selections.map(x=>x.id)).size===v.selections.length&&
   new Set(v.selections.map(x=>x.side)).size===v.selections.length&&
   v.selections.every(x=>typeof x.id==="string"&&x.id&&typeof x.payoutMultiplier==="number"&&x.payoutMultiplier>0&&["higher","lower"].includes(x.side))&&
   row.sides.length===v.selections.length&&v.selections.every(x=>Number.isFinite(x.payoutMultiplier)&&row.sides.includes(x.side==="higher"?"Higher":"Lower"));
 return v?.lineType==="balanced"&&(v.expiresAt===null||dt(v.expiresAt)>dt(at))&&
  Array.isArray(v.selections)&&v.selections.length===2&&new Set(v.selections.map(x=>x.id)).size===2&&
  new Set(v.selections.map(x=>x.side)).size===2&&v.selections.every(x=>typeof x.id==="string"&&x.id&&
   x.payoutMultiplier===1&&["higher","lower"].includes(x.side));
}
const ALT_PREFIX="alltier-";
function freezeKey(date,slot,sport,lane){return [archBase,date,slot,sport,lane].join("/");}
async function pullOrRead(a,date,slot,sport,{manual,clock=now,fetcher=fetchLeague,archiveOnly=false,allTiers=false}){
 const prefix=["morning",date,slot].join("/");
 if(archiveOnly){
  const x=await require("./independent-nhl-ranking-intake.cjs").readScheduled(a,date,slot,clock(),sport);
  if(!x)throw Error("scheduled_partner_archive_pending");
  return {obs:x.r.observedAt,sourceDigest:x.r.sha256,source:"verified_scheduled_partner_archive",rows:fromPartner(sport,x.d.rows,x.r.observedAt,{allTiers}),requests:0};
 }
 const normal=await get(a,prefix+"/prizepicks/"+sport+".json");
 if(normal){
  const d=decode(normal);
  if(d.kind!=="public_morning_restricted_board_v1"||d.platform!=="PrizePicks"||d.league!==sport||d.date!==date||d.slot!==slot||
   !safeRowList(d.rows)||![d.firstReadAt,d.lastReadAt].every(t=>sameSlot(t,date,slot)))throw Error("invalid_archived_board");
  return {obs:d.sourceObservedAt,sourceDigest:hash(normal),source:"scheduled_provider_archive",rows:fromArchive(sport,d.rows,d.sourceObservedAt),requests:0};
 }
 const raw=await get(a,prefix+"/partner-prizepicks/"+sport+".json");
 if(raw){
  const d=decode(raw);
  if(d.kind!=="original_partner_projection_snapshot_v1"||d.sport!==sport||d.source!=="partner-api.prizepicks.com"||
   !safeRowList(d.rows)||JSON.stringify(d.columns)!==JSON.stringify(COLUMNS)||!sameSlot(d.observedAt,date,slot))throw Error("invalid_partner_archive");
  return {obs:d.observedAt,sourceDigest:hash(raw),source:"existing_partner_archive",rows:fromPartner(sport,d.rows,d.observedAt,{allTiers}),requests:0};
 }
 if(!manual){
  if(!sameSlot(clock(),date,slot))throw Error("closed_slot");
  const claims=await Promise.all([3,13,33].map(min=>get(a,prefix+"/partner-prizepicks/"+sport+"-"+min+"-claim.json")));
  if(claims.some(Boolean))throw Error("scheduled_partner_archive_pending");
 }
 // Secondary Odds API thresholds must not impersonate native offer IDs in the freeze ledger.
 if(sport==="NBA")throw Error("nba_odds_primary_native_receipt_required");
 const le=LEAGUES.find(x=>x.sport===sport);
 if(!le)throw Error("unsupported_partner_sport");
 const remote=await fetcher(le,{maxAttempts:1});
 if(!sameSlot(remote.receivedAt,date,slot))throw Error("late_partner_source");
 const data=bytes({kind:"restricted_direct_prizepicks_paper_source_v1",sport,receivedAt:remote.receivedAt,date,slot,
  source:"partner-api.prizepicks.com",rows:remote.rows,columns:COLUMNS});
 await immutable(a,prefix+"/paper-prizepicks-source/"+sport+"-"+hash(data)+".json",data);
 return {obs:remote.receivedAt,sourceDigest:hash(data),source:"zero_credit_direct_prizepicks_partner",rows:fromPartner(sport,remote.rows,remote.receivedAt,{allTiers}),requests:1};
}
// Counts-only freeze holds (e.g. NHL saves offers withheld without a confirmed starter), keyed by frame object so the
// frame bytes and the storeFrame call stay unchanged.
const freezeHolds=new WeakMap();
const trackingCoverage=new WeakMap();
const SUMMARY_KIND="morning_paper_freeze_summary_v1";
async function storeFrame(a,base,f,clock){
 if(!f.rows.length)return {status:"no_eligible_forecasts",frozenRows:0,excluded:f.states};
 const b=bytes(f),digest=hash(b);
 await immutable(a,base+"/frames/"+digest+".json",b);
 const readbackAt=clock();
 if(!sameSlot(readbackAt,f.date,f.slot)||!f.rows.every(r=>dt(readbackAt)<dt(r.startAt)-900000&&nativeOfferValid(r,readbackAt)))
  return {status:"pregame_readback_not_verified",frozenRows:0};
 await immutable(a,base+"/receipt.json",bytes({kind:"morning_paper_freeze_receipt_v1",digest,readbackAt,rows:f.rows.length}));
 const tracked=trackingCoverage.get(f),counts={...freezeCounts(f),...(tracked?{trackingShotZoneCoverage:tracked}:{})},holds=freezeHolds.get(f)??null;
 // Sidecar so later wakes for the same slot can report the frozen counts. Optional: the receipt above is the proof.
 let summaryStatus="summary_retained";
 try{await immutable(a,base+"/summary.json",bytes({kind:SUMMARY_KIND,digest,readbackAt,rows:f.rows.length,...counts,...(holds?{holds}:{})}));}
 catch{summaryStatus="summary_not_retained";}
 return {status:"immutable_pregame_freeze_verified",...counts,readbackAt,digest,excluded:f.states,summaryStatus};
}
function freezeCounts(f){
 const byMarket={};
 for(const row of f.rows){
  const m=byMarket[row.market]??={frozen:0,positionShadow:0,shotZoneShadow:0,trackingShotZoneShadow:0,teamMatchupShadow:0,weatherShadow:0,weatherAdjusted:0,rushEfficiencyShadow:0,rushSevereWeather:0};
  m.frozen++;if(row.positionShadow)m.positionShadow++;if(row.shotZoneShadow)m.shotZoneShadow++;if(row.trackingShotZoneShadow)m.trackingShotZoneShadow++;if(row.teamMatchupShadow)m.teamMatchupShadow++;
  if(row.weatherShadow){m.weatherShadow++;if(row.weatherShadow.adjustment<1)m.weatherAdjusted++;}
  if(row.rushEfficiencyShadow){m.rushEfficiencyShadow++;if(row.rushEfficiencyShadow.weather?.severe)m.rushSevereWeather++;}
 }
 return {frozenRows:f.rows.length,positionShadowRows:f.rows.filter(r=>r.positionShadow).length,
  shotZoneShadowRows:f.rows.filter(r=>r.shotZoneShadow).length,trackingShotZoneShadowRows:f.rows.filter(r=>r.trackingShotZoneShadow).length,
  teamMatchupShadowRows:f.rows.filter(r=>r.teamMatchupShadow).length,weatherShadowRows:f.rows.filter(r=>r.weatherShadow).length,
  rushEfficiencyRows:f.rows.filter(r=>r.rushEfficiencyShadow).length,rushSevereWeatherRows:f.rows.filter(r=>r.rushEfficiencyShadow?.weather?.severe).length,
  weatherAdjustedRows:f.rows.filter(r=>r.weatherShadow?.adjustment<1).length,byMarket};
}
// Read-only counts for a slot that is already frozen: the summary sidecar when present, otherwise the verified frame.
async function existingFreezeCounts(a,base){
 try{
  const r=decode(await get(a,base+"/receipt.json")),s=decode(await get(a,base+"/summary.json"));
  if(s?.kind===SUMMARY_KIND&&r?.digest===s.digest&&r.rows===s.rows){
   const {kind,digest,readbackAt,rows,holds,...counts}=s;
   return {countsSource:"immutable_summary",...counts,...(holds?{holds}:{}),readbackAt,digest};
  }
  const f=await readFrozen(a,base);
  if(!f)return {countsSource:"no_receipt"};
  return {countsSource:"verified_frame_readback",...freezeCounts(f),readbackAt:r.readbackAt,digest:r.digest,holds:null};
 }catch{return {countsSource:"unverified_readback"};}
}
function verifyRead(f,r){
 return f?.kind==="restricted_morning_paper_freeze_v1"&&r?.kind==="morning_paper_freeze_receipt_v1"&&
  f.model===MODEL&&r.rows===f.rows?.length&&f.rows.length>0&&dt(f.obs)<=dt(f.clock)&&dt(f.clock)<=dt(r.readbackAt)&&
  sameSlot(r.readbackAt,f.date,f.slot)&&f.rows.every(o=>o.asOf===f.clock&&dt(r.readbackAt)<dt(o.startAt)-900000&&nativeOfferValid(o,r.readbackAt));
}
function archiveWake(env){
 return env.GITHUB_EVENT_NAME==="workflow_run"&&env.PAPER_UPSTREAM_BRANCH==="main"&&["schedule","workflow_dispatch"].includes(env.PAPER_UPSTREAM_EVENT)&&
 ["Scheduled direct PrizePicks partner morning receipts","Native Underdog morning roster research"].includes(env.PAPER_UPSTREAM_NAME);
}
const EXTERNAL_FREEZE_ATTEMPTS=Object.freeze([25,35]);
async function makeFreeze(a,env,clock=now){
 const t=clock(),{date,hour}=dayClock(dt(t)),trigger=env.GITHUB_EVENT_NAME;
 const timing=require("./public-morning-readiness.cjs").actualMorningTrigger(env.GITHUB_EVENT_SCHEDULE,dt(t),[19],{recover:env.ACTUAL_HOUR_RECOVERY==="true"}),planned=timing.slot;
 // Cloudflare scheduler backup for the 06:19/09:19 cron (GitHub skips or delays it): an in-hour dispatch with the
 // external date/slot/attempt inputs runs the scheduled archive-only freeze. A malformed external request fails closed.
 const readiness=require("./public-morning-readiness.cjs"),ext=readiness.externalMorningTrigger(env,dt(t),EXTERNAL_FREEZE_ATTEMPTS),external=ext.slot!==null;
 if(readiness.externalRequested(env)&&!external)return {status:"not_in_authorized_capture_window",date,slot:null,trigger,triggerIdentification:"external_request_rejected",results:[]};
 const wake=archiveWake(env),archiveOnly=trigger==="schedule"||wake||external;
 const slot=trigger==="schedule"?planned:external?ext.slot:hour;
 const deployment=(trigger==="push"||trigger==="workflow_dispatch")&&!external;
 if(env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_RUN_ATTEMPT!=="1"||(!deployment&&!archiveOnly)||
    !sameSlot(t,date,slot))return {status:"not_in_authorized_capture_window",date,slot,trigger,results:[]};
 const lane=deployment?"deployment":"scheduled", revision=env.GITHUB_SHA;
 const hist=history(ROOT,t,{context:true});
 const scopes=sports.map(sport=>({sport,platform:"PrizePicks",targetLane:lane,allTiers:false}));
 if(archiveOnly)scopes.push(...sports.map(sport=>({sport,platform:"Underdog",targetLane:"underdog-scheduled",allTiers:false})));
 // Separate immutable lanes for Goblin, Demon and Underdog alternate lines. Standard archives are untouched.
 scopes.push(...sports.map(sport=>({sport,platform:"PrizePicks",targetLane:ALT_PREFIX+lane,allTiers:true})));
 if(archiveOnly)scopes.push(...sports.map(sport=>({sport,platform:"Underdog",targetLane:ALT_PREFIX+"underdog-scheduled",allTiers:true})));
 const results=await Promise.all(scopes.map(async ({sport,platform,targetLane,allTiers})=>{
  const base=freezeKey(date,slot,sport,targetLane);
  try{
   if(await get(a,base+"/receipt.json"))return {sport,platform,status:"immutable_freeze_already_exists",lane:targetLane,...await existingFreezeCounts(a,base)};
   const separate=platform==="Underdog"?await readUnderdogPaper(a,date,slot,clock(),sport,{allTiers}):null;
   if(platform==="Underdog"&&!separate)return {sport,platform,status:"no_scheduled_native_underdog_receipt",sourceRequests:0};
   // Claim this slot before the optional direct network read. Never pull twice on replay.
   if(!archiveOnly&&!await a.putIfAbsent(base+"/claim.json",bytes({slot,date,t,trigger})))return {sport,platform,status:"capture_already_claimed"};
   const s=separate??await pullOrRead(a,date,slot,sport,{manual:deployment,clock,archiveOnly:archiveOnly||allTiers,allTiers});
   const asOf=clock();
   const identityContext=await require("./current-independent-identity.cjs").asOfIdentity(a,s.obs);
   const identities=identityContext.events;
   const pregame=exactOffers(s.rows,sport,identities,s.obs,platform);
   let goalie=null;
   if(sport==="NHL"&&pregame.some(o=>o.market==="saves"))try{goalie=await goaliePaper.readGoalie(a,s.obs,identities);}catch{}
   const goalieRows=new Map();
   if(goalie)for(const o of pregame){const g=goalie.prediction(o);if(g)goalieRows.set(o.offerId,g);}
   const selected=pregame.filter(o=>o.market!=="saves"||goalieRows.has(o.offerId));
   const f=frame(selected,[...hist.filter(h=>h.sport===sport),...(goalie?.history??[])],{clock:asOf,obs:s.obs,sourceDigest:s.sourceDigest,source:s.source,slot,date,trigger,revision,tierMode:allTiers?"alternate":"standard"});
   const goalieOffersWithheld=pregame.filter(o=>o.market==="saves").length-goalieRows.size;
   if(sport==="NHL"){
    const reasons=goalie?{...goalie.holds}:{};
    const unexplained=goalieOffersWithheld-Object.values(reasons).reduce((n,v)=>n+v,0);
    if(unexplained>0)reasons[goalie?"unclassified":"goalie_evidence_unverified"]=unexplained;
    freezeHolds.set(f,{goalieOffersWithheld,goalieHoldReasons:reasons});
   }
   let positionStatus="no_eligible_position_samples";
   try{
    const packet=sport==="NFL"?null:await courtIce.readPacket(a,sport,s.obs);
    if(sport!=="NFL"&&!packet)positionStatus="verified_position_packet_not_available_as_of_board";
    else{
     const matchup=sport==="NFL"?makeRoleShadow(ROOT,s.obs,identities):courtIce.prepare(packet,s.obs,identities);
     for(const row of f.rows){const context=matchup(row);if(context)row.positionShadow=context;}
     if(f.rows.some(r=>r.positionShadow))positionStatus="position_shadow_attached";
    }
   }catch{for(const row of f.rows)delete row.positionShadow;positionStatus="position_archive_or_evidence_unverified";}
   for(const row of f.rows)if(goalieRows.has(row.offerId)&&row.market==="saves")row.positionShadow=goalieRows.get(row.offerId);
   let shotZoneStatus,trackingShotZoneStatus;
   if(sport==="NBA"&&f.rows.some(r=>["points","threePointersMade"].includes(r.market)))try{
    const packets=await shotPaper.readPackets(a,s.obs),shot=shotPaper.prepare(packets,s.obs);
    for(const r of f.rows){const x=shot(r);if(x)r.shotZoneShadow=x;}
    trackingCoverage.set(f,shotPaper.attachTracking(f.rows,packets,s.obs));
    trackingShotZoneStatus=f.rows.some(r=>r.trackingShotZoneShadow)?"tracking_shot_zone_shadow_attached":"insufficient_verified_tracking_zone_sample";
    shotZoneStatus=!packets.length?"verified_shot_packet_unavailable_as_of_board":f.rows.some(r=>r.shotZoneShadow)?
      "shot_zone_shadow_attached":"insufficient_reconciled_shot_matchup_sample";
   }catch{for(const row of f.rows){delete row.shotZoneShadow;delete row.trackingShotZoneShadow;}shotZoneStatus="shot_evidence_unverified";trackingShotZoneStatus="tracking_evidence_unverified";}
   let teamPacket=null;
   let teamMatchupStatus="no_eligible_frozen_offers";
   if(f.rows.length)try{
    const packet=await teamPaper.readPacket(a,sport,s.obs);teamPacket=packet;
    const forecast=teamPaper.prepare(packet,s.obs,[...hist.filter(h=>h.sport===sport),...(goalie?.history??[])]);
    for(const row of f.rows){const x=forecast(row);if(x)row.teamMatchupShadow=x;}
    teamMatchupStatus=!packet?"verified_matchup_packet_unavailable_as_of_board":
      f.rows.some(r=>r.teamMatchupShadow)?"team_matchup_forecast_attached":"insufficient_team_or_player_matchup_sample";
   }catch{for(const row of f.rows)delete row.teamMatchupShadow;teamMatchupStatus="team_matchup_packet_unverified";}
   let weatherStatus,weatherPackets=[];
   if(sport==="NFL"&&f.rows.length)try{
    const packets=await weatherPaper.readPackets(a,s.obs),prediction=weatherPaper.prepare(packets,s.obs,hist);weatherPackets=packets;
    for(const row of f.rows){const x=prediction(row);if(x)row.weatherShadow=x;}
    weatherStatus=!packets.length?"no_verified_pregame_weather_packet":f.rows.some(r=>r.weatherShadow)?"nfl_weather_forecast_attached":"no_eligible_exact_game_weather_match";
   }catch{for(const row of f.rows)delete row.weatherShadow;weatherStatus="weather_packet_unverified";}
   let rushStatus;
   if(sport==="NFL"&&f.rows.some(r=>["rushing_yards","rushing_attempts"].includes(r.market)))try{
    const script=await rushPaper.readScript(a,s.obs),test=rushPaper.prepare(teamPacket,script,weatherPackets,hist,identities,s.obs);
    for(const r of f.rows){const candidate=test(r);if(candidate)r.rushEfficiencyShadow=candidate;}
    rushStatus=!teamPacket||!script?"rush_pregame_input_missing":f.rows.some(r=>r.rushEfficiencyShadow)?"rush_forward_trial_attached":"insufficient_exact_rb_sample";
   }catch{for(const r of f.rows)delete r.rushEfficiencyShadow;rushStatus="rush_forward_evidence_unverified";}
   const parityCounts={eligible:0,withheld:0,missing:{},signatures:{}};
   let availability=()=>null;
   try{
    const {readStatuses,statusLookup}=require("./morning-prop-evidence-audit.cjs");
    const board={sport,date,observedAt:s.obs};
    const receipts=await readStatuses(a,board);
    let schedule={games:[]};
    if(sport==="NBA"&&receipts.length){
     const {verifiedSchedule}=require("./collect-independent-nba-injury-morning.cjs");
     const {history:readSchedule}=require("./pickfinder-public-model-validation.cjs");
     schedule=verifiedSchedule(identities,readSchedule(ROOT,"nba-schedule"),s.obs);
    }
    availability=r=>{const x=statusLookup(board,receipts,identities,schedule)(r);return x?{...x,reportedAt:x.reportedAt??x.reportPublishedAt}:null;};
   }catch{}
   if(sport==="NHL")try{
    const preview=require("./collect-independent-nhl-preview.cjs"),packets=await preview.read(a,s.obs),previous=availability;
    availability=row=>{const q=preview.lookup(packets,row,s.obs);return ["injured","scratched"].includes(q?.status)?
     {status:"out",reportedAt:q.knownAt,receiptDigest:q.receiptDigest,positiveParticipationVerified:false}:previous(row);};
   }catch{}
   const parityIndex=parity.historyIndex([...hist.filter(h=>h.sport===sport),...(goalie?.history??[])],s.obs);
   for(const row of f.rows){
    const x=parity.candidate(row,parityIndex,s.obs,availability(row));
    if(!x)continue;
    row.parityContextShadow=x;
    if(x.status==="withheld_official_status"){parityCounts.withheld++;continue;}
    parityCounts.eligible++;
    parityCounts.signatures[x.signature]=(parityCounts.signatures[x.signature]??0)+1;
    for(const reason of x.missing)parityCounts.missing[reason]=(parityCounts.missing[reason]??0)+1;
   }
   if(archiveOnly&&f.rows.length){
    if(!sameSlot(clock(),date,slot))return {sport,platform,status:"closed_slot",sourceRequests:0};
    if(!await a.putIfAbsent(base+"/claim.json",bytes({slot,date,t,trigger})))return {sport,platform,status:"capture_already_claimed"};
   }
   return {sport,platform,lane:targetLane,source:s.source,sourceRequests:s.requests,identityContext:identityContext.diagnostics,positionStatus,teamMatchupStatus,parityCounts,...(rushStatus?{rushStatus}:{}),...(weatherStatus?{weatherStatus}:{}),...(shotZoneStatus?{shotZoneStatus}:{}),...(trackingShotZoneStatus?{trackingShotZoneStatus}:{}),
    ...(sport==="NHL"?{goalieOffersWithheld,goalieHoldReasons:freezeHolds.get(f).goalieHoldReasons}:{}),...await storeFrame(a,base,f,clock)};
  }catch(e){return {sport,platform,status:"freeze_unavailable",reason:/^(invalid_|late_|r2_|closed_)[a-z_]+$/.test(e.message)?e.message:"unverified_source_or_context"};}
 }));
 return {status:"pregame_freeze_evaluated",date,slot,trigger,triggerIdentification:deployment?"manual":wake?"verified_archive_wake":external?ext.mode:timing.mode,results};
}
async function readFrozen(a,base){
 const r=decode(await get(a,base+"/receipt.json"));
 if(!r)return null;
 if(!/^[a-f0-9]{64}$/.test(r.digest??""))throw Error("invalid_freeze_receipt");
 const b=await get(a,base+"/frames/"+r.digest+".json");
 if(!b||hash(b)!==r.digest)throw Error("invalid_freeze_digest");
 const f=decode(b);
 if(!verifyRead(f,r))throw Error("invalid_pregame_readback");
 return f;
}
// This is a deterministic diagnostic from the immutable probability mass,
// not a recovered ledger of user selections or operator settlements.
function directionalDiagnostics(rows){
 const groups=new Map();
 for(const row of rows){
  const p=row.probability,valid=p&&["higher","lower","tie"].every(k=>typeof p[k]==="number"&&Number.isFinite(p[k])&&p[k]>=0&&p[k]<=1)&&Math.abs(p.higher+p.lower+p.tie-1)<1e-9;
  const side=valid&&p.higher!==p.lower?(p.higher>p.lower?"higher":"lower"):null;
  // Tier of the side the diagnostic picks (two-sided alternates pay a different tier per side).
  const own=side&&row.sideTiers?row.sideTiers[side==="higher"?"Higher":"Lower"]:row.tier;
  const tier=typeof own==="string"&&["standard","goblin","demon","native_variant"].includes(own)?own:"unclassified";
  const c=groups.get(tier)??{rows:0,correct:0,incorrect:0,push:0,void:0,pending:0,noDirection:0};
  c.rows++;
  if(!side||!Array.isArray(row.sides)||!row.sides.includes(side==="higher"?"Higher":"Lower"))c.noDirection++;
  else if(row.outcome==="tie")c.push++;
  else if(row.outcome==="void")c.void++;
  else if(row.outcome==="pending")c.pending++;
  else if(row.outcome===side)c.correct++;
  else if(["higher","lower"].includes(row.outcome))c.incorrect++;
  else throw Error("unknown_grade_outcome");
  groups.set(tier,c);
 }
 return Object.fromEntries([...groups].map(([tier,c])=>[tier,{...c,decided:c.correct+c.incorrect,hitRate:c.correct+c.incorrect?c.correct/(c.correct+c.incorrect):null}]));
}
function gradeCoverage(scope,rows){
 const counts={higher:0,lower:0,tie:0,void:0,pending:0};
 for(const r of rows){
  if(!Object.hasOwn(counts,r.outcome))throw Error("unknown_grade_outcome");
  counts[r.outcome]++;
 }
 return {...scope,status:rows.length?(counts.pending?"pending_official_results":"official_stat_outcomes_reconciled"):"no_verified_freeze_receipt",
  frozenRows:rows.length||null,officialStatResolved:rows.length?rows.length-counts.pending:null,
  outcomes:rows.length?counts:null,derivedDirectionByTier:rows.length?directionalDiagnostics(rows):null,platformSettlementVerified:false};
}
// Read-only: for every frozen cohort in the last 14 days, counts why rows cannot be graded yet against the latest
// official finals. Writes nothing; never changes an assessment.
async function diagnosePending(a,clock=now,{loadHistory=history}={}){
 const t=clock(),latest=loadHistory(ROOT,t),byDate={},index=diagnosticIndex(latest,t);
 for(let day=0;day<=14;day++){
  const date=cutoffDate(t,day);
  for(const slot of ["06","09"])for(const sport of sports)for(const lane of ["scheduled","deployment","underdog-scheduled",ALT_PREFIX+"scheduled",ALT_PREFIX+"deployment",ALT_PREFIX+"underdog-scheduled"]){
   let f;try{f=await readFrozen(a,freezeKey(date,slot,sport,lane));}catch{continue;}
   if(!f?.rows?.length)continue;
   const g=gradeDiagnostics(f,latest,t,index),k=date+"T"+slot;byDate[k]??={};byDate[k][sport]=mergeCounts(byDate[k][sport]??{},g);
  }
 }
 return {mode:"diagnose",diagnosedAt:dt(t)?new Date(dt(t)).toISOString():null,byCohort:byDate};
}
// grade() indexes every final it is given (about 2 million rows), and a grading run calls it once per frozen frame. Index
// the finals once and pass each frame only the finals for its own stat keys, in their original order. grade() looks up
// nothing else, so its result is identical.
const statKey=r=>JSON.stringify([r.sport,r.market,r.eventId,r.playerId]);
function finalsLookup(finals){
 const by=new Map();
 for(const v of finals){const k=statKey(v),x=by.get(k);if(x===undefined)by.set(k,v);else if(Array.isArray(x))x.push(v);else by.set(k,[x,v]);}
 return f=>[...new Set((f?.rows??[]).map(statKey))].flatMap(k=>by.get(k)??[]);
}
// Counts and elapsed time only, so a stopped or timed-out run shows how far it got.
const stage=(name,since,counts={})=>{console.error(JSON.stringify({stage:"paper_"+name,ms:Date.now()-since,...counts}));return Date.now();};
async function settle(a,clock=now,{loadHistory=history}={}){
 const t=clock(),today=dayClock(dt(t)).date,grades=[],states=[];let s0=Date.now();
 const base=archBase+"/assessments/";
 const primary=await settlement(a,base+today+".json");
 const recovery=await settlement(a,base+today+"-recovery.json");
 // One immutable primary assessment and one independent same-day recovery.
 // Never overwrite either; future dates retain their first verified outcomes.
 if(recovery)return recovery.report;
 const latest=loadHistory(ROOT,t);
 try{latest.push(...(await goaliePaper.readGoalie(a,t,[])).history);}catch{}
 const finalsFor=finalsLookup(latest);s0=stage("finals",s0,{finals:latest.length,assessment:primary?"recovery":"primary"});
 // Read the last available daily assessment and its recovery, then today's
 // primary assessment if present. Never replace an already-resolved grade.
 const saved=new Map();
 const retain=r=>{const k=gradeKey(r),old=saved.get(k);if(!old||old.outcome==="pending"&&r.outcome!=="pending")saved.set(k,r);};
 let previous=null;
 for(let i=1;i<=14&&!previous;i++){
  const d=cutoffDate(t,i);
  // A recovery is written only after reading that day's whole primary and keeps every resolved grade from it, so the
  // primary (several hundred MB) is read only when there is no recovery.
  for(const key of [base+d+"-recovery.json",base+d+".json"]){const got=await readSettlement(a,key);if(got){previous={key,got};break;}}
 }
 for(const r of previous?.got.doc.grades??[])retain(r);
 for(const r of primary?.grades??[])retain(r);
 s0=stage("earlier_grades",s0,{rows:saved.size});
 for(let day=1;day<=14;day++){
  const date=cutoffDate(t,day),scopes=["06","09"].flatMap(slot=>sports.flatMap(sport=>["scheduled","deployment","underdog-scheduled",ALT_PREFIX+"scheduled",ALT_PREFIX+"deployment",ALT_PREFIX+"underdog-scheduled"].map(lane=>({slot,sport,lane}))));
  const x=await Promise.all(scopes.map(async ({slot,sport,lane})=>{
   const scope={date,slot,sport,lane,platform:lane.endsWith("underdog-scheduled")?"Underdog":"PrizePicks"};
   try{
    const f=await readFrozen(a,freezeKey(date,slot,sport,lane));
    if(f&&(f.date!==date||f.slot!==slot||f.rows.some(r=>r.platform!==scope.platform||r.sport!==sport)))throw Error("invalid_platform_lane");
    return {scope,f};
   }
   catch{return {scope,invalid:true};}
  }));
  for(const {scope,f,invalid} of x){
   if(invalid){states.push({...scope,status:"invalid_archive",frozenRows:null,officialStatResolved:null,outcomes:null,platformSettlementVerified:false});continue;}
   const rows=f?grade(f,finalsFor(f),t):[];
   for(const r of rows)retain(r);
   states.push(gradeCoverage(scope,rows.map(r=>saved.get(gradeKey(r)))));
  }
 }
 for(const r of saved.values())grades.push(r);
 s0=stage("graded",s0,{rows:grades.length});
 const counts=[];
 for(const [k,rows] of organize(grades)){
  const key=archBase+"/fits/"+hash(k)+".json";
  let c=decode(await get(a,key));
  if(!c){
   const proposed=fit(rows,t);
   if(proposed){
    const record={...proposed,kind:"restricted_morning_platt_fit_v1",cohort:k,effectiveAt:new Date(dt(t)+15*60000).toISOString()};
    await immutable(a,key,bytes(record));
    if(dt(clock())>=dt(record.effectiveAt))throw Error("fit_readback_outside_effective_time");
    c=record;
   }
  }
  if(c&&(c.kind!=="restricted_morning_platt_fit_v1"||c.cohort!==k||!Array.isArray(c.coefficients)||
      c.coefficients.length!==2||!c.coefficients.every(Number.isFinite)||dt(c.fitAt)>=dt(c.effectiveAt)))throw Error("invalid_fit_archive");
  counts.push({cohort:JSON.parse(k),...evaluate(rows,c)});
 }
 s0=stage("cohorts",s0,{cohorts:counts.length});
 const target=base+today+(primary?"-recovery":"")+".json";
 // Count-only reconciliation preserves capture date, slot and lane. A missing
 // receipt is unknown, never proof of zero forecasts or no games.
 const report={status:"paper_grading_and_calibration_evaluated",date:today,assessment:primary?"recovery":"primary",
  cohorts:counts,invalidArchives:states.filter(s=>s.status==="invalid_archive").length,
  dailyCoverage:{dateBasis:"Pacific freeze date, not official game slate date",lookbackDays:14,scopes:states,
   unsupportedSports:["CS2","Valorant","Dota 2","League of Legends","Call of Duty","MLB","WNBA","College basketball","College football","Soccer","Tennis"].map(sport=>({sport,status:"not_covered_by_this_paper_grader",frozenRows:null})),
   directionDiagnostic:"larger frozen Higher/Lower probability if unequal and offered; per-frame rows, not user picks; not deduplicated across slots or lanes",originalDirectionalLedgerIncluded:false,operatorSettlementVerified:false}};
 // Only rows that are new or changed since the earlier document's bases are stored; readers get the complete list back.
 const stored=settlementDocument(grades,{report},previous);
 const doc=settlementBytes(stored);s0=stage("encoded",s0,{bytes:doc.length,rows:grades.length,storedRows:stored.grades.length,bases:stored.bases?.length??0});
 await immutableSettlement(a,target,doc);stage("stored_and_read_back",s0,{bytes:doc.length});
 return report;
}
// Same-day grading of freezes whose events have already finished. Read-only against frozen archives: it never rewrites a freeze,
// never fits calibration, and writes one immutable assessment per Pacific half hour. Unfinished events stay pending.
// It covers today's and yesterday's freezes, so late games archived by the 02 PT finals pass grade at once instead of waiting
// for the next daily primary. Readers deduplicate by gradeKey and a resolved grade is never replaced, so nothing settles twice.
const hourOf=t=>{const p=new Date(dt(t)).toLocaleString("en-GB",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hour12:false}).replace(":","");return p.slice(0,2)+(Number(p.slice(2))>=30?"30":"00");};
// Counts-only reasons a frozen row has no resolvable official final (never exposes identifiers).
const FINALS_EVENT_ID={NFL:/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/,NHL:/^\d{4}02\d{4}$/,NBA:{test:x=>/^\d{1,10}$/.test(x)&&x.padStart(10,"0").startsWith("002")}};
// Adds numeric counts, recursing into nested count objects (lanes of one sport are summed).
function mergeCounts(a,b){for(const [n,v] of Object.entries(b))a[n]=v&&typeof v==="object"?mergeCounts(a[n]&&typeof a[n]==="object"?a[n]:{},v):typeof v==="number"?(a[n]??0)+v:(a[n]??v);return a;}
function diagnosticIndex(finals,now){
 const t=dt(now),keys=new Map(),loose=new Map(),inEvent=new Set(),seenPlayer=new Set();
 for(const v of finals){if(v.officialFinal!==true||!(dt(v.availableAt)<=t))continue;keys.set(JSON.stringify([v.sport,v.market,v.eventId,v.playerId]),v);loose.set(JSON.stringify([v.sport,v.eventId]),true);
  inEvent.add(JSON.stringify([v.sport,v.eventId,v.playerId]));seenPlayer.add(JSON.stringify([v.sport,v.playerId]));}
 return {keys,loose,inEvent,seenPlayer};
}
function gradeDiagnostics(f,finals,now,{keys,loose,inEvent,seenPlayer}=diagnosticIndex(finals,now)){
 const out={rows:0,noFinalForEvent:0,eventFinalButNoPlayerMarket:0,startClockMismatch:0,timingRule:0,resolvable:0,eventIdOutsideFinalsNamespace:0,
  // Why a final game has no row for this player and market. None of these is treated as a void or a loss.
  missingStat:{playerHasOtherStatsInGame:0,playerNoStatsInGameButSeenInOtherGames:0,playerIdNeverSeenInFinals:0,byMarket:{}}};
 for(const r of f?.rows??[]){
  out.rows++;
  // The finals archives key events by these official namespaces; a frozen row outside them can never be graded.
  if(!(FINALS_EVENT_ID[r.sport]?.test(String(r.eventId))))out.eventIdOutsideFinalsNamespace++;
  const v=keys.get(JSON.stringify([r.sport,r.market,r.eventId,r.playerId]));
  if(!v){
   if(loose.has(JSON.stringify([r.sport,r.eventId]))){
    out.eventFinalButNoPlayerMarket++;out.missingStat.byMarket[r.market]=(out.missingStat.byMarket[r.market]??0)+1;
    if(inEvent.has(JSON.stringify([r.sport,r.eventId,r.playerId])))out.missingStat.playerHasOtherStatsInGame++;
    else if(seenPlayer.has(JSON.stringify([r.sport,r.playerId])))out.missingStat.playerNoStatsInGameButSeenInOtherGames++;
    else out.missingStat.playerIdNeverSeenInFinals++;
   }else{out.noFinalForEvent++;const e=String(r.eventId);out.eventsWithoutFinal??={};if(out.eventsWithoutFinal[e]||Object.keys(out.eventsWithoutFinal).length<25)out.eventsWithoutFinal[e]={rows:(out.eventsWithoutFinal[e]?.rows??0)+1,startAt:r.startAt??null};}
   continue;
  }
  if(dt(v.startAt)!==dt(r.startAt)){out.startClockMismatch++;continue;}
  if(!(dt(r.asOf)<dt(v.startAt)&&dt(v.startAt)<dt(v.availableAt))){out.timingRule++;continue;}
  out.resolvable++;
 }
 return out;
}
async function settleIntraday(a,clock=now,{loadHistory=history}={}){
 const t=clock(),today=dayClock(dt(t)).date,base=archBase+"/assessments/",target=base+today+"-intraday-"+hourOf(t)+".json";
 const existing=await settlement(a,target);
 if(existing)return existing.report;
 const latest=loadHistory(ROOT,t);
 try{latest.push(...(await goaliePaper.readGoalie(a,t,[])).history);}catch{}
 const finalsFor=finalsLookup(latest),index=diagnosticIndex(latest,t);
 const saved=new Map(),states=[],diagnostics={};
 const retain=r=>{const k=gradeKey(r),old=saved.get(k);if(!old||old.outcome==="pending"&&r.outcome!=="pending")saved.set(k,r);};
 const freezeDates=[today,cutoffDate(t,1)];
 const scopes=freezeDates.flatMap(date=>["06","09"].flatMap(slot=>sports.flatMap(sport=>["scheduled","deployment","underdog-scheduled",ALT_PREFIX+"scheduled",ALT_PREFIX+"deployment",ALT_PREFIX+"underdog-scheduled"].map(lane=>({date,slot,sport,lane})))));
 const x=await Promise.all(scopes.map(async ({date,slot,sport,lane})=>{
  const scope={date,slot,sport,lane,platform:lane.endsWith("underdog-scheduled")?"Underdog":"PrizePicks"};
  try{
   const f=await readFrozen(a,freezeKey(date,slot,sport,lane));
   if(f&&(f.date!==date||f.slot!==slot||f.rows.some(r=>r.platform!==scope.platform||r.sport!==sport)))throw Error("invalid_platform_lane");
   return {scope,f};
  }catch{return {scope,invalid:true};}
 }));
 for(const {scope,f,invalid} of x){
  if(invalid){states.push({...scope,status:"invalid_archive",frozenRows:null,officialStatResolved:null,outcomes:null,platformSettlementVerified:false});continue;}
  const rows=f?grade(f,finalsFor(f),t):[];
  if(f){const g=gradeDiagnostics(f,latest,t,index),k=scope.sport;diagnostics[k]=mergeCounts(diagnostics[k]??{},g);}
  for(const r of rows)retain(r);
  states.push(gradeCoverage(scope,rows.map(r=>saved.get(gradeKey(r)))));
 }
 const grades=[...saved.values()];
 const report={status:"paper_intraday_grading_evaluated",date:today,assessment:"intraday",freezeDates,gradedAt:new Date(dt(t)).toISOString(),
  grades:{rows:grades.length,resolved:grades.filter(r=>r.outcome==="higher"||r.outcome==="lower"||r.outcome==="tie").length,pending:grades.filter(r=>r.outcome==="pending").length},
  diagnostics,invalidArchives:states.filter(s=>s.status==="invalid_archive").length,calibrationFitted:false,frozenPredictionsModified:false,operatorSettlementVerified:false};
 await immutableSettlement(a,target,settlementBytes({kind:"restricted_morning_paper_settlement_v1",grades,report}));
 return report;
}
if(require.main===module)(async()=>{
 const cmd=process.argv[2],target=process.argv[3];
 const a=archiveFrom(process.env);
 const result=cmd==="freeze"?await makeFreeze(a,process.env):cmd==="grade"?await settle(a):cmd==="grade-intraday"?await settleIntraday(a):cmd==="diagnose"?await diagnosePending(a):null;
 if(!result)throw Error("unknown operation");
 const out={kind:"public_morning_paper_calibration_receipt_v1",generatedAt:now(),model:MODEL,
  ...result,paidCredits:0,rawRowsPublished:0,calibrationApproved:false};
 fs.writeFileSync(target,JSON.stringify(out)+"\n",{flag:"wx",mode:0o600});console.log(JSON.stringify(out));
})().catch(e=>{
 // Only fixed reason codes and the error class are printed; other messages could carry storage details.
 console.error(JSON.stringify({status:"paper_calibration_stopped",reason:/^[a-z0-9_]+$/.test(e?.message??"")?e.message:"unclassified",errorClass:e?.name??null}));
 console.error("Morning paper calibration stopped safely.");process.exitCode=1;});
module.exports={finalArchive,finalsLookup,existingFreezeCounts,freezeCounts,diagnosePending,mergeCounts,gradeDiagnostics,settleIntraday,hourOf,archiveWake,history,fromPartner,fromArchive,exactOffers,pullOrRead,storeFrame,verifyRead,makeFreeze,settle,gradeCoverage,directionalDiagnostics};
