"use strict";
const {readSettlement}=require("../src/settlement-archive.cjs");
// Resolves pending paper grades from independent participation evidence. PrizePicks rule (help center, "DNPs,
// Reboots, and Ties"): a player who does not play a single second/snap is marked DNP and removed from the lineup
// regardless of More/Less; a player who plays settles on official stats. So a pending row becomes "void" only with
// positive evidence of non-participation:
//  NBA: absent from the official box appearances AND listed as did-not-play in the reconciled ESPN box (reason kept);
//  NHL: absent from a complete official gamecenter boxscore (>=18 skaters and a goalie for the team are listed,
//   zero-stat players included)
//  (fetched for the pending games only: one official boxscore request per game).
//  NFL: nflverse weekly rosters (game-week status INA = officially inactive) and nflverse snap counts (offense,
//   defense, special-teams snaps): officially inactive -> void; active with no snap while the team's snap list for that
//   game is populated -> void (both platforms void a player without a snap); participated (any snap) with no recorded
//   statistic in the official final -> settled at 0 for that statistic. Anything else stays pending; a missing stat
//   alone never implies inactivity.
// Original forecasts and assessments are never modified: void rows are written to a separate immutable
// participation-settlement chain that the grade publisher reads. Counts only are printed.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {canonicalTeam}=require("../src/team-identity-registry.cjs");
const path=require("node:path"),fs=require("node:fs");
const BASE="morning/paper-cal-v1/assessments/",PART=BASE+"participation/",ESPN="morning/nba-espn-history-v1";
const gradeKey=r=>JSON.stringify([r.sport,r.slot,r.platform,r.offerId,r.asOf]);
const canon=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/\b(jr|sr|ii|iii|iv)\b/g,"").replace(/[^a-z0-9]/g,"");
const nameOf=r=>r.player??r.identity?.player??null,teamOf=r=>r.team??r.identity?.team??null;

const standing=r=>r.outcome==="void"||ZERO_VERIFIED.has(r.settlement?.verification);
async function pendingRows(a,t,lookbackDays){
 const saved=new Map();
 for(let i=0;i<=lookbackDays;i++){const d=dayClock(t-i*86400000).date;
  const intraday=i<=1?Array.from({length:48},(_,h)=>BASE+d+"-intraday-"+String(Math.floor(h/2)).padStart(2,"0")+(h%2?"30":"00")+".json"):[];
  for(const key of [BASE+d+".json",BASE+d+"-recovery.json",...intraday]){let got;try{got=await readSettlement(a,key);}catch(e){if(e?.message==="invalid_settlement_archive")continue;throw e;}if(!got)continue;
   const doc=got.doc;
   for(const r of doc.grades??[]){const k=gradeKey(r),old=saved.get(k);if(!old||old.outcome==="pending"&&r.outcome!=="pending")saved.set(k,r);}}}
 // Records that stand: voids and verified zeros. Unverified zeros (before 2026-12-09) are re-examined.
 const already=new Set((await readParticipation(a,t,lookbackDays)).filter(standing).map(gradeKey));
 return [...saved.values()].filter(r=>r.outcome==="pending"&&!already.has(gradeKey(r)));
}
async function readParticipation(a,t,lookbackDays){
 const out=[];for(let i=0;i<=lookbackDays;i++){const d=dayClock(t-i*86400000).date;
  for(let n=1;n<=50;n++){const raw=await a.read(PART+d+"-"+n+".json",{missingOk:true});if(!raw)break;const doc=JSON.parse(raw.toString());
   if(doc?.kind==="restricted_participation_settlement_v1")out.push(...doc.grades);}}
 return out;
}
// Posted watchlist picks without any forecast row (handoff ci-20261231-dec28-standard-nfl-no-final). Receipts used to be
// written only for frozen forecasts, so a posted player without one, or a posted market without one, stayed overdue for
// good. Only picks posted with their exact player and game are read, once their final is overdue and no final or
// receipt covers them, and they pass the same classification below. The slot never equals a forecast slot, so these
// receipts cannot settle a forecast. Dates whose records are final for both tiers are skipped.
const WATCHLIST="watchlist";
async function postedRows(a,t,lookbackDays,history){
 const W=require("./goblin-watchlist-record.cjs"),out=new Map(),dates=[];
 // Today's picks are left for tomorrow: reading a date takes up to 40 seconds and few of them can be overdue yet.
 for(const date of W.openDates(t).slice(0,-1)){
  const states=await Promise.all(["goblin","standard"].map(tier=>W.readState(a,date,tier)));
  if(states.every(s=>s.final&&!s.open))continue;
  const picks=(await W.readPosts(a,date)).filter(p=>["NBA","NHL","NFL"].includes(p.sport)&&p.candidateId&&p.playerId!=null&&p.eventId!=null&&p.market&&Number.isFinite(p.line)&&Date.parse(p.gameStartAt)<=t);
  if(picks.length)dates.push(picks);
 }
 if(!dates.length)return [];
 // Each sport's finals are read once, and only the posted games are kept: a pick is graded from rows of its own game.
 const events=new Map();for(const p of dates.flat())(events.get(p.sport)??events.set(p.sport,new Set()).get(p.sport)).add(String(p.eventId));
 const finals=[];for(const [sport,ids] of events)for(const v of history(sport))if(ids.has(String(v.eventId)))finals.push(v);
 const receipts=await readParticipation(a,t,lookbackDays);
 for(const picks of dates){
  const ids=new Map(picks.map(p=>[W.pickKey(p),{playerId:p.playerId,eventId:p.eventId,startAt:p.gameStartAt}]));
  for(const g of W.gradePicks(picks,ids,finals,t,receipts)){
   if(g.outcome!=="pending"||g.pendingKind!=="final_overdue"||g.finalStage!=="no_player_game_final")continue;
   const k=JSON.stringify([g.sport,String(g.playerId),String(g.eventId),g.market]);if(out.has(k))continue;
   out.set(k,{sport:g.sport,slot:WATCHLIST,platform:"PrizePicks",offerId:g.offerId,asOf:g.observedAt,playerId:g.playerId,eventId:g.eventId,startAt:g.gameStartAt,
    player:g.player??null,team:g.team??null,market:g.market,line:g.line,tier:g.tier??"goblin",period:"full_game",outcome:"pending"});}
 }
 return [...out.values()];
}
// Pure classification of one pending row given the evidence lookups.
function classify(r,{nbaGame,nhlGame,nflGame=null,names=new Map(),now=Infinity,nbaOfficial=null,nbaOfficialBox=null}){
 if(!(Date.parse(r.startAt??r.identity?.startAt??"")<=now))return {status:"pending",reason:"event_not_started"};
 if(r.sport==="NBA"){
  const g=nbaGame(r.eventId);
  if(!g){
   // ESPN reconciliation missing (not collected or quarantined): the complete official NBA box plus the official
   // pregame injury report decide, exactly as in the fallback below. Never inferred from the box alone.
   const box=nbaOfficialBox?.(r.eventId);if(!box)return {status:"pending",reason:"nba_reconciled_game_not_collected"};
   if(box.playerIds.has(String(r.playerId)))return {status:"pending",reason:"nba_played_market_not_settled"};
   const team=teamOf(r),nm=nameOf(r)??names.get(String(r.playerId))??null;if(!nm)return {status:"pending",reason:"nba_player_name_unverified"};
   const o=nbaOfficial?.(r,nm,team);
   if(o&&/^out$/i.test(o.status))return {status:"void",reason:"did_not_play",evidence:{source:"official_nba_injury_report_out_and_absent_from_official_box",report:o.report,reportSha256:o.sha256,officialBoxAppearance:false,espnReconciliation:"unavailable"}};
   return {status:"pending",reason:o?"nba_official_report_not_out:"+String(o.status).toLowerCase():"nba_espn_unavailable_not_on_official_report"};}
  if(g.players.some(p=>String(p.playerId)===String(r.playerId)))return {status:"pending",reason:"nba_played_market_not_settled"};
  const team=teamOf(r),nm=nameOf(r)??names.get(String(r.playerId))??null;
  if(!nm)return {status:"pending",reason:"nba_player_name_unverified"};
  const hits=g.absences.filter(x=>x.nameKey===canon(nm)&&(!team||x.team===team));
  if(hits.length!==1){
   // Fallback: the league's official injury report published before tip-off. A player listed Out there (injury,
   // G League assignment, suspension...) and absent from the complete official box did not play.
   const o=hits.length?null:nbaOfficial?.(r,nm,team);
   if(o&&/^out$/i.test(o.status))return {status:"void",reason:"did_not_play",evidence:{source:"official_nba_injury_report_out_and_absent_from_official_box",report:o.report,reportSha256:o.sha256,officialBoxAppearance:false}};
   return {status:"pending",reason:hits.length?"nba_absence_ambiguous":o?"nba_official_report_not_out:"+String(o.status).toLowerCase():"nba_not_in_box_or_absence_list"};}
  return {status:"void",reason:"did_not_play",evidence:{source:"espn_box_did_not_play_reconciled_to_official_box",dnpReason:hits[0].reason,espnEventId:g.espnEventId,responseSha256:g.responseSha256,officialBoxAppearance:false}};
 }
 if(r.sport==="NHL"){
  const g=nhlGame(r.eventId);if(!g)return {status:"pending",reason:"nhl_official_box_not_archived"};
  const team=teamOf(r),dressed=g.rows.filter(p=>!team||p.team===team);
  // A dressed list is complete only with at least 18 skaters and a goalie for the player's team.
  if(!team||dressed.filter(p=>p.group!=="goalies").length<18||!dressed.some(p=>p.group==="goalies"))return {status:"pending",reason:"nhl_official_box_incomplete"};
  if(g.rows.some(p=>String(p.playerId)===String(r.playerId)))return {status:"pending",reason:"nhl_dressed_market_not_settled"};
  return {status:"void",reason:"did_not_dress",evidence:{source:"nhl_official_boxscore_complete_dressed_list",sourceUrl:g.sourceUrl??null,dressedOnTeam:dressed.length,officialBoxAppearance:false}};
 }
 if(r.sport==="NFL"){
  const g=nflGame?.(r);if(!g)return {status:"pending",reason:"nfl_participation_not_published"};
  const team=g.team;if(!team)return {status:"pending",reason:"nfl_team_unmapped"};
  const st=g.roster.get(String(r.playerId));
  if(st?.status==="INA")return {status:"void",reason:"officially_inactive",evidence:{source:"nflverse_weekly_roster_status",status:"INA",week:g.week,officialBoxAppearance:false}};
  const snaps=g.snaps.get(String(r.playerId));
  if(snaps&&snaps.total>0&&!g.marketFinals?.has(r.market))return {status:"pending",reason:"nfl_participated_market_final_not_archived"};
  if(snaps&&snaps.total>0){
   // A zero needs independent player-level evidence: the player is absent from the market's category in the ESPN
   // box, his roster ESPN id is known, and ESPN's team total for the market equals our official final's team total.
   const z=g.zeroCheck?g.zeroCheck(r,st?.espnId??null):{ok:false,reason:"nfl_zero_unverified"};
   if(!z.ok)return {status:"pending",reason:z.reason,zeroDiff:Number.isFinite(z.teamTotal)&&Number.isFinite(z.officialTotal)?z.teamTotal-z.officialTotal:null};
   return {status:"settled_zero",reason:"participated_no_stat_recorded",evidence:{source:"nflverse_snap_counts",offenseSnaps:snaps.offense,defenseSnaps:snaps.defense,specialTeamsSnaps:snaps.st,week:g.week,
    verification:z.verification??"espn_category_absent_team_total_reconciled",espnTeamTotal:z.teamTotal,officialTeamTotal:z.officialTotal,period:"full_game"}};}
  if(st?.status==="ACT"&&g.teamSnapRows>=30)return {status:"void",reason:"active_no_snap",evidence:{source:"nflverse_weekly_roster_status_and_snap_counts",status:"ACT",teamSnapRows:g.teamSnapRows,week:g.week}};
  // Reserve (RES) or practice squad (DEV) for that game week and no snap while the team's snap list is populated: the
  // player did not take part at all, which both platforms void (PrizePicks DNP, Underdog no participation).
  if(["RES","DEV"].includes(st?.status)&&g.teamSnapRows>=30)return {status:"void",reason:"not_on_game_day_roster_no_snap",evidence:{source:"nflverse_weekly_roster_status_and_snap_counts",status:st.status,teamSnapRows:g.teamSnapRows,week:g.week}};
  // Released (CUT) or on the exempt list (EXE, commissioner permission) that game week: not on the active roster, so he
  // cannot have played for the team without a status change. Void only when he is also on no other
  // roster that week and has no snap in any game that week, matched by player id and by name.
  if(["CUT","EXE"].includes(st?.status)&&st.offRosterNoSnapAnywhere===true&&g.teamSnapRows>=30)return {status:"void",reason:"not_on_game_day_roster_no_snap",evidence:{source:"nflverse_weekly_roster_status_and_snap_counts",status:st.status,teamSnapRows:g.teamSnapRows,week:g.week,otherRosterThatWeek:false,snapInAnyGameThatWeek:false}};
  return {status:"pending",reason:st?"nfl_status_"+st.status.toLowerCase()+"_unresolved":"nfl_player_not_on_weekly_roster"};
 }
 return {status:"pending",reason:"unsupported_sport"};
}
const RULES={PrizePicks:{rule:"prizepicks_dnp_removed_regardless_of_side",source:"https://www.prizepicks.com/help-center/injuries-and-dnps"},
 Underdog:{rule:"underdog_void_no_participation",source:"https://help.underdogfantasy.com/en/articles/8923389-what-happens-if-my-player-doesn-t-play"}};
function csv(text){const rows=[];let row=[],f="",q=false;for(let i=0;i<text.length;i++){const ch=text[i];
  if(q){if(ch==='"'){if(text[i+1]==='"'){f+='"';i++;}else q=false;}else f+=ch;}
  else if(ch==='"')q=true;else if(ch===","){row.push(f);f="";}else if(ch==="\n"){row.push(f);rows.push(row);row=[];f="";}else if(ch!=="\r")f+=ch;}
 if(f||row.length){row.push(f);rows.push(row);}const h=rows.shift()??[];return rows.filter(r=>r.length===h.length).map(r=>Object.fromEntries(h.map((k,i)=>[k,r[i]])));}
// ESPN box-score category and key for each supported full-game NFL market; other markets are never zero-settled.
const NFL_ZERO_MARKETS={receptions:["receiving","receptions"],receiving_yards:["receiving","receivingYards"],receiving_targets:["receiving","receivingTargets"],
 receiving_touchdowns:["receiving","receivingTouchdowns"],rushing_attempts:["rushing","rushingAttempts"],rushing_yards:["rushing","rushingYards"],rushing_touchdowns:["rushing","rushingTouchdowns"]};
// One ESPN statistic as an exact whole number (rushing and receiving yards can be negative), else NaN. Number() alone
// would read null, blank text, false or [] as 0 and could make an incomplete box look reconciled.
const wholeStat=x=>typeof x==="number"?(Number.isSafeInteger(x)?x:NaN):typeof x==="string"&&/^-?\d+$/.test(x)&&Number.isSafeInteger(Number(x))?Number(x):NaN;
const athleteId=x=>(typeof x==="string"||typeof x==="number")&&/^[1-9]\d*$/.test(String(x))&&Number.isSafeInteger(Number(x))?String(x):null;
// Kicking markets: a team that scored fewer than 3 points made no field goal and no extra point (an extra point needs a
// touchdown), so every kicker of that team has 0 field goals and 0 kicking points. Checked against ESPN's final score.
const NFL_KICKING_ZERO=new Set(["kicking_points","fg_made"]);
const ZERO_VERIFIED=new Set(["espn_category_absent_team_total_reconciled","espn_team_score_below_three_official_total_zero"]);
function verifyKickingZero(summary,{team,officialTotal}){
 const comp=summary?.header?.competitions?.[0];if(comp?.status?.type?.completed!==true)return {ok:false,reason:"nfl_zero_espn_not_final"};
 const side=(comp.competitors??[]).find(c=>canonicalTeam("NFL",c?.team?.abbreviation)===team);if(!side)return {ok:false,reason:"nfl_zero_espn_team_missing"};
 const score=wholeStat(side.score);if(!(score>=0))return {ok:false,reason:"nfl_zero_espn_score_unreadable"};
 if(score>=3)return {ok:false,reason:"nfl_zero_kicking_team_scored",teamTotal:score};
 if(officialTotal!==0)return {ok:false,reason:Number.isFinite(officialTotal)?"nfl_zero_team_total_mismatch":"nfl_zero_official_team_total_missing",teamTotal:0,officialTotal};
 return {ok:true,teamTotal:0,officialTotal:0,teamScore:score,verification:"espn_team_score_below_three_official_total_zero"};
}
// Pure check of one zero against an ESPN summary. officialTotal: our official final's team total for the market.
function verifyZero(summary,{market,team,espnId,officialTotal,period}){
 if(period&&period!=="full_game")return {ok:false,reason:"nfl_zero_period_not_full_game"};
 if(NFL_KICKING_ZERO.has(market))return verifyKickingZero(summary,{team,officialTotal:Number.isFinite(officialTotal)?officialTotal:officialTotal===undefined?0:officialTotal});
 const spec=NFL_ZERO_MARKETS[market];if(!spec)return {ok:false,reason:"nfl_zero_market_unsupported"};
 const wanted=athleteId(espnId);if(!wanted)return {ok:false,reason:"nfl_zero_espn_identity_missing"};
 if(summary?.header?.competitions?.[0]?.status?.type?.completed!==true)return {ok:false,reason:"nfl_zero_espn_not_final"};
 const blk=(summary?.boxscore?.players??[]).find(b=>canonicalTeam("NFL",b?.team?.abbreviation)===team);if(!blk)return {ok:false,reason:"nfl_zero_espn_team_missing"};
 const cat=(blk.statistics??[]).find(c=>c?.name===spec[0]);if(!cat||!Array.isArray(cat.athletes)||!cat.athletes.length)return {ok:false,reason:"nfl_zero_espn_category_missing"};
 const i=(cat.keys??[]).indexOf(spec[1]);if(i<0)return {ok:false,reason:"nfl_zero_espn_key_missing"};
 const listed=cat.athletes.map(x=>athleteId(x?.athlete?.id));if(listed.includes(null)||new Set(listed).size!==listed.length)return {ok:false,reason:"nfl_zero_espn_athlete_ids_unreadable"};
 if(listed.includes(wanted))return {ok:false,reason:"nfl_zero_espn_lists_player_coverage_gap"};
 const vals=cat.athletes.map(x=>wholeStat(x?.stats?.[i]));if(!vals.every(Number.isFinite))return {ok:false,reason:"nfl_zero_espn_values_unreadable"};
 const teamTotal=vals.reduce((a,b)=>a+b,0);
 if(!Number.isFinite(officialTotal))return {ok:false,reason:"nfl_zero_official_team_total_missing",teamTotal};
 if(teamTotal!==officialTotal)return {ok:false,reason:"nfl_zero_team_total_mismatch",teamTotal,officialTotal};
 return {ok:true,teamTotal,officialTotal};
}
async function nflEvidence(rows,client){
 const seasons=[...new Set(rows.map(r=>/^(\d{4})_(\d{2})_/.exec(String(r.eventId))?.[1]).filter(Boolean))];let requests=0;const bySeason=new Map();
 for(const y of seasons){const get=async f=>{requests++;const res=await client("https://github.com/nflverse/nflverse-data/releases/download/"+f,{signal:AbortSignal.timeout(60000)});if(res.status!==200)throw Error("nflverse_unavailable");return csv(Buffer.from(await res.arrayBuffer()).toString());};
  try{const roster=await get("weekly_rosters/roster_weekly_"+y+".csv"),snaps=await get("snap_counts/snap_counts_"+y+".csv");bySeason.set(y,{roster,snaps});}catch{}}
 const cache=new Map();
 const game=r=>{const m=/^(\d{4})_(\d{2})_([A-Z]{2,3})_([A-Z]{2,3})$/.exec(String(r.eventId));if(!m)return null;const d=bySeason.get(m[1]);if(!d)return null;
  const week=String(Number(m[2])),team=canonicalTeam("NFL",teamOf(r)),k=r.eventId+"|"+team;if(cache.has(k))return cache.get(k);
  if(!team){cache.set(k,null);return null;}const ros=d.roster.filter(x=>x.week===week&&canonicalTeam("NFL",x.team)===team);if(!ros.length){cache.set(k,null);return null;}
  const pfr=new Map(ros.map(x=>[x.pfr_id,x.gsis_id])),snapRows=d.snaps.filter(x=>x.game_id===r.eventId&&canonicalTeam("NFL",x.team)===team);
  const g={week:Number(week),team,roster:new Map(ros.map(x=>[x.gsis_id,{status:x.status,espnId:x.espn_id||null}])),teamSnapRows:snapRows.length,snaps:new Map()};
  for(const x of snapRows){const id=pfr.get(x.pfr_player_id);if(!id)continue;const o=+x.offense_snaps||0,de=+x.defense_snaps||0,st=+x.st_snaps||0;g.snaps.set(id,{offense:o,defense:de,st,total:o+de+st});}
  for(const x of ros)if(["CUT","EXE"].includes(x.status)&&x.gsis_id){const nm=canon(x.full_name);
   g.roster.get(x.gsis_id).offRosterNoSnapAnywhere=!!x.pfr_id&&!!nm&&!d.roster.some(y=>y!==x&&y.week===week&&y.gsis_id===x.gsis_id)&&
    !d.snaps.some(y=>y.week===week&&(y.pfr_player_id===x.pfr_id||canon(y.player)===nm));}
  cache.set(k,g);return g;};
 // Team of a player in a season week from the weekly roster (recent official finals rows carry no team).
 const teamIdx=new Map();
 const rosterTeam=(season,week,gsis)=>{const k=season+"|"+week;if(!teamIdx.has(k)){const d=bySeason.get(String(season));const m=new Map();if(d)for(const x of d.roster)if(x.week===String(week))m.set(x.gsis_id,canonicalTeam("NFL",x.team));teamIdx.set(k,m);}return teamIdx.get(k).get(gsis)??null;};
 return {game,requests,rosterTeam};
}
async function run(a,{now=()=>new Date(),lookbackDays=7,root=path.join(__dirname,".."),client=fetch}={}){
 let requests=0;
 const t=Date.parse(now().toISOString());let nflHistory=null;
 // One cutoff per run, so superseded NFL season files are released (retainFiles:false, same rows; about 1.7 GB). Only
 // NFL rows are kept for the zero checks below; NBA and NHL rows are read once by postedRows.
 const load=sport=>require("./morning-paper-research.cjs").history(root,new Date(t).toISOString(),{sport,retainFiles:false});
 const history=sport=>sport==="NFL"?nflHistory??=load(sport):load(sport);
 const forecasts=await pendingRows(a,t,lookbackDays);
 // Posted picks are an extra source: a failure to read them must not stop the forecasts from being resolved.
 let posted=[],postedStatus="read";try{posted=await postedRows(a,t,lookbackDays,history);}catch{postedStatus="unavailable";}
 const pending=[...forecasts,...posted],watchlist={status:postedStatus,examined:posted.length,resolved:0,counts:{}};
 const espn=new Map(),nhl=new Map();
 // NHL: the official gamecenter boxscore lists every dressed forward, defenseman and goalie (zero-stat ones too).
 for(const id of [...new Set(pending.filter(r=>r.sport==="NHL"&&Date.parse(r.startAt??"")<=t).map(r=>String(r.eventId)))]){
  if(!/^\d{10}$/.test(id))continue;requests++;
  try{const res=await client("https://api-web.nhle.com/v1/gamecenter/"+id+"/boxscore",{headers:{Accept:"application/json"},signal:AbortSignal.timeout(20000)});
   if(res.status!==200)continue;const b=JSON.parse(Buffer.from(await res.arrayBuffer()).toString());
   if(b?.gameState!=="OFF"&&b?.gameState!=="FINAL")continue;const rows=[];
   for(const [side,abbr] of [["awayTeam",b.awayTeam?.abbrev],["homeTeam",b.homeTeam?.abbrev]])for(const grp of ["forwards","defense","goalies"])
    for(const p of b.playerByGameStats?.[side]?.[grp]??[])if(Number.isSafeInteger(p?.playerId))rows.push({playerId:p.playerId,team:abbr,group:grp});
   nhl.set(id,{rows,sourceUrl:"https://api-web.nhle.com/v1/gamecenter/"+id+"/boxscore"});}catch{}
 }
 const names=new Map();
 for(const d of require("./report-native-workload-matchup.cjs").archive(root,"NBA"))for(const x of d.rows??[]){
  if(x.identityVerified!==true||!x.player)continue;const id=String(x.playerId),old=names.get(id);
  // Spelling variants of one name (accents, "Jr." suffix) are the same identity; a different name is a conflict.
  names.set(id,old===undefined?x.player:old!==null&&canon(old)===canon(x.player)?old:null);}
 const nbaIds=[...new Set(pending.filter(r=>r.sport==="NBA").map(r=>String(r.eventId)))];
 for(const id of nbaIds){const mk=await a.read(ESPN+"/done/"+id+".json",{missingOk:true});if(!mk)continue;const k=JSON.parse(mk.toString()).key;const b=k&&await a.read(k,{missingOk:true});if(b)espn.set(id,JSON.parse(b.toString()));}
 // NFL participation: nflverse public release files (GitHub), one roster and one snap-count file per needed season.
 const nflRows=pending.filter(r=>r.sport==="NFL"&&Date.parse(r.startAt??"")<=t),nfl=await nflEvidence(nflRows,client);requests+=nfl.requests;
 // Official NFL finals archived per event and market: a zero settlement needs the market's complete official final.
 const nflFinals=new Map();if(nflRows.length)for(const v of history("NFL"))
  if(v.officialFinal===true)(nflFinals.get(v.eventId)??nflFinals.set(v.eventId,new Set()).get(v.eventId)).add(v.market);
 // Official team totals per event and market; a row's team comes from the row, else from that week's roster. If any
 // row of the event cannot be assigned a team, the event's totals are unusable (marked incomplete).
 const teamTot=new Map(),incomplete=new Set();if(nflRows.length)for(const v of history("NFL")){
  if(v.officialFinal!==true||!Number.isFinite(v.value))continue;const m=/^(\d{4})_(\d{2})_/.exec(String(v.eventId));
  const tm=canonicalTeam("NFL",v.team)??(m?nfl.rosterTeam(m[1],Number(m[2]),String(v.playerId)):null);
  if(!tm){incomplete.add(v.eventId+"|"+v.market);continue;}const k=v.eventId+"|"+v.market+"|"+tm;teamTot.set(k,(teamTot.get(k)??0)+v.value);}
 // ESPN event ids from the nflverse schedule (one file), then one ESPN summary per event needing a zero check.
 const espnOf=new Map(),summaries=new Map();
 if(nflRows.length){try{requests++;const res=await client("https://github.com/nflverse/nfldata/raw/master/data/games.csv",{signal:AbortSignal.timeout(60000)});
  if(res.status===200)for(const x of csv(Buffer.from(await res.arrayBuffer()).toString()))if(x.game_id&&/^\d+$/.test(x.espn??""))espnOf.set(x.game_id,x.espn);}catch{}}
 const summary=async id=>{if(summaries.has(id))return summaries.get(id);let d=null;const e=espnOf.get(id);
  if(e){try{requests++;const res=await client("https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary?event="+e,{signal:AbortSignal.timeout(20000)});if(res.status===200)d=JSON.parse(Buffer.from(await res.arrayBuffer()).toString());}catch{}}
  summaries.set(id,d);return d;};
 for(const r of nflRows)if((NFL_ZERO_MARKETS[r.market]||NFL_KICKING_ZERO.has(r.market))&&nfl.game(r)?.snaps.get(String(r.playerId))?.total>0)await summary(String(r.eventId));
 const nflGame=r=>{const g=nfl.game(r);return g&&{...g,marketFinals:nflFinals.get(String(r.eventId))??new Set(),
  zeroCheck:(row,espnId)=>verifyZero(summaries.get(String(row.eventId)),{market:row.market,team:g.team,espnId,period:row.period,officialTotal:incomplete.has(row.eventId+"|"+row.market)?NaN:teamTot.get(row.eventId+"|"+row.market+"|"+g.team)})};};
 // Complete official NBA boxes (committed official final history): appearance set per game, only when every row is a
 // verified official final with identity verified.
 const boxes=new Map();try{const dir=path.join(root,"research/pickfinder-public-validation-v1/nba-final-history");
  for(const f of fs.readdirSync(dir)){if(!/^[a-f0-9]{64}\.json$/.test(f))continue;let d;try{d=JSON.parse(fs.readFileSync(path.join(dir,f)));}catch{continue;}
   if(d?.kind!=="nba_official_web_final_history_v1"||!Array.isArray(d.rows)||!d.rows.length)continue;
   if(!d.rows.every(p=>p.officialGameFinalVerified===true&&p.identityVerified===true))continue;
   if(!(Date.parse(d.capturedAt)<=t))continue;
   boxes.set(String(d.gameId),{playerIds:new Set(d.rows.filter(p=>p.appeared===true).map(p=>String(p.playerId)))});
   // Name fallback for players missing from the workload archive: the same official, identity-verified final rows.
   // A conflicting name for one id makes it unverified (null), as above.
   for(const p of d.rows){if(!p.player)continue;const id=String(p.playerId);if(!names.has(id)){names.set(id,p.player);continue;}const old=names.get(id);if(old!==null&&canon(old)!==canon(p.player))names.set(id,null);}}}catch{}
 const officialBox=id=>boxes.get(String(id))??boxes.get(String(id).padStart(10,"0"))??null;
 const out=[],counts={},diag={byCohort:{},eventIdShape:{},nbaNotFound:{}};
 // Official NBA injury reports (public league PDFs) for started NBA games whose absent players are unexplained.
 const reports=new Map(),officialFor=new Map();let officialRequests=0;
 try{const N=require("../src/nba-official-injury-report.cjs"),{execFileSync}=require("node:child_process"),os=require("node:os");
  const need=pending.filter(r=>r.sport==="NBA"&&Date.parse(r.startAt??r.identity?.startAt??"")<=t&&(espn.get(String(r.eventId))||officialBox(r.eventId)));
  for(const st of [...new Set(need.map(r=>r.startAt??r.identity?.startAt))].slice(0,40)){
   for(const url of N.candidates(Date.parse(st),8)){if(reports.has(url)){if(reports.get(url)){officialFor.set(st,reports.get(url));break;}continue;}
    if(officialRequests>=120)break;officialRequests++;
    const res=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(20000)}).catch(()=>null);
    if(!res||!res.ok){reports.set(url,null);continue;}
    const b=Buffer.from(await res.arrayBuffer());if(b.subarray(0,4).toString()!=="%PDF"){reports.set(url,null);continue;}
    const f=path.join(os.tmpdir(),"nba-official-"+officialRequests+".pdf");fs.writeFileSync(f,b);
    const parsed={...N.parse(execFileSync("pdftotext",["-layout",f,"-"],{encoding:"utf8",timeout:30000,maxBuffer:16e6})),report:url.split("/").pop(),sha256:require("node:crypto").createHash("sha256").update(b).digest("hex")};
    reports.set(url,parsed);officialFor.set(st,parsed);break;}}
 }catch{}
 const nbaOfficial=(r,nm,team)=>{const o=officialFor.get(r.startAt??r.identity?.startAt);if(!o)return null;
  const hits=o.rows.filter(x=>canon(x.name)===canon(nm)&&(!team||x.team===team));return hits.length===1?{...hits[0],report:o.report,sha256:o.sha256}:null;};
 for(const r of pending){const c=classify(r,{nbaOfficial,nbaOfficialBox:officialBox,nbaGame:id=>espn.get(String(id)),nhlGame:id=>nhl.get(String(id)),nflGame,names,now:t});
  const k=r.sport+":"+(c.status==="pending"?"pending_":c.status+"_")+c.reason;counts[k]=(counts[k]??0)+1;
  if(r.slot===WATCHLIST){watchlist.counts[k]=(watchlist.counts[k]??0)+1;if(c.status!=="pending")watchlist.resolved++;}
  // Counts-only diagnostics: cohort date, event-id shape, whether the event has started, NBA name/team match shape.
  const day=String(r.asOf??"").slice(0,10)||"unknown",started=Date.parse(r.identity?.startAt??r.startAt??"")<=t;
  const dk=r.sport+":"+day+":"+(c.status==="void"?"void":c.reason)+":"+(started?"started":"not_started_or_unknown");diag.byCohort[dk]=(diag.byCohort[dk]??0)+1;
  const shape=r.sport+":"+(/^\d{10}$/.test(String(r.eventId))?"10digit":/^\d+$/.test(String(r.eventId))?"numeric":"other");diag.eventIdShape[shape]=(diag.eventIdShape[shape]??0)+1;
  if(r.sport==="NFL"&&/^nfl_zero_/.test(c.reason)){diag.nflZero??={};const dk=r.market+":"+c.reason+(c.zeroDiff===undefined||c.zeroDiff===null?"":":diff_"+(c.zeroDiff>0?"+":"")+c.zeroDiff);diag.nflZero[dk]=(diag.nflZero[dk]??0)+1;}
  if(c.reason==="nba_not_in_box_or_absence_list"){const g=espn.get(String(r.eventId)),nk=canon(nameOf(r)??names.get(String(r.playerId)));
   const m=g.absences.some(x=>x.nameKey===nk)?"name_in_absences_team_differs":g.players.some(p=>canon(p.name??p.player)===nk)?"name_in_played_id_differs":"name_absent_everywhere";
   const tm=g.absences.concat(g.players).some(x=>x.team===teamOf(r))?"team_code_matches":"team_code_unmatched";diag.nbaNotFound[m+":"+tm]=(diag.nbaNotFound[m+":"+tm]??0)+1;}
  const rule=RULES[r.platform]??RULES.PrizePicks;
  if(c.status==="void")out.push({...r,outcome:"void",settlement:{rule:rule.rule,ruleSource:rule.source,reason:c.reason,...c.evidence,resolvedAt:new Date(t).toISOString()}});
  if(c.status==="settled_zero"&&Number.isFinite(r.line))out.push({...r,outcome:0>r.line?"higher":0<r.line?"lower":"push",actual:0,settlement:{rule:"participated_stat_absent_from_complete_official_final_is_zero",reason:c.reason,...c.evidence,resolvedAt:new Date(t).toISOString()}});}
 let part=null;
 if(out.length){const d=dayClock(t).date;let n=1;while(await a.read(PART+d+"-"+n+".json",{missingOk:true}))n++;
  const bytes=Buffer.from(JSON.stringify({kind:"restricted_participation_settlement_v1",at:new Date(t).toISOString(),grades:out})+"\n");
  await immutable(a,PART+d+"-"+n+".json",bytes);part={key:d+"-"+n,digest:sha(bytes)};}
 return {kind:"public_participation_resolution_receipt_v1",at:new Date(t).toISOString(),pendingExamined:pending.length,voided:out.filter(x=>x.outcome==="void").length,settledZero:out.filter(x=>x.outcome!=="void").length,stillPending:pending.length-out.length,watchlist,counts,diagnostics:diag,part,
  officialRequests:requests,nbaOfficialReportRequests:officialRequests,originalForecastsMutated:false,originalAssessmentsMutated:false,paidRequests:0,rawRowsPublished:0};
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(JSON.stringify({status:"participation_resolution_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={classify,run,nflEvidence,readParticipation,postedRows,canon,PART,csv,RULES,verifyZero,standing,NFL_ZERO_MARKETS,ZERO_VERIFIED};
