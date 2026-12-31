"use strict";
// Outbound Discord delivery with the existing bot token to an additional, owner-authorized server (Elite Strikers,
// PROP NEXUS channels). Production uses only the already verified ELITE_STRIKERS_DISCORD_ROUTES secret.
// Owner authorized enablement; ELITE_STRIKERS_ENABLED=0 disables production immediately. Needs only View Channel, Send Messages, Embed Links (no Administrator, Manage Webhooks,
// Manage Messages or Manage Channels). Reads only a bounded destination history for unconfirmed delivery reconciliation. Separate claim ledger per server and destination in the
// restricted archive (reserve before send, confirm after). Personal-server webhooks are untouched.
// Content: research digests (counts only, no player-level or restricted Underdog data) to #new-props and
// #line-changes; #recommendations receives only independently qualified suggestions (none until a model qualifies).
const {createHash}=require("node:crypto");
const {config:verifiedConfig,protectedWindow}=require("./elite-strikers-discord-outbound.cjs");
const {buildSuggestions,isQualifiedSuggestion}=require("./project-discord-suggestions.cjs");
const API="https://discord.com/api/v10",snow=x=>typeof x==="string"&&/^\d{17,20}$/.test(x);
const DESTS=["newProps","lineChanges","recommendations"];
// Optional research watchlist channels (Goblin and Standard), each with its own channel, cap and dedup ledger.
const routing=require("../src/goblin-discord-routing.cjs");
const fullContext=require("../src/discord-full-context-gate.cjs"),fullContextDelivery=fullContext.deliveryBoundary();
const incompleteContext=require("../src/incomplete-context-research.cjs"),incompleteDelivery=incompleteContext.boundary();
const freshBoard=require("./fresh-watchlist-board.cjs");
const verifiedRoutes=new WeakMap(),verifiedStandardRoutes=new WeakMap();
const WATCHLIST_DESTS=new Set(["goblinWatchlist","standardWatchlist"]);
// Early-line research picks and their results (scripts/early-line-picks.cjs). They carry their own per-sport limit, so
// they neither use nor are held back by the shared four-message limit. Always the new-props channel, never recommendations.
const EARLY_TYPES=new Set(["earlyLineResearch","earlyLineRecord"]);
const watchlistChannel=(cfg,dest)=>dest==="goblinWatchlist"?cfg.watchlist:dest==="standardWatchlist"?cfg.standardWatchlist:null;
const hash=x=>createHash("sha256").update(x).digest("hex");
function config(env){
 // Prefer the exact secret verified by live run 48502083062. The older schema is retained only for compatibility.
 if(env.ELITE_STRIKERS_DISCORD_ROUTES){
  const c=verifiedConfig(env);if(c.status!=="configured")return {status:c.status};
  let split=null;
  if(env.ELITE_STRIKERS_PLATFORM_ROUTES){
   try{split=JSON.parse(env.ELITE_STRIKERS_PLATFORM_ROUTES);}catch{return {status:"invalid_split_routes"};}
   if(!split||Object.keys(split).sort().join(",")!=="PrizePicks,Underdog"||!["PrizePicks","Underdog"].every(p=>split[p]&&Object.keys(split[p]).sort().join(",")===[...DESTS].sort().join(",")&&DESTS.every(d=>snow(split[p][d])))||new Set([...Object.values(split.PrizePicks),...Object.values(split.Underdog)]).size!==6)return {status:"invalid_split_routes"};
  }
  return {status:env.ELITE_STRIKERS_ENABLED==="0"?"configured_disabled":"enabled",verifiedSchema:true,guildId:c.guildId,channels:{newProps:c.channels["new-props"],lineChanges:c.channels["line-changes"],recommendations:c.channels.recommendations},split,watchlist: snow(env.ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID)&&![...Object.values(c.channels),...Object.values(split?.PrizePicks??{}),...Object.values(split?.Underdog??{})].includes(env.ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID)?env.ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:null,
   standardWatchlist:snow(env.ELITE_STRIKERS_STANDARD_WATCHLIST_CHANNEL_ID)&&![...Object.values(c.channels),...Object.values(split?.PrizePicks??{}),...Object.values(split?.Underdog??{}),env.ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID].includes(env.ELITE_STRIKERS_STANDARD_WATCHLIST_CHANNEL_ID)?env.ELITE_STRIKERS_STANDARD_WATCHLIST_CHANNEL_ID:null};
 }
 if(!env.ELITE_STRIKERS_DISCORD)return {status:"not_configured"};
 let c;try{c=JSON.parse(env.ELITE_STRIKERS_DISCORD);}catch{return {status:"invalid_config"};}
 if(!snow(c?.guildId)||!c.channels||!DESTS.every(d=>snow(c.channels[d]))||new Set(DESTS.map(d=>c.channels[d])).size!==3)return {status:"invalid_config"};
 if(c.ownerConfirmed!==true||typeof c.confirmedAt!=="string")return {status:"owner_confirmation_missing"};
 if(c.underdogPlayerLevelRightsConfirmed===true)return {status:"invalid_config",note:"player-level Underdog publication is not supported here"};
 return {status:env.ELITE_STRIKERS_ENABLED==="1"?"enabled":"configured_disabled",guildId:c.guildId,channels:{...c.channels}};
}
function route(e){
 if(e.kind==="suggestion"||e.kind==="qualification_lost"||e.kind==="qualified_line_change")return e.qualified===true||e.kind!=="suggestion"?"recommendations":null;
 if(["new_prop","alternate_tier","reposted_prop","removed_prop"].includes(e.kind))return "newProps";
 if(["line_change","price_change"].includes(e.kind))return "lineChanges";
 return null;
}
// Counts-only digest per destination and 3-hour Pacific block (stable id -> deduplicated by the claim ledger).
function digests(events,now){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 const block=p.year+"-"+p.month+"-"+p.day+"T"+String(Math.floor(Number(p.hour)/3)*3).padStart(2,"0"),c={newProps:{},lineChanges:{}};
 for(const e of events){const d=route(e);if(d!=="newProps"&&d!=="lineChanges")continue;const k=(e.books?.[0]??"?")+" "+e.kind.replaceAll("_"," ");c[d][k]=(c[d][k]??0)+1;}
 return Object.entries(c).filter(([,v])=>Object.keys(v).length).map(([dest,v])=>({id:hash(JSON.stringify(["es_digest_v1",dest,block])),dest,
  content:"📋 **Research update — not a recommendation.** "+(dest==="newProps"?"New and reposted props":"Line changes")+" tracked this period: "+Object.entries(v).map(([k,n])=>n+" "+k).join(" · ")+". Collected and graded internally; no model is qualified yet."}));
}
async function api(client,token,method,path,body,beforeAttempt=null){
 for(let i=0;i<3;i++){
  if(beforeAttempt&&!await beforeAttempt())return {status:409,ok:false,stopped:true,attempted:i};
  const r=await client(API+path,{method,headers:{Authorization:"Bot "+token,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(15000)});
  if(r.status===429){const j=await r.json().catch(()=>({}));await new Promise(s=>setTimeout(s,Math.min(10000,1000*(Number(j.retry_after)||1))));continue;}
  return r;}
 return {status:429,ok:false};
}
async function verify(env,cfg,client=fetch){
 verifiedRoutes.delete(cfg);verifiedStandardRoutes.delete(cfg);
 const token=env.DISCORD_BOT_TOKEN;if(!token)return {status:"bot_token_missing"};
 const me=await api(client,token,"GET","/users/@me");if(me.status!==200)return {status:"bot_authentication_failed"};
 const bot=await me.json();if(bot?.bot!==true||!snow(bot.id))return {status:"bot_authentication_failed"};
 const out={},targets=cfg.split?Object.entries(cfg.split).flatMap(([p,channels])=>DESTS.map(d=>[p+"."+d,channels[d]])):DESTS.map(d=>[d,cfg.channels[d]]);
 if(cfg.watchlist&&!env.ELITE_STRIKERS_GOBLIN_ROUTES)targets.push(["goblinWatchlist",cfg.watchlist]);
 if(cfg.standardWatchlist&&!env.ELITE_STRIKERS_STANDARD_ROUTES&&env.REQUIRE_STANDARD_ROUTES!=="1")targets.push(["standardWatchlist",cfg.standardWatchlist]);
 if(env.REQUIRE_GOBLIN_ROUTES==="1"&&!env.ELITE_STRIKERS_GOBLIN_ROUTES)return {status:"missing_goblin_routes",destinations:{}};
 const parsed=routing.parseRoutes(env.ELITE_STRIKERS_GOBLIN_ROUTES,[cfg.watchlist,cfg.standardWatchlist,...targets.map(([,id])=>id),...Object.values(cfg.channels)]);
 if(parsed.status==="configured"&&cfg.watchlist){
  for(const k of routing.KEYS)targets.push(["goblin."+k,parsed.routes[k]]);
 }else if(parsed.status!=="legacy")return {status:"invalid_goblin_routes",destinations:{}};
 const standard=routing.parseRoutes(env.ELITE_STRIKERS_STANDARD_ROUTES,[cfg.watchlist,cfg.standardWatchlist,...targets.map(([,id])=>id),...Object.values(cfg.channels)],"standard");
 if(standard.status==="configured"&&cfg.standardWatchlist){for(const k of routing.KEYS)targets.push(["standard."+k,standard.routes[k]]);}
 else if(standard.status!=="legacy"||env.REQUIRE_STANDARD_ROUTES==="1")out.standardWatchlist=standard.status==="legacy"?"missing_standard_routes":"invalid_standard_routes";
 for(const [d,id] of targets){const r=await api(client,token,"GET","/channels/"+id);const j=r.status===200?await r.json():null;
  out[d]=j&&j.id===id&&j.guild_id===cfg.guildId&&j.type===0?"verified":"unverified_http_"+r.status;}
 if(parsed.status==="configured"){
  const active=routing.activateRoutes(parsed,Object.fromEntries(routing.KEYS.map(k=>[k,out["goblin."+k]])));
  if(active.status!=="verified")return {status:"destination_unverified",destinations:out};
  out.goblinWatchlist="verified";
  verifiedRoutes.set(cfg,{active,raw:env.ELITE_STRIKERS_GOBLIN_ROUTES});
 }
 if(standard.status==="configured"&&cfg.standardWatchlist){
  const active=routing.activateRoutes(standard,Object.fromEntries(routing.KEYS.map(k=>[k,out["standard."+k]])),"standard");
  out.standardWatchlist=active.status==="verified"?"verified":"standard_routes_unverified";
  if(active.status==="verified")verifiedStandardRoutes.set(cfg,{active,raw:env.ELITE_STRIKERS_STANDARD_ROUTES});
 }
 const baseVerified=targets.every(([d])=>WATCHLIST_DESTS.has(d)||d.startsWith("standard.")||out[d]==="verified");
 const standardExpected=env.REQUIRE_STANDARD_ROUTES==="1"||!!env.ELITE_STRIKERS_STANDARD_ROUTES;
 return {status:!baseVerified?"destination_unverified":standardExpected&&out.standardWatchlist!=="verified"?"standard_destination_unverified":"all_destinations_verified",destinations:out,botId:bot.id};
}

// Public aggregates only: never read restricted player-level Underdog rows. The comparison
// is between observed snapshots, not a claim of exact native offer identity or removal.
const books=new Set(["PrizePicks","Underdog"]),sports=new Set(["NBA","NHL","NFL","CS2","VALORANT","DOTA2","LOL","COD","MLB","WNBA","NCAAB","NCAAF","SOCCER","TENNIS"]);
const digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const dt=x=>typeof x==="string"?Date.parse(x):NaN;
const day=x=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(x));
const validCount=x=>Number.isSafeInteger(x)&&x>=0&&x<=1000000;
// Daily counts-only Goblin development digest, not a live board or a qualified suggestion.
// Uses the existing authorized research destination and destination-scoped dedup ledger.
function goblinResearchItem(report,qualification,now){
 const fresh=t=>Number.isFinite(dt(t))&&dt(t)<=now&&now-dt(t)<=24*3600000;
 if(report?.kind!=="public_tier_challenger_research_v1"||report.researchOnly!==true||report.modelApproved!==false||report.promotionEligible!==false||!fresh(report.generatedAt))return null;
 if(qualification?.kind!=="public_model_qualification_v1"||!fresh(qualification.generatedAt)||!Array.isArray(qualification.slices))return null;
 const g=report.tiers?.goblin,n=g?.rows,slates=g?.slates,h=g?.alwaysHigher?.hits;
 if(!validCount(n)||n===0||!validCount(slates)||slates===0||slates>n||!validCount(h)||h>n)return null;
 const q=qualification.slices.filter(x=>x?.platform==="PrizePicks"&&x.tier==="goblin"&&x.qualified===true).length;
 const content="**Prop Nexus | Daily Goblin research status — not a recommendation**\nHistorical development sample: "+n+" rows across "+slates+" slates. Always-Higher historical hit rate: "+(100*h/n).toFixed(1)+"%.\nReport generated "+new Date(dt(report.generatedAt)).toISOString()+". Independently qualified Goblin slices in latest report: "+q+". Historical results are not live offer probabilities. No individual picks or current availability implied.";
 return {id:hash(JSON.stringify(["es_daily_goblin_research_v1",day(now)])),dest:"newProps",deliveryType:"aggregate",content};
}
function productionItems(report,approval,now,goblinReport=null,qualification=null,allowUnderdog=false){
 const items=[],groups={newProps:[],lineChanges:[]};
 const daily=goblinResearchItem(goblinReport,qualification,now);if(daily)items.push(daily);
 const fresh=(t,max)=>Number.isFinite(t)&&t<=now&&now-t<=max;
 const recent=18*3600000;
 if(report?.kind==="public_multisport_board_model_research_v1"&&report.researchOnly===true&&report.rawRowsPublished===0&&fresh(dt(report.generatedAt),recent)&&Array.isArray(report.movement)){
  const latest=new Map(),conflicts=new Set();
  for(const m of report.movement){
   const earlier=dt(m?.earlierObservedAt),later=dt(m?.laterObservedAt),c=m?.counts;
   if(!books.has(m?.platform)||!sports.has(m?.sport)||m?.comparison!=="first_and_last_observed_same_day"||!digest(m.earlierDigest)||!digest(m.laterDigest)||m.earlierDigest===m.laterDigest||!(earlier<later)||!fresh(earlier,recent)||!fresh(later,recent)||day(earlier)!==day(now)||day(later)!==day(now)||later>dt(report.generatedAt)||!c||!["laterOnlyObserved","lineChanged","sideChanged","tierChanged","multiplierChanged","earlierRows","laterRows","comparable","scopeConflicts"].every(k=>validCount(c[k]))||c.scopeConflicts!==0||c.comparable>Math.min(c.earlierRows,c.laterRows)||c.laterOnlyObserved>c.laterRows||["lineChanged","sideChanged","tierChanged","multiplierChanged"].some(k=>c[k]>c.comparable))continue;
   const k=m.platform+"|"+m.sport,prior=latest.get(k);
   if(prior&&dt(prior.laterObservedAt)===later&&JSON.stringify(prior)!==JSON.stringify(m))conflicts.add(k);
   else if(!prior||dt(prior.laterObservedAt)<later){latest.set(k,m);conflicts.delete(k);}
  }
  for(const [key,m] of [...latest].sort(([a],[b])=>a.localeCompare(b))){
   if(conflicts.has(key))continue;
   const c=m.counts,identity=[m.platform,m.sport,m.earlierDigest,m.laterDigest];
   if(c.laterOnlyObserved)groups.newProps.push({identity,text:m.platform+" "+m.sport+": "+c.laterOnlyObserved+" newly observed rows"});
   if(c.lineChanged||c.sideChanged||c.tierChanged||c.multiplierChanged)groups.lineChanges.push({identity,text:m.platform+" "+m.sport+": "+c.lineChanged+" line, "+c.sideChanged+" side, "+c.tierChanged+" tier, "+c.multiplierChanged+" multiplier changes"});
  }
  for(const [dest,rows] of Object.entries(groups)){
   // One stable digest per destination and exact set of comparison receipts, regardless of the scheduler clock.
   if(!rows.length)continue;
   items.push({id:hash(JSON.stringify(["es_public_comparison_v2",dest,rows.map(r=>r.identity)])),dest,deliveryType:"aggregate",content:"📋 **Prop Nexus research update — not a recommendation.**\n"+rows.map(r=>r.text).join("\n")+"\nObserved snapshot comparisons for "+day(now)+" Pacific; counts can overlap and do not establish current native availability. No individual offers or restricted rows shared."});
  }
 }
 // The producer is not yet live. Only existing, validated, fresh approval rows with explicit publication
 // provenance may pass. No Underdog named rows without verified publication rights; owner allows Standard and Goblin.
 if(approval?.kind==="approved_individual_prop_research_v1"&&Array.isArray(approval.rows)&&approval.rows.length<=2000){
  const permitted=approval.rows.filter(r=>(r?.offer?.book==="prizepicks"&&["standard","goblin"].includes(r.offer.tier)&&r.offer.source==="partner-api.prizepicks.com"||allowUnderdog&&r?.offer?.book==="underdog"&&["standard","alternate"].includes(r.offer.tier)&&r.offer.source==="https://api.underdogfantasy.com/v1/over_under_lines")&&r.offer.derivedPublicationAuthorized===true&&r.offer.restricted!==true);
  // Validate every row together first so a conflicting side cannot be hidden by the publication filter.
  const eligible=new Set(buildSuggestions(approval,now).map(e=>e.id));
  for(const e of buildSuggestions({...approval,rows:permitted},now)){
   if(!eligible.has(e.id)||!isQualifiedSuggestion(e)||allowUnderdog&&e.books[0]!=="underdog")continue;
   // Do not publish provider IDs or unreviewed evidence summaries. The validated display text already
   // excludes IDs and uses safe labels, but omit the evidence summary (could include restricted context).
   const r=permitted.find(r=>{const o=r.offer;return JSON.stringify([o.book,o.sport,o.eventId,o.playerId,o.marketId,o.scope,o.tier])===e.base&&o.line===e.line&&o.side===e.side&&o.evidenceSha256===e.offerEvidence&&r.model.modelRevision===e.modelRevision;});
   if(!r)continue;
   const o=r.offer,m=r.model;
   items.push({id:e.id,dest:"recommendations",deliveryType:"qualified",expiresAt:Math.min(dt(o.gameStartAt),dt(o.verifiedAt)+15*60000,dt(approval.generatedAt)+15*60000,dt(m.dataObservedAt)+90*60000,dt(r.qualification.reviewedAt)+15*60000),content:"**Qualified "+(o.tier==="goblin"?"Goblin":o.tier==="alternate"?"Alternate":"Standard")+" research — "+(o.book==="underdog"?"Underdog":"PrizePicks")+" "+o.sport.toUpperCase()+"**\n"+o.player+" vs "+o.opponent+" · "+o.market+" "+o.side+" "+o.line+"\nProjection: "+m.projection.toFixed(2)+" · estimated probability: "+(100*m.probability).toFixed(1)+"% · confidence: "+m.confidence+"\nModel estimate, not a guarantee. Verify the current original offer."});
  }
 }
 return items;
}


// Named alerts use exact archived partner offer IDs internally, but expose only already
// authorized derived display fields. The public comparison must match both receipt digests.
function namedObservations(report,inputs,now,convert){
 if(report?.ownerApprovedDerivedPartnerPublication!==true||report.researchOnly!==true||report.rawRowsPublished!==0||!Array.isArray(report.rows)||!Array.isArray(report.movement))return [];
 const out=[],seen=new Set(),source="partner-api.prizepicks.com";
 const safe=x=>typeof x==="string"&&x.length>0&&x.length<=100&&!/[\x00-\x1f<>@`]/.test(x);
 const label=x=>x.replace(/[_*~|\\]/g," ");
 const key=(o)=>JSON.stringify([o.identity.player,o.market,o.tier,o.line,dt(o.identity.startAt)]);
 for(const m of report.movement){
  if(m.platform!=="PrizePicks"||!["NBA","NHL","NFL"].includes(m.sport)||m.comparison!=="first_and_last_observed_same_day"||m.counts?.scopeConflicts!==0||!(dt(m.earlierObservedAt)<dt(m.laterObservedAt)&&dt(m.laterObservedAt)<=now&&now-dt(m.laterObservedAt)<=18*3600000)||day(now)!==day(dt(m.laterObservedAt)))continue;
  const find=(d,t)=>inputs.filter(x=>x.platform==="PrizePicks"&&x.sport===m.sport&&x.d?.source===source&&x.r?.sha256===d&&x.r.observedAt===t);
  const aa=find(m.earlierDigest,m.earlierObservedAt),bb=find(m.laterDigest,m.laterObservedAt);
  if(!aa.length||!bb.length)continue;
  const old=convert(m.sport,aa[0].d.rows,m.earlierObservedAt,{allTiers:true}),latest=convert(m.sport,bb[0].d.rows,m.laterObservedAt,{allTiers:true});
  const prior=new Map(old.filter(o=>o.identity&&o.offerId).map(o=>[o.offerId,o]));
  const permitted=new Set(report.rows.filter(r=>r.platform==="PrizePicks"&&r.source===source&&r.sport===m.sport&&r.sourceDigest===m.laterDigest&&r.observedAt===m.laterObservedAt&&r.researchOnly===true&&r.notRecommendation===true).map(r=>JSON.stringify([r.player,r.market,r.tier,r.line,dt(r.gameStartAt)])));
  for(const o of latest){
   if(!o.identity||!o.offerId||!["standard","goblin"].includes(o.tier)||!safe(o.identity.player)||!safe(o.market)||!Number.isFinite(o.line)||!(dt(o.identity.startAt)>now)||!permitted.has(key(o)))continue;
   const p=prior.get(o.offerId);if(!p&&aa[0].d.rows.some(r=>r[0]===o.offerId))continue;
   const scope=x=>JSON.stringify([x.providerPlayerId,x.providerEventId,x.market,x.period,x.identity.startAt]);
   if(p&&scope(p)!==scope(o))continue;
   const dest=p?"lineChanges":"newProps";
   if(p&&p.line===o.line&&p.tier===o.tier&&JSON.stringify(p.sides)===JSON.stringify(o.sides))continue;
   const id=hash(JSON.stringify(["es_named_observation_v1",m.sport,o.offerId,o.tier,o.line,o.sides,p?.line,p?.tier,p?.sides,m.laterDigest]));
   if(seen.has(id))continue;seen.add(id);
   const change=p?(p.line===o.line?String(o.line):p.line+" → "+o.line)+(p.tier!==o.tier?" ("+p.tier+" → "+o.tier+")":""):String(o.line);
   const directions=(o.sides??[]).filter(s=>["Higher","Lower"].includes(s)&&(o.sideTiers?.[s]??o.tier)===o.tier).join(" / ");
   out.push({id,dest,platform:"PrizePicks",deliveryType:"namedObservation",expiresAt:Math.min(dt(o.identity.startAt),dt(m.laterObservedAt)+18*3600000),content:"**PrizePicks "+m.sport+" | "+(p?"Line / offer change":"Newly observed prop")+" — "+o.tier+"**\n"+label(o.identity.player)+" · "+label(o.market)+" · "+change+(directions?" · "+directions:"")+"\nObserved "+m.laterObservedAt+" UTC. Research observation; check original app for availability. Not a recommendation."});
  }
 }
 // Alternate destinations to avoid a large new-prop list starving movement notifications.
 const n=out.filter(x=>x.dest==="newProps"),l=out.filter(x=>x.dest==="lineChanges"),ordered=[];
 for(let i=0;i<Math.max(n.length,l.length);i++){if(n[i])ordered.push(n[i]);if(l[i])ordered.push(l[i]);}
 return ordered;
}

// Goblin research watchlist (owner requests Dec 13 PT). A ranked shortlist, not the whole board, and never a
// recommendation: it ranks verified Goblins by the existing uncalibrated research score and never feeds
// #recommendations or qualification. Each public row must match exactly one original partner offer in the
// archived capture it cites (same digest, clock, player, market, tier, line and start), with original offered
// sides, a pre-game status (enforced by the converter), a roster-verified team pair and no adverse availability
// report. Per game: one threshold per player and market (the highest research score), then the top
// WATCHLIST_PER_GAME by score, posted as one message per game. Suppress already posted picks only after
// ranking, so reruns never work their way down the board.
const WATCHLIST_PER_GAME=5;
const ADVERSE=new Set(["out","doubtful","questionable"]);
const WATCHLIST_SPORTS=new Set(["NBA","NHL","NFL"]);
// Use the same confirmed, append-only posts as grading, including legacy Goblins
// with no explicit tier. Reissued offer IDs and score changes are not new picks.
// Every confirmed member of every open date is kept (not collapsed, not filtered by start time), so a pick
// whose display label drifted, or that sat behind a later duplicate in one manifest, still matches.
async function watchlistHistory(archive,now){
 const {readManifests,openDates}=require("./goblin-watchlist-record.cjs");
 const history=[];
 for(const date of openDates(now))for(const d of await readManifests(archive,date))history.push(...d.members);
 return history;
}
const gameKey=(r,tier)=>JSON.stringify([tier,r.sport,Date.parse(r.gameStartAt),...[r.team,r.opponent].sort()]);
const selectionKey=(r,tier)=>JSON.stringify([gameKey(r,tier),r.team,r.player,r.market,r.line,r.side]);
// The same pick can also be recognised by its exact offer (same offer ID, start clock, line and side), or by the
// exact start clock with case, accent and punctuation differences in names removed. Neither key relaxes timing gates or
// guesses event identity: a different line, side, market, player or clock is still a new pick.
const label=x=>typeof x==="string"?x.normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,""):x;
const lineOf=x=>typeof x==="string"&&x.trim()!==""&&Number.isFinite(Number(x))?Number(x):x;
const sideOf=x=>typeof x==="string"?x.toLowerCase():x;
const offerKey=(m,tier)=>m.offerId==null?null:JSON.stringify([tier,m.sport,Date.parse(m.gameStartAt),String(m.offerId),lineOf(m.line),sideOf(m.side)]);
const labelKey=(r,tier)=>JSON.stringify([tier,r.sport,Date.parse(r.gameStartAt),...[label(r.team),label(r.opponent)].sort(),label(r.team),label(r.player),r.market,lineOf(r.line),sideOf(r.side)]);
function goblinWatchlist(report,inputs,now,convert,{tier="goblin",posted=[],requireNflContext=false,nflProof=null,requireFullContext=false,fullContextProofs=null}={}){
 const previous=posted.filter(m=>(m.tier??"goblin")===tier);
 // A prior incomplete research posting never certifies complete context. A genuine complete proof can upgrade it once.
 const seen=new Set(previous.filter(m=>!requireFullContext||m.researchContext!=="incomplete").flatMap(m=>[selectionKey(m,tier),labelKey(m,tier),offerKey(m,tier)]).filter(Boolean));
 const games=new Set(previous.map(m=>gameKey(m,tier)));
 if(!["goblin","standard"].includes(tier))throw Error("watchlist_tier");
 const TIER=tier==="goblin"?"Goblin":"Standard",dest=tier+"Watchlist";
 const stats={snapshots:0,offers:0,batches:0,excluded:{}},miss=k=>{stats.excluded[k]=(stats.excluded[k]??0)+1;};
 const source="partner-api.prizepicks.com",out=[];
 if(report?.kind!=="public_multisport_board_model_research_v1"||report.ownerApprovedDerivedPartnerPublication!==true||report.researchOnly!==true||report.rawRowsPublished!==0||!Array.isArray(report.rows)||!Array.isArray(report.results))return {items:out,stats:{...stats,status:"report_unverified"}};
 const safe=x=>typeof x==="string"&&x.length>0&&x.length<=100&&!/[\x00-\x1f<>@`]/.test(x);
 const code=x=>typeof x==="string"&&/^[A-Z0-9]{2,5}$/.test(x);
 const label=x=>x.replace(/[_*~|\\]/g," ");
 const recent=t=>Number.isFinite(t)&&t<=now&&now-t<=18*3600000&&day(t)===day(now);
 // Latest evaluated, identity-verified partner capture per sport. A newer capture always wins, even if empty.
 const latest=new Map();
 for(const r of report.results){
  const t=dt(r?.observedAt);
  if(r?.platform!=="PrizePicks"||r.source!==source||!WATCHLIST_SPORTS.has(r.sport)||r.status!=="evaluated"||!digest(r.sourceDigest)||!recent(t)||r.identityDiagnostics?.localStatus!=="verified"||r.identityDiagnostics?.archiveStatus!=="verified")continue;
  const p=latest.get(r.sport);
  if(!p||dt(p.observedAt)<t)latest.set(r.sport,r);else if(dt(p.observedAt)===t&&p.sourceDigest!==r.sourceDigest)latest.set(r.sport,null);
 }
 const groups=new Map();
 for(const [sport,snap] of [...latest].sort(([a],[b])=>a.localeCompare(b))){
  if(!snap){miss("conflicting_latest_capture");continue;}
  const archived=inputs.filter(x=>x.platform==="PrizePicks"&&x.sport===sport&&x.d?.source===source&&x.r?.sha256===snap.sourceDigest&&x.r.observedAt===snap.observedAt&&Array.isArray(x.d.rows));
  if(!archived.length){miss("archive_capture_missing");continue;}
  stats.snapshots++;
  const key=(player,market,line,start)=>JSON.stringify([player,market,line,start]);
  const offers=new Map();
  for(const o of convert(sport,archived[0].d.rows,snap.observedAt,{allTiers:true})){
   if(!o?.identity||!o.offerId)continue;
   const allowed=require("../src/archived-tier-threshold-research.cjs").splitVerifiedAlternateSides({...o,sport,platform:"PrizePicks"},snap.observedAt);
   const selection=allowed?allowed.find(x=>x.tier===tier):o;
   if(!selection||selection.tier!==tier)continue;
   const k=key(o.identity.player,o.market,o.line,dt(o.identity.startAt));
   offers.set(k,offers.has(k)?null:selection);
  }
  const used=new Set();
  for(const r of report.rows){
   if(r?.platform!=="PrizePicks"||r.source!==source||r.sport!==sport||r.tier!==tier||r.sourceDigest!==snap.sourceDigest||r.observedAt!==snap.observedAt||r.researchOnly!==true||r.notRecommendation!==true)continue;
   const start=dt(r.gameStartAt);
   if(!(start>now)){miss("started");continue;}
   if(!safe(r.player)||!safe(r.market)||!Number.isFinite(r.line)){miss("unsafe_display");continue;}
   if(!code(r.team)||!code(r.opponent)||r.team===r.opponent){miss("team_pair_unverified");continue;}
   const availability=r.contextResearch?.availability??"unknown";
   if(ADVERSE.has(availability)){miss("adverse_availability");continue;}
   const o=offers.get(key(r.player,r.market,r.line,start));
   if(o===undefined){miss("original_offer_not_found");continue;}
   if(o===null){miss("original_offer_ambiguous");continue;}
   const sides=(o.sides??[]).filter(s=>["Higher","Lower"].includes(s));
   if(!sides.length||sides.length!==(o.sides??[]).length||!sides.includes(r.side)||tier==="goblin"&&r.side==="Lower"&&o.boardTier!=="demon"){miss("original_side_unverified");continue;}
   const usedKey=o.offerId+"|"+r.side;if(used.has(usedKey))continue;used.add(usedKey);
   const pair=[r.team,r.opponent].sort(),g=JSON.stringify([start,sport,pair]);
   if(!groups.has(g))groups.set(g,{start,sport,pair,observedAt:snap.observedAt,rows:[]});
   const c=r.contextResearch,h=r.historyProfile;
   if(c?.status!=="paper_challenger"||!Number.isFinite(c.score)||c.score<0||c.score>1||!Array.isArray(h?.windows)||h.windows.length!==4){miss("research_score_unavailable");continue;}
   const context= requireFullContext?fullContext.match(fullContextProofs,r,o,now):null;
   if(requireFullContext&&context.status!=="complete"){miss("all_model_full_context_hold");for(const reason of context.missing)miss(reason);continue;}
   if(!requireFullContext&&requireNflContext&&sport==="NFL"){
    const guard=require("../src/nfl-watchlist-full-context.cjs"),reason=guard.matchProof(nflProof,r,o,now);
    if(reason){miss("nfl_full_context_hold");miss(reason);
     const q=nflProof?.rows?.get(guard.key(o.offerId,r.tier,r.side,r.market,r.line,r.gameStartAt));
     for(const code of new Set([...guard.publicReasons(r),...(q?.nflWatchlistContext?.reasons??[])]))if(/^[a-z0-9_]{1,80}$/.test(code))miss(code);
     continue;}
   }
   groups.get(g).rows.push({r,o,sides,context,score:context?.score??c.score,member:[o.offerId,o.tier,o.line,sides]});
   stats.offers++;
  }
 }
 const pt=t=>new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",weekday:"short",hour:"numeric",minute:"2-digit"}).format(new Date(t))+" PT";
 const pct=(x,limit,side)=>x?.n?Math.round(100*(side==="Lower"?x.lower:x.higher)/x.n)+"%"+(x.n<limit?" ("+x.n+"g)":""):"n/a";
 const market=m=>label(({sog:"shots on goal",powerPlayPoints:"power play points"})[m]??m);
 const num=x=>Number.isFinite(x)?String(Math.round(x*10)/10):"n/a";
 const ordinal=n=>n+(n%100>=11&&n%100<=13?"th":["th","st","nd","rd"][n%10]??"th");
 const COMPONENTS=["incumbent","history","matchup","historical_workload","weather"];
 const byScore=(a,b)=>b.score-a.score||a.r.player.localeCompare(b.r.player)||a.r.market.localeCompare(b.r.market)||a.r.line-b.r.line;
 for(const g of [...groups.values()].sort((a,b)=>a.start-b.start||a.sport.localeCompare(b.sport)||a.pair.join().localeCompare(b.pair.join()))){
  // One threshold per player and market: keep the best-scored line, then the top picks for the game.
  const best=new Map();
  for(const x of [...g.rows].sort(byScore)){const k=JSON.stringify([x.r.player,x.r.market,...(requireFullContext?[x.r.line]:[])]);if(!best.has(k))best.set(k,x);else stats.excluded.alternate_threshold=(stats.excluded.alternate_threshold??0)+1;}
  const eligible=(requireFullContext?[...best.values()].sort(byScore):[...best.values()].sort(byScore).slice(0,WATCHLIST_PER_GAME)).filter(({r,o})=>{
   if(!seen.has(selectionKey(r,tier))&&!seen.has(labelKey(r,tier))&&!seen.has(offerKey({...r,offerId:o.offerId},tier)))return true;
   miss("already_posted");return false;
  });
  if(!eligible.length)continue;
  for(let offset=0;offset<eligible.length;){
  const picks=eligible.slice(offset,offset+WATCHLIST_PER_GAME);
  stats.selected=(stats.selected??0)+picks.length;
  const lines=picks.map(({r,sides,score,context})=>{
   const h=r.historyProfile,w=h.windows,c=r.contextResearch,hh=h.headToHead,wl=h.workload;
   const used=COMPONENTS.filter((_,i)=>c.components&(1<<i)).map(x=>x.replace("_"," ")).join(", ");
   const injury=c.availability==="unknown"?"unknown":c.availability;
   return "**"+label(r.player)+" ("+r.team+") — "+r.side+" "+r.line+" "+market(r.market)+"**\n"+
    "Hit L5 "+pct(w[0],5,r.side)+" · L10 "+pct(w[1],10,r.side)+" · L20 "+pct(w[3],20,r.side)+" · L20 avg "+num(w[3].mean)+
    " · H2H "+(hh?.n?(r.side==="Lower"?hh.lower:hh.higher)+"/"+hh.n+" (avg "+num(hh.mean)+")":"none")+
    (wl?" · workload "+num(wl.mean)+" "+label(wl.unit)+" (L"+wl.n+")":"")+" · inj: "+injury+"\n"+
    (r.opponentProfile?"Opp "+r.opponent+" allows "+num(r.opponentProfile.perGame)+" "+market(r.market)+"/g (L"+r.opponentProfile.games+", "+ordinal(r.opponentProfile.rank)+" most of "+r.opponentProfile.teams+")\n":"")+
    "Score "+(100*score).toFixed(1)+"/100 (uncalibrated) · inputs: "+(context?used+", lineup, injuries, projected workload, exact-line sportsbook consensus":used||"n/a");
  });
  const priorIncomplete=({r,o})=>{
   if(!requireFullContext)return null;
   const exact=fullContextProofs?.get(r.platform+"|"+r.sport)?.rows.get(JSON.stringify([String(o.offerId),r.tier,r.side,r.market,r.line,dt(r.gameStartAt)]));
   return previous.find(m=>m.researchContext==="incomplete"&&offerKey(m,tier)===offerKey({...r,offerId:o.offerId},tier)&&m.playerId===exact?.playerId&&m.eventId===exact?.eventId&&m.providerPlayerId===exact?.providerPlayerId&&m.providerEventId===exact?.providerEventId);
  };
  const upgrade=picks.some(priorIncomplete);
  const update=games.has(gameKey(picks[0].r,tier));
  const head0=n=>(tier==="goblin"?"🟢":"🔵")+" **"+TIER+" Watchlist — PrizePicks "+g.sport+"** · "+g.pair.join(" vs ")+" · "+pt(g.start)+(update?(upgrade?"\nContext completed · ":"\nUpdate · ")+n+" new or changed "+TIER+" pick"+(n===1?"":"s"):"\nTop "+n+" of "+best.size+" verified "+TIER+" offers by research score")+(tier==="standard"?(requireFullContext?" (best side per exact threshold)":" (best side per player and market)"):"")+"\n\n";
  const head=head0(picks.length);
  const footer="\n\nResearch only: uncalibrated scores, not probabilities or qualified picks. Original offer verified in capture "+g.observedAt+" UTC; "+(requireFullContext?"full-context score verified as of capture; recheck current availability.":"participation and live availability unverified.")+" Opp = team total allowed to all players, not position-specific.";
  let body=lines.join("\n\n");
  while(lines.length>1&&(head+body+footer).length>1900){lines.pop();body=lines.join("\n\n");}
  const shown=picks.slice(0,lines.length);offset+=requireFullContext?shown.length:eligible.length;stats.selected-=picks.length-shown.length;
  const content=head0(shown.length)+body+footer;
  const item={id:hash(JSON.stringify([tier==="goblin"?"es_goblin_watchlist_v3":"es_standard_watchlist_v1",g.sport,g.start,g.pair,update?["update",...shown.map(x=>selectionKey(x.r,tier)).sort()]:shown.map(x=>x.member)])),dest,platform:"PrizePicks",deliveryType:"watchlistBatch",expiresAt:g.start,content,
   members:shown.map(({r,o,score})=>({...(tier==="goblin"?{}:{tier}),offerId:o.offerId,sport:g.sport,sourceDigest:r.sourceDigest,observedAt:r.observedAt,player:r.player,team:r.team,opponent:r.opponent,market:r.market,line:r.line,side:r.side,gameStartAt:r.gameStartAt,score,...((priorIncomplete({r,o}))?{researchContext:"complete",candidateId:priorIncomplete({r,o}).candidateId,playerId:priorIncomplete({r,o}).playerId,eventId:priorIncomplete({r,o}).eventId,providerPlayerId:priorIncomplete({r,o}).providerPlayerId,providerEventId:priorIncomplete({r,o}).providerEventId}:{})}))};
  if(requireFullContext&&!fullContextDelivery.admit(item,shown.map(x=>x.context))){miss("context_admission_failed");continue;}
  out.push(item);
  }
 }
 stats.batches=out.length;
 return {items:out,stats};
}

// Owner-reported provider permission, Dec 11 PT, issue #907. Discord-only; require exact authorized split destinations.
const underdogDiscordAllowed=cfg=>cfg?.verifiedSchema===true&&cfg?.split?.Underdog?.newProps==="1581098248381272074"&&cfg.split.Underdog.lineChanges==="1581099068061647048"&&cfg.split.Underdog.recommendations==="1581099219127632045";
function namedUnderdogObservations(report,inputs,now,convert,cfg){
 if(!underdogDiscordAllowed(cfg)||report?.kind!=="public_multisport_board_model_research_v1"||report.researchOnly!==true||report.rawRowsPublished!==0||!Array.isArray(report.movement))return [];
 const source="https://api.underdogfantasy.com/v1/over_under_lines",out=[],seen=new Set();
 const safe=x=>typeof x==="string"&&x.length>0&&x.length<=100&&!/[\x00-\x1f<>@`]/.test(x);
 const label=x=>x.replace(/[_*~|\\]/g," ");
 for(const m of report.movement){
  const earlier=dt(m.earlierObservedAt),later=dt(m.laterObservedAt);
  if(m.platform!=="Underdog"||!["NBA","NHL","NFL"].includes(m.sport)||m.comparison!=="first_and_last_observed_same_day"||m.counts?.scopeConflicts!==0||!digest(m.earlierDigest)||!digest(m.laterDigest)||m.earlierDigest===m.laterDigest||!(earlier<later&&later<=now&&now-later<=18*3600000)||day(earlier)!==day(now)||day(later)!==day(now))continue;
  const find=(d,t)=>inputs.filter(x=>x.platform==="Underdog"&&x.sport===m.sport&&x.d?.source===source&&x.r?.sha256===d&&x.r.observedAt===t);
  const aa=find(m.earlierDigest,m.earlierObservedAt),bb=find(m.laterDigest,m.laterObservedAt);
  if(aa.length!==1||bb.length!==1)continue;
  const old=convert({...aa[0].d,at:m.earlierObservedAt},m.earlierObservedAt,m.sport,{allTiers:true});
  const latest=convert({...bb[0].d,at:m.laterObservedAt},m.laterObservedAt,m.sport,{allTiers:true});
  const prior=new Map(old.map(o=>[o.offerId,o]));
  for(const o of latest){
   if(!o.identity||!o.offerId||!["standard","native_variant"].includes(o.tier)||!safe(o.identity.player)||!safe(o.market)||!Number.isFinite(o.line)||!(dt(o.identity.startAt)>now))continue;
   const p=prior.get(o.offerId);
   if(!p&&aa[0].d.rows.some(r=>r.offerId===o.offerId))continue;
   const scope=x=>JSON.stringify([x.providerPlayerId,x.providerEventId,x.market,x.period,x.identity.startAt]);
   if(p&&scope(p)!==scope(o))continue;
   const sides=(o.sides??[]).filter(s=>["Higher","Lower"].includes(s)).sort();
   if(!sides.length||p&&p.line===o.line&&p.tier===o.tier&&JSON.stringify([...p.sides].sort())===JSON.stringify(sides))continue;
   const id=hash(JSON.stringify(["es_underdog_named_v1",m.sport,o.offerId,o.tier,o.line,sides,p?.line,p?.tier,m.laterDigest]));
   if(seen.has(id))continue;seen.add(id);
   const change=p?(p.line===o.line?String(o.line):p.line+" → "+o.line):String(o.line);
   const expiry=o.nativeOffer?.expiresAt===null?Infinity:dt(o.nativeOffer?.expiresAt);
   if(!(expiry>now))continue;
   out.push({id,dest:p?"lineChanges":"newProps",platform:"Underdog",deliveryType:"namedObservation",expiresAt:Math.min(dt(o.identity.startAt),later+18*3600000,expiry),content:"**Underdog "+m.sport+" | "+(p?"Line / offer change":"Newly observed prop")+" — "+(o.tier==="standard"?"standard":"alternate")+"**\n"+label(o.identity.player)+" · "+label(o.market)+" · "+change+" · "+sides.join(" / ")+"\nObserved "+m.laterObservedAt+" UTC. Research observation; check original app for availability. Not a recommendation."});
  }
 }
 const n=out.filter(x=>x.dest==="newProps"),l=out.filter(x=>x.dest==="lineChanges"),ordered=[];
 for(let i=0;i<Math.max(n.length,l.length);i++){if(n[i])ordered.push(n[i]);if(l[i])ordered.push(l[i]);}
 return ordered;
}

// Owner-approved one-time exception (decision card, 2026-12-13 16:49Z): send the ranked watchlist for the
// 10:00 PT games once inside the 08:50-10:40 window, after the 9 AM capture. Only goblinWatchlist items,
// only on 2026-12-13 between 09:30 and 09:59 Pacific, only when explicitly dispatched. Expires by date.
const WATCHLIST_WINDOW_EXCEPTION="goblin_watchlist_20261213";
function watchlistWindowException(t,flag){
 if(flag!==WATCHLIST_WINDOW_EXCEPTION)return false;
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));
 const m=Number(p.hour)*60+Number(p.minute);
 return p.year+"-"+p.month+"-"+p.day==="2026-12-13"&&m>=570&&m<=599;
}
// Reserve in the archive before posting; confirm after a receipt whose channel matches. Ambiguous outcomes are not resent.
// A previous reservation is never replayed. Confirm only a uniquely matching bot message in the exact
// authorized destination, after the reservation and within the original HTTP retry horizon.
const NO_POST_REASONS=new Set(["expired_or_protected_after_reservation","admission_stopped_before_request"]);
async function retainNoPost(a,base,reservationBytes,reason,at){
 if(!Buffer.isBuffer(reservationBytes)||!NO_POST_REASONS.has(reason)||!Number.isFinite(at))throw Error("no_post_contract");
 const original=await a.read(base+"-reserved.json",{missingOk:true});
 if(!Buffer.isBuffer(original)||!original.equals(reservationBytes)||await a.read(base+"-confirmed.json",{missingOk:true}))throw Error("no_post_reservation");
 const key=base+"-not-posted.json",bytes=Buffer.from(JSON.stringify({kind:"discord_not_posted_v1",reservationDigest:hash(reservationBytes),reason,at:new Date(at).toISOString()})+"\n");
 await a.putIfAbsent(key,bytes);const got=await a.read(key);
 if(!Buffer.isBuffer(got)||!got.equals(bytes))throw Error("no_post_readback");
}
async function noPostRead(a,base){
 const raw=await a.read(base+"-not-posted.json",{missingOk:true});if(!raw)return false;
 const reservation=await a.read(base+"-reserved.json",{missingOk:true});
 if(!Buffer.isBuffer(reservation)||await a.read(base+"-confirmed.json",{missingOk:true}))throw Error("no_post_reservation");
 const p=JSON.parse(raw.toString()),r=JSON.parse(reservation.toString());
 if(r?.item?.deliveryType!=="incompleteContextResearch"||r.itemDigest!==hash(JSON.stringify(r.item))||p?.kind!=="discord_not_posted_v1"||p.reservationDigest!==hash(reservation)||!NO_POST_REASONS.has(p.reason)||!(Date.parse(r.at)<=Date.parse(p.at)))throw Error("no_post_contract");
 return true;
}
async function recoverDelivery(a,token,channel,base,it,client,botId,now,record,count=()=>{}){
 const fail=k=>{count(k);return false;};
 try{
  const raw=await a.read(base+"-reserved.json",{missingOk:true});
  const reservation=JSON.parse(raw?.toString()??"null"),at=Date.parse(reservation?.at);
  if(it.deliveryType==="incompleteContextResearch"){
   const saved=reservation?.item;
   if(saved?.id!==it.id||saved.dest!==it.dest||saved.platform!==it.platform||saved.deliveryType!==it.deliveryType||reservation.itemDigest!==hash(JSON.stringify(saved)))return fail("reservation_item_invalid");
   it=saved; // Use the original admitted content and source clock, not a later board revision.
  }
  if(!Number.isFinite(at)||!snow(botId))return fail("reservation_invalid");
  if(at>now()-60000)return fail("reservation_too_recent");
  const after=((BigInt(Math.max(0,at-1420070400000-1)))<<22n).toString();
  const response=await api(client,token,"GET","/channels/"+channel+"/messages?after="+after+"&limit=100");
  if(response.status!==200)return fail("history_read_unverified");
  const data=await response.json();
  if(!Array.isArray(data))return fail("history_schema_unverified");
  if(data.length>=100)return fail("history_page_full");
  const nonce=hash(base).slice(0,24);
  const hits=data.filter(j=>snow(j?.id)&&j.channel_id===channel&&j.author?.id===botId&&j.content===it.content&&
   Number.isFinite(Date.parse(j.timestamp))&&Date.parse(j.timestamp)>=at&&Date.parse(j.timestamp)<=Math.min(now(),at+120000)&&
   (it.deliveryType!=="incompleteContextResearch"||Date.parse(j.timestamp)<it.expiresAt)&&
   (j.nonce==null||String(j.nonce)===nonce));
  if(hits.length!==1)return fail(hits.length?"matching_message_ambiguous":"matching_message_missing");
  const j=hits[0],key=base+"-confirmed.json",bytes=Buffer.from(JSON.stringify({kind:"discord_delivery_receipt_v2",proof:hash(channel+"|"+j.id)})+"\n");
  // If delivery was interrupted before confirmation, register the actually delivered picks with the original clock.
  if(it.members?.length){if(!record)return fail("manifest_writer_missing");try{await record(it.members,Date.parse(j.timestamp));}catch{return fail("manifest_recovery_unverified");}}
  await a.putIfAbsent(key,bytes);
  const got=await a.read(key);if(!Buffer.isBuffer(got)||!got.equals(bytes))return fail("receipt_readback_unverified");return true;
 }catch{return fail("recovery_read_or_write_failed");}
}
async function deliver(a,env,cfg,items,client=fetch,{now=Date.now,botId=null,production=false,windowException=null,record=null,earlyConfirm=null,researchDeadline=Infinity}={}){
 if(windowException!==null&&items.some(it=>it.dest!=="goblinWatchlist"||it.deliveryType==="incompleteContextResearch"))throw Error("window_exception_scope");
 const blocked=t=>protectedWindow(t)&&!watchlistWindowException(t,windowException);
 const token=env.DISCORD_BOT_TOKEN,res={sent:0,alreadyClaimed:0,unconfirmedClaims:0,failed:0,expired:0,byDest:{},routingMode:cfg.split?"split":"legacy",byRoute:{},researchDispositionByRoute:{}};
 const sentMembers=[];Object.defineProperty(res,"sentMembers",{value:sentMembers,enumerable:false});
 const capSent={};let recoveryAttempts=0,earlySent=0;
 const early=it=>EARLY_TYPES.has(it.deliveryType);
 // A posted pick must be marked before anything else is sent, or it would never be graded.
 const markEarly=async(it,at)=>{if(!early(it))return true;try{await earlyConfirm(a,it,at);return true;}catch{res.earlyConfirmFailed=true;res.failed++;return false;}};
 if(items.some(early)&&(typeof earlyConfirm!=="function"||items.some(it=>early(it)&&it.dest!=="newProps")))throw Error("early_line_contract");
 const markResearch=(it,outcome)=>{
  if(!["watchlistBatch","incompleteContextResearch"].includes(it.deliveryType))return;
  const tier=it.dest==="standardWatchlist"?"standard":it.dest==="goblinWatchlist"?"goblin":"unverified";
  const members=it.members??[],sport=members[0]?.sport;
  const key=tier!=="unverified"&&["NBA","NHL","NFL"].includes(sport)&&members.every(m=>m.sport===sport)?tier+"."+sport+"."+it.deliveryType:"unverified";
  const by=res.researchDispositionByRoute[key]??(res.researchDispositionByRoute[key]={});by[outcome]=(by[outcome]??0)+1;
 };
 const recoveryCount=k=>{const d=res.recoveryReasons??={};d[k]=(d[k]??0)+1;};
 const recover=async (channel,base,it)=>{
  // A verified pre-request terminal hold is not sent and never replayed.
  // Old ambiguous reservations have no marker; keep their original hold.
  if(it.deliveryType==="incompleteContextResearch"){
   try{if(await noPostRead(a,base)){res.notPostedClaims=(res.notPostedClaims??0)+1;markResearch(it,"notPostedClaims");return;}}
   catch{recoveryCount("no_post_proof_unverified");res.unconfirmedClaims++;markResearch(it,"unconfirmedClaims");return;}
  }
  if(!production||recoveryAttempts>=10){recoveryCount("recovery_budget_or_mode");res.unconfirmedClaims++;markResearch(it,"unconfirmedClaims");return;}
  recoveryAttempts++;
  if(!await recoverDelivery(a,token,channel,base,it,client,botId,now,record,recoveryCount)){res.unconfirmedClaims++;markResearch(it,"unconfirmedClaims");return;}
  if(!await markEarly(it,now()))return;
  res.recoveredClaims=(res.recoveredClaims??0)+1;res.alreadyClaimed++;markResearch(it,"alreadyClaimed");
 };
 if(production&&(!cfg.verifiedSchema||cfg.status!=="enabled"||!snow(botId)))throw Error("production_config_unverified");
 for(const it of items){
  if(blocked(now())){res.protectedWindow=true;break;}
  const incomplete=it.deliveryType==="incompleteContextResearch";
  const research=incomplete||it.deliveryType==="watchlistBatch";
  if(production&&research&&now()>=researchDeadline){res.deferredResearch=(res.deferredResearch??0)+1;markResearch(it,"deferred");continue;}
  if(incomplete){if(!production||!record||!await incompleteDelivery.allowed(a,it,now(),{load:freshBoard.load,protectedWindow})){res.incompleteContextHeld=(res.incompleteContextHeld??0)+1;markResearch(it,"held");continue;}}
  else if(production&&!fullContextDelivery.allowed(it,now())){res.fullContextHeld=(res.fullContextHeld??0)+1;markResearch(it,"held");continue;}
  // No numeric cap on research watchlists. Normal movement/recommendation and results routes retain their existing caps.
  const watchSent=(res.byDest.goblinWatchlist??0)+(res.byDest.standardWatchlist??0);
  const tier=it.dest==="standardWatchlist"?"standard":"goblin";
  const watchRoutes=WATCHLIST_DESTS.has(it.dest)?(tier==="standard"?verifiedStandardRoutes:verifiedRoutes).get(cfg):null,pre=watchRoutes?routing.selectRoute(it,watchRoutes.active,tier):null;
  const capKey=pre?.status==="routed"?tier+"."+pre.key:it.dest;
  if(production&&!research&&!early(it)&&(WATCHLIST_DESTS.has(it.dest)?(capSent[capKey]??0)>=4:res.sent-watchSent-earlySent>=4))continue;
  if(!(DESTS.includes(it.dest)||WATCHLIST_DESTS.has(it.dest)&&watchlistChannel(cfg,it.dest)&&it.platform==="PrizePicks"&&["namedObservation","watchlistBatch","watchlistRecord","watchlistTest","incompleteContextResearch"].includes(it.deliveryType))||!digest(it.id)||typeof it.content!=="string"||!it.content||it.content.length>1900)throw Error("invalid_delivery_item");
  if(it.expiresAt!==undefined&&!(it.expiresAt>now())){res.expired++;markResearch(it,"expired");continue;}
  const verified=verifiedRoutes.get(cfg);
  if(WATCHLIST_DESTS.has(it.dest)&&(env.REQUIRE_GOBLIN_ROUTES==="1"&&!verified||verified?.raw!==(env.ELITE_STRIKERS_GOBLIN_ROUTES||undefined)))throw Error("routes_unverified");
  const std=verifiedStandardRoutes.get(cfg);
  if(it.dest==="standardWatchlist"&&((env.REQUIRE_STANDARD_ROUTES==="1"||env.ELITE_STRIKERS_STANDARD_ROUTES)&&!std||std?.raw!==(env.ELITE_STRIKERS_STANDARD_ROUTES||undefined)))throw Error("standard_routes_unverified");
  const target=watchRoutes?routing.selectRoute(it,watchRoutes.active,tier):{status:"legacy"};
  if(it.deliveryType==="watchlistTest"&&(target.status!=="routed"||target.key!==(it.testSport??"results")))throw Error("test_route_unverified");
  if(incomplete&&(target.status!=="routed"||target.key!==it.members?.[0]?.sport)){res.incompleteContextHeld=(res.incompleteContextHeld??0)+1;markResearch(it,"held");continue;}
  if(target.status==="blocked")throw Error("invalid_"+tier+"_route");
  const channel=target.status==="routed"?target.channel:WATCHLIST_DESTS.has(it.dest)?watchlistChannel(cfg,it.dest):cfg.split?cfg.split[it.platform]?.[it.dest]:cfg.channels[it.dest];
  if(!snow(channel))throw Error("unverified_platform_route");
  // Keep one atomic claim across legacy, split and rollback runs. Also honor preexisting destination claims.
  const ledger=id=>"morning/discord-bot-ledger/"+cfg.guildId+"/"+id+"/"+it.dest+"/"+it.id;
  const base=ledger(target.status==="routed"?watchlistChannel(cfg,it.dest):channel);
  if(target.status==="routed"){
   const prior=await a.read(ledger(channel)+"-confirmed.json",{missingOk:true});
   if(prior){
    let receipt;try{receipt=JSON.parse(prior.toString());}catch{}
    if(receipt?.kind==="discord_delivery_receipt_v2"&&digest(receipt.proof)){res.alreadyClaimed++;markResearch(it,"alreadyClaimed");}
    else{res.unconfirmedClaims++;markResearch(it,"unconfirmedClaims");}
    continue;
   }
   if(await a.read(ledger(channel)+"-reserved.json",{missingOk:true})){await recover(channel,ledger(channel),it);continue;}
  }
  const confirmedKey=base+"-confirmed.json",reservedKey=base+"-reserved.json",reservedAt=now();
  const reservation={at:new Date(reservedAt).toISOString(),...(incomplete?{item:it,itemDigest:hash(JSON.stringify(it))}:{})};
  const reservationBytes=Buffer.from(JSON.stringify(reservation)+"\n");
  if(!await a.putIfAbsent(reservedKey,reservationBytes)){
   const existing=await a.read(confirmedKey,{missingOk:true});
   if(existing){let receipt;try{receipt=JSON.parse(existing.toString("utf8"));}catch{}if(receipt?.kind==="discord_delivery_receipt_v2"&&digest(receipt.proof)){if(!await markEarly(it,now()))break;res.alreadyClaimed++;markResearch(it,"alreadyClaimed");continue;}}
   await recover(channel,base,it);continue;
  }
  if(blocked(now())||(it.expiresAt!==undefined&&!(it.expiresAt>now()))){if(incomplete)await retainNoPost(a,base,reservationBytes,"expired_or_protected_after_reservation",now());res.expired++;markResearch(it,"expired");continue;}
  if(!incomplete&&production&&!fullContextDelivery.allowed(it,now())){res.fullContextHeld=(res.fullContextHeld??0)+1;markResearch(it,"held");continue;}
  // Recheck admission before every HTTP attempt, including a 429 retry: the protected window, strict item expiry,
  // production full-context admission and (for incomplete research) the unchanged incompleteDelivery proof.
  let stopReason=null;
  const attemptAllowed=async()=>{
   const t=now();
   if(blocked(t)){stopReason="protected_window";return false;}
   if(it.expiresAt!==undefined&&!(it.expiresAt>t)){stopReason="expired";return false;}
   if(incomplete){if(!await incompleteDelivery.allowed(a,it,t,{load:freshBoard.load,protectedWindow})){stopReason="incomplete_context";return false;}return true;}
   if(production&&!fullContextDelivery.allowed(it,t)){stopReason="full_context";return false;}
   return true;
  };
  const r=await api(client,token,"POST","/channels/"+channel+"/messages",{content:it.content,nonce:hash(base).slice(0,24),enforce_nonce:true,allowed_mentions:{parse:[]}},attemptAllowed);
  if(r.stopped){
   // A stopped retry after reservation leaves the reservation in place without a receipt; the existing bounded
   // recovery (nonce + exact message match) settles it later, so nothing is replayed or duplicated here.
   if(r.attempted>0){const s=res.retryStopped??(res.retryStopped={});s[stopReason]=(s[stopReason]??0)+1;}
   if(incomplete){if(r.attempted===0)await retainNoPost(a,base,reservationBytes,"admission_stopped_before_request",now());res.incompleteContextHeld=(res.incompleteContextHeld??0)+1;markResearch(it,"held");continue;}
   if(stopReason==="protected_window"){res.protectedWindow=true;break;}
   if(stopReason==="expired"){res.expired++;markResearch(it,"expired");continue;}
   res.fullContextHeld=(res.fullContextHeld??0)+1;markResearch(it,"held");continue;
  }
  const j=r.status===200||r.status===201?await r.json():null;
  if(!j||!snow(j.id)||j.channel_id!==channel||(botId&&j.author?.id!==botId)||j.content!==it.content){res.failed++;markResearch(it,"failed");break;}
  const deliveredAt=Date.parse(j.timestamp);
  if(incomplete){
   // Never certify a late/ambiguous post as a timely candidate. Confirm the
   // exact immutable post manifest before the delivery receipt; a failed
   // manifest can then recover from the reserved original message safely.
   if(!(deliveredAt>=reservedAt-2000&&deliveredAt<=now()+2000&&deliveredAt<it.expiresAt)){res.failed++;markResearch(it,"failed");break;}
   try{await record(it.members,deliveredAt);res.manifests=(res.manifests??0)+1;}
   catch{res.manifestFailed=true;res.failed++;markResearch(it,"failed");break;}
  }
  const bytes=Buffer.from(JSON.stringify({kind:"discord_delivery_receipt_v2",proof:hash(channel+"|"+j.id)})+"\n");
  await a.putIfAbsent(confirmedKey,bytes);
  const got=await a.read(confirmedKey);if(!Buffer.isBuffer(got)||!bytes.equals(got))throw Error("delivery_receipt_readback_failed");
  if(!await markEarly(it,Number.isFinite(deliveredAt)?deliveredAt:now()))break;
  if(early(it))earlySent++;
  res.sent++;res.byDest[it.dest]=(res.byDest[it.dest]??0)+1;
  capSent[capKey]=(capSent[capKey]??0)+1;
  if(it.members)sentMembers.push(...it.members);
  // Record each confirmed watchlist batch before sending the next one, so a later failure in this run can never
  // leave a confirmed pick out of the history that suppresses repeats. A failed record stops all further sends.
  if(!incomplete&&it.members?.length&&record){
   try{await record(it.members);res.manifests=(res.manifests??0)+1;}
   catch{res.manifestFailed=true;res.failed++;markResearch(it,"failed");break;}
  }
  // Only increment after the exact Discord response and immutable receipt readback succeed.
  // Report fixed enums only, never names, thresholds, channel IDs, message IDs or content.
  const type=["namedObservation","watchlistBatch","watchlistRecord","watchlistTest","qualified","aggregate","incompleteContextResearch",...EARLY_TYPES].includes(it.deliveryType)?it.deliveryType:"other";
  const routeKey=target.status==="routed"?tier+"."+target.key+"."+type:(cfg.split?it.platform:"legacy")+"."+it.dest+"."+type;
  res.byRoute[routeKey]=(res.byRoute[routeKey]??0)+1;markResearch(it,"confirmed");
 }
 return res;
}
async function productionWatchlists(a,report,inputs,now,convert,posted,verifiedDestinations,proofs=null){
 const fullContextProofs=proofs??await fullContext.readProofs(a,report,now,day);
 const build=tier=>!posted?{items:[],stats:{status:"history_unavailable"}}:verifiedDestinations[tier+"Watchlist"]==="verified"?
   goblinWatchlist(report,inputs,now,convert,{tier,posted,requireFullContext:true,fullContextProofs}):{items:[],stats:{status:"destination_unverified"}};
 return {goblin:build("goblin"),standard:build("standard")};
}
async function productionIncompleteResearch(a,fresh,now,convert,posted,verifiedDestinations,{clock=Date.now}={}){
 const proofs=await fullContext.readProofs(a,fresh?.report,now,day);
 const result=await incompleteDelivery.prepare(a,fresh,proofs,now,convert,posted,{load:freshBoard.load,clock,protectedWindow});
 return {...result,items:result.items.filter(x=>verifiedDestinations[x.dest]==="verified")};
}
module.exports={api,recoverDelivery,retainNoPost,noPostRead,productionIncompleteResearch,productionWatchlists,watchlistHistory,WATCHLIST_DESTS,watchlistWindowException,config,route,digests,verify,deliver,productionItems,namedObservations,goblinWatchlist,namedUnderdogObservations,underdogDiscordAllowed,DESTS};
if(require.main===module)(async()=>{
 const researchDeadline=Date.now()+10.5*60000;
 const mode=process.env.ES_MODE??"verify",cfg=config(process.env);
 const exception=mode==="deliver"&&watchlistWindowException(Date.now(),process.env.ES_WINDOW_EXCEPTION)?process.env.ES_WINDOW_EXCEPTION:null;
 if(protectedWindow(Date.now())&&!exception){console.log(JSON.stringify({status:"protected_window_skip",paidRequests:0}));return;}
 if(!["verify","test","deliver"].includes(mode))throw Error("unsupported_mode");
 if(!["enabled","configured_disabled"].includes(cfg.status)){console.log(JSON.stringify({status:cfg.status,delivery:"inactive"}));if(mode==="deliver")process.exitCode=1;return;}
 const v=await verify(process.env,cfg);console.log(JSON.stringify({verify:{status:v.status,destinations:v.destinations}}));
 if(v.status!=="all_destinations_verified"){
  process.exitCode=1;
  if(v.status!=="standard_destination_unverified"||mode!=="deliver")return;
 }
 if(mode==="verify")return;
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),a=archiveFrom(process.env);
 if(mode==="test"){const run=process.env.GITHUB_RUN_ID??"local";
  const items=(cfg.split?["PrizePicks","Underdog"].flatMap(platform=>DESTS.map(d=>({d,platform}))):DESTS.map(d=>({d}))).map(({d,platform})=>({id:hash(JSON.stringify(platform?["es_test_v1",d,run,platform]:["es_test_v1",d,run])),dest:d,platform,content:"🧪 **Test message** from Sports Research Bot for #"+({newProps:"new-props",lineChanges:"line-changes",recommendations:"recommendations"})[d]+". No live offer or prediction."}));
  const out=await deliver(a,process.env,cfg,items,fetch,{botId:v.botId});console.log(JSON.stringify({mode,...out}));if(out.failed||out.unconfirmedClaims||out.sent+out.alreadyClaimed!==items.length)process.exitCode=1;return;}
 if(mode==="deliver"){if(cfg.status!=="enabled"){console.log(JSON.stringify({status:"production_delivery_disabled"}));return;}
  if(!cfg.verifiedSchema)throw Error("verified_route_secret_required");
  const fs=require("node:fs"),read=f=>{try{return JSON.parse(fs.readFileSync(f,"utf8"));}catch(e){if(e.code==="ENOENT")return null;throw e;}};
  const report=read("data/multisport-board-model-research.json"),now=Date.now();
  const approval=read("data/approved-individual-prop-research.json"),q=read("data/model-qualification.json");
  const items=cfg.split?["PrizePicks","Underdog"].flatMap(platform=>productionItems(report?{...report,movement:(report.movement??[]).filter(m=>m.platform===platform)}:null,platform==="PrizePicks"?approval:underdogDiscordAllowed(cfg)?approval:null,now,null,q,platform==="Underdog"&&underdogDiscordAllowed(cfg)).map(it=>({...it,platform}))):productionItems(report,approval,now,null,q);
  let watchlistStats=null;
  if(cfg.verifiedSchema){
   try{
    const {discover}=require("./multisport-board-model-intake.cjs"),{fromPartner}=require("./morning-paper-research.cjs");
    const priorRuns=(report?.results??[]).filter(r=>r.lane==="manual"&&/^\d+$/.test(r.sourceRun??"")).map(r=>r.sourceRun);
    const inputs=report?await discover(a,day(now),new Date(now).toISOString(),null,priorRuns):[];
    const named=namedObservations(report,inputs,now,fromPartner);
    const under=namedUnderdogObservations(report,inputs,now,require("./morning-underdog-paper-input.cjs").offers,cfg);
    const combined=[];for(let i=0;i<Math.max(named.length,under.length);i++){if(named[i])combined.push(named[i]);if(under[i])combined.push(under[i]);}
    const recs=items.filter(x=>x.dest==="recommendations"),summaries=items.filter(x=>x.dest!=="recommendations");
    // Never treat an unreadable delivery history as an empty watchlist.
    let posted;
    try{posted=await watchlistHistory(a,now);}
    catch{
     process.exitCode=1;
     console.log(JSON.stringify({watchlist:"history_unavailable"}));
    }
    // Archived 6/9 AM report still drives movement notices. Current watchlists
    // use the fresh, exact native offer subset and its own restricted score
    // packet. Do not silently rank an older board when a fresh poll supersedes it.
    let watchReport=report,watchInputs=inputs,freshContext=null;
    if(posted&&!exception){
     try{
      const fresh=await require("./fresh-watchlist-context.cjs").runBounded(a);
      console.log(JSON.stringify({freshWatchlist:fresh.status,scopes:fresh.stats,evidence:fresh.evidence??{},paidRequests:0}));
      if(fresh.status!=="manifest_missing"){watchReport=fresh.report??null;watchInputs=fresh.inputs??[];}
      if(fresh.status==="fresh_evaluated")freshContext=fresh;
     }catch{watchReport=null;watchInputs=[];console.log(JSON.stringify({freshWatchlist:"source_or_context_unverified"}));}
    }
    const proofs=await fullContext.readProofs(a,watchReport,Date.now(),day);
    const {goblin:wl,standard:sw}=await productionWatchlists(a,watchReport,watchInputs,Date.now(),fromPartner,posted,v.destinations,proofs);
    let partial={items:[],stats:{status:"fresh_context_unavailable"}};
    if(freshContext&&posted&&!exception){
     try{partial=await productionIncompleteResearch(a,freshContext,Date.now(),fromPartner,posted,v.destinations);}
     catch{partial={items:[],stats:{status:"pending_context_ledger_unverified"}};}
    }
    const partialItems=partial.items.filter(x=>v.destinations[x.dest]==="verified");
    watchlistStats={goblin:wl.stats,standard:sw.stats,incompleteContextResearch:partial.stats};const watchlist=[...wl.items,...sw.items,...partialItems];
    // Window exception: only the watchlist for games starting within the next hour.
    if(exception)items.splice(0,items.length,...watchlist.filter(x=>x.expiresAt<=now+3600000));
    else items.splice(0,items.length,...recs,...combined,...summaries,...watchlist);
   }catch{console.log(JSON.stringify({namedObservations:"archive_input_unverified"}));}
  }
  // Early-line picks go first: they are the most time-sensitive, and a failure here must not stop other messages.
  const earlyLine=require("./early-line-picks.cjs");let earlyStats=null;
  if(!exception&&cfg.split)try{const e=await earlyLine.prepare(a,{underdogAllowed:underdogDiscordAllowed(cfg)});earlyStats=e.stats;items.unshift(...e.items);}
  catch{earlyStats={status:"early_line_unverified"};}
  if(exception&&items.some(x=>x.dest!=="goblinWatchlist"))items.splice(0,items.length);
  // Record exactly which watchlist picks were confirmed, for the daily graded record, one manifest per confirmed batch.
  const {recordPosts}=require("./goblin-watchlist-record.cjs");
  const out=await deliver(a,process.env,cfg,items,fetch,{botId:v.botId,production:true,windowException:exception,researchDeadline,earlyConfirm:earlyLine.confirm,record:(m,postedAt=Date.now())=>recordPosts(a,day(postedAt),m,postedAt)});
  const watchlistManifest=out.manifestFailed?"failed":out.manifests?"recorded":null;
  if(out.manifestFailed)process.exitCode=1;
  console.log(JSON.stringify({watchlistManifest}));
  console.log(JSON.stringify({status:out.failed||out.unconfirmedClaims?"production_delivery_unconfirmed":out.sent?"production_delivered":items.length?"production_no_new_delivery":"production_no_eligible_events",candidates:items.length,...out,watchlist:watchlistStats,earlyLine:earlyStats,rawRowsPublished:0,paidRequests:0}));
  if(out.failed||out.unconfirmedClaims)process.exitCode=1;}
})().catch(e=>{console.error(JSON.stringify({status:"discord_bot_destinations_failed",reason:String(e?.message||"error").replace(/[^a-z_ ]/gi,"").slice(0,60)}));process.exitCode=1;});
