"use strict";
const roles=require("../src/lineup-position-evidence.cjs"),dt=Date.parse,H=3600000,digest=x=>/^[a-f0-9]{64}$/.test(x??"");
const day=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const cached=new WeakMap();
async function nhlHistorical(a,at,{days=21,validate=null,sha=null,diagnostics={}}={}){
 // Existing R2 archive only. No external calls. A bounded lookback; never
 // backfill a past pregame role from a postgame boxscore.
 validate??=require("./collect-independent-nhl-preview.cjs").validate;
 sha??=require("./morning-board-identity-join.cjs").sha;
 const memo=cached.get(a)??new Map();cached.set(a,memo);
 const packets=[],count=k=>{diagnostics[k]=(diagnostics[k]??0)+1;return null;};
 for(let i=0;i<=days;i++){
  const date=day(dt(at)-i*24*H);
  const results=await Promise.all(["early","midday","afternoon","manual","repair"].map(async slot=>{
   count("nhlHistorySlotsQueried");
   const k="morning/nhl-official-preview-v1/"+date+"/"+slot;
   let raw=memo.get(k);
   if(raw===undefined){
    let b;try{b=await a.read(k+"/receipt.json",{missingOk:true});}catch{return count("nhlHistoryArchiveReadFailed");}
    // An absent slot is not immutable evidence: a later eligible evaluation
    // may observe a newly committed receipt. Cache only present documents.
    if(!b)return count("nhlHistoryReceiptMissing");
    try{raw=JSON.parse(b);}catch{return count("nhlHistoryReceiptInvalid");}
    if(!raw||typeof raw!=="object"||Array.isArray(raw))return count("nhlHistoryReceiptInvalid");
    memo.set(k,raw);
   }
   if(!raw)return count("nhlHistoryReceiptMissing");
   if(raw.kind!=="restricted_nhl_preview_receipt_v1"||!digest(raw.sha256)||!Number.isFinite(dt(raw.readbackAt)))return count("nhlHistoryReceiptInvalid");
   if(dt(raw.readbackAt)>dt(at))return count("nhlHistoryReceiptFuture");
   let d=memo.get(k+"/"+raw.sha256);
   if(!d){
    let b;try{b=await a.read(k+"/"+raw.sha256+".json",{missingOk:true});}catch{return count("nhlHistoryArchiveReadFailed");}
    if(!b)return count("nhlHistoryPacketMissing");
    if(sha(b)!==raw.sha256)return count("nhlHistoryPacketDigestInvalid");
    try{d=validate(JSON.parse(b));}catch{return count("nhlHistoryPacketInvalid");}
    memo.set(k+"/"+raw.sha256,d);
   }
   if(!(dt(d.capturedAt)<=dt(raw.readbackAt))||day(dt(d.capturedAt))!==date||d.sources.some(s=>dt(raw.readbackAt)>=dt(s.startAt)-900000))return count("nhlHistoryPacketClockInvalid");
   count("nhlHistoryPacketsVerified");
   return {...d,receiptDigest:raw.sha256,readbackAt:raw.readbackAt};
  }));
  packets.push(...results.filter(Boolean));
 }
 // Only independently validated packets enter the historical projection join.
 // Neither a held slot nor a historical projection confirms participation.
 const rows=roles.nhlHistory(packets,at);
 diagnostics.nhlHistoryProjectedRows=rows.length;
 return rows;
}
function presenceRows(sport,rp){
 if(sport!=="NHL"||!rp?.packetSha256)return [];
 return rp.rows.map(r=>({sport,market:"__lineup_presence",eventId:r.eventId,playerId:r.playerId,team:r.team,opponent:r.opponent,startAt:r.startAt,availableAt:rp.readbackAt,officialFinal:true,value:0,positionV2:r.position==="D"?"D":"F",workload:{unit:"ice_minutes",value:r.minutes}}));
}

async function goalieInputs(a,at,events,diagnostics={}){
 // UTC receipt partitioning is not an expiry. After midnight the previous
 // day's packet can still be the latest as-of receipt. Never revive it if a
 // current-day eligible packet exists (even an empty or invalid one).
 const t=dt(at);if(!Number.isFinite(t))return {};
 const count=(k,n=1)=>{diagnostics[k]=(diagnostics[k]??0)+n;};
 const base="morning/goalie-saves-paper-v1/";
 let k,r,offset;
 for(let i=0;i<=1;i++){
  k=base+new Date(t-i*24*H).toISOString().slice(0,10);
  const raw=await a.read(k+"/receipt.json",{missingOk:true});
  if(!raw){diagnostics.nhlGoalieReceiptMissing=(diagnostics.nhlGoalieReceiptMissing??0)+1;continue;}
  let candidate;try{candidate=JSON.parse(raw);}catch(e){count("nhlGoalieReceiptJsonInvalid");throw e;}
  if(candidate?.kind!=="restricted_nhl_goalie_paper_receipt_v1"||!digest(candidate.sha256)||!Number.isFinite(dt(candidate.readbackAt))){diagnostics.nhlGoalieReceiptInvalid=1;return {};}
  if(dt(candidate.readbackAt)>t){diagnostics.nhlGoalieReceiptAfterCutoff=(diagnostics.nhlGoalieReceiptAfterCutoff??0)+1;continue;}
  r=candidate;offset=i;break;
 }
 if(!r)return {};
 const b=await a.read(k+"/"+r.sha256+".json");
 if(!b||require("./morning-board-identity-join.cjs").sha(b)!==r.sha256){count("nhlGoalieReceiptDigestInvalid");throw Error("goalie_receipt_digest");}
 let d;try{d=JSON.parse(b);}catch(e){count("nhlGoaliePacketJsonInvalid");throw e;}if(d?.kind!=="restricted_nhl_goalie_paper_evidence_v1"||!Array.isArray(d.finals)||!Array.isArray(d.starts)){diagnostics.nhlGoalieReceiptInvalid=1;return {};}
 diagnostics.nhlGoalieReceiptVerified=1;diagnostics.nhlGoalieReceiptUtcDayOffset=offset;
 const {KIND,confirm}=require("../src/official-lineup-confirmation.cjs"),proof=d.starts.filter(x=>x.official===true&&digest(x.sourceSha256)).map(x=>({...x,kind:KIND,sport:"NHL",role:"starting_goalie",retainedAt:r.readbackAt,immutableReadbackVerified:true,explicitOfficialEventClaimVerified:true}));
 count("nhlGoalieStartRows",d.starts.length);count("nhlGoalieOfficialProofRows",proof.length);
 const goalieClaims=[],goalieHistory=[];
 for(const e of events??[])if(e.sport==="NHL"&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000&&e.teams?.length===2){
  for(const p of e.roster??[])if(p.position==="G"){
   const tm=p.team,op=e.teams.find(t=>t.code!==tm)?.code;
   if(!op||!e.teams.some(t=>t.code===tm))continue;
   const target={sport:"NHL",eventId:String(e.eventId),playerId:String(p.playerId),team:tm,opponent:op,startAt:e.startAt};
   count("nhlGoalieTargets");const q=confirm(target,proof,at);
   if(q.confirmed){count("nhlGoalieConfirmedTargets");goalieClaims.push({...target,kind:"confirmed_goalie",reportedAt:q.observedAt,retainedAt:r.readbackAt,digest:r.sha256});}
   else if(["conflicting_official_confirmation","conflicting_goalie_starters"].includes(q.reason))count("nhlGoalieConflictTargets");
   else if(q.reason==="no_current_positive_confirmation")count("nhlGoalieNoPositiveTargets");
   else count("nhlGoalieInvalidTargets");
  }
 }
 const m=new Map();
 for(const x of d.finals){
  if(x.official!==true||!digest(x.sourceSha256)||x.started!==true||!/^\d{4}02\d{4}$/.test(x.eventId)||!/^\d+$/.test(x.playerId)||x.team===x.opponent||
    !(dt(x.startAt)<dt(x.availableAt)&&dt(x.availableAt)<=dt(r.readbackAt))||!Number.isSafeInteger(x.shotsAgainst)||x.shotsAgainst<=0||!Number.isSafeInteger(x.saves)||x.saves<0||x.saves>x.shotsAgainst)continue;
  const k=JSON.stringify([x.eventId,x.team]),v={...x,retainedAt:r.readbackAt,digest:r.sha256};
  m.set(k,m.has(k)?null:v);
 }
 goalieHistory.push(...[...m.values()].filter(Boolean));count("nhlGoalieHistoryRows",goalieHistory.length);return {goalieClaims,goalieHistory};
}

function marketRows(sport,rp){
 if(sport!=="NHL"||!rp?.packetSha256||rp.kind!=="independent_court_ice_position_packet_v2")return [];
 return rp.rows.filter(r=>r.position==="D").flatMap(r=>Object.entries(r.stats??{}).filter(([,v])=>Number.isSafeInteger(v)&&v>=0).map(([market,value])=>({sport,market,eventId:r.eventId,playerId:r.playerId,team:r.team,opponent:r.opponent,startAt:r.startAt,availableAt:rp.readbackAt,officialFinal:true,value,positionV2:r.position==="D"?"D":"F",workload:{unit:"ice_minutes",value:r.minutes}})));
}
// Historical final starter evidence has no current-lineup or position proof.
async function espnHistorical(a,at,events,{diagnostics={}}={}){
 const teams=[...new Set(events.filter(e=>e.sport==="NBA"&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000&&e.teams?.length===2).flatMap(e=>e.teams.map(t=>t.code)).filter(tm=>/^[A-Z]{2,3}$/.test(tm??"")))].sort();
 Object.assign(diagnostics,{nbaStarterTeamsQueried:0,nbaStarterTeamsVerified:0,nbaStarterTeamsMissing:0,nbaStarterTeamsInvalid:0,nbaStarterTeamsReadFailed:0,nbaStarterRows:0});
 if(teams.length>30)return [];
 diagnostics.nbaStarterTeamsQueried=teams.length;
 const F=require("./research-nba-reconciled-fouls.cjs"),rows=[],profileMemo=new Map();
 // Four independent team reads at a time; each retains the existing 24h
 // bounded index scan and strict receipt failure behavior. The bounded
 // historical-only union shares immutable profile reads across teams.
 for(let i=0;i<teams.length;i+=4){
  const batch=await Promise.all(teams.slice(i,i+4).map(async team=>{
   try{
    const found=await F.readStarterTeam(a,team,at,{history:true,profileMemo});
    diagnostics[found.length?"nbaStarterTeamsVerified":"nbaStarterTeamsMissing"]++;
    return found;
   }catch(e){
    // Fixed categories only. Keep the same fail-closed read behavior and
    // never expose a team, raw response, archive key or transport message.
    const invalid=e instanceof SyntaxError||["foul_team_clock","foul_team_index_contract","foul_profile_digest","foul_profile_contract","foul_profile_source","starter_profile_contract","starter_profile_team_missing","starter_profile_row"].includes(e?.message);
    diagnostics[invalid?"nbaStarterTeamsInvalid":"nbaStarterTeamsReadFailed"]++;
    return [];
   }
  }));
  rows.push(...batch.flat());
 }
 diagnostics.nbaStarterRows=rows.length;
 return rows;
}
function mergeNBAHistory(evidence,at){
 const m=new Map(),clocks=new Map(),eventTeams=new Map(),eventPlayers=new Map(),conflicts=new Set();
 for(const r0 of evidence){
  if(!r0||!["number","string"].includes(typeof r0.eventId))continue;
  const id=String(r0.eventId),numericId=Number(id),start=dt(r0.startAt);
  if(!/^\d+$/.test(id)||!Number.isSafeInteger(numericId)||numericId<=0||!Number.isFinite(start)||
    typeof r0.team!=="string"||!/^[A-Z]{2,3}$/.test(r0.team)||
    !(start<dt(r0.retainedAt)&&dt(r0.retainedAt)<=dt(at))||!digest(r0.digest)||!Array.isArray(r0.starterIds)||r0.starterIds.length!==5||new Set(r0.starterIds).size!==5||
    r0.starterIds.some(p=>typeof p!=="string"||!/^[1-9]\d*$/.test(p)||!Number.isSafeInteger(Number(p))))continue;
  const r={...r0,eventId:String(numericId),startAt:new Date(start).toISOString()};
  // A canonical event cannot have two distinct start clocks, even across
  // teams. Quarantine both instead of silently allowing a clock-dependent join.
  if(clocks.has(r.eventId)&&clocks.get(r.eventId)!==start)conflicts.add(r.eventId);
  else clocks.set(r.eventId,start);
  // Check every valid source row, even a conflicting alternative already
  // excluded from the team-level map. A player cannot start for both teams.
  const teams=eventTeams.get(r.eventId)??new Set(),players=eventPlayers.get(r.eventId)??new Map();
  teams.add(r.team);eventTeams.set(r.eventId,teams);eventPlayers.set(r.eventId,players);
  if(teams.size>2)conflicts.add(r.eventId);
  for(const player of r.starterIds){
   if(players.has(player)&&players.get(player)!==r.team)conflicts.add(r.eventId);
   else players.set(player,r.team);
  }
  const k=JSON.stringify([r.eventId,r.team,start]),prior=m.get(k);
  if(!m.has(k))m.set(k,r);
  else if(!prior||JSON.stringify(prior.starterIds.slice().sort())!==JSON.stringify(r.starterIds.slice().sort()))m.set(k,null);
 }
 return [...m.values()].filter(r=>r&&!conflicts.has(r.eventId));
}
async function prepare(a,sport,at,rp,events=[],{includeNhlHistory=true,diagnostics={}}={}){
 const nbaProjectedRows=[];
 const providerClaims=await require("./role-propline-archive-reader.cjs").read(a,sport,at,{diagnostics,projectedRows:nbaProjectedRows}).catch(()=>[]);
 if(sport==="NBA"){
  const shot=await require("./nba-shot-zone-paper.cjs").readPackets(a,at).catch(()=>[]);
  const additional=require("./propline-nba-shot-rotation.cjs").historicalRoles(shot,at),espn=await espnHistorical(a,at,events,{diagnostics});
  const nbaHistoryRoles=mergeNBAHistory([...roles.nbaHistory(rp,at),...additional,...espn],at);
  const nbaPickRollLookup=await require("./nba-pick-roll-defense-archive.cjs").read(a,at,{diagnostics}).catch(()=>{diagnostics.nbaPickRollDisposition="tagged_archive_invalid_or_unreadable";return ()=>null;});
  return {providerClaims,publishedFive:[],nbaProjectedRows,nbaHistoryRoles,nbaPickRollLookup,shotZoneLookup:require("./nba-shot-zone-paper.cjs").prepareTracking(shot,at)};
 }
 if(sport==="NHL"){
  const pp=await require("./collect-nhl-power-play-workload.cjs").read(a,rp,events,at,{isolateInvalidGames:true,diagnostics}).catch(()=>{Object.assign(diagnostics,{nhlPpGlobalReadHeld:1,nhlPpVerifiedGames:0,nhlPpVerifiedRows:0});return [];});
  if(!includeNhlHistory)diagnostics.nhlHistorySkippedNoCurrentPreview=1;
  return {providerClaims,nhlHistoryRoles:includeNhlHistory?await nhlHistorical(a,at,{diagnostics}).catch(()=>{diagnostics.nhlHistoryGlobalReadHeld=1;return [];}):[],lineupPresenceRows:presenceRows(sport,rp),lineupMarketRows:[...marketRows(sport,rp),...pp],...await goalieInputs(a,at,events,diagnostics).catch(()=>{diagnostics.nhlGoalieReceiptReadHeld=1;return {};})};
 }
 if(sport==="NFL")return {providerClaims,nflSnapPacket:await require("./collect-nfl-position-snaps.cjs").read(a,at).catch(()=>null)};
 return {};
}
module.exports={prepare,goalieInputs,nhlHistorical,presenceRows,marketRows,espnHistorical,mergeNBAHistory};
