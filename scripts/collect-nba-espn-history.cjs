"use strict";
// NBA historical recovery from ESPN's public game summaries, reconciled to the archived official NBA boxes.
// For every archived official box game (nba_official_web_final_history_v1) not yet done, fetch the ESPN summary
// once, verify the game and every appearing player against the official box (points, rebounds, assists, threes
// made, minutes within 1), and archive restricted per-game evidence:
//  observed (ESPN box, reconciled): FGA/FGM, 3PA, FTA/FTM, OREB/DREB, TOV, PF, minutes, starter flag, did-not-play
//   flags with reason text; shot attempts and makes by zone from ESPN coordinates (only when the coordinate frame
//   agrees with stated shot distances on >=90% of measured shots);
//  derived (labelled): possessions, pace, usage rate, true shooting, effective FG.
// A game failing any check is quarantined with its reason and never trained on. No BDL requests. Raw ESPN data is
// kept in restricted storage only; nothing here publishes player rows.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {archive:localArchive}=require("./report-native-workload-matchup.cjs");
const BASE="morning/nba-espn-history-v1";
const ESPN="https://site.api.espn.com/apis/site/v2/sports/basketball/nba";
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const canon=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b/g,"").replace(/[^a-z0-9]/g,"");
const alias=x=>({NY:"NYK",GS:"GSW",NO:"NOP",SA:"SAS",WSH:"WAS",UTAH:"UTA"}[x]??x);
const ZONES=["rim","paint","midrange","corner3","other3"];
// Explicit finite nonnegative integer box counts only: Number(null),
// Number("") and Number(false) must never manufacture a zero observation.
const num=x=>{if(typeof x!=="number"&&!(typeof x==="string"&&/^\d+$/.test(x)))return null;const v=Number(x);return Number.isSafeInteger(v)&&v>=0?v:null;};
const pair=x=>{if(typeof x!=="string")return null;const m=/^(\d+)-(\d+)$/.exec(x);if(!m)return null;const made=num(m[1]),attempts=num(m[2]);return made!==null&&attempts!==null&&made<=attempts?[made,attempts]:null;};
// Official archives store finite nonnegative numeric decimal minutes; ESPN often uses integer or MM:SS text.
// Never interpret an invalid clock as a compatible observation.
const minutesOf=x=>{
 if(typeof x==="number")return Number.isFinite(x)&&x>=0?x:null;
 if(typeof x!=="string")return null;
 const m=/^(\d+)(?::(\d{2}))?$/.exec(x);if(!m||m[2]!==undefined&&+m[2]>=60)return null;
 const v=+m[1]+(m[2]===undefined?0:+m[2]/60);return Number.isFinite(v)?v:null;
};

// Counts-only structural taxonomy; no raw source value is retained in logs.
const minuteReasons=new Set(["missing","blank","type_invalid","nonfinite","negative","fractional_text","clock_seconds_invalid","clock_shape_invalid","text_invalid"]);
function minuteReason(x){
 if(x===null||x===undefined)return "missing";
 if(typeof x==="number")return !Number.isFinite(x)?"nonfinite":"negative";
 if(typeof x!=="string")return "type_invalid";
 if(!x.trim())return "blank";
 if(/^\d+\.\d+$/.test(x))return "fractional_text";
 if(/^-[\d.]+$/.test(x))return "negative";
 const m=/^(\d+):(\d{2})$/.exec(x);
 if(m&&+m[2]>=60)return "clock_seconds_invalid";
 if(/^\d+(?::\d{2})?$/.test(x))return "nonfinite";
 if(x.includes(":"))return "clock_shape_invalid";
 return "text_invalid";
}
const addMinute=(counts,k)=>{counts[k]=(counts[k]??0)+1;};
// Reconciliation diagnostics deliberately contain only a fixed vocabulary.
// Preserve the existing acceptance test; distinguish missing and ambiguous
// candidates and exact name / stat disagreements without exposing identities.
const reconcileReasons=new Set([
 ...["name_missing","name_ambiguous","name_already_used"].flatMap(n=>["signature_missing","signature_ambiguous"].map(k=>n+"_"+k)),
 "points_mismatch","rebounds_mismatch","assists_mismatch","threes_mismatch","minutes_mismatch"
]);
const reconcileFailure=(reason,detail)=>Object.assign(Error(reason),{reconcileReason:detail});
const reconcileCodes=new Set(["espn_player_identity","espn_box_totals"]);


function zoneOf(x,y,v){// ESPN feet: basket at (25,1); same mapping as the existing reconciled fallback.
 const dist=Math.hypot(x-25,y-1),xl=(x-25)*10,yl=(y-1)*10;
 if(v===3)return Math.abs(xl)>=210&&yl<=140?"corner3":"other3";
 return dist<=4?"rim":Math.abs(xl)<=85&&yl<=145?"paint":"midrange";
}
// Coordinate agreement establishes the frame, not its completeness. Report
// exact box reconciliation separately so partial charts never masquerade as
// complete observations. This diagnostic does not change retained rows.
function chartCompleteness(players,frameOk){
 const c={status:"unverified_coordinate_frame",appearingPlayers:players.length,completePlayers:0,missingChart:0,invalidChart:0,attemptsMismatch:0,makesMismatch:0,threeAttemptsMismatch:0,threeMakesMismatch:0,pointsMismatch:0};
 if(!frameOk)return c;
 for(const p of players){
  if(![p.fga,p.fgm,p.tpa,p.tpm,p.ftm,p.pts].every(x=>Number.isSafeInteger(x)&&x>=0)){c.invalidChart++;continue;}
  if(p.zones==null&&[p.fga,p.fgm,p.tpa,p.tpm].some(x=>x!==0)){c.missingChart++;continue;}
  const z=p.zones??ZONES.map(()=>[0,0]);
  if(!Array.isArray(z)||z.length!==5||!z.every(v=>Array.isArray(v)&&v.length===2&&v.every(x=>Number.isSafeInteger(x)&&x>=0)&&v[1]<=v[0])){c.invalidChart++;continue;}
  const sum=(i,j)=>z.slice(i).reduce((a,v)=>a+v[j],0);
  const failures={attemptsMismatch:sum(0,0)!==p.fga,makesMismatch:sum(0,1)!==p.fgm,threeAttemptsMismatch:sum(3,0)!==p.tpa,threeMakesMismatch:sum(3,1)!==p.tpm,pointsMismatch:p.ftm+2*sum(0,1)+sum(3,1)!==p.pts};
  for(const [k,v] of Object.entries(failures))c[k]+=Number(v);
  if(!Object.values(failures).some(Boolean))c.completePlayers++;
 }
 c.status=players.length>0&&c.completePlayers===players.length?"complete_box_reconciled":"incomplete_box_reconciliation";return c;
}
// Targets: archived official boxes (one per game), newest first.
function targets(root){
 const games=new Map();
 for(const d of localArchive(root,"NBA")){
  if(d.kind!=="nba_official_web_final_history_v1"||!/^\d{10}$/.test(String(d.gameId).padStart(10,"0"))||!Array.isArray(d.rows))continue;
  const h=d.rows.find(p=>p.home===true),a=d.rows.find(p=>p.home===false);if(!h||!a||!Number.isFinite(Date.parse(d.startAt)))continue;
  if(!games.has(String(d.gameId)))games.set(String(d.gameId),{gameId:String(d.gameId),startAt:d.startAt,home:h.team,away:a.team,doc:d});
 }
 return [...games.values()].sort((p,q)=>Date.parse(q.startAt)-Date.parse(p.startAt));
}
const easternDate=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"});
function etDate(startAt){const parts=Object.fromEntries(easternDate.formatToParts(new Date(Date.parse(startAt))).map(p=>[p.type,p.value]));return parts.year+parts.month+parts.day;}
function exactCompetition(c,t){
 const at=Date.parse(t.startAt),source=Date.parse(c?.date);
 if(!Number.isFinite(at)||source!==at||c?.status?.type?.completed!==true||c.competitors?.length!==2)return false;
 return [["home",t.home,true],["away",t.away,false]].every(([side,team,home])=>{
  const a=c.competitors.filter(x=>x.homeAway===side);
  return a.length===1&&alias(a[0].team?.abbreviation)===team&&/^\d+$/.test(String(a[0].score??""))&&Number(a[0].score)===t.doc.rows.filter(p=>p.home===home&&p.appeared===true).reduce((n,p)=>n+p.points,0);
 });
}
function exactScoreboardEvent(events,t,count=()=>{}){
 if(!Array.isArray(events)){count("scoreboard_schema");return null;}
 const pair=events.filter(e=>e.competitions?.length===1&&["home","away"].every(side=>e.competitions[0].competitors?.some(x=>x.homeAway===side&&alias(x.team?.abbreviation)===t[side])));
 if(!pair.length){count("no_exact_team_pair");return null;}
 const clock=pair.filter(e=>Number.isFinite(Date.parse(t.startAt))&&Date.parse(e.competitions[0].date)===Date.parse(t.startAt));
 if(!clock.length){count("no_exact_game_clock");return null;}
 const matches=clock.filter(e=>/^\d+$/.test(String(e.id??""))&&String(e.competitions[0].id)===String(e.id)&&exactCompetition(e.competitions[0],t));
 if(!matches.length)count("final_score_or_event_id_unverified");else if(matches.length>1)count("ambiguous_exact_event");
 return matches.length===1?matches[0]:null;
}
function exactSummary(summary,t,eventId){
 const c=summary?.header?.competitions;
 return /^\d+$/.test(String(eventId??""))&&String(summary?.header?.id)===String(eventId)&&c?.length===1&&String(c[0].id)===String(eventId)&&exactCompetition(c[0],t);
}

// Pure reconciliation of one ESPN summary against one official box. Throws a short reason on any disagreement.
function reconcileGame(summary,target){
 const d=target.doc,c=summary?.header?.competitions?.[0];
 if(!c||c.status?.type?.completed!==true||c.competitors?.length!==2)throw Error("espn_game_not_final");
 const side=h=>c.competitors.find(x=>x.homeAway===h);
 const official=home=>d.rows.filter(p=>p.home===home&&p.appeared===true);
 const sourceOfficialIds=new Set();
 for(const r of d.rows.filter(p=>p.appeared===true)){
  const k=String(r.playerId);if(sourceOfficialIds.has(k))throw Error("espn_duplicate_official_player");
  sourceOfficialIds.add(k);
 }
 for(const [h,team,home] of [["home",target.home,true],["away",target.away,false]]){
  const s=side(h);if(alias(s?.team?.abbreviation)!==team)throw Error("espn_team_mismatch");
  if(Number(s.score)!==official(home).reduce((t,p)=>t+p.points,0))throw Error("espn_score_mismatch");
 }
 const box=summary?.boxscore?.players;if(!Array.isArray(box)||box.length!==2)throw Error("espn_box_missing");
 const players=[],absences=[],teams={},byEspn=new Map(),foulSourceNames=Object.create(null),foulTeamCodes=Object.create(null),sourcePlayers=new Set();
 for(const t of box){
  const team=alias(t.team?.abbreviation),home=team===target.home;if(team!==target.home&&team!==target.away)throw Error("espn_team_mismatch");
  const block=(t.statistics??[]).find(b=>Array.isArray(b.labels)&&["MIN","FG","3PT","FT","OREB","DREB","REB","AST","TO","PF","PTS"].every(k=>b.labels.includes(k)));
  if(!block)throw Error("espn_box_labels");
  const ix=k=>block.labels.indexOf(k),off=official(home),used=new Set();
  const tot={fga:0,fgm:0,tpa:0,tpm:0,fta:0,ftm:0,oreb:0,dreb:0,tov:0,pf:0,pts:0,min:0,zones:ZONES.map(()=>[0,0])};
  for(const p of block.athletes??[]){
   const name=p.athlete?.displayName,rawId=p.athlete?.id;
   // ESPN IDs must identify exactly one player across both team blocks,
   // including explicit absences. Otherwise later shot lookup can overwrite
   // a reconciled player's identity or falsely record a positive appearance as DNP.
   if(!(typeof rawId==="string"&&/^[1-9]\d*$/.test(rawId))&&!(typeof rawId==="number"&&Number.isSafeInteger(rawId)&&rawId>0))throw Error("espn_source_player_identity");
   const espnId=String(rawId);
   if(sourcePlayers.has(espnId))throw Error("espn_duplicate_source_player");
   sourcePlayers.add(espnId);
   if(p.didNotPlay===true){
    if(typeof name!=="string"||!canon(name))throw Error("espn_source_player_identity");
    if(off.some(r=>canon(r.player)===canon(name)))throw Error("espn_absence_conflict");
    absences.push({team,espnId,nameKey:canon(name),reason:String(p.reason??"").slice(0,60)||null,starter:p.starter===true,evidence:"espn_box_did_not_play"});continue;}
   if(!Array.isArray(p.stats)||!p.stats.length)throw Error("espn_box_values_missing_stats");
   const fg=pair(p.stats[ix("FG")]),tp=pair(p.stats[ix("3PT")]),ft=pair(p.stats[ix("FT")]),min=minutesOf(p.stats[ix("MIN")]);
   const v={oreb:num(p.stats[ix("OREB")]),dreb:num(p.stats[ix("DREB")]),reb:num(p.stats[ix("REB")]),ast:num(p.stats[ix("AST")]),tov:num(p.stats[ix("TO")]),pf:num(p.stats[ix("PF")]),pts:num(p.stats[ix("PTS")])};
   // Only fixed field categories reach the existing counts-only quarantine.
   for(const [field,value] of Object.entries({fg,tp,ft,minutes:min,...v}))if(value===null){const e=Error("espn_box_values_"+field);if(field==="minutes")e.minuteReason=minuteReason(p.stats[ix("MIN")]);throw e;}
   // Identity: unique normalized name on the team; otherwise exactly one not-yet-matched official player with the
   // identical box signature (points, rebounds, assists, threes, minutes within 1). Anything else quarantines.
   const nameMatches=off.filter(r=>canon(r.player)===canon(name));
   let found=nameMatches.filter(r=>!used.has(r.playerId)),identityMethod="name";
   // Unknown-minute competitors remain ambiguous: do not discard them to force a unique identity.
   if(found.length!==1){
    const nameReason=found.length>1?"name_ambiguous":nameMatches.length?"name_already_used":"name_missing";
    identityMethod="box_signature";found=off.filter(r=>!used.has(r.playerId)&&r.points===v.pts&&r.rebounds===v.reb&&r.assists===v.ast&&r.threePointersMade===tp[0]&&
     (minutesOf(r.minutes)===null||Math.abs(minutesOf(r.minutes)-min)<=1));
    if(found.length!==1)throw reconcileFailure("espn_player_identity",nameReason+"_"+(found.length?"signature_ambiguous":"signature_missing"));
   }
   const r=found[0];used.add(r.playerId);
   const offMin=minutesOf(r.minutes);
   if(offMin===null)throw Error("espn_official_minutes_invalid");
   const mismatch=[
    ["points_mismatch",v.pts!==r.points],["rebounds_mismatch",v.reb!==r.rebounds],["assists_mismatch",v.ast!==r.assists],
    ["threes_mismatch",tp[0]!==r.threePointersMade],["minutes_mismatch",Math.abs(offMin-min)>1]
   ].find(x=>x[1]);
   if(mismatch)throw reconcileFailure("espn_box_totals",mismatch[0]);
   const row={playerId:String(r.playerId),espnId,identityMethod,team,starter:p.starter===true,minutes:Math.round(min*100)/100,sourceMinutesUnrounded:min,fgm:fg[0],fga:fg[1],tpm:tp[0],tpa:tp[1],ftm:ft[0],fta:ft[1],
    oreb:v.oreb,dreb:v.dreb,tov:v.tov,pf:v.pf,pts:v.pts,zones:null};
   players.push(row);byEspn.set(espnId,row);foulSourceNames[espnId]=name;
   for(const k of ["fga","fgm","tpa","tpm","fta","ftm","oreb","dreb","tov","pf","pts"])tot[k]+=row[k];tot.min+=min;
  }
  if(used.size!==off.length)throw Error("espn_incomplete_box");
  teams[home?"home":"away"]={team,...tot};
 }
 // Shot zones from play coordinates; kept only if the coordinate frame agrees with stated distances.
 let measured=0,within=0,shots=0;const zoneRows=new Map(),seen=new Set(),lateByPlayer=new Map();
 // Counts only: keep the original chart selection and distance gate byte-for-byte in effect.
 // A long missed three near the displayed period end is a research diagnostic,
 // not proof of an official heave classification or permission to remove a shot.
 const playDiagnostics={shootingPlays:0,accepted:0,skipped:{},acceptedLongMissedThreeClockUnknown:0,acceptedLateLongMissedThree:0,acceptedLateLongMissedThreeFirstThreePeriods:0,surplusAttemptPlayerCharts:0,surplusChartsWithLateLongMissedThree:0,lateLongMissedThreeOnSurplusCharts:0};
 const skip=k=>{playDiagnostics.skipped[k]=(playDiagnostics.skipped[k]??0)+1;};
 const displaySeconds=c=>{
  if(typeof c!=="string")return null;
  const m=/^(\d{1,2}):([0-5]\d(?:\.\d{1,3})?)$/.exec(c);
  return m?+m[1]*60+(+m[2]):/^\d{1,2}(?:\.\d{1,3})?$/.test(c)?+c:null;
 };
 for(const p of summary.plays??[]){
  if(p.shootingPlay!==true)continue;
  playDiagnostics.shootingPlays++;
  if(/free throw/i.test(p.text??"")){skip("freeThrow");continue;}
  const r=byEspn.get(String(p.participants?.[0]?.athlete?.id??"")),v=p.pointsAttempted,x=p.coordinate?.x,y=p.coordinate?.y;
  if(!r){skip("shooterUnmatched");continue;}
  if(seen.has(String(p.id))){skip("duplicateId");continue;}
  if(![2,3].includes(v)){skip("unsupportedAttemptValue");continue;}
  if(![x,y].every(Number.isFinite)){skip("coordinateMissingOrInvalid");continue;}
  if(x<0||x>50||y< -3||y>48){skip("coordinateOutsideFrame");continue;}
  if(typeof p.scoringPlay!=="boolean"){skip("scoringFlagUnverified");continue;}
  seen.add(String(p.id));const dist=Math.hypot(x-25,y-1),m=/(\d+)[ -]foot/i.exec(p.text??"");if(m){measured++;within+=Number(Math.abs(+m[1]-dist)<=3);}
  if(v===3&&dist<20||v===2&&dist>26){skip("shotValueDistanceMismatch");continue;}
  const z=ZONES.indexOf(zoneOf(x,y,v)),zr=zoneRows.get(r)??zoneRows.set(r,ZONES.map(()=>[0,0])).get(r);zr[z][0]++;zr[z][1]+=Number(p.scoringPlay);shots++;playDiagnostics.accepted++;
  if(v===3&&!p.scoringPlay&&dist>=35){
   const seconds=displaySeconds(p.clock?.displayValue),period=p.period?.number;
   if(seconds===null||!Number.isSafeInteger(period)||period<1){playDiagnostics.acceptedLongMissedThreeClockUnknown++;}
   else if(seconds<=3){
    playDiagnostics.acceptedLateLongMissedThree++;
    if(period<=3)playDiagnostics.acceptedLateLongMissedThreeFirstThreePeriods++;
    lateByPlayer.set(r,(lateByPlayer.get(r)??0)+1);
   }
  }
 }
 const frameOk=measured>=20&&within/measured>=0.9;
 if(frameOk)for(const [r,z] of zoneRows)if(z.reduce((n,v)=>n+v[0],0)>r.fga){
  playDiagnostics.surplusAttemptPlayerCharts++;
  const n=lateByPlayer.get(r)??0;if(n){playDiagnostics.surplusChartsWithLateLongMissedThree++;playDiagnostics.lateLongMissedThreeOnSurplusCharts+=n;}
 }
 if(frameOk)for(const [r,z] of zoneRows){r.zones=z;const t=teams[r.team===target.home?"home":"away"];z.forEach((c,i)=>{t.zones[i][0]+=c[0];t.zones[i][1]+=c[1];});}
 else for(const t of Object.values(teams))t.zones=null;
 // Derived (labelled) possession statistics.
 const poss=t=>t.fga+0.44*t.fta-t.oreb+t.tov;
 const gamePoss=(poss(teams.home)+poss(teams.away))/2,teamMin=(teams.home.min+teams.away.min)/2;
 const derived={possessions:Math.round(gamePoss*10)/10,pace:teamMin>0?Math.round(48*gamePoss/(teamMin/5)*10)/10:null};
 for(const r of players){const t=teams[r.team===target.home?"home":"away"],den=r.minutes*(t.fga+0.44*t.fta+t.tov);
  r.derived={usage:den>0?Math.round(1000*(r.fga+0.44*r.fta+r.tov)*(t.min/5)/den)/10:null,
   trueShooting:r.fga+0.44*r.fta>0?Math.round(1000*r.pts/(2*(r.fga+0.44*r.fta)))/1000:null,effectiveFg:r.fga>0?Math.round(1000*(r.fgm+0.5*r.tpm)/r.fga)/1000:null};}
 for(const t of box){const k=t.team?.id,tm=alias(t.team?.abbreviation);if((typeof k==="string"&&/^[1-9]\d*$/.test(k)||Number.isSafeInteger(k)&&k>0)&&[target.home,target.away].includes(tm)){
  if(Object.hasOwn(foulTeamCodes,String(k)))foulTeamCodes[String(k)]=null;else foulTeamCodes[String(k)]=tm;
 }}
 const foulDrawEvidence=require("../src/nba-explicit-foul-draws.cjs").inspect(summary.plays,players,foulSourceNames,foulTeamCodes);
 return {players,absences,teams,derived,foulDrawEvidence,shotFrame:{measured,within,shots,status:frameOk?"verified":"unverified_zones_withheld",chartCompleteness:chartCompleteness(players,frameOk),playDiagnostics}};
}

async function collect(a,{root=path.join(__dirname,".."),client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date(),maxRequests=200,minGap=1500}={}){
 const report={kind:"nba_espn_history_run_v1",requests:0,stopped:null,targets:0,alreadyDone:0,archived:0,quarantined:{},noEspnEvent:0,minuteAttemptsHeld:0,minuteAttemptUnverified:0,minuteRejectDetails:{},minuteHeldDetails:{},minuteSourceProof:{retained:0,replayed:0,invalid:0,oversize:0,readFailed:0},reconcileAttemptsHeld:0,reconcileAttemptUnverified:0,reconcileRejectDetails:{},reconcileHeldDetails:{},scoreboardRejects:{},scoreboardClockAttemptsHeld:0,scoreboardClockAttemptUnverified:0,byMonth:{},zonesVerified:0,chartCompleteness:{complete_box_reconciled:0,incomplete_box_reconciliation:0,unverified_coordinate_frame:0},chartRejectDetails:{},shotPlayDiagnostics:{},explicitFoulDrawGames:0,completeFoulDrawGames:0,explicitFoulDrawEvents:0,absencesRecorded:0,paidRequests:0,bdlRequests:0};
 const get=async url=>{if(report.requests>=maxRequests){report.stopped="request_cap";return null;}if(report.requests)await pause(minGap);report.requests++;
  const r=await client(url,{headers:{Accept:"application/json","User-Agent":"nhl-betting-platform1-research/1.0"},signal:AbortSignal.timeout(30000)});
  if([401,403,429].includes(r.status)){report.stopped="http_"+r.status;return null;}if(r.status!==200)return {status:r.status};const b=Buffer.from(await r.arrayBuffer());return {status:200,bytes:b};};
 // At most one restricted rejected source sample per UTC day. Preserve the
 // exact original bytes so a later diagnosis can replay without a provider
 // request. This is deliberately not a normalized game or absence proof.
 const sampleCap=2*1024*1024,sampleCache=new Map(),sampleKey=day=>BASE+"/minute-source-proof/"+day+"/sample.json";
 const sampleRead=async(day,refresh=false)=>{
  if(!refresh&&sampleCache.has(day))return sampleCache.get(day);
  let value=null;
  try{
   const b=await a.read(sampleKey(day),{missingOk:true});
   if(b){if(b.length>Math.ceil(sampleCap/3)*4+4096)throw Error("sample_oversize");
    value=JSON.parse(b.toString());if(!value||value.kind!=="nba_espn_minute_source_proof_v1"||typeof value.gameId!=="string"||!value.gameId||!/^[a-f0-9]{64}$/.test(value.targetSha256))throw Error("sample_shape");
   }
  }catch{report.minuteSourceProof.readFailed++;value=false;}
  sampleCache.set(day,value);return value;
 };
 const replay=(sample,t,q)=>{
  if(!sample||sample.gameId!==t.gameId||sample.targetSha256!==q.targetSha256)return false;
  try{
   if(sample.startAt!==q.startAt||sample.espnEventId!==q.espnEventId||sample.at!==q.at||sample.minuteReason!==q.minuteReason||sample.responseSha256!==q.responseSha256||typeof sample.rawBase64!=="string")throw Error("sample_binding");
   const raw=Buffer.from(sample.rawBase64,"base64");
   if(raw.length<1||raw.length>sampleCap||raw.toString("base64")!==sample.rawBase64||sha(raw)!==q.responseSha256)throw Error("sample_digest");
   const summary=JSON.parse(raw.toString());if(!exactSummary(summary,t,q.espnEventId))throw Error("sample_event");
   let rejected=false;try{reconcileGame(summary,t);}catch(e){rejected=e.message==="espn_box_values_minutes"&&e.minuteReason===q.minuteReason;}
   if(!rejected)throw Error("sample_rejection");
   report.minuteSourceProof.replayed++;return true;
  }catch{report.minuteSourceProof.invalid++;return false;}
 };
 const retain=async(day,t,q,raw)=>{
  if(q.minuteReason!=="text_invalid")return;
  if(raw.length>sampleCap){report.minuteSourceProof.oversize++;return;}
  const prior=await sampleRead(day);
  if(prior!==null){replay(prior,t,q);return;}
  const packet={...q,kind:"nba_espn_minute_source_proof_v1",rawBase64:raw.toString("base64")};
  try{await a.putIfAbsent(sampleKey(day),Buffer.from(JSON.stringify(packet)+"\n"));}
  catch{report.minuteSourceProof.readFailed++;return;}
  const actual=await sampleRead(day,true);
  if(replay(actual,t,q))report.minuteSourceProof.retained++;
 };
 const list=targets(root);report.targets=list.length;const boards=new Map();
 for(const t of list){
  if(report.stopped)break;
  if(await a.read(BASE+"/done/"+t.gameId+".json",{missingOk:true})){report.alreadyDone++;continue;}
  // An exact finalized game with a malformed ESPN minutes value cannot be
  // made valid by repeating the same summary in the same UTC day. A changed
  // official target or next UTC day remains eligible; no legacy quarantine
  // marker is assumed to identify a current source attempt.
  const started=now(),day=started.toISOString().slice(0,10),targetSha256=sha(JSON.stringify(t.doc));
  const holdKey=BASE+"/minute-attempts/"+day+"/"+t.gameId+"-"+targetSha256+".json";
  const held=await a.read(holdKey,{missingOk:true});
  if(held){
   let q;try{q=JSON.parse(held.toString());}catch{}
   if(q?.kind==="nba_espn_minute_attempt_v1"&&q.gameId===t.gameId&&Date.parse(q.startAt)===Date.parse(t.startAt)&&q.targetSha256===targetSha256&&/^\d+$/.test(q.espnEventId)&&/^[a-f0-9]{64}$/.test(q.responseSha256)&&q.reason==="espn_box_values_minutes"&&typeof q.at==="string"&&Number.isFinite(Date.parse(q.at))&&q.at.slice(0,10)===day&&Date.parse(q.at)<=started.getTime()){report.minuteAttemptsHeld++;addMinute(report.minuteHeldDetails,minuteReasons.has(q.minuteReason)?q.minuteReason:"legacy_or_unverified_detail");if(q.minuteReason==="text_invalid")replay(await sampleRead(day),t,q);}
   else report.minuteAttemptUnverified++;
   continue;
  }
  // These are deterministic reconciliation rejections on an exact unchanged
  // target, not HTTP failures. Keep them out of repeated same-day provider
  // requests, but allow a corrected target digest or a new UTC day.
  const reconcileKey=BASE+"/reconcile-attempts/"+day+"/"+t.gameId+"-"+targetSha256+".json";
  const reconcileHeld=await a.read(reconcileKey,{missingOk:true});
  if(reconcileHeld){
   let q;try{q=JSON.parse(reconcileHeld.toString());}catch{}
   if(q?.kind==="nba_espn_reconcile_attempt_v1"&&q.gameId===t.gameId&&Date.parse(q.startAt)===Date.parse(t.startAt)&&q.targetSha256===targetSha256&&/^\d+$/.test(q.espnEventId)&&/^[a-f0-9]{64}$/.test(q.responseSha256)&&reconcileCodes.has(q.reason)&&typeof q.at==="string"&&Number.isFinite(Date.parse(q.at))&&q.at.slice(0,10)===day&&Date.parse(q.at)<=started.getTime()){
    report.reconcileAttemptsHeld++;addMinute(report.reconcileHeldDetails,reconcileReasons.has(q.reconcileReason)?q.reconcileReason:"legacy_or_unverified_detail");
   }else report.reconcileAttemptUnverified++;
   continue;
  }
  // A successfully read scoreboard with the exact team pair but no exact
  // official clock is not a final match. Preserve a same-UTC-day attempt for
  // that exact target; never repeat the same rejected lookup in every run.
  // Changed official target digest and next UTC day remain eligible.
  const date=etDate(t.startAt),clockKey=BASE+"/scoreboard-clock-attempts/"+day+"/"+t.gameId+"-"+targetSha256+".json";
  const clockHeld=await a.read(clockKey,{missingOk:true});
  if(clockHeld){
   let q;try{q=JSON.parse(clockHeld.toString());}catch{}
   if(q?.kind==="nba_espn_scoreboard_clock_attempt_v1"&&q.gameId===t.gameId&&Date.parse(q.startAt)===Date.parse(t.startAt)&&q.targetSha256===targetSha256&&q.scoreboardDate===date&&/^[a-f0-9]{64}$/.test(q.responseSha256)&&q.reason==="no_exact_game_clock"&&typeof q.at==="string"&&Number.isFinite(Date.parse(q.at))&&q.at.slice(0,10)===day&&Date.parse(q.at)<=started.getTime())report.scoreboardClockAttemptsHeld++;
   else report.scoreboardClockAttemptUnverified++;
   continue;
  }
  if(!boards.has(date)){const r=await get(ESPN+"/scoreboard?dates="+date+"&limit=100");if(!r)break;boards.set(date,r.status===200?{events:JSON.parse(r.bytes.toString()).events??[],responseSha256:sha(r.bytes)}:{events:[],responseSha256:null});}
  const board=boards.get(date);let reject=null;
  const ev=exactScoreboardEvent(board.events,t,k=>{reject=k;report.scoreboardRejects[k]=(report.scoreboardRejects[k]??0)+1;});
  if(!ev){
   report.noEspnEvent++;
   if(reject==="no_exact_game_clock"&&board.responseSha256){
    const at=now().toISOString();
    if(at.slice(0,10)===day)await a.putIfAbsent(clockKey,Buffer.from(JSON.stringify({kind:"nba_espn_scoreboard_clock_attempt_v1",gameId:t.gameId,startAt:t.startAt,targetSha256,scoreboardDate:date,responseSha256:board.responseSha256,reason:reject,at})+"\n"));
   }
   continue;
  }
  const s=await get(ESPN+"/summary?event="+ev.id);if(!s)break;if(s.status!==200){report.quarantined["http_"+s.status]=(report.quarantined["http_"+s.status]??0)+1;continue;}
  let doc;
  try{const summary=JSON.parse(s.bytes.toString());
   if(!exactSummary(summary,t,ev.id))throw Error("espn_summary_event_unverified");
   const g=reconcileGame(summary,t);
   doc={kind:"nba_espn_reconciled_game_v1",gameId:t.gameId,startAt:t.startAt,home:t.home,away:t.away,espnEventId:String(ev.id),observedAt:now().toISOString(),responseSha256:sha(s.bytes),
    labels:{observed:"ESPN box values reconciled to the official NBA box; ESPN coordinate shot zones when the frame is verified; did-not-play flags as ESPN reports them",derived:"possessions, pace, usage, true shooting and effective FG computed from the reconciled box"},...g};}
  catch(e){const k=/^[a-z_]+$/.test(e.message)?e.message:"parse_failed";report.quarantined[k]=(report.quarantined[k]??0)+1;
   if(k==="espn_box_values_minutes"){
    const detail=minuteReasons.has(e.minuteReason)?e.minuteReason:"unclassified";addMinute(report.minuteRejectDetails,detail);
    const at=now().toISOString();
    if(at.slice(0,10)===day){
     const q={kind:"nba_espn_minute_attempt_v1",gameId:t.gameId,startAt:t.startAt,targetSha256,espnEventId:String(ev.id),reason:k,minuteReason:detail,responseSha256:sha(s.bytes),at},b=Buffer.from(JSON.stringify(q)+"\n");
     await a.putIfAbsent(holdKey,b);
     // A sample is linked only to the byte-identical retained rejection.
     if(detail==="text_invalid"){try{const got=await a.read(holdKey,{missingOk:true});if(Buffer.isBuffer(got)&&got.equals(b))await retain(day,t,q,s.bytes);}catch{report.minuteSourceProof.readFailed++;}}
    }
   }
   if(reconcileCodes.has(k)){
    const detail=reconcileReasons.has(e.reconcileReason)?e.reconcileReason:"unclassified";addMinute(report.reconcileRejectDetails,detail);
    const at=now().toISOString();
    if(at.slice(0,10)===day)await a.putIfAbsent(reconcileKey,Buffer.from(JSON.stringify({kind:"nba_espn_reconcile_attempt_v1",gameId:t.gameId,startAt:t.startAt,targetSha256,espnEventId:String(ev.id),reason:k,reconcileReason:detail,responseSha256:sha(s.bytes),at})+"\n"));
   }
   // First quarantine record per game and reason is kept; a later retry of the same game must not fail the run.
   await a.putIfAbsent(BASE+"/quarantine/"+t.gameId+"-"+k+".json",Buffer.from(JSON.stringify({gameId:t.gameId,reason:k,responseSha256:sha(s.bytes),at:now().toISOString()})+"\n"));continue;}
  const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/games/"+t.startAt.slice(0,7)+"/"+t.gameId+"-"+sha(bytes).slice(0,16)+".json";
  await immutable(a,key,bytes);await immutable(a,BASE+"/done/"+t.gameId+".json",Buffer.from(JSON.stringify({gameId:t.gameId,key,players:doc.players.length,absences:doc.absences.length,zones:doc.shotFrame.status})+"\n"));
  if(doc.foulDrawEvidence?.events.length){report.explicitFoulDrawGames++;report.explicitFoulDrawEvents+=doc.foulDrawEvidence.events.length;if(doc.foulDrawEvidence.status==="complete_box_reconciled")report.completeFoulDrawGames++;}
  report.archived++;report.byMonth[t.startAt.slice(0,7)]=(report.byMonth[t.startAt.slice(0,7)]??0)+1;report.absencesRecorded+=doc.absences.length;if(doc.shotFrame.status==="verified")report.zonesVerified++;
  const pd=doc.shotFrame.playDiagnostics;for(const [k,v] of Object.entries(pd))if(k!=="skipped")report.shotPlayDiagnostics[k]=(report.shotPlayDiagnostics[k]??0)+v;
  report.shotPlayDiagnostics.skipped??={};for(const [k,v] of Object.entries(pd.skipped))report.shotPlayDiagnostics.skipped[k]=(report.shotPlayDiagnostics.skipped[k]??0)+v;
  const c=doc.shotFrame.chartCompleteness;report.chartCompleteness[c.status]++;for(const k of ["missingChart","invalidChart","attemptsMismatch","makesMismatch","threeAttemptsMismatch","threeMakesMismatch","pointsMismatch"])if(c[k])report.chartRejectDetails[k]=(report.chartRejectDetails[k]??0)+c[k];
 }
 return report;
}
if(require.main===module)collect(archiveFrom(process.env)).then(r=>{console.log(JSON.stringify(r));if(r.stopped&&r.stopped!=="request_cap")process.exitCode=1;})
 .catch(e=>{console.error(JSON.stringify({status:"nba_espn_history_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={reconcileGame,chartCompleteness,targets,collect,zoneOf,etDate,canon,BASE,exactCompetition,exactScoreboardEvent,exactSummary};


