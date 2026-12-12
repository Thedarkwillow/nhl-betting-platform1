"use strict";
// Persistent RESTRICTED esports offer binding manifests (RP-ESPORTS-BINDING-90). Writes only unambiguous bindings,
// immutable, to R2; prints counts only (no names). Identity sources:
//  CS2  : BreakingPoint upcoming match (both team labels match one match within 90 minutes) and the player tag seen on
//         exactly one of its teams in archived BreakingPoint history. BreakingPoint CS2 player statistics are
//         placeholders (quarantined), so these bindings establish identity only; grading needs a valid independent
//         source and stays unavailable until one exists.
//  DOTA2: OpenDota pro player directory (exactly one pro whose name matches the player label and whose team name
//         matches one side of the matchup) and OpenDota team directory for the opponent. Results come from OpenDota
//         matches between the two team ids after the offer start, map order by start time (post-hoc, exact listed maps).
// Never guess: ambiguous or missing evidence leaves the offer unbound with a counted reason.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {teamNames,norm}=require("./esports-breakingpoint-binding-dryrun.cjs");
const dt=Date.parse,BASE="morning/esports-binding-v1",BP_CS2="morning/esports-breakingpoint-cs2-v1";
const ORIGIN="https://www.breakingpoint.gg",OD="https://api.opendota.com/api",UA="nhl-betting-platform1-research/1.0 (owner-permitted statistics research)";
// Scope from the offer's own native labels (deterministic), so boards captured before a scope was supported bind too.
const scopeOf=(sport,r)=>r.scope??require("../src/underdog-original-market-scope.cjs").originalScope(sport,r.native?.sourceMarket,r.native?.displayMarket);
const offerOf=(r,observedAt,sport)=>{r={...r,scope:scopeOf(sport,r)};return {offerId:r.offerId??null,providerEventId:r.providerEventId??null,providerPlayerId:r.providerPlayerId??null,market:r.scope?.market??null,
 maps:r.scope?.maps??null,period:r.scope?.period??null,formula:r.scope?.formula??null,threshold:r.native?.threshold??null,startAt:r.native?.startAt??null,observedAt,
 playerLabel:r.native?.player??null,matchup:r.native?.matchup??null,...underdogTier(r.native)};};
// Underdog line variant from the native selections: both sides at payout multiplier 1 on a balanced line is Standard;
// any other priced two-sided line is an Underdog alternate; one-sided or unpriced lines are labelled as such. The
// multipliers are kept so research and grading score each variant separately and never pool it with Standard.
function underdogTier(n){
 const sides=Array.isArray(n?.sides)?n.sides:[],m={};
 for(const x of sides)if(["higher","lower"].includes(x?.side)&&typeof x.payoutMultiplier==="number"&&Number.isFinite(x.payoutMultiplier)&&x.payoutMultiplier>0)m[x.side]=x.payoutMultiplier;
 const priced=Object.keys(m).length,tier=!sides.length||priced!==sides.length?"Underdog unpriced":priced===1?"Underdog one-sided":
  n?.lineType==="balanced"&&m.higher===1&&m.lower===1?"Standard":"Underdog alternate";
 return {tier,variant:{lineType:typeof n?.lineType==="string"?n.lineType:null,multipliers:m}};
}
// CS2: pure binder returning records and counts.
function bindCs2(offers,upcoming,rosters){
 const c={offers:offers.length,noScope:0,noMatchupLabel:0,noEvent:0,ambiguousEvent:0,noRoster:0,playerNotOnRoster:0,ambiguousPlayer:0,bound:0},out=[];
 for(const o of offers){
  if(!o.market||!Array.isArray(o.maps)){c.noScope++;continue;}
  const labels=(o.matchup?.sides??[]).map(norm);if(labels.length!==2||labels.some(x=>!x)){c.noMatchupLabel++;continue;}
  const ev=upcoming.filter(u=>Math.abs(dt(u.startAt)-dt(o.startAt))<=90*60000).filter(u=>{const [a,b]=u.teams;return (a.names.includes(labels[0])&&b.names.includes(labels[1]))||(a.names.includes(labels[1])&&b.names.includes(labels[0]));});
  if(!ev.length){c.noEvent++;continue;}if(ev.length>1){c.ambiguousEvent++;continue;}
  const e=ev[0];if(!e.teams.some(t=>rosters.has(t.id))){c.noRoster++;continue;}
  const tag=norm(o.playerLabel),hits=[];for(const t of e.teams)for(const p of rosters.get(t.id)??[])if(norm(p)===tag)hits.push({team:t,tag:p});
  if(!hits.length){c.playerNotOnRoster++;continue;}if(hits.length>1){c.ambiguousPlayer++;continue;}
  const team=hits[0].team,opp=e.teams.find(t=>t!==team);c.bound++;
  out.push({sport:"CS2",offer:o,player:{source:"breakingpoint_player_tag",tag:hits[0].tag,aliases:[o.playerLabel,hits[0].tag]},team:{source:"breakingpoint",id:team.id,names:team.names},
   opponent:{source:"breakingpoint",id:opp?.id??null,names:opp?.names??[]},tournament:e.tournament??null,eventStartAt:e.startAt,series:{source:"breakingpoint_match",id:e.id??null},
   mapOrder:o.maps,settlementScope:{market:o.market,maps:o.maps,exactMapsOnly:true},
   independentResults:{status:"unavailable",reason:"breakingpoint_cs2_player_stats_are_placeholders",required:"valid independent CS2 map statistics"}});
 }
 return {counts:c,records:out};
}
// Dota 2: pure binder against OpenDota pro player and team directories.
function bindDota(offers,pros,teams){
 const c={offers:offers.length,noScope:0,noMatchupLabel:0,noPro:0,ambiguousPro:0,proTeamNotInMatchup:0,opponentTeamUnknown:0,ambiguousOpponent:0,opponentByOpponentPlayers:0,opponentByRecentActivity:0,bound:0},out=[];
 const tn=new Map();for(const t of teams){for(const n of [t.name,t.tag].map(norm).filter(Boolean))(tn.get(n)??tn.set(n,[]).get(n)).push(t);}
 // Event side -> OpenDota team ids of that side's offered players (exact name, unique pro on that team label).
 const sideTeams=new Map();
 for(const o of offers){const labels=(o.matchup?.sides??[]).map(norm);if(labels.length!==2||labels.some(x=>!x))continue;
  const m=pros.filter(p=>norm(p.name)===norm(o.playerLabel)&&Number.isSafeInteger(p.account_id)&&Number.isSafeInteger(p.team_id)&&(labels.includes(norm(p.team_name))||labels.includes(norm(p.team_tag))));
  if(m.length!==1)continue;const l=labels.find(x=>x===norm(m[0].team_name)||x===norm(m[0].team_tag)),k=o.providerEventId+"|"+l;(sideTeams.get(k)??sideTeams.set(k,new Set()).get(k)).add(m[0].team_id);}
 for(const o of offers){
  if(!o.market||!Array.isArray(o.maps)){c.noScope++;continue;}
  const labels=(o.matchup?.sides??[]).map(norm);if(labels.length!==2||labels.some(x=>!x)){c.noMatchupLabel++;continue;}
  const cand=pros.filter(p=>norm(p.name)===norm(o.playerLabel)&&Number.isSafeInteger(p.account_id));
  if(!cand.length){c.noPro++;continue;}
  const inMatch=cand.filter(p=>labels.includes(norm(p.team_name))||labels.includes(norm(p.team_tag)));
  if(!inMatch.length){c.proTeamNotInMatchup++;continue;}if(inMatch.length>1){c.ambiguousPro++;continue;}
  const p=inMatch[0],own=labels.find(l=>l===norm(p.team_name)||l===norm(p.team_tag)),oppLabel=labels.find(l=>l!==own),opp=[...new Map((tn.get(oppLabel)??[]).filter(t=>Number.isSafeInteger(t.team_id)).map(t=>[t.team_id,t])).values()];
  if(!opp.length){c.opponentTeamUnknown++;continue;}
  // Same-name teams: keep the single candidate with an OpenDota pro match in the 90 days before the offer (directory
  // evidence, observed before the start). Zero or several active candidates stay unbound.
  let oppRule="unique_name";
  // Same-name teams: first use the opponent side's own players in the same event. An offer on the other side whose
  // player resolves to exactly one OpenDota pro on that team label gives the opponent team id; it binds only when every
  // such player agrees on one id that is among the same-name candidates.
  if(opp.length>1){const ids=new Set(sideTeams.get(o.providerEventId+"|"+oppLabel)??[]),hit=opp.filter(t=>ids.has(t.team_id));
   if(ids.size===1&&hit.length===1){opp.splice(0,opp.length,hit[0]);oppRule="opponent_players_same_event";c.opponentByOpponentPlayers++;}}
  if(opp.length>1){const st=dt(o.startAt),act=opp.filter(t=>Number.isFinite(t.last_match_time)&&t.last_match_time*1000<=st&&st-t.last_match_time*1000<=90*86400000);
   if(act.length!==1){c.ambiguousOpponent++;continue;}opp.splice(0,opp.length,act[0]);oppRule="only_candidate_active_90d";c.opponentByRecentActivity++;}
  c.bound++;
  out.push({sport:"DOTA2",offer:o,player:{source:"opendota_pro_players",accountId:p.account_id,aliases:[o.playerLabel,p.name]},team:{source:"opendota",id:p.team_id,name:p.team_name},
   opponent:{source:"opendota",id:opp[0].team_id,name:opp[0].name,rule:oppRule},tournament:null,eventStartAt:o.startAt,series:{source:"opendota",id:null,resolution:"post-hoc: matches between the two team ids after the offer start"},
   mapOrder:o.maps,settlementScope:{market:o.market,maps:o.maps,exactMapsOnly:true,formula:o.formula},
   independentResults:{status:"post_hoc_opendota",source:OD+"/matches/{id}",rule:"listed maps by start order within the series; player must play every listed map"}});
 }
 return {counts:c,records:out};
}
async function run(a,{date,client=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms)),now=()=>new Date()}){
 const {discover}=require("./multisport-board-model-intake.cjs");
 const inputs=await discover(a,date,now().toISOString());
 const latest=sport=>inputs.filter(i=>i.platform==="Underdog"&&i.sport===sport&&i.d&&i.r).sort((p,q)=>dt(q.r.observedAt)-dt(p.r.observedAt))[0];
 const receipt={kind:"public_esports_binding_manifest_receipt_v1",date,at:now().toISOString(),sports:{},written:[],namesPrinted:0,paidRequests:0};
 const get=async url=>{await pause(2000);const r=await client(url,{headers:{"User-Agent":UA,Accept:"application/json"},signal:AbortSignal.timeout(30000)});return r.status===200?JSON.parse(await r.text()):null;};
 const write=async(sport,x,res)=>{receipt.sports[sport]={observedAt:x.r.observedAt,...res.counts};if(!res.records.length)return;
  // Deterministic bytes (no run clock) and a content-addressed key: reruns over the same board are idempotent, and a
  // changed binding set is a new immutable file.
  const bytes=Buffer.from(JSON.stringify({kind:"restricted_esports_binding_manifest_v1",sport,date,observedAt:x.r.observedAt,bindings:res.records})+"\n");
  const key=BASE+"/"+date+"/"+sport+"-"+String(x.r.observedAt).replace(/[^0-9]/g,"").slice(0,14)+"-"+sha(bytes).slice(0,16)+".json";await immutable(a,key,bytes);receipt.written.push({sport,bindings:res.records.length,digest:sha(bytes)});};
 const cs=latest("CS2");
 if(cs){const offers=(cs.d.rows??[]).filter(r=>r.native).map(r=>offerOf(r,cs.r.observedAt,"CS2"));
  const tr=async(proc,json)=>{const d=await get(ORIGIN+"/api/trpc/"+proc+"?input="+encodeURIComponent(JSON.stringify({json})));const v=d?.result?.data?.json;return Array.isArray(v)?v:v?.data??[];};
  const up=(await tr("cached.matches.fetchUpcomingMatches",{seeOnlyCDL:false,slug:"cs2"})).map(m=>({id:m?.id??null,tournament:m?.tournament?.name??m?.event?.name??null,startAt:m?.datetime??m?.startAt??m?.start_time,teams:teamNames(m)})).filter(u=>Number.isFinite(dt(u.startAt)));
  const done=await tr("cached.matches.fetchCompletedMatches",{seeOnlyCDL:false,slug:"cs2"});const rosters=new Map();
  for(const m of done){if(!Number.isSafeInteger(m?.id))continue;const mk=await a.read(BP_CS2+"/done/"+m.id+".json",{missingOk:true});if(!mk)continue;const b=await a.read(JSON.parse(mk.toString()).key,{missingOk:true});if(!b)continue;
   const d=JSON.parse(b.toString());if(!(dt(d.match?.datetime)>dt(receipt.at)-120*86400000))continue;
   for(const p of d.players??[])if(Number.isSafeInteger(p.teamId)&&p.playerTag)(rosters.get(p.teamId)??rosters.set(p.teamId,new Set()).get(p.teamId)).add(p.playerTag);}
  await write("CS2",cs,bindCs2(offers,up,rosters));}
 else receipt.sports.CS2={status:"no_underdog_cs2_board"};
 const dota=latest("DOTA2");
 if(dota){const offers=(dota.d.rows??[]).filter(r=>r.native).map(r=>offerOf(r,dota.r.observedAt,"DOTA2"));
  const pros=await get(OD+"/proPlayers")??[],teams=await get(OD+"/teams")??[];receipt.sports.DOTA2_sources={proPlayers:pros.length,teams:teams.length};
  const res=bindDota(offers,pros,teams);await write("DOTA2",dota,res);
  // Freeze pregame forecasts for bound offers that have not started (history: maps started before now).
  if(res.records.length){try{const docs=await require("./collect-opendota-pro-history.cjs").readAll(a);
    receipt.sports.DOTA2_forecasts=await require("./esports-dota-forecasts.cjs").freeze(a,res.records,docs,{now,date});}
   catch(e){receipt.sports.DOTA2_forecasts={status:"forecast_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"};}}}
 else receipt.sports.DOTA2={status:"no_underdog_dota2_board"};
 return receipt;
}
if(require.main===module)(async()=>{const date=process.argv[2]||new Date(Date.now()-8*3600000).toISOString().slice(0,10);if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error("invalid_date");
 console.log(JSON.stringify(await run(archiveFrom(process.env),{date})));})().catch(e=>{console.error(JSON.stringify({status:"binding_manifest_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={bindCs2,bindDota,offerOf,scopeOf,underdogTier,run};
