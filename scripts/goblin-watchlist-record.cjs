"use strict";
// Daily Goblin watchlist record (owner request, Dec 13 PT). Grades exactly the picks the watchlist posted on a
// Pacific day, from official finals only, and posts one research-only record to the same watchlist channel.
// Not platform settlement, not model qualification and never a recommendation. Pending results stay pending.
const {createHash}=require("node:crypto");
const PREFIX="morning/goblin-watchlist-posts/";
const dt=Date.parse,hash=x=>createHash("sha256").update(x).digest("hex");
const day=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const pacificHour=t=>Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",hourCycle:"h23"}).format(new Date(t)));
const key=x=>JSON.stringify(x);
const validDay=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d);

// Append-only manifest of posted picks: one immutable object per delivery run, numbered 0, 1, 2...
async function recordPosts(a,date,members,at){
 if(!validDay(date)||!Array.isArray(members)||!members.length)return null;
 const bytes=Buffer.from(JSON.stringify({kind:"goblin_watchlist_posts_v1",date,postedAt:new Date(at).toISOString(),members})+"\n");
 for(let n=0;n<1000;n++){
  const k=PREFIX+date+"/"+n+".json";
  if(await a.putIfAbsent(k,bytes)){const got=await a.read(k);if(!Buffer.isBuffer(got)||!bytes.equals(got))throw Error("watchlist_manifest_readback_failed");return n;}
 }
 throw Error("watchlist_manifest_full");
}
async function readPosts(a,date){
 const picks=new Map();
 for(let n=0;n<1000;n++){
  const b=await a.read(PREFIX+date+"/"+n+".json",{missingOk:true});if(!b)break;
  const d=JSON.parse(b.toString("utf8"));
  if(d?.kind!=="goblin_watchlist_posts_v1"||d.date!==date||!Array.isArray(d.members))throw Error("watchlist_manifest_invalid");
  for(const m of d.members){const k=key([m.sport,m.offerId,m.line,m.side]);if(!picks.has(k))picks.set(k,m);}
 }
 return [...picks.values()];
}
// identities: Map offerId -> {playerId,eventId,startAt}; finals: history() rows (official finals only).
function gradePicks(picks,identities,finals,now){
 const by=new Map();
 for(const v of finals){
  if(v?.officialFinal!==true||!Number.isSafeInteger(v.value)||!(dt(v.availableAt)<=now))continue;
  const k=key([v.sport,v.market,String(v.playerId),String(v.eventId)]),u=by.get(k);
  if(!by.has(k))by.set(k,v);else if(u&&(u.value!==v.value||dt(u.startAt)!==dt(v.startAt)))by.set(k,null);
 }
 return picks.map(p=>{
  const id=identities.get(p.offerId);
  if(!id||dt(id.startAt)!==dt(p.gameStartAt))return {...p,outcome:"pending",reason:"identity_unresolved"};
  const f=by.get(key([p.sport,p.market,String(id.playerId),String(id.eventId)]));
  if(f===null)return {...p,outcome:"pending",reason:"conflicting_finals"};
  if(!f||dt(f.startAt)!==dt(p.gameStartAt)||!(dt(f.availableAt)>dt(f.startAt)))return {...p,outcome:"pending",reason:"final_missing"};
  const higher=f.value>p.line,lower=f.value<p.line;
  const outcome=!higher&&!lower?"push":(p.side==="Higher"?higher:lower)?"hit":"miss";
  return {...p,outcome,actual:f.value};
 });
}
const label=x=>String(x).replace(/[_*~|\\]/g," ").replace(/^sog$/,"shots on goal");
function recordItems(date,graded,tier="goblin"){
 const TIER=tier==="goblin"?"Goblin":"Standard";
 if(!graded.length)return [];
 const c=o=>graded.filter(g=>g.outcome===o).length,hits=c("hit"),misses=c("miss"),pushes=c("push"),pending=c("pending");
 const rate=(h,m)=>h+m?(100*h/(h+m)).toFixed(1)+"%":"n/a";
 const sports=[...new Set(graded.map(g=>g.sport))].sort().map(s=>{const x=graded.filter(g=>g.sport===s),h=x.filter(g=>g.outcome==="hit").length,m=x.filter(g=>g.outcome==="miss").length;return s+" "+h+"/"+(h+m)+" ("+rate(h,m)+")";});
 const games=new Map();for(const g of graded){const k=key([g.sport,g.gameStartAt,[g.team,g.opponent].sort()]);if(!games.has(k))games.set(k,[]);games.get(k).push(g);}
 const tops=[...games.values()].map(x=>[...x].sort((a,b)=>(b.score??0)-(a.score??0))[0]),th=tops.filter(g=>g.outcome==="hit").length,tm=tops.filter(g=>g.outcome==="miss").length;
 const pretty=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"short",month:"short",day:"numeric"}).format(new Date(date+"T12:00:00Z"));
 const summary="📊 **"+TIER+" Watchlist record — "+pretty+"** · research only\n"+
  "Posted picks: "+graded.length+" · ✅ "+hits+" hits · ❌ "+misses+" misses · ➖ "+pushes+" pushes"+(pending?" · ⏳ "+pending+" pending":"")+"\n"+
  "Hit rate (pushes excluded): "+rate(hits,misses)+"\n"+sports.join(" · ")+"\n"+
  "Top-ranked pick per game: "+th+"/"+(th+tm)+" ("+rate(th,tm)+")\n"+
  "Graded from official finals, not platform settlement. Research scores are uncalibrated; past results are not probabilities.";
 const icon={hit:"✅",miss:"❌",push:"➖",pending:"⏳"};
 const lines=[];
 for(const x of [...games.values()].sort((a,b)=>dt(a[0].gameStartAt)-dt(b[0].gameStartAt)||a[0].sport.localeCompare(b[0].sport))){
  lines.push("**"+x[0].sport+" · "+[x[0].team,x[0].opponent].sort().join(" vs ")+"**");
  for(const g of [...x].sort((a,b)=>(b.score??0)-(a.score??0)))lines.push(icon[g.outcome]+" "+label(g.player)+" "+g.side+" "+g.line+" "+label(g.market)+(Number.isFinite(g.actual)?" — "+g.actual:""));
 }
 const chunks=[];let cur="";
 for(const l of lines){if(cur&&(cur+"\n"+l).length>1800){chunks.push(cur);cur="";}cur=cur?cur+"\n"+l:l;}
 if(cur)chunks.push(cur);
 const parts=[summary,...chunks.map((t,i)=>"**"+TIER+" Watchlist record — "+pretty+" (details "+(i+1)+"/"+chunks.length+")**\n"+t)];
 return parts.map((content,i)=>({id:hash(key(tier==="goblin"?["es_goblin_watchlist_record_v1",date,i]:["es_standard_watchlist_record_v1",date,i])),dest:tier+"Watchlist",platform:"PrizePicks",deliveryType:"watchlistRecord",content}));
}
// Post when every pick is graded, or from noon Pacific on the following day with pending picks shown.
function ready(date,graded,now){
 if(!graded.length)return false;
 if(graded.every(g=>g.outcome!=="pending"))return true;
 return day(now)>date&&pacificHour(now)>=12;
}
async function resolveIdentities(a,picks,{discover,convert,asOfIdentity,exactOffers},date,now){
 const out=new Map(),groups=new Map();
 for(const p of picks){const k=key([p.sport,p.sourceDigest,p.observedAt]);if(!groups.has(k))groups.set(k,p);}
 // Archived captures are only readable with a clock on the same Pacific date as the capture, so a record built
 // the next day reads them as of the end of that date (never later than now).
 const latest=Math.max(...[...groups.values()].map(p=>dt(p.observedAt)));
 let at=now;
 if(day(at)!==date){at=latest;for(const step of [12*3600000,6*3600000,3600000,600000,60000])while(at+step<now&&day(at+step)===date)at+=step;}
 const inputs=groups.size?await discover(a,date,new Date(at).toISOString(),null,[]):[];
 for(const p of groups.values()){
  const x=inputs.find(i=>i.platform==="PrizePicks"&&i.sport===p.sport&&i.r?.sha256===p.sourceDigest&&i.r.observedAt===p.observedAt&&Array.isArray(i.d?.rows));
  if(!x)continue;
  const ctx=await asOfIdentity(a,p.observedAt);
  for(const m of exactOffers(convert(p.sport,x.d.rows,p.observedAt,{allTiers:true}),p.sport,ctx.events,p.observedAt,"PrizePicks"))out.set(m.offerId,{playerId:m.playerId,eventId:m.eventId,startAt:m.startAt});
 }
 return out;
}
async function build(a,date,now,deps){
 const all=await readPosts(a,date);
 if(!all.length)return [];
 const identities=await resolveIdentities(a,all,deps,date,now);
 const finals=[...new Set(all.map(p=>p.sport))].flatMap(sport=>deps.history(deps.root,new Date(now).toISOString(),{sport}));
 const out=[];
 for(const tier of ["goblin","standard"]){
  const picks=all.filter(p=>(p.tier??"goblin")===tier);if(!picks.length)continue;
  const graded=gradePicks(picks,identities,finals,now);
  const counts={};for(const g of graded)counts[g.outcome]=(counts[g.outcome]??0)+1;
  const reasons={};for(const g of graded)if(g.reason)reasons[g.reason]=(reasons[g.reason]??0)+1;
  out.push({tier,date,picks:picks.length,counts,pendingReasons:reasons,ready:ready(date,graded,now),items:recordItems(date,graded,tier)});
 }
 return out;
}
module.exports={recordPosts,readPosts,gradePicks,recordItems,ready,build,resolveIdentities,PREFIX};
if(require.main===module)(async()=>{
 const D=require("./discord-bot-destinations.cjs"),{protectedWindow}=require("./elite-strikers-discord-outbound.cjs");
 const now=Date.now();
 if(protectedWindow(now)){console.log(JSON.stringify({status:"protected_window_skip"}));return;}
 const cfg=D.config(process.env);
 if(cfg.status!=="enabled"||!cfg.watchlist&&!cfg.standardWatchlist){console.log(JSON.stringify({status:"watchlist_not_enabled"}));return;}
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),a=archiveFrom(process.env);
 const deps={discover:require("./multisport-board-model-intake.cjs").discover,convert:require("./morning-paper-research.cjs").fromPartner,exactOffers:require("./morning-paper-research.cjs").exactOffers,
  history:require("./morning-paper-research.cjs").history,asOfIdentity:require("./current-independent-identity.cjs").asOfIdentity,root:require("node:path").resolve(__dirname,"..")};
 const v=await D.verify(process.env,cfg);
 if(![v.destinations?.goblinWatchlist,v.destinations?.standardWatchlist].includes("verified")){console.log(JSON.stringify({status:"watchlist_unverified"}));process.exitCode=1;return;}
 for(const date of [day(now-86400000),day(now)]){
  for(const r of await build(a,date,now,deps)){
  const summary={tier:r.tier,date,picks:r.picks,counts:r.counts,pendingReasons:r.pendingReasons,ready:r.ready};
  // Preview: print the provisional pick-by-pick record (owner-authorized derived names) without posting anything.
  if(process.env.RECORD_PREVIEW==="1"){console.log(JSON.stringify({status:"record_preview",...summary}));for(const it of r.items)console.log(it.content);continue;}
  // Fail closed: never publish while any posted pick can't be tied back to its original archived offer.
  if(r.pendingReasons.identity_unresolved){console.log(JSON.stringify({status:"record_identity_unresolved_suppressed",...summary}));process.exitCode=1;continue;}
  if(!r.ready){console.log(JSON.stringify({status:"record_not_ready",...summary}));continue;}
  if(v.destinations?.[r.tier+"Watchlist"]!=="verified"){console.log(JSON.stringify({status:"record_channel_unverified",...summary}));continue;}
  const out=await D.deliver(a,process.env,cfg,r.items,fetch,{botId:v.botId,production:true});
  console.log(JSON.stringify({status:out.failed||out.unconfirmedClaims?"record_delivery_unconfirmed":out.sent?"record_delivered":"record_already_delivered",...summary,messages:r.items.length,byRoute:out.byRoute,sent:out.sent,alreadyClaimed:out.alreadyClaimed,failed:out.failed,unconfirmedClaims:out.unconfirmedClaims}));
  if(out.failed||out.unconfirmedClaims)process.exitCode=1;
  }
 }
})().catch(e=>{console.error(JSON.stringify({status:"goblin_watchlist_record_failed",reason:String(e?.message||"error").replace(/[^a-z_ ]/gi,"").slice(0,60)}));process.exitCode=1;});

