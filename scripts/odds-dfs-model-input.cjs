"use strict";
// Research-only bridge: never inserts provider-labelled rows into the native-offer freeze ledger.
const {immutable,sha}=require("./morning-board-identity-join.cjs");
const {load:history,EXTRA,RULE_AT}=require("./dfs-research-history.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {isSport,lineHistoryFeatures,mass,MODEL}=require("../src/morning-paper-calibration.cjs");
const dt=Date.parse,norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const markets={NBA:{points:"points",points_q1:"points_q1",rebounds_q1:"rebounds_q1",assists_q1:"assists_q1",rebounds:"rebounds",assists:"assists",threes:"threePointersMade",threes_attempts:"threePointersAttempted",field_goals:"fieldGoalsMade",field_goals_attempted:"fieldGoalsAttempted",frees_made:"freeThrowsMade",frees_attempts:"freeThrowsAttempted",twos:"twoPointersMade",twos_attempts:"twoPointersAttempted",blocks_steals:"blocksSteals",blocks:"blocks",steals:"steals",turnovers:"turnovers",points_rebounds_assists:"pra",points_rebounds:"pr",points_assists:"pa",rebounds_assists:"ra"},NHL:{points:"points",goals:"goals",assists:"assists",shots_on_goal:"sog",blocked_shots:"blockedShots",hits:"hits",total_saves:"saves",faceoffs_won:"faceoffsWon",power_play_points:"powerPlayPoints"},NFL:{solo_tackles:"solo_tackles",defensive_interceptions:"defensive_interceptions",sacks:"sacksHalfUnits",pass_yds:"passing_yards",pass_yds_q1:"passing_yards_q1",rush_yds_q1:"rushing_yards_q1",reception_yds_q1:"receiving_yards_q1",pass_longest_completion:"pass_longest",rush_longest:"rush_longest",reception_longest:"reception_longest",pass_attempts:"passing_attempts",pass_completions:"passing_completions",pass_tds:"passing_touchdowns",pass_interceptions:"interceptions_thrown",rush_yds:"rushing_yards",rush_attempts:"rushing_attempts",reception_yds:"receiving_yards",receptions:"receptions",reception_tds:"receiving_touchdowns",rush_tds:"rushing_touchdowns",field_goals:"fg_made",kicking_points:"kicking_points",pats:"pat_made",pass_rush_yds:"pass_rush_yards",rush_reception_yds:"rush_receive_yards",pass_rush_reception_yds:"pass_rush_receive_yards",rush_reception_tds:"rush_receive_tds",pass_rush_reception_tds:"pass_rush_receive_tds"}};
const SUMS={pass_rush_yards:["passing_yards","rushing_yards"],rush_receive_yards:["rushing_yards","receiving_yards"],pass_rush_receive_yards:["passing_yards","rushing_yards","receiving_yards"],rush_receive_tds:["rushing_touchdowns","receiving_touchdowns"],pass_rush_receive_tds:["passing_touchdowns","rushing_touchdowns","receiving_touchdowns"]};
function mapMarket(s,k,book){const label=String(k).replace(/^player_/,"").replace(/_alternate(?=_q1$)/,"").replace(/_alternate$/,"");if(s==="NBA"&&label==="fantasy_points"&&["prizepicks","underdog"].includes(book))return "fantasyTenths";if(s==="NFL"&&book==="underdog"&&label==="assists")return "def_tackle_assists";if(s==="NFL"&&book==="underdog"&&label==="tackles_assists")return "soloPlusAssists";const m=markets[s]?.[label];return isSport(s,m)||EXTRA[s]?.includes(m)||s==="NFL"&&Object.hasOwn(SUMS,m??"")?m:null;}
function matchEvent(doc,sport,events,{allowLaterIdentity=false,identityCutoff=doc.observedAt}={}){
 const e=doc.event,alias=(t,n)=>[t.code,...(t.aliases??[])].some(x=>norm(x)===norm(n));
 const matched=events.filter(x=>{const h=x.teams?.filter(t=>alias(t,e.home_team))??[],a=x.teams?.filter(t=>alias(t,e.away_team))??[];const directed=h[0]?.homeAway==="home"&&a[0]?.homeAway==="away";const offset=Math.abs(dt(x.startAt)-dt(e.commence_time));const cutoff=Math.min(dt(x.startAt),dt(e.commence_time));const later=dt(x.observedAt)>dt(doc.observedAt);return x.sport===sport&&x.teams?.length===2&&h.length===1&&a.length===1&&h[0].code!==a[0].code&&(!h[0].homeAway||directed)&&Number.isFinite(offset)&&(offset===0||directed&&offset<=30*60000)&&dt(x.observedAt)<=dt(identityCutoff)&&dt(x.observedAt)<cutoff-900000&&(!later||allowLaterIdentity&&Array.isArray(x.identityProofs)&&x.identityProofs.length>=2&&x.identityProofs.every(p=>/^[a-f0-9]{64}$/.test(p)));});
 return matched.length===1?matched[0]:null;
}
function withSums(hist){
 const groups=new Map();for(const h of hist)if(h.sport==="NFL"&&h.officialFinal===true&&Number.isSafeInteger(h.value)){const key=JSON.stringify([h.playerId,h.eventId,h.startAt,h.availableAt]),g=groups.get(key)??new Map();if(!g.has(h.market))g.set(h.market,h);else if(!g.get(h.market)||g.get(h.market).value!==h.value)g.set(h.market,null);groups.set(key,g);}
 const out=[...hist];for(const g of groups.values()){const a=g.get("solo_tackles"),b=g.get("def_tackle_assists");if(a&&b&&a.participationBasis==="positive_reconciled_defensive_action"&&b.participationBasis===a.participationBasis&&a.team===b.team&&a.opponent===b.opponent&&a.season===b.season&&a.value>=0&&b.value>=0)out.push({...a,market:"soloPlusAssists",value:a.value+b.value,availableAt:new Date(Math.max(dt(a.availableAt),dt(RULE_AT))).toISOString(),componentMarkets:["solo_tackles","def_tackle_assists"]});}for(const g of groups.values())for(const [market,parts] of Object.entries(SUMS)){if(!parts.every(k=>g.get(k)))continue;const rs=parts.map(k=>g.get(k));if(rs.some(r=>r.opponent!==rs[0].opponent||r.season!==rs[0].season))continue;out.push({...rs[0],market,value:rs.reduce((n,r)=>n+r.value,0),workload:null,componentMarkets:parts});}return out;
}
function historyContext(ordered,line,opponent){
 const stats=a=>({n:a.length,higher:a.filter(x=>x.value>line).length,tie:a.filter(x=>x.value===line).length,lower:a.filter(x=>x.value<line).length});
 const recent=ordered.slice(0,5).filter(x=>Number.isFinite(x.workload?.value)&&x.workload?.unit);const units=new Set(recent.map(x=>x.workload.unit));
 return {headToHead:stats(ordered.filter(x=>x.opponent===opponent)),seasons:Object.fromEntries([...new Set(ordered.map(x=>x.season).filter(x=>x!=null))].map(y=>[y,stats(ordered.filter(x=>x.season===y))])),recentRecordedWorkload:recent.length&&units.size===1?{sample:recent.length,unit:recent[0].workload.unit,average:recent.reduce((n,x)=>n+x.workload.value,0)/recent.length}:null,confirmedPregameWorkload:false};
}
function evaluate(doc,sport,events,hist,options={}){
 const counts={},rows=[],event=matchEvent(doc,sport,events,options),at=dt(doc.observedAt),skip=k=>counts[k]=(counts[k]??0)+1;
 const index=new Map();if(event)for(const h of withSums(hist.filter(h=>h.sport===sport))){const k=JSON.stringify([h.sport,h.market,String(h.playerId)]);if(!index.has(k))index.set(k,[]);index.get(k).push(h);}
 for(const r of doc.rows){
  const before=rows.length;let aliasUsed=false;
  const market=mapMarket(sport,r.market,r.book);
  if(!market){skip("market_or_segment_unmapped");counts.unmappedByMarket??={};const k=/^player_[a-z0-9_]{1,90}$/.test(r.market)?r.market:"unknown";counts.unmappedByMarket[k]=(counts.unmappedByMarket[k]??0)+1;continue;}
  if(["fantasyTenths","def_tackle_assists","soloPlusAssists"].includes(market)&&at<dt(RULE_AT)){skip("scoring_rule_not_verified_at_capture");continue;}
  if(!event){skip("independent_event_not_matched");continue;}
  let playerEvent=event,candidates=event.roster.filter(p=>norm(p.name)===norm(r.player));
  // An incomplete original roster must not prevent a later independently verified pregame identity join.
  // No fuzzy names, no override of conflicting candidates, no promotion or backdating.
  const supplement=options.laterEvent;
  if(sport==="NBA"&&!candidates.length&&supplement&&String(supplement.eventId)===String(event.eventId)&&dt(supplement.startAt)===dt(event.startAt)&&dt(supplement.observedAt)>at&&
    new Set(supplement.identityProofs??[]).size>=2&&matchEvent(doc,sport,[supplement],{allowLaterIdentity:true,identityCutoff:options.identityCutoff})===supplement&&
    event.teams.every(t=>supplement.teams.some(x=>x.code===t.code&&x.homeAway===t.homeAway))){
   candidates=supplement.roster.filter(p=>norm(p.name)===norm(r.player));playerEvent=supplement;
  }
  if(sport==="NBA"&&!candidates.length){
   // Explicit evidence-backed alias bound to one stable roster playerId; never a name-similarity match.
   const hit=require("./nba-player-alias-registry.cjs").lookup(sport,r.player,at,{laterPath:options.allowLaterIdentity===true||!!options.laterEvent});
   const byId=hit?playerEvent.roster.filter(p=>String(p.playerId)===hit.playerId):[];
   if(byId.length===1){candidates=byId;aliasUsed=true;}
  }
  const ids=new Set(candidates.map(p=>JSON.stringify([p.playerId,p.team])));
  if(ids.size!==1){skip("independent_player_not_matched");continue;}
  const p=candidates[0],opponent=event.teams.find(t=>t.code!==p.team)?.code;
  if(!opponent||!event.teams.some(t=>t.code===p.team)||!Number.isFinite(r.line)||!(market==="fantasyTenths"?Math.abs(r.line*10-Math.round(r.line*10))<1e-7:Number.isInteger(r.line*2))||!(dt(r.sourceUpdatedAt)<=at&&at-dt(r.sourceUpdatedAt)<=1800000&&at<Math.min(dt(event.startAt),dt(doc.event.commence_time))-900000)){skip("scope_or_clock_unverified");continue;}
  const by=new Map();
  for(const h of index.get(JSON.stringify([sport,market,String(p.playerId)]))??[])if(String(h.eventId)!==String(event.eventId)&&h.officialFinal===true&&Number.isSafeInteger(h.value)&&dt(h.startAt)<dt(h.availableAt)&&dt(h.availableAt)<=at){
   const k=String(h.eventId),old=by.get(k);if(!by.has(k))by.set(k,h);else if(!old||old.value!==h.value||old.startAt!==h.startAt)by.set(k,null);
  }
  const ordered=[...by.values()].filter(Boolean).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
  if(ordered.length<7){skip("insufficient_prior_appearances");continue;}
  const scale=market==="sacksHalfUnits"?2:market==="fantasyTenths"?10:1,statLine=market==="fantasyTenths"?Math.round(r.line*scale):r.line*scale;
  const lineHistory=lineHistoryFeatures(ordered,statLine),weighted=mass(lineHistory.modelLast20,ordered.slice(0,20),statLine);
  rows.push({providerEventId:doc.event.id,nativeEventId:event.eventId,nativePlayerId:p.playerId,team:p.team,opponent,sport,startAt:event.startAt,position:p.position??null,book:r.book,sourceMarket:r.market,market,period:market.endsWith("_q1")?"q1":"full_game",line:r.line,statLine,statScale:scale,side:r.side,indicativePrice:r.price,providerMultiplier:r.multiplier,sourceUpdatedAt:r.sourceUpdatedAt,observedAt:doc.observedAt,identityEvidenceAt:playerEvent.observedAt,identityEvidenceAfterCapture:dt(playerEvent.observedAt)>at,identityProofs:playerEvent.identityProofs??[],model:MODEL,lineHistory,historyContext:historyContext(ordered,statLine,opponent),shadowProbability:weighted,originalOfferId:null,tierVerified:false,modelApproved:false,prospectiveFreeze:false});
  if(aliasUsed&&rows.length>before){rows[rows.length-1].identityBasis="verified_alias_registry";counts.aliasRecovered=(counts.aliasRecovered??0)+1;}
 }
 return {rows,counts,eventMatched:!!event,identityEvidenceAfterCapture:!!event&&(dt(event.observedAt)>at||rows.some(r=>r.identityEvidenceAfterCapture))};
}
async function integrate(report,a,{identities=async (at,sport)=>(await require("./current-independent-identity.cjs").asOfIdentity(a,at,{local:()=>build(ROOT,at,{sport}).events})).events,prior=(at,sport)=>loadHistory(ROOT,at,sport,sport==="NFL"?{oneCutoff:true}:{}),loadHistory=history,laterEvents=[],identityCutoff=null,prospective=null}={}){
 const out={status:"source_research_evaluated",modelApproved:false,prospectiveFreeze:false,rawRowsPublished:0,events:[]};
 // Keep at most one event history and do not load it at all without an independent event match.
 // Each event is read once at its own clock, so repeated NFL archive rows are not needed (they filled a 4 GB heap).
 for(const e of report.events??[]){
  if(!e.archiveReadbackVerified)continue;
  const lane=report.archiveLane??"odds-dfs";if(!["odds-dfs","odds-dfs-scheduled"].includes(lane)&&!(report.trigger==="workflow_dispatch"&&/^odds-dfs-nba-manual-\d+$/.test(lane)&&e.sport==="NBA"))throw Error("unknown_archive_lane");
  const root=["morning",report.date,report.targetSlot,lane,e.sport,e.eventId].join("/");
  try{
   const b=await a.read(root+".json"),p=JSON.parse(await a.read(root+"-receipt.json")),d=JSON.parse(b);
   if(sha(b)!==p.sha256||p.sha256!==e.sha256||p.runId!==e.runId&&e.runId!==undefined||p.eventId!==e.eventId||d.kind!=="restricted_odds_dfs_event_v1"||d.source!=="The Odds API"||d.event?.id!==e.eventId||d.date!==report.date||d.targetSlot!==report.targetSlot||d.rows?.length!==p.rows||d.observedAt!==p.observedAt||!(dt(d.observedAt)<=dt(p.readbackAt)&&dt(p.readbackAt)<dt(d.event.commence_time)))throw Error("archive_contract");
   const originalEvents=await identities(d.observedAt,e.sport);
   const original=matchEvent(d,e.sport,originalEvents),laterOptions={allowLaterIdentity:true,identityCutoff:identityCutoff??d.observedAt};
   const later=matchEvent(d,e.sport,laterEvents,laterOptions);
   const hist=original||later?await prior(d.observedAt,e.sport):[];
   const r=original?evaluate(d,e.sport,originalEvents,hist,{laterEvent:later,identityCutoff:laterOptions.identityCutoff}):evaluate(d,e.sport,laterEvents,hist,laterOptions);
   const contextCounts=await require("./odds-dfs-context-features.cjs").attach(a,{sport:e.sport,date:report.date,observedAt:d.observedAt},r.rows,original?originalEvents:laterEvents,hist);
   const derivative=Buffer.from(JSON.stringify({kind:"restricted_odds_dfs_threshold_research_v1",sourceDigest:e.sha256,asOf:d.observedAt,computedAfterObservation:true,prospectiveFreeze:false,modelApproved:false,rows:r.rows})+"\n"),digest=sha(derivative);
   await immutable(a,root+"-research-"+digest+".json",derivative);
   const thresholdFreeze=prospective&&e.sport==="NBA"&&original&&report.scheduledCaptureVerified===true&&lane==="odds-dfs-scheduled"?await require("./odds-dfs-prospective-ledger.cjs").retain(a,d,evaluate(d,e.sport,originalEvents,hist).rows,e.sha256,{...prospective,sourceReceipt:p}).catch(()=>({status:"threshold_archive_unverified",rows:0})):null;
   const nativeCorroboration=e.sport==="NBA"&&lane==="odds-dfs-scheduled"?await require("./nba-native-offer-corroboration.cjs").verify(a,report.date,report.targetSlot,new Date().toISOString(),r.rows):null;
   out.events.push({sport:e.sport,sourceDigest:e.sha256,derivativeDigest:digest,thresholdFreeze,nativeCorroboration,archiveReadbackVerified:true,sourceRows:d.rows.length,researchRows:r.rows.length,eventMatched:r.eventMatched,identityEvidenceAfterCapture:r.identityEvidenceAfterCapture,contextCounts,excluded:r.counts});
  }catch{out.events.push({sport:e.sport,status:"source_or_independent_context_unverified",researchRows:0});}
 }
 out.researchRows=out.events.reduce((n,e)=>n+e.researchRows,0);return out;
}
module.exports={mapMarket,matchEvent,evaluate,integrate,withSums,historyContext};
