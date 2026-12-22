"use strict";
// Read only the existing independently reconciled, immutable NHL PBP archive.
// Restricted historical feature packets are not forecasts or qualifications.
const {createHash}=require('node:crypto');
const S=require('../src/nhl-official-shot-quality-research.cjs');
const C=require('./collect-nhl-shot-quality-context.cjs');
const dt=Date.parse,sha=b=>createHash('sha256').update(b).digest('hex');
const bytes=x=>Buffer.from(JSON.stringify(x)+'\n');
const ROOT='morning/nhl-official-shot-quality-v1/research/';
const MIN_GAMES=5;
function scope(games,asOf){
 const map=new Map(),conflicts=new Set();
 for(const g of games){
  if(!/^\d{4}02\d{4}$/.test(g?.eventId??'')||!(dt(g.startAt)<dt(asOf)))continue;
  const old=map.get(g.eventId);
  if(old&&(dt(old.startAt)!==dt(g.startAt)||Array.isArray(old.teams)&&Array.isArray(g.teams)&&[...old.teams].sort().join("|")!==[...g.teams].sort().join("|")))conflicts.add(g.eventId);
  else if(!old)map.set(g.eventId,g);
 }
 return {games:[...map.values()].filter(g=>!conflicts.has(g.eventId)).sort((a,b)=>dt(b.startAt)-dt(a.startAt)||a.eventId.localeCompare(b.eventId)),conflicts:conflicts.size};
}
function summarize(games,asOf){
 const complete=games.filter(g=>g.completeCoordinates&&g.completeAttempts&&dt(g.startAt)<dt(g.readbackAt)&&dt(g.readbackAt)<dt(asOf));
 const source=complete.map(g=>({eventId:g.eventId,startAt:g.startAt,availableAt:g.readbackAt,boxDigest:g.boxDigest,pbpDigest:g.pbpDigest,ppDigest:g.ppDigest}));
 const groups=new Map(),teams=new Map();
 let testedGames=0,testedShots=0,excludedShots=0,brier=0,baselineBrier=0,geometryShots=0;
 for(const g of complete){
  // This game is a genuine temporal holdout only if its fitted shot model uses
  // source readbacks before its actual start. Recently backfilled history cannot
  // masquerade as past pregame evidence. No self-fit or postgame weights.
  const trained=S.fit(complete,new Date(dt(g.startAt)-1).toISOString());
  const scored=S.score(g,trained);
  if(scored){testedGames++;testedShots+=scored.n;excludedShots+=scored.excluded;brier+=scored.brier*scored.n;baselineBrier+=scored.baselineBrier*scored.n;}
  const shotCounts=new Map();
  for(const s of g.shots){const a=shotCounts.get(s.playerId)??{n:0,danger:0};a.n++;a.danger+=Number(s.highDangerGeometry);geometryShots+=Number(s.highDangerGeometry);shotCounts.set(s.playerId,a);}
  const totals=new Map();
  for(const p of g.roster){
   const k=JSON.stringify([p.id,p.team]);const a=groups.get(k)??{playerId:String(p.id),teamId:p.team,events:[],unblocked:0,blocked:0,missed:0,highDanger:0,xg:0,xgEvents:[]};
   const ss=shotCounts.get(p.id)??{n:0,danger:0};
   a.events.push(g.eventId);a.unblocked+=p.unblocked;a.blocked+=p.blocked;a.missed+=p.missed;a.highDanger+=ss.danger;
   // A missing confirmed goalie excludes the entire game from full xG rates;
   // a zero-attempt skater in a reconciled game is a real zero, not missing.
   if(scored&&scored.excluded===0){a.xg+=scored.players.find(x=>x.playerId===p.id)?.xg??0;a.xgEvents.push(g.eventId);}
   groups.set(k,a);
   const q=totals.get(p.team)??{unblocked:0,highDanger:0};q.unblocked+=p.unblocked;q.highDanger+=ss.danger;totals.set(p.team,q);
  }
  for(const t of g.teams){const opponent=g.teams.find(o=>o.id!==t.id);if(!opponent)continue;const q=totals.get(opponent.id);if(!q)continue;const a=teams.get(t.id)??{teamId:t.id,events:[],allowedUnblocked:0,allowedHighDanger:0};a.events.push(g.eventId);a.allowedUnblocked+=q.unblocked;a.allowedHighDanger+=q.highDanger;teams.set(t.id,a);}
 }
 const profiles=[...groups.values()].filter(a=>a.events.length>=MIN_GAMES).map(a=>({playerId:a.playerId,teamId:a.teamId,eventIds:a.events.sort(),games:a.events.length,unblockedPerGame:a.unblocked/a.events.length,blockedPerGame:a.blocked/a.events.length,missedPerGame:a.missed/a.events.length,geometricHighDangerPerGame:a.highDanger/a.events.length,chronologicalXgPerGame:a.xgEvents.length>=MIN_GAMES?a.xg/a.xgEvents.length:null,chronologicalXgEventIds:a.xgEvents.sort()}));
 const defense=[...teams.values()].filter(a=>a.events.length>=MIN_GAMES).map(a=>({teamId:a.teamId,eventIds:a.events.sort(),games:a.events.length,allowedUnblockedPerGame:a.allowedUnblocked/a.events.length,allowedGeometricHighDangerPerGame:a.allowedHighDanger/a.events.length}));
 const nextFit=S.fit(complete,asOf);
 return {source,profiles,defense,summary:{completeGames:complete.length,coordinateGames:games.filter(g=>g.completeCoordinates).length,attemptGames:games.filter(g=>g.completeAttempts).length,unblockedAttempts:complete.reduce((n,g)=>n+g.shots.length,0),geometricHighDangerAttempts:geometryShots,playerTeamProfiles:profiles.length,teamDefenseProfiles:defense.length,chronologicalXgProfiles:profiles.filter(x=>x.chronologicalXgPerGame!==null).length,heldoutGames:testedGames,heldoutShots:testedShots,heldoutExcludedShots:excludedShots,brier:testedShots?brier/testedShots:null,leagueRateBrier:testedShots?baselineBrier/testedShots:null,fitReady:!!nextFit,fitShots:nextFit?.n??0}};
}
async function run(a,games,{clock=()=>new Date().toISOString(),protectedWindow=()=>false,store,read=C.read,maxGames=160,maxMs=60000}={}){
 const asOf=clock(),started=dt(asOf),{games:ordered,conflicts}=scope(games,asOf);
 const report={status:'archive_scan_completed',candidateGames:ordered.length,conflictingGameScopes:conflicts,inspectedGames:0,unavailableGames:0,readbackGames:0,invalid:{},requests:0,paidRequests:0,modelApproved:false};
 if(protectedWindow(started))return {...report,status:'protected_window_skip'};
 const retained=[];
 for(let i=0;i<Math.min(ordered.length,maxGames);i+=8){
  if(protectedWindow(dt(clock()))||dt(clock())-started>=maxMs)break;
  const part=ordered.slice(i,Math.min(i+8,maxGames));
  const outcomes=await Promise.all(part.map(async g=>{try{const values=await read(a,[g],asOf);return {values};}catch(e){return {error:/^[a-z_0-9]+$/.test(e?.message??'')?e.message:'archive_read_failed'};}}));
  for(const x of outcomes){report.inspectedGames++;if(x.error){report.invalid[x.error]=(report.invalid[x.error]??0)+1;continue;}if(!x.values.length){report.unavailableGames++;continue;}retained.push(...x.values);report.readbackGames+=x.values.length;}
 }
 report.unscannedGames=ordered.length-report.inspectedGames;
 const result=summarize(retained,asOf);Object.assign(report,result.summary);
 // Partial scans may report observed counts, but do not create a reusable packet.
 if(report.unscannedGames||conflicts||Object.keys(report.invalid).length||protectedWindow(dt(clock()))||dt(clock())-started>=maxMs)return {...report,status:'archive_scan_partial'};
 if(!result.profiles.length&&!result.defense.length)return {...report,status:'insufficient_verified_profile_history'};
 const payload={kind:'restricted_nhl_shot_quality_prior_profiles_v1',researchOnly:true,modelApproved:false,asOf,scope:'historical same-team observed skater and opponent allowed counts; no confirmed future lineups, calibrated props or vendor xG',sources:result.source,profiles:result.profiles,defense:result.defense,validation:result.summary};
 store??=require('./morning-board-identity-join.cjs').immutable;
 const raw=bytes(payload),digest=sha(raw),key=ROOT+asOf.slice(0,10)+'/'+digest+'.json';
 await store(a,key,raw);if(!raw.equals(Buffer.from(await a.read(key))))throw Error('shot_profile_readback');
 const readbackAt=clock();if(protectedWindow(dt(readbackAt)))return {...report,status:'profile_payload_readback_no_receipt'};
 const receipt=bytes({kind:'restricted_nhl_shot_quality_prior_profiles_receipt_v1',asOf,readbackAt,digest});
 await store(a,key.replace(/\.json$/,'-receipt.json'),receipt);
 if(!receipt.equals(Buffer.from(await a.read(key.replace(/\.json$/,'-receipt.json')))))throw Error('shot_profile_receipt_readback');
 return {...report,status:'research_profile_readback_verified',digest,readbackAt};
}
module.exports={scope,summarize,run};
