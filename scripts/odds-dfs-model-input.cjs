"use strict";
// Research-only bridge: never inserts provider-labelled rows into the native-offer freeze ledger.
const {immutable,sha}=require("./morning-board-identity-join.cjs");
const {history}=require("./morning-paper-research.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {isSport,lineHistoryFeatures,mass,MODEL}=require("../src/morning-paper-calibration.cjs");
const dt=Date.parse,norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const markets={NBA:{points:"points",rebounds:"rebounds",assists:"assists",threes:"threePointersMade",blocks:"blocks",steals:"steals",turnovers:"turnovers",points_rebounds_assists:"pra",points_rebounds:"pr",points_assists:"pa",rebounds_assists:"ra"},NHL:{points:"points",goals:"goals",assists:"assists",shots_on_goal:"sog",blocked_shots:"blockedShots",hits:"hits",total_saves:"saves"},NFL:{pass_yds:"passing_yards",pass_attempts:"passing_attempts",pass_completions:"passing_completions",pass_tds:"passing_touchdowns",pass_interceptions:"interceptions_thrown",rush_yds:"rushing_yards",rush_attempts:"rushing_attempts",reception_yds:"receiving_yards",receptions:"receptions",reception_tds:"receiving_touchdowns",rush_tds:"rushing_touchdowns",field_goals:"fg_made",kicking_points:"kicking_points"}};
function mapMarket(s,k){const m=markets[s]?.[String(k).replace(/^player_/,"").replace(/_alternate$/,"")];return isSport(s,m)?m:null;}
function matchEvent(doc,sport,events){
 const e=doc.event,alias=(t,n)=>[t.code,...(t.aliases??[])].some(x=>norm(x)===norm(n));
 const matched=events.filter(x=>x.sport===sport&&dt(x.startAt)===dt(e.commence_time)&&dt(x.observedAt)<=dt(doc.observedAt)&&x.teams?.length===2&&x.teams.some(t=>alias(t,e.home_team))&&x.teams.some(t=>alias(t,e.away_team))&&x.teams.find(t=>alias(t,e.home_team))?.code!==x.teams.find(t=>alias(t,e.away_team))?.code);
 return matched.length===1?matched[0]:null;
}
function evaluate(doc,sport,events,hist){
 const counts={},rows=[],event=matchEvent(doc,sport,events),at=dt(doc.observedAt),skip=k=>counts[k]=(counts[k]??0)+1;
 for(const r of doc.rows){
  const market=mapMarket(sport,r.market);
  if(!market){skip("market_or_segment_unmapped");continue;}
  if(!event){skip("independent_event_not_matched");continue;}
  const candidates=event.roster.filter(p=>norm(p.name)===norm(r.player)),ids=new Set(candidates.map(p=>JSON.stringify([p.playerId,p.team])));
  if(ids.size!==1){skip("independent_player_not_matched");continue;}
  const p=candidates[0],opponent=event.teams.find(t=>t.code!==p.team)?.code;
  if(!opponent||!event.teams.some(t=>t.code===p.team)||!Number.isFinite(r.line)||!Number.isInteger(r.line*2)||!(dt(r.sourceUpdatedAt)<=at&&at-dt(r.sourceUpdatedAt)<=1800000&&at<dt(event.startAt)-900000)){skip("scope_or_clock_unverified");continue;}
  const by=new Map();
  for(const h of hist)if(h.sport===sport&&h.market===market&&String(h.playerId)===String(p.playerId)&&String(h.eventId)!==String(event.eventId)&&h.officialFinal===true&&Number.isSafeInteger(h.value)&&dt(h.startAt)<dt(h.availableAt)&&dt(h.availableAt)<=at){
   const k=String(h.eventId),old=by.get(k);if(!by.has(k))by.set(k,h);else if(!old||old.value!==h.value||old.startAt!==h.startAt)by.set(k,null);
  }
  const ordered=[...by.values()].filter(Boolean).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
  if(ordered.length<7){skip("insufficient_prior_appearances");continue;}
  const lineHistory=lineHistoryFeatures(ordered,r.line),weighted=mass(lineHistory.modelLast20,ordered.slice(0,20),r.line);
  rows.push({providerEventId:doc.event.id,nativeEventId:event.eventId,nativePlayerId:p.playerId,team:p.team,opponent,book:r.book,sourceMarket:r.market,market,period:"full_game",line:r.line,side:r.side,indicativePrice:r.price,providerMultiplier:r.multiplier,sourceUpdatedAt:r.sourceUpdatedAt,observedAt:doc.observedAt,model:MODEL,lineHistory,shadowProbability:weighted,originalOfferId:null,tierVerified:false,modelApproved:false,prospectiveFreeze:false});
 }
 return {rows,counts};
}
async function integrate(report,a,{identities=at=>build(ROOT,at).events,prior=at=>history(ROOT,at)}={}){
 const out={status:"source_research_evaluated",modelApproved:false,prospectiveFreeze:false,rawRowsPublished:0,events:[]},cache=new Map();
 for(const e of report.events??[]){
  if(!e.archiveReadbackVerified)continue;
  const lane=report.archiveLane??"odds-dfs";if(!["odds-dfs","odds-dfs-scheduled"].includes(lane))throw Error("unknown_archive_lane");
  const root=["morning",report.date,report.targetSlot,lane,e.sport,e.eventId].join("/");
  try{
   const b=await a.read(root+".json"),p=JSON.parse(await a.read(root+"-receipt.json")),d=JSON.parse(b);
   if(sha(b)!==p.sha256||p.sha256!==e.sha256||p.eventId!==e.eventId||d.kind!=="restricted_odds_dfs_event_v1"||d.source!=="The Odds API"||d.event?.id!==e.eventId||d.date!==report.date||d.targetSlot!==report.targetSlot||d.rows?.length!==p.rows||d.observedAt!==p.observedAt||!(dt(d.observedAt)<=dt(p.readbackAt)&&dt(p.readbackAt)<dt(d.event.commence_time)))throw Error("archive_contract");
   if(!cache.has(d.observedAt))cache.set(d.observedAt,{events:identities(d.observedAt),hist:prior(d.observedAt)});
   const c=cache.get(d.observedAt),r=evaluate(d,e.sport,c.events,c.hist);
   const derivative=Buffer.from(JSON.stringify({kind:"restricted_odds_dfs_threshold_research_v1",sourceDigest:e.sha256,asOf:d.observedAt,computedAfterObservation:true,prospectiveFreeze:false,modelApproved:false,rows:r.rows})+"\n"),digest=sha(derivative);
   await immutable(a,root+"-research-"+digest+".json",derivative);
   out.events.push({sport:e.sport,sourceDigest:e.sha256,derivativeDigest:digest,archiveReadbackVerified:true,sourceRows:d.rows.length,researchRows:r.rows.length,excluded:r.counts});
  }catch{out.events.push({sport:e.sport,status:"source_or_independent_context_unverified",researchRows:0});}
 }
 out.researchRows=out.events.reduce((n,e)=>n+e.researchRows,0);return out;
}
module.exports={mapMarket,matchEvent,evaluate,integrate};
