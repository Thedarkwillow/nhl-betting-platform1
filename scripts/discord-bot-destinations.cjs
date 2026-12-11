"use strict";
// Outbound Discord delivery with the existing bot token to an additional, owner-authorized server (Elite Strikers,
// PROP NEXUS channels). Production uses only the already verified ELITE_STRIKERS_DISCORD_ROUTES secret.
// Owner authorized enablement; ELITE_STRIKERS_ENABLED=0 disables production immediately. Needs only View Channel, Send Messages, Embed Links (no Administrator, Manage Webhooks,
// Manage Messages or Manage Channels). Never reads messages. Separate claim ledger per server and destination in the
// restricted archive (reserve before send, confirm after). Personal-server webhooks are untouched.
// Content: research digests (counts only, no player-level or restricted Underdog data) to #new-props and
// #line-changes; #recommendations receives only independently qualified suggestions (none until a model qualifies).
const {createHash}=require("node:crypto");
const {config:verifiedConfig,protectedWindow}=require("./elite-strikers-discord-outbound.cjs");
const {buildSuggestions,isQualifiedSuggestion}=require("./project-discord-suggestions.cjs");
const API="https://discord.com/api/v10",snow=x=>typeof x==="string"&&/^\d{17,20}$/.test(x);
const DESTS=["newProps","lineChanges","recommendations"];
const hash=x=>createHash("sha256").update(x).digest("hex");
function config(env){
 // Prefer the exact secret verified by live run 48502083062. The older schema is retained only for compatibility.
 if(env.ELITE_STRIKERS_DISCORD_ROUTES){
  const c=verifiedConfig(env);if(c.status!=="configured")return {status:c.status};
  return {status:env.ELITE_STRIKERS_ENABLED==="0"?"configured_disabled":"enabled",verifiedSchema:true,guildId:c.guildId,channels:{newProps:c.channels["new-props"],lineChanges:c.channels["line-changes"],recommendations:c.channels.recommendations}};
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
async function api(client,token,method,path,body){
 for(let i=0;i<3;i++){
  const r=await client(API+path,{method,headers:{Authorization:"Bot "+token,"Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,redirect:"error",signal:AbortSignal.timeout(15000)});
  if(r.status===429){const j=await r.json().catch(()=>({}));await new Promise(s=>setTimeout(s,Math.min(10000,1000*(Number(j.retry_after)||1))));continue;}
  return r;}
 return {status:429,ok:false};
}
async function verify(env,cfg,client=fetch){
 const token=env.DISCORD_BOT_TOKEN;if(!token)return {status:"bot_token_missing"};
 const me=await api(client,token,"GET","/users/@me");if(me.status!==200)return {status:"bot_authentication_failed"};
 const bot=await me.json();if(bot?.bot!==true||!snow(bot.id))return {status:"bot_authentication_failed"};
 const out={};for(const d of DESTS){const r=await api(client,token,"GET","/channels/"+cfg.channels[d]);const j=r.status===200?await r.json():null;
  out[d]=j&&j.id===cfg.channels[d]&&j.guild_id===cfg.guildId&&j.type===0?"verified":"unverified_http_"+r.status;}
 return {status:DESTS.every(d=>out[d]==="verified")?"all_destinations_verified":"destination_unverified",destinations:out,botId:bot.id};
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
 return {id:hash(JSON.stringify(["es_daily_goblin_research_v1",day(now)])),dest:"newProps",content};
}
function productionItems(report,approval,now,goblinReport=null,qualification=null){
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
   items.push({id:hash(JSON.stringify(["es_public_comparison_v2",dest,rows.map(r=>r.identity)])),dest,content:"📋 **Prop Nexus research update — not a recommendation.**\n"+rows.map(r=>r.text).join("\n")+"\nObserved snapshot comparisons for "+day(now)+" Pacific; counts can overlap and do not establish current native availability. No individual offers or restricted rows shared."});
  }
 }
 // The producer is not yet live. Only existing, validated, fresh approval rows with explicit publication
 // provenance may pass. No Underdog named rows without verified publication rights; owner allows Standard and Goblin.
 if(approval?.kind==="approved_individual_prop_research_v1"&&Array.isArray(approval.rows)&&approval.rows.length<=2000){
  const permitted=approval.rows.filter(r=>r?.offer?.book==="prizepicks"&&["standard","goblin"].includes(r.offer.tier)&&r.offer.source==="partner-api.prizepicks.com"&&r.offer.derivedPublicationAuthorized===true&&r.offer.restricted!==true);
  // Validate every row together first so a conflicting side cannot be hidden by the publication filter.
  const eligible=new Set(buildSuggestions(approval,now).map(e=>e.id));
  for(const e of buildSuggestions({...approval,rows:permitted},now)){
   if(!eligible.has(e.id)||!isQualifiedSuggestion(e))continue;
   // Do not publish provider IDs or unreviewed evidence summaries. The validated display text already
   // excludes IDs and uses safe labels, but omit the evidence summary (could include restricted context).
   const r=permitted.find(r=>{const o=r.offer;return JSON.stringify([o.book,o.sport,o.eventId,o.playerId,o.marketId,o.scope,o.tier])===e.base&&o.line===e.line&&o.side===e.side&&o.evidenceSha256===e.offerEvidence&&r.model.modelRevision===e.modelRevision;});
   if(!r)continue;
   const o=r.offer,m=r.model;
   items.push({id:e.id,dest:"recommendations",expiresAt:Math.min(dt(o.gameStartAt),dt(o.verifiedAt)+15*60000,dt(approval.generatedAt)+15*60000,dt(m.dataObservedAt)+90*60000,dt(r.qualification.reviewedAt)+15*60000),content:"**Qualified "+(o.tier==="goblin"?"Goblin":"Standard")+" research — PrizePicks "+o.sport.toUpperCase()+"**\n"+o.player+" vs "+o.opponent+" · "+o.market+" "+o.side+" "+o.line+"\nProjection: "+m.projection.toFixed(2)+" · estimated probability: "+(100*m.probability).toFixed(1)+"% · confidence: "+m.confidence+"\nModel estimate, not a guarantee. Verify the current original offer."});
  }
 }
 return items;
}

// Reserve in the archive before posting; confirm after a receipt whose channel matches. Ambiguous outcomes are not resent.
async function deliver(a,env,cfg,items,client=fetch,{now=Date.now,botId=null,production=false}={}){
 const token=env.DISCORD_BOT_TOKEN,res={sent:0,alreadyClaimed:0,unconfirmedClaims:0,failed:0,expired:0,byDest:{}};
 if(production&&(!cfg.verifiedSchema||cfg.status!=="enabled"||!snow(botId)))throw Error("production_config_unverified");
 for(const it of items){
  if(protectedWindow(now())){res.protectedWindow=true;break;}
  if(production&&res.sent>=4)break;
  if(!DESTS.includes(it.dest)||!digest(it.id)||typeof it.content!=="string"||!it.content||it.content.length>1900)throw Error("invalid_delivery_item");
  if(it.expiresAt!==undefined&&!(it.expiresAt>now())){res.expired++;continue;}
  const base="morning/discord-bot-ledger/"+cfg.guildId+"/"+cfg.channels[it.dest]+"/"+it.dest+"/"+it.id;
  const confirmedKey=base+"-confirmed.json",reservedKey=base+"-reserved.json";
  if(!await a.putIfAbsent(reservedKey,Buffer.from(JSON.stringify({at:new Date(now()).toISOString()})+"\n"))){
   const existing=await a.read(confirmedKey,{missingOk:true});
   if(existing){let receipt;try{receipt=JSON.parse(existing.toString("utf8"));}catch{}if(receipt?.kind==="discord_delivery_receipt_v2"&&digest(receipt.proof)){res.alreadyClaimed++;continue;}}
   res.unconfirmedClaims++;continue;
  }
  if(protectedWindow(now())||(it.expiresAt!==undefined&&!(it.expiresAt>now()))){res.expired++;continue;}
  const r=await api(client,token,"POST","/channels/"+cfg.channels[it.dest]+"/messages",{content:it.content,nonce:hash(base).slice(0,24),enforce_nonce:true,allowed_mentions:{parse:[]}});
  const j=r.status===200||r.status===201?await r.json():null;
  if(!j||!snow(j.id)||j.channel_id!==cfg.channels[it.dest]||(botId&&j.author?.id!==botId)||j.content!==it.content){res.failed++;break;}
  const bytes=Buffer.from(JSON.stringify({kind:"discord_delivery_receipt_v2",proof:hash(cfg.channels[it.dest]+"|"+j.id)})+"\n");
  await a.putIfAbsent(confirmedKey,bytes);
  const got=await a.read(confirmedKey);if(!Buffer.isBuffer(got)||!bytes.equals(got))throw Error("delivery_receipt_readback_failed");
  res.sent++;res.byDest[it.dest]=(res.byDest[it.dest]??0)+1;
 }
 return res;
}
module.exports={config,route,digests,verify,deliver,productionItems,DESTS};
if(require.main===module)(async()=>{
 const mode=process.env.ES_MODE??"verify",cfg=config(process.env);
 if(protectedWindow(Date.now())){console.log(JSON.stringify({status:"protected_window_skip",paidRequests:0}));return;}
 if(!["verify","test","deliver"].includes(mode))throw Error("unsupported_mode");
 if(!["enabled","configured_disabled"].includes(cfg.status)){console.log(JSON.stringify({status:cfg.status,delivery:"inactive"}));if(mode==="deliver")process.exitCode=1;return;}
 const v=await verify(process.env,cfg);console.log(JSON.stringify({verify:{status:v.status,destinations:v.destinations}}));
 if(v.status!=="all_destinations_verified"){process.exitCode=1;return;}
 if(mode==="verify")return;
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),a=archiveFrom(process.env);
 if(mode==="test"){const run=process.env.GITHUB_RUN_ID??"local";
  const items=DESTS.map(d=>({id:hash(JSON.stringify(["es_test_v1",d,run])),dest:d,content:"🧪 **Test message** from Sports Research Bot for #"+({newProps:"new-props",lineChanges:"line-changes",recommendations:"recommendations"})[d]+". No live offer or prediction."}));
  const out=await deliver(a,process.env,cfg,items,fetch,{botId:v.botId});console.log(JSON.stringify({mode,...out}));if(out.failed||out.unconfirmedClaims||out.sent+out.alreadyClaimed!==3)process.exitCode=1;return;}
 if(mode==="deliver"){if(cfg.status!=="enabled"){console.log(JSON.stringify({status:"production_delivery_disabled"}));return;}
  if(!cfg.verifiedSchema)throw Error("verified_route_secret_required");
  const fs=require("node:fs"),read=f=>{try{return JSON.parse(fs.readFileSync(f,"utf8"));}catch(e){if(e.code==="ENOENT")return null;throw e;}};
  const items=productionItems(read("data/multisport-board-model-research.json"),read("data/approved-individual-prop-research.json"),Date.now(),read("data/tier-challenger-research.json"),read("data/model-qualification.json"));
  const out=await deliver(a,process.env,cfg,items,fetch,{botId:v.botId,production:true});
  console.log(JSON.stringify({status:out.failed||out.unconfirmedClaims?"production_delivery_unconfirmed":out.sent?"production_delivered":items.length?"production_no_new_delivery":"production_no_eligible_events",candidates:items.length,...out,rawRowsPublished:0,paidRequests:0}));
  if(out.failed||out.unconfirmedClaims)process.exitCode=1;}
})().catch(e=>{console.error(JSON.stringify({status:"discord_bot_destinations_failed",reason:String(e?.message||"error").replace(/[^a-z_ ]/gi,"").slice(0,60)}));process.exitCode=1;});
