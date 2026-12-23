"use strict";
// PrizePicks partner Dota 2 kill offers: exact two-lineup identity and an immutable pregame estimate per original offer.
//
// Team identity comes from independent OpenDota match lineups, not from the partner's team label: on each side at least
// three offered players must have an exact, unique pro name whose latest archived map was for one team, and those players
// must have played one archived map together for it. Both sides must resolve, to different teams. A player outside the
// resolved lineup, with several candidates, or with no recent map stays unbound with a counted reason.
//
// Event proof is NOT available before the start: no authorized source publishes an independent Dota 2 fixture. The offer's
// event id and start therefore come from the platform alone, and every document says so (eventProof.status "pending").
// These documents have their own archive and kind. No grader, qualification reader or publisher accepts them, and the
// Underdog forecast archive and its grade admission are unchanged. They preserve what the model said, and when, so that
// a later independent event and map-order proof can be applied to an estimate that was really made before the start.
//
//  freeze: called by scripts/esports-dota-bindings.cjs with the capture and player directory it already read (no added
//          provider request).
//  audit : read-only replay of archived captures at their own capture clocks; counts only, writes nothing.
const crypto=require("node:crypto"),fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const F=require("../src/esports-dota-forecast.cjs");
const BASE="morning/esports-dota-partner-estimate-v1",KIND="restricted_esports_pregame_estimate_event_pending_v1";
const dt=Date.parse,DAY=86400000,MIN_LEAD=15*60000,MAX_CAPTURE_AGE=30*60000,ACTIVE=90*DAY,MIN_LINEUP=3;
const TIERS=new Set(["standard","goblin","demon"]);
const pos=x=>Number.isSafeInteger(x)&&x>0,text=x=>typeof x==="string"&&x.trim().length>0;
const norm=s=>String(s??"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const bump=(o,k,n=1)=>{o[k]=(o[k]??0)+n;};
const revision=()=>crypto.createHash("sha256").update(Buffer.concat(["src/esports-dota-forecast.cjs","src/esports-fantasy-scoring.cjs","scripts/esports-dota-partner-forecasts.cjs"].map(f=>fs.readFileSync(path.join(__dirname,"..",f))))).digest("hex").slice(0,16);
// Archived maps usable at the clock: finished and observed before it, positive duration, one document per match id, two
// distinct teams with five distinct players each. A match id with two different documents is dropped, not chosen.
function cleanHistory(docs,t){
 const by=new Map(),bad=new Set(),dropped={};
 for(const d of docs??[]){
  const s=dt(d?.startTime),end=s+d?.durationSeconds*1000;
  if(d?.kind!=="opendota_pro_match_v1"||!pos(d.matchId)||!Number.isFinite(s)||!pos(d.durationSeconds)){bump(dropped,"invalid_record");continue;}
  if(!(end<=t)||!(dt(d.observedAt)<=t)||!(end<=dt(d.observedAt))){bump(dropped,"not_finished_and_observed_before_clock");continue;}
  const teams=[d.radiantTeamId,d.direTeamId],ps=d.players;
  if(!teams.every(pos)||teams[0]===teams[1]||!Array.isArray(ps)||ps.length!==10||new Set(ps.map(p=>p?.accountId)).size!==10||
     ps.some(p=>!pos(p?.accountId)||!teams.includes(p.teamId)||!Number.isSafeInteger(p.kills)||p.kills<0)||ps.filter(p=>p.teamId===teams[0]).length!==5){bump(dropped,"incomplete_lineup");continue;}
  const prev=by.get(d.matchId);
  if(prev){if(JSON.stringify(prev)!==JSON.stringify(d))bad.add(d.matchId);bump(dropped,"duplicate_match_id");continue;}
  by.set(d.matchId,d);
 }
 for(const id of bad)by.delete(id);
 return {docs:[...by.values()].sort((a,b)=>dt(a.startTime)-dt(b.startTime)||a.matchId-b.matchId),dropped};
}
// Each account's team on its latest archived map in the last 90 days. Two teams at the same latest start: no team.
function latestTeams(docs,t){
 const out=new Map();
 for(const d of docs){const s=dt(d.startTime);if(t-s>ACTIVE)continue;
  for(const p of d.players){const prev=out.get(p.accountId);
   if(!prev||prev.t<s)out.set(p.accountId,{t:s,teamId:p.teamId});else if(prev.t===s&&prev.teamId!==p.teamId)prev.teamId=null;}}
 return out;
}
const playedTogether=(docs,ids,teamId,t)=>docs.some(d=>t-dt(d.startTime)<=ACTIVE&&[d.radiantTeamId,d.direTeamId].includes(teamId)&&ids.every(id=>d.players.some(p=>p.accountId===id&&p.teamId===teamId)));
// One side: {status,teamId,accounts} where accounts maps a normalized player name to its account id.
function bindSide(names,byName,latest,docs,t){
 const votes=new Map();
 for(const n of names){const teams=new Map();
  for(const id of byName.get(n)??[]){const team=latest.get(id)?.teamId;if(pos(team))(teams.get(team)??teams.set(team,[]).get(team)).push(id);}
  for(const [team,ids] of teams)if(ids.length===1)(votes.get(team)??votes.set(team,new Map()).get(team)).set(n,ids[0]);}
 const strong=[...votes].filter(([,m])=>m.size>=2).sort((a,b)=>b[1].size-a[1].size);
 if(!strong.length||strong[0][1].size<MIN_LINEUP)return {status:"lineup_below_three_players",best:Math.max(0,...[...votes.values()].map(m=>m.size))};
 if(strong.length>1)return {status:"lineup_matches_two_teams"};
 const [teamId,accounts]=strong[0];
 if(!playedTogether(docs,[...accounts.values()],teamId,t))return {status:"lineup_never_played_together"};
 return {status:"bound",teamId,accounts};
}
function bindGames(rows,pros,docs,t){
 const byName=new Map(),latest=latestTeams(docs,t),status={},unbound={},bound=[];
 for(const p of pros??[]){if(!pos(p?.account_id))continue;const k=norm(p.name);if(k)(byName.get(k)??byName.set(k,new Set()).get(k)).add(p.account_id);}
 const games=new Map();for(const r of rows)(games.get(r.providerGameId)??games.set(r.providerGameId,[]).get(r.providerGameId)).push(r);
 for(const rs of games.values()){
  const labels=[...new Set(rs.map(r=>norm(r.team)))];
  if(labels.some(l=>!l)){bump(status,"missing_team_label");continue;}
  if(labels.length!==2){bump(status,labels.length<2?"one_side_offered":"more_than_two_team_labels");continue;}
  // The opponent field can hold the platform's free text in another spelling than the team label, so it is not compared
  // with the other label (replay run 51374254083 rejected all 14 upcoming games at the old combined side check). It must
  // still be one value per side, and not the side's own label. The opponent's identity comes only from the other side's own lineup.
  if(labels.some(l=>{const o=new Set(rs.filter(r=>norm(r.team)===l&&r.opponent!=null).map(r=>norm(r.opponent)));return o.size>1||o.has(l);})){bump(status,"conflicting_opponent_label");continue;}
  if(rs.some(r=>r.opponent!=null&&norm(r.opponent)!==labels.find(l=>l!==norm(r.team))))bump(status,"opponent_label_spelled_differently");
  if(new Set(rs.map(r=>dt(r.eventStartsAt))).size!==1){bump(status,"conflicting_event_start");continue;}
  const sides=labels.map(l=>bindSide([...new Set(rs.filter(r=>norm(r.team)===l).map(r=>norm(r.player)))].filter(Boolean),byName,latest,docs,t));
  const miss=sides.filter(s=>s.status!=="bound");
  if(miss.length){for(const s of miss)bump(status,s.status);(status.bestSideMatches??=[]).push(sides.map(s=>s.accounts?.size??s.best??null));continue;}
  if(sides[0].teamId===sides[1].teamId){bump(status,"same_team_on_both_sides");continue;}
  bump(status,"bound");
  for(const r of rs){const i=labels.indexOf(norm(r.team)),id=sides[i].accounts.get(norm(r.player));
   if(!id){const ids=[...(byName.get(norm(r.player))??[])];
    bump(unbound,!ids.length?"no_pro_player_with_exact_name":!ids.some(x=>latest.has(x))?"no_map_in_90_days":ids.length>1?"ambiguous_name_outside_lineup":"latest_map_for_another_team");continue;}
   bound.push({row:r,accountId:id,teamId:sides[i].teamId,opponentTeamId:sides[1-i].teamId,lineupPlayers:[sides[i].accounts.size,sides[1-i].accounts.size]});}
 }
 return {games:games.size,status,unbound,bound};
}
// Original offer fields this estimate depends on. Anything missing is counted, never filled in.
function supported(rows,t){
 const c={offers:rows.length,unsupportedStat:0,invalidOffer:0,startedOrTooClose:0},out=[];
 for(const r of rows){
  if(r?.stat!=="kills"){c.unsupportedStat++;continue;}
  if(![r.projectionId,r.player,r.team,r.market].every(text)||!(text(r.providerGameId)||pos(r.providerGameId))||!TIERS.has(r.tier)||!Number.isFinite(r.line)||r.line<0||
     !Array.isArray(r.maps)||!r.maps.length||!r.maps.every(pos)||new Set(r.maps).size!==r.maps.length||!Number.isFinite(dt(r.eventStartsAt))){c.invalidOffer++;continue;}
  if(!(dt(r.eventStartsAt)>t+MIN_LEAD)){c.startedOrTooClose++;continue;}
  out.push(r);
 }
 return {counts:c,offers:out};
}
const signature=r=>sha(Buffer.from(JSON.stringify([r.projectionId,String(r.providerGameId),norm(r.player),r.market,r.maps,r.line,r.tier,r.eventStartsAt]))).slice(0,32);
function captureOf(raw,key){
 if(!/^morning\/esports-partner-offers-v1\/\d{4}-\d{2}-\d{2}\/\d{4}-DOTA2\.json$/.test(key??""))throw Error("invalid_capture_key");
 const cap=JSON.parse(raw.toString());
 if(cap.kind!=="restricted_partner_esports_offer_capture_v1"||cap.title!=="DOTA2"||cap.originalPlatformOffers!==true||!Array.isArray(cap.rows)||!Number.isFinite(dt(cap.capturedAt)))throw Error("capture_contract");
 return cap;
}
function estimate(bindings,docs,t,capturedAt){
 const fit=F.fit(F.mapRows(docs,t),"kills"),rows=[];let insufficientHistory=0;
 for(const b of bindings){const r=b.row,q={maps:r.maps,line:r.line,beforeMs:t},f=fit&&F.forecast(fit,b.accountId,q);
  if(!f){insufficientHistory++;continue;}
  rows.push({offerId:r.projectionId,providerEventId:String(r.providerGameId),providerPlayerId:r.providerPlayerId??null,market:"kills",sourceMarket:r.market,maps:r.maps,line:r.line,tier:r.tier,
   offeredWagerTypes:r.offeredWagerTypes??null,startAt:r.eventStartsAt,lineUpdatedAt:r.lineUpdatedAt??null,sourceTeam:r.team,sourceOpponent:r.opponent??null,observedAt:capturedAt,accountId:b.accountId,teamId:b.teamId,opponentTeamId:b.opponentTeamId,
   lineupPlayers:b.lineupPlayers,...f,historicalFrequency:F.historicalFrequency(fit,b.accountId,q)});}
 return {rows,insufficientHistory,fit:fit&&{rho:fit.rho,rhoPairs:fit.rhoPairs,dispersion:fit.disp}};
}
async function appendIndex(a,entry){
 const bytes=Buffer.from(JSON.stringify(entry)+"\n");
 for(let n=1;;n++){const k=BASE+"/index/"+n+".json";if(await a.read(k,{missingOk:true}))continue;
  // Two workflows can append at once: a lost race moves on to the next number.
  await a.putIfAbsent(k,bytes);const got=await a.read(k);if(Buffer.from(got).equals(bytes))return n;}
}
async function freeze(a,{raw,captureKey,pros,readHistory=()=>require("./collect-opendota-pro-history.cjs").readAll(a),now=()=>new Date()}){
 const cap=captureOf(raw,captureKey),t0=now().getTime(),out={status:"nothing_to_freeze",eventProof:"pending",written:0};
 const s=supported(cap.rows,t0);out.offers=s.counts;
 if(!(dt(cap.capturedAt)<=t0&&t0-dt(cap.capturedAt)<=MAX_CAPTURE_AGE))return {...out,status:"capture_not_current"};
 const fresh=[];out.alreadyFrozen=0;
 for(const r of s.offers){if(await a.read(BASE+"/offers/"+signature(r)+".json",{missingOk:true}))out.alreadyFrozen++;else fresh.push(r);}
 if(!fresh.length)return out;// before the history read, which takes over a minute
 const history=await readHistory(),t=now().getTime(),h=cleanHistory(history,t);
 out.history={maps:h.docs.length,dropped:h.dropped};
 // Sides are resolved from the whole board, so an already frozen teammate still counts toward the lineup.
 const b=bindGames(supported(cap.rows,t).offers,pros,h.docs,t),want=new Set(fresh.map(signature));
 out.games=b.games;out.binding=b.status;out.unbound=b.unbound;
 const e=estimate(b.bound.filter(x=>want.has(signature(x.row))),h.docs,t,cap.capturedAt);
 out.insufficientHistory=e.insufficientHistory;out.estimates=e.rows.length;if(!e.rows.length)return out;
 const doc={kind:KIND,sport:"DOTA2",platform:"PrizePicks",source:"partner-api.prizepicks.com",captureKey,captureSha256:sha(raw),capturedAt:cap.capturedAt,estimatedAt:new Date(t).toISOString(),modelRevision:revision(),
  identityRule:"exact pro name; at least three offered players per side whose latest OpenDota map was for one team and who played together; both sides resolved",
  eventProof:{status:"pending",reason:"event id and start are the platform's own; no independent pregame fixture source is authorized",requiredBeforeGrading:["independent series between the two teams at the offered start","independent map order","final result"]},
  features:{kills:e.fit,historyMaps:h.docs.length},rows:e.rows};
 const bytes=Buffer.from(JSON.stringify(doc)+"\n"),key=BASE+"/"+cap.capturedAt.slice(0,10)+"/DOTA2-"+sha(bytes).slice(0,24)+".json";
 await immutable(a,key,bytes);const readbackAt=now().getTime();
 out.prospective=e.rows.filter(r=>dt(r.startAt)>readbackAt+MIN_LEAD).length;out.late=e.rows.length-out.prospective;
 out.indexPart=await appendIndex(a,{key,at:new Date(readbackAt).toISOString()});
 for(const x of b.bound){const g=signature(x.row);if(want.has(g)&&e.rows.some(r=>r.offerId===x.row.projectionId&&r.line===x.row.line&&r.tier===x.row.tier))
  await a.putIfAbsent(BASE+"/offers/"+g+".json",Buffer.from(JSON.stringify({key})+"\n"));}
 return {...out,status:"frozen_immutable_readback_verified",written:1,digest:sha(bytes),readbackAt:new Date(readbackAt).toISOString()};
}
// Read-only replay. laterSeries: bound games whose two resolved teams really met in an archived map from 30 minutes before
// to 4 hours after the offered start. It checks the lineup rule only; it is not grading evidence.
async function audit(a,keys,pros,{readHistory=()=>require("./collect-opendota-pro-history.cjs").readAll(a)}={}){
 const history=await readHistory(),captures=[];
 for(const key of keys){const raw=await a.read(key,{missingOk:true});if(!raw){captures.push({status:"capture_missing"});continue;}
  const cap=captureOf(raw,key),t=dt(cap.capturedAt),h=cleanHistory(history,t),s=supported(cap.rows,t),b=bindGames(s.offers,pros,h.docs,t),e=estimate(b.bound,h.docs,t,cap.capturedAt),games=new Map(b.bound.map(x=>[x.row.providerGameId,x]));
  const met=[...games.values()].filter(x=>history.some(d=>[d?.radiantTeamId,d?.direTeamId].includes(x.teamId)&&[d.radiantTeamId,d.direTeamId].includes(x.opponentTeamId)&&dt(d.startTime)>=dt(x.row.eventStartsAt)-30*60000&&dt(d.startTime)<=dt(x.row.eventStartsAt)+4*3600000)).length;
  captures.push({capturedAt:cap.capturedAt,offers:s.counts,historyMaps:h.docs.length,historyDropped:h.dropped,games:b.games,binding:b.status,unbound:b.unbound,boundOffers:b.bound.length,estimates:e.rows.length,insufficientHistory:e.insufficientHistory,laterSeries:met});}
 return {kind:"esports_dota_partner_audit_v1",captures,written:0,namesPrinted:0,paidRequests:0};
}
if(require.main===module)(async()=>{
 const keys=String(process.argv[3]??"").split(",").map(x=>x.trim()).filter(Boolean);
 if(process.argv[2]!=="audit"||!keys.length||keys.length>10)throw Error("invalid_arguments");
 const r=await fetch("https://api.opendota.com/api/proPlayers",{headers:{Accept:"application/json","User-Agent":"independent-esports-research/1.0"},signal:AbortSignal.timeout(30000)});
 const pros=r.ok?await r.json():null;if(!Array.isArray(pros))throw Error("pro_players_unavailable");
 console.log(JSON.stringify(await audit(archiveFrom(process.env),keys,pros)));
})().catch(e=>{console.error(JSON.stringify({status:"dota_partner_audit_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={BASE,KIND,cleanHistory,latestTeams,bindSide,bindGames,supported,signature,freeze,audit};
