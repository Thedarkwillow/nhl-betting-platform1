"use strict";
// PropLine's documented free scores, NBA final play-by-play and tracking
// stats. Restricted modeling only. Native final identity is reconciled to
// an independently retained official box before any derived row is used.
const {createHash}=require("node:crypto"),P=require("./nba-shot-zone-paper.cjs");
const dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex"),n=x=>Number.isSafeInteger(x)&&x>=0;
const SPORT="basketball_nba",BASE="https://api.prop-line.com/v1/sports/"+SPORT,F="propline_nba_tracking_zones_v1",zones=["rim","paint","mid","corner3","atb3","backcourt"];
const decoded=b=>JSON.parse(b.toString("utf8"));
// Provider JSON can encode the same exact opaque decimal identifier as a
// number or string. Never coerce arrays, unsafe numbers, or rounded IDs.
const decimalId=x=>typeof x==="string"&&/^\d+$/.test(x)?x:
 typeof x==="number"&&Number.isSafeInteger(x)&&x>=0?String(x):null;
const providerEventId=x=>{const id=decimalId(x);return id!==null&&!/^0+$/.test(id)?id:null;};
const finalFlag=x=>!Object.hasOwn(x,"completed")||x.completed===true;
function scoreMatch(scores,t,count=()=>{}){
 const r=t.doc.rows,hs=r.filter(x=>x.home===true).reduce((s,x)=>s+x.points,0),as=r.filter(x=>x.home===false).reduce((s,x)=>s+x.points,0);
 // Preserve the exact final acceptance gate; report which stage prevents a
 // target from being selected. These counts expose no source rows or IDs.
 const clock=scores.filter(s=>dt(s.commence_time)===dt(t.doc.startAt));
 if(!clock.length){count("no_exact_clock_candidate");return null;}
 const sport=clock.filter(s=>s.sport_key===SPORT);
 if(!sport.length){count("sport_field_unverified");return null;}
 // PropLine /scores documents status:"final", not a required completed
 // field. An explicitly supplied conflicting completion value still holds.
 // This is discovery only: exact official-final clock, score, native NBA
 // game/roster, independent final plays and stats remain mandatory.
 const status=sport.filter(s=>s.status==="final");
 if(!status.length){count("final_status_unverified");return null;}
 const final=status.filter(finalFlag);
 if(!final.length){count("final_completion_conflict");return null;}
 const ids=final.filter(s=>providerEventId(s.id)!==null);
 if(!ids.length){count("source_id_unverified");return null;}
 const a=ids.filter(s=>s.home_score===hs&&s.away_score===as);
 if(!a.length)count("exact_score_unmatched");
 else if(a.length>1)count("ambiguous_score_event");
 return a.length===1?a[0]:null;
}
function reconcile(t,score,playRaw,statsRaw,at){
 const p=decoded(playRaw),s=decoded(statsRaw),d=t.doc,sourceId=providerEventId(score.id);
 if(!scoreMatch([score],t)||!sourceId||p.final!==true||providerEventId(p.event_id)!==sourceId||providerEventId(s.id)!==sourceId||
  providerEventId(p.nba_game_id)?.padStart(10,"0")!==t.id||s.sport_key!==SPORT||s.status!=="final"||!finalFlag(p)||!finalFlag(s)||
  ![p.commence_time,s.commence_time].every(x=>dt(x)===dt(d.startAt))||!(dt(d.capturedAt)<=dt(at)&&dt(d.startAt)<dt(at))||
  p.home_team!==score.home_team||p.away_team!==score.away_team||s.home_team!==score.home_team||s.away_team!==score.away_team||
  s.home_score!==score.home_score||s.away_score!==score.away_score||!Array.isArray(p.players)||!Array.isArray(p.plays)||p.plays.length<50||p.plays.length>2500||!Array.isArray(s.stats)||s.stats.length>20000)throw Error("game_identity_or_final");
 const rows=new Map(),count=new Map(),source=new Map(),starters={};
 for(const r of d.rows){
  const id=providerEventId(r.playerId),side=r.home===true?"home":r.home===false?"away":null,tm=side==="home"?t.home:t.away,opp=side==="home"?t.away:t.home;
  if(!side||r.team!==tm||r.opponent!==opp||r.appeared!==true||r.identityVerified!==true||r.officialGameFinalVerified!==true||!n(r.points)||!n(r.threePointersMade)||!(r.minutes>0)||rows.has(id)||id===null)throw Error("retained_roster");
  const found=p.players.filter(x=>x.player_id==="nba:"+id&&providerEventId(x.nba_person_id)===id&&x.team===side&&x.team_tricode===tm&&x.played===true);
  if(found.length!==1)throw Error("play_roster");
  rows.set(id,{r,side,tm,opp,starter:found[0].starter});count.set(id,{fg:[0,0],three:[0,0],ft:0});source.set(id,new Map());
 }
 if(p.players.filter(x=>x.played===true).length!==rows.size)throw Error("incomplete_native_roster");
 for(const side of ["home","away"]){
  const ids=p.starters?.[side];if(!Array.isArray(ids)||ids.length!==5||new Set(ids).size!==5)throw Error("historical_starters");
  const expected=[...rows].filter(([,r])=>r.side===side&&r.starter===true).map(([id])=>"nba:"+id).sort();
  if(JSON.stringify([...ids].sort())!==JSON.stringify(expected))throw Error("historical_starters");
  starters[side==="home"?t.home:t.away]=ids.map(x=>x.slice(4)).sort();
 }
 const seen=new Set();
 for(const a of p.plays){
  if(!["2pt","3pt","freethrow"].includes(a.type))continue;
  const id=typeof a.player_id==="string"?a.player_id.replace(/^nba:/,""):null,m=rows.get(id),c=count.get(id),k=decimalId(a.id);
  if(typeof a.player_id!=="string"||!/^nba:\d+$/.test(a.player_id)||!m||a.team_tricode!==m.tm||a.team!==m.side||k===null||seen.has(k)||!["made","missed"].includes(a.shot_result))throw Error("play_shot");
  seen.add(k);const made=Number(a.shot_result==="made");
  if(a.type==="freethrow"){c.ft+=made;continue;}
  c.fg[0]++;c.fg[1]+=made;if(a.type==="3pt"){c.three[0]++;c.three[1]+=made;}
 }
 const required=new Set(["points","threes","minutes",...zones.flatMap(z=>["shot_"+z+"_fga","shot_"+z+"_fgm"])]);
 for(const x of s.stats){
  if(!required.has(x.stat_type)||!/^nba:\d+$/.test(x.player_id??""))continue;
  const id=x.player_id.slice(4),m=rows.get(id);if(!m)continue;
  const vals=source.get(id);if(x.team_abbr!==m.tm||vals.has(x.stat_type)||!Number.isFinite(x.stat_value)||x.stat_value<0)throw Error("stats_row");
  vals.set(x.stat_type,x.stat_value);
 }
 const out=[];
 for(const [id,{r,tm,opp}] of rows){
  const v=source.get(id),c=count.get(id);
  if(!["points","threes","minutes"].every(k=>v.has(k))||v.get("points")!==r.points||v.get("threes")!==r.threePointersMade||Math.abs(v.get("minutes")-r.minutes)>.12)throw Error("incomplete_tracking_or_box");
  // Provider may omit both fields for a zero-attempt zone. They can
  // be zero only when exhaustive, nonnegative zone attempts and makes
  // exactly reconcile to the separately observed play totals below.
  const a=zones.map(z=>{const f=v.get("shot_"+z+"_fga"),m=v.get("shot_"+z+"_fgm");return f===undefined&&m===undefined?[0,0]:[f,m];});
  if(c.fg[0]>0&&!zones.some(z=>v.has("shot_"+z+"_fga")))throw Error("tracking_not_present");
  if(a.some(pair=>!pair.every(n)||pair[1]>pair[0]))throw Error("zone_values");
  const chart=[...a.slice(0,4),[a[4][0]+a[5][0],a[4][1]+a[5][1]]];
  const sum=(i,k)=>chart.slice(i).reduce((t,z)=>t+z[k],0);
  // Keep every existing acceptance condition. Count only fixed disagreement
  // categories for the first failing player in each game, never player IDs
  // or source values. Multiple reasons may describe one rejected game.
  const details=[
   ["zone_fga",sum(0,0)!==c.fg[0]],["zone_fgm",sum(0,1)!==c.fg[1]],
   ["zone_three_attempts",sum(3,0)!==c.three[0]],["zone_three_made",sum(3,1)!==c.three[1]],
   ["play_threes",c.three[1]!==r.threePointersMade],
   ["play_points",2*(c.fg[1]-c.three[1])+3*c.three[1]+c.ft!==r.points],
   ...[["box_fga","fieldGoalsAttempted",c.fg[0]],["box_fgm","fieldGoalsMade",c.fg[1]],["box_three_attempts","threePointersAttempted",c.three[0]],["box_ft_made","freeThrowsMade",c.ft]].map(([reason,k,x])=>[reason,r[k]!==undefined&&r[k]!==x])
  ].filter(([,bad])=>bad).map(([reason])=>reason);
  if(details.length){const error=Error("tracking_play_box_disagreement");error.details=details;throw error;}
  out.push({playerId:id,team:tm,opponent:opp,zones:chart,ft:c.ft,points:r.points,threes:r.threePointersMade});
 }
 const T=require("../src/v5-nba-tracking-context.cjs"),tracking=T.extract(s.stats,rows),late=T.lateMinutes(p,rows,score),roster=T.explicitRoster(p.players,rows);
 if(late){for(const [id,v] of late){let r=tracking.find(x=>x.playerId===id);if(!r){const m=rows.get(id);r={playerId:id,team:m.tm,minutes:m.r.minutes,metrics:{}};tracking.push(r);}r.q4Minutes=v.q4/60;r.blowoutQ4Minutes=v.blowout/60;}}
 const game={eventId:t.id,startAt:d.startAt,home:t.home,away:t.away,officialDigest:sha(t.raw),independentDigest:sha(Buffer.concat([playRaw,statsRaw])),source:"PropLine NBA tracking and play-by-play reconciled to retained final",coordinateFrame:F,starters,rows:out,...(tracking.length?{tracking:{statsDigest:sha(statsRaw),playsDigest:sha(playRaw),rows:tracking,...(roster?{roster}:{})}}:{})};
 if(!T.validate(game))throw Error("invalid_tracking_metrics");
 P.validate({kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:at,games:[game]});return game;
}
// Select within the existing daily source budget. The model needs distinct
// same-team player appearances (8), opponent games (5), and reference
// games (20), not a league-wide average team count. These are *collection
// priorities* only, not projected participation or a model score.
function selectTrackingTargets(targets,packets,events,at,cap=8){
 const t0=dt(at),season=String(Number(at.slice(0,4))-(Number(at.slice(5,7))<8?1:0)).slice(-2);
 const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
 const eligible=(id,start)=>typeof id==="string"&&/^002\d{7}$/.test(id)&&id.slice(3,5)===season&&dt(start)<t0&&t0-dt(start)<=60*86400000;
 const key=(team,id)=>JSON.stringify([team,id]),games=new Map(),conflicts=new Set(),seen=new Set(),teams=new Map(),players=new Map();
 const inc=(m,k)=>m.set(k,(m.get(k)??0)+1);
 for(const p of packets){
  if(!hash(p.sha256)||!(dt(p.observedAt)<=dt(p.readbackAt)&&dt(p.readbackAt)<=t0))continue;
  for(const g of p.games){
   if(g.coordinateFrame!==F||!eligible(g.eventId,g.startAt))continue;
   seen.add(g.eventId);
   const old=games.get(g.eventId),identity=x=>JSON.stringify([x.home,x.away,dt(x.startAt),x.rows]);
   if(old&&identity(old)!==identity(g))conflicts.add(g.eventId);else if(!old)games.set(g.eventId,g);
  }
 }
 for(const [id,g] of games)if(!conflicts.has(id)){
  for(const team of [g.home,g.away])inc(teams,team);
  for(const k of new Set(g.rows.map(r=>key(r.team,r.playerId))))inc(players,k);
 }
 const near=new Set(),roster=new Set();
 for(const e of events){
  if(e.sport!=="NBA"||typeof e.eventId!=="string"||!Array.isArray(e.teams)||e.teams.length!==2||
   e.teams[0].code===e.teams[1].code||e.teams.filter(t=>t.homeAway==="home").length!==1||e.teams.filter(t=>t.homeAway==="away").length!==1||
   !Array.isArray(e.identityProofs)||new Set(e.identityProofs).size<2||!e.identityProofs.every(hash)||
   !(dt(e.observedAt)<=t0&&t0-dt(e.observedAt)<=36*3600000&&dt(e.startAt)>t0+900000&&dt(e.startAt)<=t0+24*3600000)||!Array.isArray(e.roster))continue;
  const clubs=new Set(e.teams.map(t=>t.code));for(const club of clubs)near.add(club);
  for(const p of e.roster)if(clubs.has(p.team)&&providerEventId(p.playerId)!==null)roster.add(key(p.team,providerEventId(p.playerId)));
 }
 const pool=new Map();
 for(const t of targets)if(eligible(t.id,t.doc.startAt)&&!seen.has(t.id)&&!pool.has(t.id))pool.set(t.id,t);
 const remaining=[...pool.values()],out=[];
 const limit=Number.isSafeInteger(cap)?Math.max(0,Math.min(8,cap)):0;
 // With no timely independently verified near-slate roster, retain the
 // existing league/team selection instead of inventing player identity.
 const stats={eligibleUnretained:remaining.length,verifiedTrackingGames:games.size-conflicts.size,conflictingTrackingGames:conflicts.size,rosterPlayers:roster.size,rosterPriorityTargets:0};
 if(!roster.size)return {...stats,targets:P.prioritize(remaining,packets,events,at).slice(0,limit)};
 const candidatePlayers=t=>new Set((t.doc.rows??[]).flatMap(r=>{
  const tm=r.home===true?t.home:r.home===false?t.away:null,opp=tm===t.home?t.away:t.home,id=providerEventId(r.playerId),k=key(tm,id);
  return tm!==null&&id!==null&&r.team===tm&&r.opponent===opp&&r.appeared===true&&r.identityVerified===true&&r.officialGameFinalVerified===true&&r.minutes>0&&roster.has(k)?[k]:[];
 }));
 const candidates=remaining.map(t=>({t,players:candidatePlayers(t)}));
 while(candidates.length&&out.length<limit){
  const ref=out.length===7&&near.size>0;
  const score=x=>{
   const gain=[...x.players].reduce((sum,k)=>{const count=players.get(k)??0;return sum+(count<8?1+count:0);},0);
   const teamGain=[x.t.home,x.t.away].reduce((sum,tm)=>sum+(near.has(tm)?4:1)*(Math.max(0,5-(teams.get(tm)??0))+1),0);
   return {gain,teamGain,reference:ref&&![x.t.home,x.t.away].some(tm=>near.has(tm))?1:0};
  };
  candidates.sort((a,b)=>{const x=score(a),y=score(b);return y.reference-x.reference||(ref?0:y.gain-x.gain)||y.teamGain-x.teamGain||dt(b.t.doc.startAt)-dt(a.t.doc.startAt)||a.t.id.localeCompare(b.t.id);});
  const next=candidates.shift();if(score(next).gain>0)stats.rosterPriorityTargets++;
  out.push(next.t);
  // Hypothetical progress only for ranking the remaining bounded batch;
  // the actual verified readback and model sample remain untouched.
  for(const k of next.players)inc(players,k);
  for(const tm of [next.t.home,next.t.away])inc(teams,tm);
 }
 return {...stats,targets:out};
}
async function collect(archive,{request,store,clock,events=[],root=require("./build-current-prop-nfl-rush-context.cjs").ROOT,protectedWindow=()=>false,cap=8}){
 const at=clock(),report={status:"source_attempts_completed",games:0,rejected:{},rejectionDetails:{},paidRequests:0,rawRowsPublished:0};
 if(protectedWindow(at))return {...report,status:"protected_window_skip"};
 const k="morning/nba-shot-zone-paper-v1/"+at.slice(0,10)+"/propline";
 const priorReceipt=await archive.read(k+"/receipt.json",{missingOk:true});
 if(priorReceipt){
  // A present receipt closes the daily source slot, even if corrupt. Read
  // only this exact packet (not the whole history) before reporting coverage.
  // New game counts remain zero; retained counts are explicitly separate.
  const held=reason=>({...report,status:"existing_shot_packet_invalid_no_refetch",existingPacketHold:reason});
  let r;try{r=decoded(priorReceipt);}catch{return held("receipt_schema");}
  if(r?.kind!=="nba_shot_zone_paper_receipt_v1"||typeof r.sha256!=="string"||!/^[a-f0-9]{64}$/.test(r.sha256)||typeof r.readbackAt!=="string"||!Number.isFinite(dt(r.readbackAt)))return held("receipt_schema");
  if(dt(r.readbackAt)>dt(at))return held("receipt_future_clock");
  let raw;try{raw=await archive.read(k+"/"+r.sha256+".json",{missingOk:true});}catch{return held("packet_read_failed");}
  if(!raw)return held("packet_missing");
  if(sha(raw)!==r.sha256)return held("packet_digest");
  let p;try{p=P.validate(decoded(raw));}catch{return held("packet_contract");}
  if(p.observedAt.slice(0,10)!==at.slice(0,10)||dt(p.observedAt)>dt(r.readbackAt))return held("packet_receipt_clock");
  if(p.games.some(g=>g.coordinateFrame!==F))return held("packet_frame");
  return {...report,status:"existing_shot_packet_no_refetch",existingGames:p.games.length,
   existingPlayerCharts:p.games.reduce((s,g)=>s+g.rows.length,0),
   existingAttempts:p.games.reduce((s,g)=>s+g.rows.reduce((t,r)=>t+r.zones.reduce((u,z)=>u+z[0],0),0),0),
   packetSha256:r.sha256,readbackAt:r.readbackAt};
 }
 if(await archive.read(k+"/source-claim.json",{missingOk:true}))return {...report,status:"already_claimed"};
 // Check independent local finals before claiming the one daily discovery.
 // An empty/missing local archive cannot select a genuine game. It should
 // not consume a provider request or prevent later recovery that same day.
 const start=new Date(dt(at)-30*86400000).toISOString().slice(0,10);
 let retained;try{retained=P.retained(root,at);}catch(e){if(e.code!=="ENOENT")throw e;retained=[];}
 const inside=retained.filter(t=>dt(t.doc.startAt)>=dt(start));
 Object.assign(report,{retainedFinals:retained.length,retainedInside30d:inside.length});
 if(!inside.length)return {...report,status:"no_verified_retained_final_targets",targets:0};
 const past=await P.readPackets(archive,at),trackingPast=past.map(p=>({...p,games:p.games.filter(g=>g.coordinateFrame===F)}));
 if(!selectTrackingTargets(inside,trackingPast,events,at,cap).targets.length)return {...report,status:"no_verified_retained_final_targets",targets:0};
 // One source discovery per UTC day, no repeated source calls after a
 // completed or ambiguous batch. All HTTP uses caller's shared quota ledger.
 if(protectedWindow(clock()))return {...report,status:"protected_window_skip"};
 const claim=Buffer.from(JSON.stringify({at}));
 if(!await archive.putIfAbsent(k+"/source-claim.json",claim))return {...report,status:"already_claimed"};
 const back=await archive.read(k+"/source-claim.json");if(!back||sha(back)!==sha(claim))throw Error("source_claim_readback");
 const raw=await request(BASE+"/scores?date_from="+start+"&date_to="+at.slice(0,10));
 await store(archive,k+"/raw-scores-"+sha(raw)+".json",raw);
 const scores=decoded(raw);if(!Array.isArray(scores)||scores.length>1000)throw Error("scores_schema");
 // Use tracking-frame history only when choosing targets; an old geometric
 // zone packet must not prevent a new official tracking-zone observation.
 const diagnostics={};
 const matched=inside.filter(t=>scoreMatch(scores,t,k=>{diagnostics[k]=(diagnostics[k]??0)+1;}));
 const selection=selectTrackingTargets(matched,trackingPast,events,at,cap),{targets,...selectionCounts}=selection;
 Object.assign(report,{retainedFinals:retained.length,retainedInside30d:inside.length,sourceScores:scores.length,matchedFinals:matched.length,...selectionCounts,scoreMatchDiagnostics:diagnostics});
 report.targets=targets.length;const games=[];
 for(const t of targets){
  if(protectedWindow(clock()))break;
  const score=scoreMatch(scores,t),url=BASE+"/events/"+providerEventId(score.id);
  let playRaw,statsRaw;
  // A failed quota receipt or denied request stops the entire batch; not
  // silently retried under a different route or key.
  try{
   // The documented free NBA plays response includes on_court by default.
   // Keep the exact queryless path allowed by the shared quota ledger.
   playRaw=await request(url+"/plays");await store(archive,k+"/raw-plays-"+sha(playRaw)+".json",playRaw);
   statsRaw=await request(url+"/stats");await store(archive,k+"/raw-stats-"+sha(statsRaw)+".json",statsRaw);
  }catch(e){report.stopped=/^[a-z_0-9]+$/.test(e.message)?e.message:"historical_source_unverified";break;}
  try{games.push(reconcile(t,score,playRaw,statsRaw,clock()));}catch(e){const x=/^[a-z_]+$/.test(e.message)?e.message:"unverified";report.rejected[x]=(report.rejected[x]??0)+1;
   if(x==="tracking_play_box_disagreement"&&Array.isArray(e.details))for(const reason of new Set(e.details)){
    if(["zone_fga","zone_fgm","zone_three_attempts","zone_three_made","play_threes","play_points","box_fga","box_fgm","box_three_attempts","box_ft_made"].includes(reason))report.rejectionDetails[reason]=(report.rejectionDetails[reason]??0)+1;
   }
  }
 }
 if(protectedWindow(clock()))return {...report,status:"protected_window_skip"};
 if(!games.length)return {...report,status:"no_verified_tracking_games"};
 return {...report,...await P.persist(archive,{kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:clock(),games},clock,"propline")};
}
function historicalRoles(packets,at){
 return packets.flatMap(p=>dt(p.readbackAt)<=dt(at)?p.games.flatMap(g=>g.coordinateFrame===F&&g.starters?Object.entries(g.starters).map(([team,starterIds])=>({eventId:String(Number(g.eventId)),team,startAt:new Date(dt(g.startAt)).toISOString(),retainedAt:p.readbackAt,digest:p.sha256,starterIds})):[]):[]);
}
module.exports={F,scoreMatch,reconcile,collect,historicalRoles,selectTrackingTargets};
