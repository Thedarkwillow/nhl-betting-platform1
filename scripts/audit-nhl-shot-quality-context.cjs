"use strict";
// Read only the existing independently reconciled, immutable NHL PBP archive.
// Restricted historical feature packets are not forecasts or qualifications.
const {createHash}=require('node:crypto');
const S=require('../src/nhl-official-shot-quality-research.cjs');
const C=require('./collect-nhl-shot-quality-context.cjs');
const T=require('../src/nhl-reconciled-team-matchup.cjs');
const dt=Date.parse,sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=x=>Buffer.from(JSON.stringify(x)+'\n');
const ROOT='morning/nhl-official-shot-quality-v1/research/';
const MIN_GAMES=5,H=3600000;
const hash=x=>/^[a-f0-9]{64}$/.test(x??'');
const indexKey=ms=>ROOT+'index/'+new Date(ms).toISOString().slice(0,13).replace('T','/')+'.json';
const extraKey=ms=>indexKey(ms).replace(/\.json$/,'-extra.json');
const code=x=>/^[A-Z]{2,3}$/.test(x??'');
function teamMap(games){
 const byId=new Map(),byCode=new Map();
 for(const g of games)for(const t of g.teams??[]){
  if(!Number.isSafeInteger(t.id)||t.id<=0||!code(t.code))throw Error('shot_profile_team_identity');
  if((byId.has(t.id)&&byId.get(t.id)!==t.code)||(byCode.has(t.code)&&byCode.get(t.code)!==t.id))throw Error('shot_profile_team_conflict');
  byId.set(t.id,t.code);byCode.set(t.code,t.id);
 }
 return [...byId].map(([teamId,team])=>({teamId,team})).sort((a,b)=>a.teamId-b.teamId);
}
function scope(games,asOf){
 const map=new Map(),conflicts=new Set();
 for(const g of games){
  if(typeof g?.eventId!=='string'||!/^\d{4}02\d{4}$/.test(g.eventId)||!(dt(g.startAt)<dt(asOf)))continue;
  const old=map.get(g.eventId);
  const teamScope=ts=>JSON.stringify(ts.map(t=>typeof t==="object"&&t!==null?[t.id??null,t.code??null]:[null,t]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
  if(old&&(dt(old.startAt)!==dt(g.startAt)||Array.isArray(old.teams)&&Array.isArray(g.teams)&&teamScope(old.teams)!==teamScope(g.teams)))conflicts.add(g.eventId);
  // A clock-only row cannot erase later explicit teams. Retain the stronger
  // exact scope so a third, conflicting explicit roster never slips through.
  else if(!old||!Array.isArray(old.teams)&&Array.isArray(g.teams))map.set(g.eventId,g);
 }
 return {games:[...map.values()].filter(g=>!conflicts.has(g.eventId)).sort((a,b)=>dt(b.startAt)-dt(a.startAt)||a.eventId.localeCompare(b.eventId)),conflicts:conflicts.size};
}
function summarize(games,asOf){
 const complete=games.filter(g=>g.completeCoordinates&&g.completeAttempts&&dt(g.startAt)<dt(g.readbackAt)&&dt(g.readbackAt)<dt(asOf));
 const completeIds=new Set(complete.map(g=>g.eventId));
 // The immutable reader independently reconciles each skater goal and SOG
 // against both final sources. Missing geometry/blocked-shot attribution
 // must still hold all geometry profiles, but need not hide exact team totals.
 const teamPairs=games.filter(g=>dt(g.startAt)<dt(g.readbackAt)&&dt(g.readbackAt)<dt(asOf))
   .map(g=>({g,total:T.gameTotals(g)})).filter(x=>x.total);
 const teamOnly=teamPairs.filter(x=>!completeIds.has(x.g.eventId));
 const source=[...complete,...teamOnly.map(x=>x.g)].map(g=>({eventId:g.eventId,startAt:g.startAt,availableAt:g.readbackAt,boxDigest:g.boxDigest,pbpDigest:g.pbpDigest,ppDigest:g.ppDigest,teams:g.teams.map(t=>t.id),...(!completeIds.has(g.eventId)?{teamTotalsOnly:true}:{})}));
 const groups=new Map(),teams=new Map(),crossByGame=new Map();
 // Historical game-day splits are retrospective only. The resulting rate is
 // a NEW current-cutoff feature; no past game or frozen forecast receives it.
 const retrospective=S.retrospective(complete,asOf,{onFullyScoredGame:(g,scored)=>{
  if(!g.shots.every(s=>Number.isSafeInteger(s.goalieId)&&s.goalieId>0))return;
  const byPlayer=new Map(scored.players.map(x=>[x.playerId,x]));
  if(byPlayer.size!==scored.players.length||scored.players.some(x=>!g.roster.some(p=>p.id===x.playerId&&p.team===x.teamId)))return;
  if(g.roster.some(p=>{
   const x=byPlayer.get(p.id);
   return (x?.qualifiedAttempts??0)!==p.unblocked||x&&(!Number.isFinite(x.xg)||x.xg<0||x.xg>x.qualifiedAttempts);
  }))return;
  crossByGame.set(g.eventId,byPlayer);
 }});
 let testedGames=0,testedShots=0,excludedShots=0,brier=0,baselineBrier=0,geometryShots=0;
 let chronologicalXgNoPriorFitGames=0,chronologicalXgNoScorableShotsGames=0,chronologicalXgPartialGoalieGames=0,chronologicalXgFullyScoredGames=0;
 for(const g of complete){
  // This game is a genuine temporal holdout only if its fitted shot model uses
  // source readbacks before its actual start. Recently backfilled history cannot
  // masquerade as past pregame evidence. No self-fit or postgame weights.
  const trained=S.fit(complete,new Date(dt(g.startAt)-1).toISOString());
  const scored=S.score(g,trained);
  if(!trained)chronologicalXgNoPriorFitGames++;
  else if(!scored)chronologicalXgNoScorableShotsGames++;
  else if(scored.excluded>0)chronologicalXgPartialGoalieGames++;
  else chronologicalXgFullyScoredGames++;
  if(scored){testedGames++;testedShots+=scored.n;excludedShots+=scored.excluded;brier+=scored.brier*scored.n;baselineBrier+=scored.baselineBrier*scored.n;}
  const shotCounts=new Map();
  for(const s of g.shots){const a=shotCounts.get(s.playerId)??{n:0,danger:0};a.n++;a.danger+=Number(s.highDangerGeometry);geometryShots+=Number(s.highDangerGeometry);shotCounts.set(s.playerId,a);}
  const totals=new Map();
  for(const p of g.roster){
   const k=JSON.stringify([p.id,p.team]);const a=groups.get(k)??{playerId:String(p.id),teamId:p.team,events:[],unblocked:0,blocked:0,missed:0,highDanger:0,xg:0,xgEvents:[],currentCrossXg:0,currentCrossEvents:[]};
   const ss=shotCounts.get(p.id)??{n:0,danger:0};
   a.events.push(g.eventId);a.unblocked+=p.unblocked;a.blocked+=p.blocked;a.missed+=p.missed;a.highDanger+=ss.danger;
   // A missing confirmed goalie excludes the entire game from full xG rates;
   // a zero-attempt skater in a reconciled game is a real zero, not missing.
   if(scored&&scored.excluded===0){a.xg+=scored.players.find(x=>x.playerId===p.id)?.xg??0;a.xgEvents.push(g.eventId);}
   const cross=crossByGame.get(g.eventId);
   if(cross){a.currentCrossXg+=cross.get(p.id)?.xg??0;a.currentCrossEvents.push(g.eventId);}
   groups.set(k,a);
   const q=totals.get(p.team)??{unblocked:0,highDanger:0};q.unblocked+=p.unblocked;q.highDanger+=ss.danger;totals.set(p.team,q);
  }
  for(const t of g.teams){const opponent=g.teams.find(o=>o.id!==t.id);if(!opponent)continue;const q=totals.get(opponent.id);if(!q)continue;const a=teams.get(t.id)??{teamId:t.id,events:[],allowedUnblocked:0,allowedHighDanger:0};a.events.push(g.eventId);a.allowedUnblocked+=q.unblocked;a.allowedHighDanger+=q.highDanger;teams.set(t.id,a);}
 }
 const profiles=[...groups.values()].filter(a=>a.events.length>=MIN_GAMES).map(a=>({playerId:a.playerId,teamId:a.teamId,eventIds:a.events.sort(),games:a.events.length,unblockedPerGame:a.unblocked/a.events.length,blockedPerGame:a.blocked/a.events.length,missedPerGame:a.missed/a.events.length,geometricHighDangerPerGame:a.highDanger/a.events.length,chronologicalXgPerGame:a.xgEvents.length>=MIN_GAMES?a.xg/a.xgEvents.length:null,chronologicalXgEventIds:a.xgEvents.sort(),
  ...(a.currentCrossEvents.length>=MIN_GAMES?{currentArchiveCrossFitXgResearch:{
   kind:"current_archive_earlier_game_day_cross_fit_xg_v1",sourceReadbackCutoff:asOf,
   historicalPregameEvidence:false,modelApproved:false,trainingScope:"earlier_utc_game_days_only",
   games:a.currentCrossEvents.length,eventIds:a.currentCrossEvents.sort(),xgPerGame:a.currentCrossXg/a.currentCrossEvents.length
  }}:{})}));
 const defense=[...teams.values()].filter(a=>a.events.length>=MIN_GAMES).map(a=>({teamId:a.teamId,eventIds:a.events.sort(),games:a.events.length,allowedUnblockedPerGame:a.allowedUnblocked/a.events.length,allowedGeometricHighDangerPerGame:a.allowedHighDanger/a.events.length}));
 const nextFit=S.fit(complete,asOf),teamMatchupGames=teamPairs.map(x=>x.total);
 return {source,profiles,defense,teamMatchupGames,summary:{teamMatchupGames:teamMatchupGames.length,teamMatchupOnlyGames:teamOnly.length,completeGames:complete.length,coordinateGames:games.filter(g=>g.completeCoordinates).length,attemptGames:games.filter(g=>g.completeAttempts).length,unblockedAttempts:complete.reduce((n,g)=>n+g.shots.length,0),geometricHighDangerAttempts:geometryShots,playerTeamProfiles:profiles.length,teamDefenseProfiles:defense.length,chronologicalXgProfiles:profiles.filter(x=>x.chronologicalXgPerGame!==null).length,chronologicalXgProfilesWith1To4Games:profiles.filter(x=>x.chronologicalXgEventIds.length>0&&x.chronologicalXgEventIds.length<MIN_GAMES).length,chronologicalXgNoPriorFitGames,chronologicalXgNoScorableShotsGames,chronologicalXgPartialGoalieGames,chronologicalXgFullyScoredGames,heldoutGames:testedGames,heldoutShots:testedShots,heldoutExcludedShots:excludedShots,brier:testedShots?brier/testedShots:null,leagueRateBrier:testedShots?baselineBrier/testedShots:null,fitReady:!!nextFit,fitShots:nextFit?.n??0,currentArchiveCrossFitXgFullyReconciledGames:crossByGame.size,currentArchiveCrossFitXgProfiles:profiles.filter(x=>x.currentArchiveCrossFitXgResearch).length,retrospectiveShotQuality:retrospective}};
}
async function run(a,games,{clock=()=>new Date().toISOString(),protectedWindow=()=>false,store,read=C.read,inspectCandidate=C.inspectCandidate,maxGames=512,maxMs=180000}={}){
 const asOf=clock(),started=dt(asOf),{games:ordered,conflicts}=scope(games,asOf);
 const report={status:'archive_scan_completed',candidateGames:ordered.length,conflictingGameScopes:conflicts,inspectedGames:0,unavailableGames:0,readbackGames:0,invalid:{},requests:0,paidRequests:0,modelApproved:false};
 if(protectedWindow(started))return {...report,status:'protected_window_skip'};
 // Full 45-day team scopes can exceed 160 candidates (278 observed in
 // production). Keep concurrency at eight and fail closed if either cap is hit.
 const retained=[],unavailable=[];
 for(let i=0;i<Math.min(ordered.length,maxGames);i+=8){
  if(protectedWindow(dt(clock()))||dt(clock())-started>=maxMs)break;
  const part=ordered.slice(i,Math.min(i+8,maxGames));
  const outcomes=await Promise.all(part.map(async g=>{try{const values=await read(a,[g],asOf);return {values};}catch(e){return {error:/^[a-z_0-9]+$/.test(e?.message??'')?e.message:'archive_read_failed'};}}));
  for(const [j,x] of outcomes.entries()){report.inspectedGames++;if(x.error){report.invalid[x.error]=(report.invalid[x.error]??0)+1;continue;}if(!x.values.length){report.unavailableGames++;unavailable.push(part[j]);continue;}retained.push(...x.values);report.readbackGames+=x.values.length;}
 }
 report.unscannedGames=ordered.length-report.inspectedGames;
 const diagnosed=async base=>{
 // Inspect only missing success receipts, at most 8 games and two UTC
 // claim days. No source requests, writes, or candidate promotion.
 const diagnostic={inspectedGames:0,fullyInspectedGames:0,partiallyInspectedGames:0,claimDayProbes:0,statusCounts:{},rejectionReasons:{},invalid:{},unscannedMissingGames:unavailable.length,notFullyInspectedMissingGames:unavailable.length};
 const days=[0,86400000].map(offset=>new Date(started-offset).toISOString().slice(0,10));
 const count=(m,k)=>m[k]=(m[k]??0)+1;
 // Rotate the stable exact scope over UTC hours without creating claims,
 // changing the two-day lookback, or increasing the eight-game budget.
 const cap=Math.min(8,unavailable.length),offset=cap?Math.floor(started/H)*cap%unavailable.length:0;
 for(let i=0;i<cap;i++){
  if(protectedWindow(dt(clock()))||dt(clock())-started>=maxMs)break;
  const g=unavailable[(offset+i)%unavailable.length];
  let probes=0;
  for(const day of days){
   if(protectedWindow(dt(clock()))||dt(clock())-started>=maxMs)break;
   probes++;diagnostic.claimDayProbes++;
   try{const x=await inspectCandidate(a,g,day,asOf);count(diagnostic.statusCounts,x.status);if(x.reason)count(diagnostic.rejectionReasons,x.reason);}
   catch(e){count(diagnostic.invalid,/^[a-z_0-9]{1,120}$/.test(e?.message??"")?e.message:"candidate_archive_read_failed");}
  }
  if(probes){diagnostic.inspectedGames++;if(probes===days.length)diagnostic.fullyInspectedGames++;else diagnostic.partiallyInspectedGames++;}
 }
 diagnostic.unscannedMissingGames-=diagnostic.inspectedGames;
 diagnostic.notFullyInspectedMissingGames-=diagnostic.fullyInspectedGames;
 return {...base,candidateAudit:diagnostic};
 };
 const result=summarize(retained,asOf);Object.assign(report,result.summary);
 const goalieProof={revision:"opponent_box_positive_toi_v1",verifiedReplayGames:0,counts:{}};
 for(const g of retained)if(g.goalieProof?.revision===goalieProof.revision){
  goalieProof.verifiedReplayGames++;for(const [k,n] of Object.entries(g.goalieProof.counts))goalieProof.counts[k]=(goalieProof.counts[k]??0)+n;
 }
 report.goalieProof=goalieProof;result.summary.goalieProof=goalieProof;
 // Partial scans may report observed counts, but do not create a reusable packet.
 if(report.unscannedGames||conflicts||Object.keys(report.invalid).length||protectedWindow(dt(clock()))||dt(clock())-started>=maxMs)return diagnosed({...report,status:'archive_scan_partial'});
 if(!result.profiles.length&&!result.defense.length&&result.teamMatchupGames.length<20)return diagnosed({...report,status:'insufficient_verified_profile_history'});
 const payload={kind:'restricted_nhl_shot_quality_prior_profiles_v1',researchOnly:true,modelApproved:false,asOf,scope:'historical same-team observed skater and opponent allowed counts; no confirmed future lineups, calibrated props or vendor xG',sources:result.source,teams:teamMap(retained.filter(g=>result.source.some(s=>s.eventId===g.eventId))),profiles:result.profiles,defense:result.defense,teamMatchupGames:result.teamMatchupGames,validation:result.summary};
 store??=require('./morning-board-identity-join.cjs').immutable;
 const raw=bytes(payload),digest=sha(raw),key=ROOT+asOf.slice(0,10)+'/'+digest+'.json';
 await store(a,key,raw);if(!raw.equals(Buffer.from(await a.read(key))))throw Error('shot_profile_readback');
 const readbackAt=clock();if(protectedWindow(dt(readbackAt)))return {...report,status:'profile_payload_readback_no_receipt'};
 const receipt=bytes({kind:'restricted_nhl_shot_quality_prior_profiles_receipt_v1',asOf,readbackAt,digest});
 await store(a,key.replace(/\.json$/,'-receipt.json'),receipt);
 if(!receipt.equals(Buffer.from(await a.read(key.replace(/\.json$/,'-receipt.json')))))throw Error('shot_profile_receipt_readback');
 let indexAt=clock();
 if(protectedWindow(dt(indexAt)))return {...report,status:'profile_receipt_readback_no_index'};
 const pointer=()=>bytes({kind:'restricted_nhl_shot_quality_profile_index_v1',asOf,readbackAt,indexAt,digest});
 const ik=indexKey(dt(indexAt)),first=pointer();
 let indexed=await a.putIfAbsent(ik,first),indexDisposition='primary';
 if(indexed&&!first.equals(Buffer.from(await a.read(ik))))throw Error('shot_profile_index_readback');
 if(!indexed){
  // An immutable hourly pointer may describe a narrower game scope. Preserve it,
  // and expose at most one independently intact expansion in this same hour.
  // Neither forecast values nor retrospective accuracy select the expansion.
  const existing=await a.read(ik,{missingOk:true});
  if(!existing)throw Error('shot_profile_index_readback');
  const priorIndex=checkedPointer(existing,ik);
  if(dt(priorIndex.indexAt)>dt(indexAt))throw Error('shot_profile_index_contract');
  const prior=await packetFromPointer(a,priorIndex);
  indexDisposition=scopeDisposition(prior,payload);
  const expands=indexDisposition==='same_hour_expansion_occupied';
  if(expands){
   const after=clock();
   if(protectedWindow(dt(after))||indexKey(dt(after))!==ik)return diagnosed({...report,status:'profile_receipt_readback_no_index',digest,readbackAt,indexAt,indexed:false,indexDisposition:'same_hour_expansion_clock_closed'});
   indexAt=after;
   const k=extraKey(dt(indexAt)),b=pointer();
   indexed=await a.putIfAbsent(k,b);
   if(indexed){
    if(!b.equals(Buffer.from(await a.read(k))))throw Error('shot_profile_index_readback');
    indexDisposition='same_hour_expanded_scope';
   }
  }
 }
 return diagnosed({...report,status:'research_profile_readback_verified',digest,readbackAt,indexAt,indexed,indexDisposition});
}
// Select by new exact source coverage, never by the model output. An
// overlapping event must have the same exact game and all source digests.
function scopeDisposition(prior,candidate){
 const old=new Map(prior.sources.map(s=>[s.eventId,s]));
 let expands=false;
 for(const source of candidate.sources){
  const o=old.get(source.eventId);
  if(!o){expands=true;continue;}
  if(dt(o.startAt)!==dt(source.startAt)||!['boxDigest','pbpDigest','ppDigest'].every(k=>o[k]===source[k])||
     [...o.teams].sort((a,b)=>a-b).join(',')!==[...source.teams].sort((a,b)=>a-b).join(','))return 'same_hour_source_conflict';
  if(o.teamTotalsOnly===true&&source.teamTotalsOnly!==true)expands=true;
 }
 return expands?'same_hour_expansion_occupied':'same_hour_scope_already_covered';
}
function checkedPointer(b,k){
 const i=JSON.parse(b);
 if(i.kind!=='restricted_nhl_shot_quality_profile_index_v1'||!hash(i.digest)||!(dt(i.asOf)<=dt(i.readbackAt)&&dt(i.readbackAt)<=dt(i.indexAt))||
    ![indexKey(dt(i.indexAt)),extraKey(dt(i.indexAt))].includes(k))throw Error('shot_profile_index_contract');
 return i;
}
async function packetFromPointer(a,i){
  const key=ROOT+i.asOf.slice(0,10)+'/'+i.digest+'.json';
  const raw=await a.read(key,{missingOk:true}),rb=await a.read(key.replace(/\.json$/,'-receipt.json'),{missingOk:true});
  if(!raw||!rb||sha(raw)!==i.digest)throw Error('shot_profile_digest');
  const r=JSON.parse(rb),p=JSON.parse(raw);
  if(r.kind!=='restricted_nhl_shot_quality_prior_profiles_receipt_v1'||r.digest!==i.digest||r.asOf!==i.asOf||r.readbackAt!==i.readbackAt||p.kind!=='restricted_nhl_shot_quality_prior_profiles_v1'||p.asOf!==i.asOf||p.researchOnly!==true||p.modelApproved!==false||![p.teams,p.sources,p.profiles,p.defense].every(Array.isArray))throw Error('shot_profile_contract');
  const ids=new Map(),codes=new Set(),sources=new Map();
  for(const t of p.teams){if(!Number.isSafeInteger(t.teamId)||t.teamId<=0||!code(t.team)||ids.has(t.teamId)||codes.has(t.team))throw Error('shot_profile_team');ids.set(t.teamId,t.team);codes.add(t.team);}
  for(const s of p.sources){
   if(!/^\d{4}02\d{4}$/.test(s.eventId)||sources.has(s.eventId)||(s.teamTotalsOnly!==undefined&&s.teamTotalsOnly!==true)||![s.boxDigest,s.pbpDigest,s.ppDigest].every(hash)||!(dt(s.startAt)<dt(s.availableAt)&&dt(s.availableAt)<dt(p.asOf))||!Array.isArray(s.teams)||s.teams.length!==2||new Set(s.teams).size!==2||s.teams.some(t=>!ids.has(t)))throw Error('shot_profile_source');
   sources.set(s.eventId,s);
  }
  const sane=x=>Number.isFinite(x)&&x>=0;
  const events=(a,n,team)=>Array.isArray(a)&&a.length===n&&new Set(a).size===n&&a.every(id=>sources.get(id)?.teamTotalsOnly!==true&&sources.get(id)?.teams.includes(team));
  const seen=new Set();
  for(const x of p.profiles){const sk=JSON.stringify([x.playerId,x.teamId]);if(!/^\d+$/.test(x.playerId)||!ids.has(x.teamId)||seen.has(sk)||!Number.isSafeInteger(x.games)||x.games<MIN_GAMES||!events(x.eventIds,x.games,x.teamId)||![x.unblockedPerGame,x.blockedPerGame,x.missedPerGame,x.geometricHighDangerPerGame].every(sane)||x.missedPerGame>x.unblockedPerGame||x.geometricHighDangerPerGame>x.unblockedPerGame||!Array.isArray(x.chronologicalXgEventIds)||!events(x.chronologicalXgEventIds,x.chronologicalXgEventIds.length,x.teamId)||x.chronologicalXgEventIds.some(id=>!x.eventIds.includes(id))||(x.chronologicalXgPerGame===null?x.chronologicalXgEventIds.length>=MIN_GAMES:!sane(x.chronologicalXgPerGame)||x.chronologicalXgEventIds.length<MIN_GAMES))throw Error('shot_profile_player');
   const cross=x.currentArchiveCrossFitXgResearch;
   if(cross!==undefined&&(cross?.kind!=="current_archive_earlier_game_day_cross_fit_xg_v1"||cross.sourceReadbackCutoff!==p.asOf||cross.historicalPregameEvidence!==false||cross.modelApproved!==false||cross.trainingScope!=="earlier_utc_game_days_only"||!Number.isSafeInteger(cross.games)||cross.games<MIN_GAMES||!events(cross.eventIds,cross.games,x.teamId)||cross.eventIds.some(id=>!x.eventIds.includes(id))||!sane(cross.xgPerGame)))throw Error('shot_profile_current_cross_fit');
   seen.add(sk);}
  seen.clear();
  for(const x of p.defense){if(!ids.has(x.teamId)||seen.has(x.teamId)||!Number.isSafeInteger(x.games)||x.games<MIN_GAMES||!events(x.eventIds,x.games,x.teamId)||![x.allowedUnblockedPerGame,x.allowedGeometricHighDangerPerGame].every(sane)||x.allowedGeometricHighDangerPerGame>x.allowedUnblockedPerGame)throw Error('shot_profile_defense');seen.add(x.teamId);}
  T.validate(p.teamMatchupGames,p.sources);
  if(p.sources.some(s=>s.teamTotalsOnly===true&&!(p.teamMatchupGames??[]).some(g=>g.eventId===s.eventId)))throw Error("shot_profile_team_only_no_totals");
  const packet={...p,digest:i.digest,availableAt:i.indexAt};
 return packet;
}
// Only discover packets by their actual immutable availability clock, not game date.
async function readProfiles(a,asOf,{maxPackets=1}={}){
 const at=dt(asOf);if(!Number.isFinite(at))throw Error('shot_profile_clock');
 if(!Number.isSafeInteger(maxPackets)||maxPackets<1||maxPackets>3)throw Error('shot_profile_packet_limit');
 const packets=[],digests=new Set();
 const timely=i=>dt(i.indexAt)<at&&dt(i.indexAt)>=at-24*H&&dt(i.asOf)>=at-24*H;
 for(let h=0;h<=24;h++){
  const ms=at-h*H,k=indexKey(ms),b=await a.read(k,{missingOk:true});if(!b)continue;
  const first=checkedPointer(b,k);
  if(!timely(first))continue;
  // Preserve legacy one-packet reads and their exact order. Multi-packet
  // research can also see the single bounded later scope; no new source calls.
  const primary=await packetFromPointer(a,first);
  if(maxPackets===1)return primary;
  const candidates=[primary];
  const ek=extraKey(ms),eb=await a.read(ek,{missingOk:true});
  if(eb){
   const extra=checkedPointer(eb,ek);
   if(dt(extra.indexAt)<dt(first.indexAt))throw Error('shot_profile_index_contract');
   if(timely(extra)){
    const expanded=await packetFromPointer(a,extra);
    if(scopeDisposition(primary,expanded)!=='same_hour_expansion_occupied')throw Error('shot_profile_extra_scope_contract');
    candidates.unshift(expanded);
   }
  }
  for(const packet of candidates){
   if(!digests.has(packet.digest)){packets.push(packet);digests.add(packet.digest);}
   if(packets.length===maxPackets)return packets;
  }
 }
 return maxPackets===1?null:packets;
}
module.exports={scope,summarize,run,readProfiles};

