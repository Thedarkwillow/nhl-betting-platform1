"use strict";
const fs=require("node:fs");
const {archiveFrom,immutable,rosterJoin,providerRow}=require("./morning-board-identity-join.cjs");
const {readUnderdogPaper}=require("./morning-underdog-paper-input.cjs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {ROOT,readDocs}=require("./build-current-prop-nfl-rush-context.cjs");
const {archive}=require("./report-native-workload-matchup.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {LEAGUES,fetchLeague}=require("./collect-live-partner-nhl-nfl.cjs");
const {COLUMNS,offeredSides}=require("../src/partner-prizepicks-board.cjs");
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
function history(root,at,{context=false}={}){
 const out=[];
 const add=(sport,market,playerId,eventId,startAt,availableAt,value,details)=>{
  if(Number.isSafeInteger(value)&&Number.isFinite(dt(startAt))&&dt(startAt)<dt(availableAt)&&dt(availableAt)<=dt(at))
   out.push({sport,market,playerId:String(playerId),eventId:String(eventId),startAt:iso(startAt),availableAt:iso(availableAt),value,officialFinal:true,...(context?details:{})});
 };
 const active=Number(dayClock(dt(at)).date.slice(0,4));
 for(const {doc:d} of readDocs(root,[active-3,active-2,active-1,active],{notAfter:at,allowMissing:true})){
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
    add("NFL",m,p.playerId,g.gameId,g.startAt,d.observedAt,v,context?{opponent:p.opponent,
      venue:p.team===g.home?"home":p.team===g.away?"away":null,season:d.season,
      workload:Number.isSafeInteger(n)&&n>=0?{unit,value:n}:null}:null);
   }
  }
 }
 for(const d of archive(root,"NBA")){
  if(d.kind!=="nba_official_web_final_history_v1"||d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true||
    !String(d.gameId).padStart(10,"0").startsWith("002")||!/^[a-f0-9]{64}$/.test(d.sourceResponseSha256??""))continue;
  for(const p of d.rows??[])if(p.gameId===d.gameId&&p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true)
   for(const [m,v] of Object.entries(marketValues("NBA",p)))add("NBA",m,p.playerId,d.gameId,d.startAt,d.capturedAt,v,context?{opponent:p.opponent,
    workload:Number.isFinite(p.minutes)&&p.minutes>0?{unit:"minutes",value:p.minutes}:null}:null);
 }
 for(const d of archive(root,"NHL")){
  if(d.kind!=="nhl_official_recent_final_stats_v1"||dt(d.observedAt)>dt(at))continue;
  for(const g of d.games??[]){
   const e=g.event;
   if(e?.namespace!=="nhl:official"||e.status!=="post"||e.completed!==true||!/^\d{4}02\d{4}$/.test(String(e.eventId))||
    !/^[a-f0-9]{64}$/.test(g.sourceDigest??"")||dt(g.observedAt)>dt(d.observedAt))continue;
   for(const p of g.rows??[])if(p.appeared===true&&e.teams?.some(t=>t.abbr===p.team))
    for(const [m,v] of Object.entries(marketValues("NHL",p))){
     const time=context?/^(\d{1,2}):([0-5]\d)$/.exec(p.toi??""):null;
     add("NHL",m,p.playerId,e.eventId,e.startAt,g.observedAt,v,context?{opponent:e.teams.find(t=>t.abbr!==p.team)?.abbr,
      workload:time?{unit:"ice_minutes",value:Number(time[1])+Number(time[2])/60}:null}:null);
    }
  }
 }
 return out;
}
function fromPartner(sport,rows,at){
 return rows.map(tuple=>{
  if(!Array.isArray(tuple)||tuple.length!==COLUMNS.length)return {};
  const r=Object.fromEntries(COLUMNS.map((k,i)=>[k,tuple[i]]));
  const c=classify({sport,platform:"PrizePicks",market:operatorLabel(sport,r.market),period:r.period,participantCount:r.combo===true?2:1});
  if(c.status!=="mapped_scope"||c.segment!=="full_game"||!isSport(sport,mapping(c.market))||
   r.tier!=="standard"||r.status!=="pre_game"||r.inGame===true||r.isLive===true||
   ![r.projectionId,r.providerPlayerId,r.providerGameId].every(x=>typeof x==="string"&&x)||!Number.isFinite(dt(r.eventStartsAt))||!Number.isFinite(dt(r.lineUpdatedAt))||dt(r.lineUpdatedAt)>dt(at))return {};
  return {offerId:r.projectionId,providerPlayerId:r.providerPlayerId,providerEventId:r.providerGameId,
   identity:{sport,player:r.player,team:r.team,opponent:r.opponent,position:r.position??undefined,startAt:iso(r.eventStartsAt),observedAt:at},
   market:mapping(c.market),period:c.segment,line:r.line,tier:r.tier,sides:offeredSides(r.tier,r.offeredWagerTypes)};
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
   playerId:m.playerId,eventId:m.eventId,team:m.team,opponent:m.opponent,startAt:r.identity.startAt,market:r.market,
   period:r.period,line:r.line,tier:r.tier,sides:r.sides,...(r.nativeOffer?{nativeOffer:r.nativeOffer}:{})};
 });
}
const decode=b=>b?JSON.parse(b):null;
const bytes=d=>Buffer.from(JSON.stringify(d)+"\n");
const get=async(a,k)=>a.read(k,{missingOk:true});
function nativeOfferValid(row,at){
 if(row.platform!=="Underdog")return true;
 const v=row.nativeOffer;
 return v?.lineType==="balanced"&&(v.expiresAt===null||dt(v.expiresAt)>dt(at))&&
  Array.isArray(v.selections)&&v.selections.length===2&&new Set(v.selections.map(x=>x.id)).size===2&&
  new Set(v.selections.map(x=>x.side)).size===2&&v.selections.every(x=>typeof x.id==="string"&&x.id&&
   x.payoutMultiplier===1&&["higher","lower"].includes(x.side));
}
function freezeKey(date,slot,sport,lane){return [archBase,date,slot,sport,lane].join("/");}
async function pullOrRead(a,date,slot,sport,{manual,clock=now,fetcher=fetchLeague}){
 const prefix=["morning",date,slot].join("/");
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
  return {obs:d.observedAt,sourceDigest:hash(raw),source:"existing_partner_archive",rows:fromPartner(sport,d.rows,d.observedAt),requests:0};
 }
 if(!manual){
  if(!sameSlot(clock(),date,slot))throw Error("closed_slot");
  const claims=await Promise.all([3,13,33].map(min=>get(a,prefix+"/partner-prizepicks/"+sport+"-"+min+"-claim.json")));
  if(claims.some(Boolean))throw Error("scheduled_partner_archive_pending");
 }
 const le=LEAGUES.find(x=>x.sport===sport)??{sport:"NBA",leagueId:7,minimumRows:1};
 const remote=await fetcher(le,{maxAttempts:1});
 if(!sameSlot(remote.receivedAt,date,slot))throw Error("late_partner_source");
 const data=bytes({kind:"restricted_direct_prizepicks_paper_source_v1",sport,receivedAt:remote.receivedAt,date,slot,
  source:"partner-api.prizepicks.com",rows:remote.rows,columns:COLUMNS});
 await immutable(a,prefix+"/paper-prizepicks-source/"+sport+"-"+hash(data)+".json",data);
 return {obs:remote.receivedAt,sourceDigest:hash(data),source:"zero_credit_direct_prizepicks_partner",rows:fromPartner(sport,remote.rows,remote.receivedAt),requests:1};
}
async function storeFrame(a,base,f,clock){
 if(!f.rows.length)return {status:"no_eligible_forecasts",frozenRows:0,excluded:f.states};
 const b=bytes(f),digest=hash(b);
 await immutable(a,base+"/frames/"+digest+".json",b);
 const readbackAt=clock();
 if(!sameSlot(readbackAt,f.date,f.slot)||!f.rows.every(r=>dt(readbackAt)<dt(r.startAt)-900000&&nativeOfferValid(r,readbackAt)))
  return {status:"pregame_readback_not_verified",frozenRows:0};
 await immutable(a,base+"/receipt.json",bytes({kind:"morning_paper_freeze_receipt_v1",digest,readbackAt,rows:f.rows.length}));
 const byMarket={};
 for(const row of f.rows){
  const m=byMarket[row.market]??={frozen:0,positionShadow:0,shotZoneShadow:0,teamMatchupShadow:0,weatherShadow:0,weatherAdjusted:0,rushEfficiencyShadow:0,rushSevereWeather:0};
  m.frozen++;if(row.positionShadow)m.positionShadow++;if(row.shotZoneShadow)m.shotZoneShadow++;if(row.teamMatchupShadow)m.teamMatchupShadow++;
  if(row.weatherShadow){m.weatherShadow++;if(row.weatherShadow.adjustment<1)m.weatherAdjusted++;}
  if(row.rushEfficiencyShadow){m.rushEfficiencyShadow++;if(row.rushEfficiencyShadow.weather?.severe)m.rushSevereWeather++;}
 }
 return {status:"immutable_pregame_freeze_verified",frozenRows:f.rows.length,positionShadowRows:f.rows.filter(r=>r.positionShadow).length,
  teamMatchupShadowRows:f.rows.filter(r=>r.teamMatchupShadow).length,weatherShadowRows:f.rows.filter(r=>r.weatherShadow).length,
  rushEfficiencyRows:f.rows.filter(r=>r.rushEfficiencyShadow).length,rushSevereWeatherRows:f.rows.filter(r=>r.rushEfficiencyShadow?.weather?.severe).length,
  weatherAdjustedRows:f.rows.filter(r=>r.weatherShadow?.adjustment<1).length,byMarket,readbackAt,digest,excluded:f.states};
}
function verifyRead(f,r){
 return f?.kind==="restricted_morning_paper_freeze_v1"&&r?.kind==="morning_paper_freeze_receipt_v1"&&
  f.model===MODEL&&r.rows===f.rows?.length&&f.rows.length>0&&dt(f.obs)<=dt(f.clock)&&dt(f.clock)<=dt(r.readbackAt)&&
  sameSlot(r.readbackAt,f.date,f.slot)&&f.rows.every(o=>o.asOf===f.clock&&dt(r.readbackAt)<dt(o.startAt)-900000&&nativeOfferValid(o,r.readbackAt));
}
async function makeFreeze(a,env,clock=now){
 const t=clock(),{date,hour}=dayClock(dt(t)),trigger=env.GITHUB_EVENT_NAME;
 const planned=/^19 (6|9) \* \* \*$/.exec(env.GITHUB_EVENT_SCHEDULE??"")?.[1].padStart(2,"0");
 const slot=trigger==="schedule"?planned:hour;
 const deployment=trigger==="push"||trigger==="workflow_dispatch";
 if(env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_RUN_ATTEMPT!=="1"||(!deployment&&trigger!=="schedule")||
    !sameSlot(t,date,slot))return {status:"not_in_authorized_capture_window",date,slot,trigger,results:[]};
 const lane=deployment?"deployment":"scheduled", revision=env.GITHUB_SHA;
 const hist=history(ROOT,t,{context:true});
 const scopes=sports.map(sport=>({sport,platform:"PrizePicks",targetLane:lane}));
 if(trigger==="schedule")scopes.push(...sports.map(sport=>({sport,platform:"Underdog",targetLane:"underdog-scheduled"})));
 const results=await Promise.all(scopes.map(async ({sport,platform,targetLane})=>{
  const base=freezeKey(date,slot,sport,targetLane);
  try{
   if(await get(a,base+"/receipt.json"))return {sport,platform,status:"immutable_freeze_already_exists"};
   const separate=platform==="Underdog"?await readUnderdogPaper(a,date,slot,clock(),sport):null;
   if(platform==="Underdog"&&!separate)return {sport,platform,status:"no_scheduled_native_underdog_receipt",sourceRequests:0};
   // Claim this slot before the optional direct network read. Never pull twice on replay.
   if(!await a.putIfAbsent(base+"/claim.json",bytes({slot,date,t,trigger})))return {sport,platform,status:"capture_already_claimed"};
   const s=separate??await pullOrRead(a,date,slot,sport,{manual:deployment,clock});
   const asOf=clock();
   const identities=build(ROOT,s.obs).events;
   const pregame=exactOffers(s.rows,sport,identities,s.obs,platform);
   let goalie=null;
   if(sport==="NHL"&&pregame.some(o=>o.market==="saves"))try{goalie=await goaliePaper.readGoalie(a,s.obs,identities);}catch{}
   const goalieRows=new Map();
   if(goalie)for(const o of pregame){const g=goalie.prediction(o);if(g)goalieRows.set(o.offerId,g);}
   const selected=pregame.filter(o=>o.market!=="saves"||goalieRows.has(o.offerId));
   const f=frame(selected,[...hist.filter(h=>h.sport===sport),...(goalie?.history??[])],{clock:asOf,obs:s.obs,sourceDigest:s.sourceDigest,source:s.source,slot,date,trigger,revision});
   const goalieOffersWithheld=pregame.filter(o=>o.market==="saves").length-goalieRows.size;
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
   let shotZoneStatus;
   if(sport==="NBA"&&f.rows.some(r=>["points","threePointersMade"].includes(r.market)))try{
    const packets=await shotPaper.readPackets(a,s.obs),shot=shotPaper.prepare(packets,s.obs);
    for(const r of f.rows){const x=shot(r);if(x)r.shotZoneShadow=x;}
    shotZoneStatus=!packets.length?"verified_shot_packet_unavailable_as_of_board":f.rows.some(r=>r.shotZoneShadow)?
      "shot_zone_shadow_attached":"insufficient_reconciled_shot_matchup_sample";
   }catch{for(const row of f.rows)delete row.shotZoneShadow;shotZoneStatus="shot_evidence_unverified";}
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
   return {sport,platform,source:s.source,sourceRequests:s.requests,positionStatus,teamMatchupStatus,parityCounts,...(rushStatus?{rushStatus}:{}),...(weatherStatus?{weatherStatus}:{}),...(shotZoneStatus?{shotZoneStatus}:{}),
    ...(sport==="NHL"?{goalieOffersWithheld}:{}),...await storeFrame(a,base,f,clock)};
  }catch(e){return {sport,platform,status:"freeze_unavailable",reason:/^(invalid_|late_|r2_|closed_)[a-z_]+$/.test(e.message)?e.message:"unverified_source_or_context"};}
 }));
 return {status:"pregame_freeze_evaluated",date,slot,trigger,results};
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
// Recover due official NBA final stats only for already-frozen original events.
const nbaBounded=require("./nba-bounded-official-final.cjs");
const nbaWeb=require("./nba-official-web-boxscore.cjs");
const nbaOfficial=require("./grade-nba-frozen-research-v1.cjs").official;
function nbaFinalRows(packet,scope,at){
 if(packet?.kind!=="restricted_nba_paper_official_final_v1"||!["cdn","stats_v3","nba_web"].includes(packet.source)||
    typeof packet.payload!=="string"||hash(packet.payload)!==packet.payloadDigest||
    !/^[a-f0-9]{64}$/.test(packet.responseDigest??"")||!(dt(scope.startAt)<dt(packet.observedAt)&&dt(packet.observedAt)<=dt(at)))return [];
 try{
  const id=Number(scope.eventId),d=JSON.parse(packet.payload);
  const g=packet.source==="stats_v3"?JSON.parse(d.summaryRaw).boxScoreSummary:d.game;
  const actualTeams=[g?.homeTeam?.teamTricode,g?.awayTeam?.teamTricode].sort().join("|");
  if(Number(g?.gameId)!==id||g?.gameStatus!==3||dt(g.gameTimeUTC)!==dt(scope.startAt)||
     actualTeams!==[scope.team,scope.opponent].sort().join("|"))return [];
  const final=packet.source==="nba_web"?nbaOfficial(d,id,scope.startAt,packet.observedAt):
    nbaBounded.parse(Buffer.from(packet.payload),id,scope.startAt,packet.observedAt);
  if(!final)return [];
  return [...final.values()].flatMap(p=>p.appeared===true&&p.identityVerified===true&&p.officialGameFinalVerified===true&&
    [scope.team,scope.opponent].includes(p.team)?Object.entries(marketValues("NBA",p)).map(([market,value])=>({
     sport:"NBA",market,playerId:String(p.playerId),eventId:scope.eventId,startAt:scope.startAt,
     availableAt:packet.observedAt,value,officialFinal:true,team:p.team,sourceDigest:packet.responseDigest})):[]);
 }catch{return [];}
}
async function retrieveNbaFinal(scope,clock){
 const id=Number(scope.eventId),start=scope.startAt;
 const fetched=await nbaBounded.fetchFinal(id,start,clock());
 if(fetched.final){
  const payload=fetched.final.bytes.toString("utf8"),digest=hash(payload);
  const p={kind:"restricted_nba_paper_official_final_v1",source:fetched.final.source,observedAt:fetched.final.observedAt,
   payload,payloadDigest:digest,responseDigest:digest};
  if(nbaFinalRows(p,scope,clock()).length)return p;
 }
 // The existing NBA.com web parser additionally reconciles team point totals.
 for(const [home,away] of [[scope.team,scope.opponent],[scope.opponent,scope.team]]){
  try{
   const x=await nbaWeb.read({gameId:id,home,away});
   if(!x.doc?.game)continue;
   const payload=JSON.stringify({game:x.doc.game});
   const p={kind:"restricted_nba_paper_official_final_v1",source:"nba_web",observedAt:clock(),payload,payloadDigest:hash(payload),responseDigest:x.digest};
   if(nbaFinalRows(p,scope,clock()).length)return p;
  }catch{}
 }
 return null;
}
async function recoverNbaFinals(a,rows,latest,seen,stats,clock,fetcher=retrieveNbaFinal){
 for(const r of rows){
  if(r.sport!=="NBA"||r.outcome!=="pending"||!/^0*226\d{5}$/.test(r.eventId)||
    ![r.team,r.opponent].every(t=>/^[A-Z]{3}$/.test(t))||r.team===r.opponent||
    !(dt(clock())-dt(r.startAt)>=3*3600000))continue;
  const k=JSON.stringify([r.eventId,r.startAt,[r.team,r.opponent].sort()]);
  if(seen.has(k)||seen.size>=12)continue;
  seen.add(k);stats.eventsAttempted++;
  const target=archBase+"/official-nba-finals/"+hash(k)+".json";
  try{
   let p=decode(await get(a,target));
   if(!p){
    p=await fetcher(r,clock);
    if(!p||!nbaFinalRows(p,r,clock()).length){stats.unavailable++;continue;}
    await immutable(a,target,bytes(p));
    p=decode(await get(a,target));
   }
   const finals=nbaFinalRows(p,r,clock());
   if(!finals.length){stats.unavailable++;continue;}
   latest.push(...finals);stats.eventsVerified++;
  }catch{stats.unavailable++;}
 }
}
const gradeKey=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
function gradeCoverage(scope,rows){
 const counts={higher:0,lower:0,tie:0,void:0,pending:0};
 for(const r of rows){
  if(!Object.hasOwn(counts,r.outcome))throw Error("unknown_grade_outcome");
  counts[r.outcome]++;
 }
 return {...scope,status:rows.length?(counts.pending?"pending_official_results":"official_stat_outcomes_reconciled"):"no_verified_freeze_receipt",
  frozenRows:rows.length||null,officialStatResolved:rows.length?rows.length-counts.pending:null,
  outcomes:rows.length?counts:null,platformSettlementVerified:false};
}
async function settle(a,clock=now,{loadHistory=history,nbaFetcher=retrieveNbaFinal}={}){
 const t=clock(),today=dayClock(dt(t)).date,grades=[],states=[];
 const base=archBase+"/assessments/";
 const primary=decode(await get(a,base+today+".json"));
 const recovery=decode(await get(a,base+today+"-recovery.json"));
 // One immutable primary assessment and one independent same-day recovery.
 // Never overwrite either; future dates retain their first verified outcomes.
 const officialRecovery=decode(await get(a,base+today+"-official-recovery.json"));
 if(officialRecovery)return officialRecovery.report;
 if(recovery?.report?.nbaOfficialFinalRecovery)return recovery.report;
 const latest=loadHistory(ROOT,t),nbaSeen=new Set(),nbaRecovery={eventsAttempted:0,eventsVerified:0,unavailable:0};
 try{latest.push(...(await goaliePaper.readGoalie(a,t,[])).history);}catch{}
 // Read the last available daily assessment and its recovery, then today's
 // primary assessment if present. Never replace an already-resolved grade.
 const saved=new Map();
 const retain=r=>{const k=gradeKey(r),old=saved.get(k);if(!old||old.outcome==="pending"&&r.outcome!=="pending")saved.set(k,r);};
 for(let i=1;i<=14;i++){
  const d=cutoffDate(t,i);
  const [older,retry,official]=await Promise.all([get(a,base+d+".json"),get(a,base+d+"-recovery.json"),get(a,base+d+"-official-recovery.json")]);
  if(older||retry||official){for(const record of [decode(older),decode(retry),decode(official)])for(const r of record?.grades??[])retain(r);break;}
 }
 for(const record of [primary,recovery])for(const r of record?.grades??[])retain(r);
 for(let day=1;day<=14;day++){
  const date=cutoffDate(t,day),scopes=["06","09"].flatMap(slot=>sports.flatMap(sport=>["scheduled","deployment","underdog-scheduled"].map(lane=>({slot,sport,lane}))));
  const x=await Promise.all(scopes.map(async ({slot,sport,lane})=>{
   const scope={date,slot,sport,lane,platform:lane==="underdog-scheduled"?"Underdog":"PrizePicks"};
   try{
    const f=await readFrozen(a,freezeKey(date,slot,sport,lane));
    if(f&&(f.date!==date||f.slot!==slot||f.rows.some(r=>r.platform!==scope.platform||r.sport!==sport)))throw Error("invalid_platform_lane");
    return {scope,f};
   }
   catch{return {scope,invalid:true};}
  }));
  for(const {scope,f,invalid} of x){
   if(invalid){states.push({...scope,status:"invalid_archive",frozenRows:null,officialStatResolved:null,outcomes:null,platformSettlementVerified:false});continue;}
   let rows=f?grade(f,latest,clock()):[];
   if(f&&scope.sport==="NBA"){
    await recoverNbaFinals(a,rows.filter(r=>!saved.has(gradeKey(r))||saved.get(gradeKey(r)).outcome==="pending"),latest,nbaSeen,nbaRecovery,clock,nbaFetcher);
    rows=grade(f,latest.filter(v=>v.sport!=="NBA"||!v.team||f.rows.some(r=>r.eventId===v.eventId&&r.playerId===v.playerId&&r.team===v.team)),clock());
   }
   for(const r of rows)retain(r);
   states.push(gradeCoverage(scope,rows.map(r=>saved.get(gradeKey(r)))));
  }
 }
 grades.push(...saved.values());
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
 const assessment=recovery?"official-recovery":primary?"recovery":"primary";
 const target=base+today+(assessment==="primary"?"":"-"+assessment)+".json";
 // Count-only reconciliation preserves capture date, slot and lane. A missing
 // receipt is unknown, never proof of zero forecasts or no games.
 const report={status:"paper_grading_and_calibration_evaluated",date:today,assessment,
  cohorts:counts,nbaOfficialFinalRecovery:nbaRecovery,invalidArchives:states.filter(s=>s.status==="invalid_archive").length,
  dailyCoverage:{dateBasis:"Pacific freeze date, not official game slate date",lookbackDays:14,scopes:states,
   unsupportedSports:["CS2","Valorant","Dota 2","League of Legends","Call of Duty","MLB","WNBA","College basketball","College football","Soccer","Tennis"].map(sport=>({sport,status:"not_covered_by_this_paper_grader",frozenRows:null})),
   originalDirectionalLedgerIncluded:false,operatorSettlementVerified:false}};
 await immutable(a,target,bytes({kind:"restricted_morning_paper_settlement_v1",grades,report}));
 return report;
}
if(require.main===module)(async()=>{
 const cmd=process.argv[2],target=process.argv[3];
 const a=archiveFrom(process.env);
 const result=cmd==="freeze"?await makeFreeze(a,process.env):cmd==="grade"?await settle(a):null;
 if(!result)throw Error("unknown operation");
 const out={kind:"public_morning_paper_calibration_receipt_v1",generatedAt:now(),model:MODEL,
  ...result,paidCredits:0,rawRowsPublished:0,calibrationApproved:false};
 fs.writeFileSync(target,JSON.stringify(out)+"\n",{flag:"wx",mode:0o600});console.log(JSON.stringify(out));
})().catch(()=>{console.error("Morning paper calibration stopped safely.");process.exitCode=1;});
module.exports={history,fromPartner,fromArchive,exactOffers,pullOrRead,storeFrame,verifyRead,makeFreeze,settle,gradeCoverage,nbaFinalRows,recoverNbaFinals};
