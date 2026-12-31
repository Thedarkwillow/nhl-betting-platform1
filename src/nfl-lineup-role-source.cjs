"use strict";
// Bounded first-party evidence. An announced starter, absence or qualitative
// workload change is not proof of game-day participation or a medical clearance.
const {createHash}=require("node:crypto");
const dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const H=3600000,ID=/^00-\d{7}$/,GAME=/^20\d{2}_\d{1,2}_[A-Z]{2,3}_[A-Z]{2,3}$/;
const canon=t=>({LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"}[t]??t);
const clubs=Object.freeze({ARI:["Cardinals","azcardinals.com"],ATL:["Falcons","atlantafalcons.com"],BAL:["Ravens","baltimoreravens.com"],BUF:["Bills","buffalobills.com"],CAR:["Panthers","panthers.com"],CHI:["Bears","chicagobears.com"],CIN:["Bengals","bengals.com"],CLE:["Browns","clevelandbrowns.com"],DAL:["Cowboys","dallascowboys.com"],DEN:["Broncos","denverbroncos.com"],DET:["Lions","detroitlions.com"],GB:["Packers","packers.com"],HOU:["Texans","houstontexans.com"],IND:["Colts","colts.com"],JAX:["Jaguars","jaguars.com"],KC:["Chiefs","chiefs.com"],LV:["Raiders","raiders.com"],LAC:["Chargers","chargers.com"],LAR:["Rams","therams.com"],MIA:["Dolphins","miamidolphins.com"],MIN:["Vikings","vikings.com"],NE:["Patriots","patriots.com"],NO:["Saints","neworleanssaints.com"],NYG:["Giants","giants.com"],NYJ:["Jets","newyorkjets.com"],PHI:["Eagles","philadelphiaeagles.com"],PIT:["Steelers","steelers.com"],SF:["49ers","49ers.com"],SEA:["Seahawks","seahawks.com"],TB:["Buccaneers","buccaneers.com"],TEN:["Titans","tennesseetitans.com"],WAS:["Commanders","commanders.com"]});
const norm=x=>String(x??"").normalize("NFKC").replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
const esc=x=>x.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
const word=x=>new RegExp("(?:^|[^A-Za-z0-9])"+esc(norm(x))+"(?=$|[^A-Za-z0-9])","i");
const digest=x=>/^[a-f0-9]{64}$/.test(x??"");
function allowed(url,{index=false}={}){
 try{const u=new URL(url),h=u.hostname.replace(/^www\./,"");
  if(u.protocol!=="https:"||u.port||u.username||u.password||u.search||u.hash)return false;
  if(h!=="nfl.com"&&h!=="fantasy-www.nfl.com"&&!Object.values(clubs).some(x=>x[1]===h))return false;
  return index?/^\/news\/?$/.test(u.pathname):/^\/news\/[a-z0-9-]+\/?$/.test(u.pathname);
 }catch{return false;}
}
function owner(url){const h=new URL(url).hostname.replace(/^www\./,"");return Object.keys(clubs).find(t=>clubs[t][1]===h)??null;}
function entity(s){return norm(s.replace(/<[^>]*>/g," ").replace(/&nbsp;|&#160;/g," ").replace(/&amp;/g,"&").replace(/&(?:apos|rsquo);|&#39;|&#x27;/gi,"'").replace(/&quot;/g,'"').replace(/&(?:ldquo|rdquo);/g,'"'));}
function timestamp(html,kind){
 const names=kind==="published"?["article:published_time","datePublished"]:["article:modified_time","dateModified"];
 const found=[];
 for(const tag of html.matchAll(/<meta\b[^>]*>/gi)){
  const a={};for(const m of tag[0].matchAll(/([a-zA-Z_:]+)\s*=\s*["']([^"']+)["']/g))a[m[1].toLowerCase()]=m[2];
  if(names.includes(a.property)||names.includes(a.name)||names.includes(a.itemprop))found.push(a.content);
 }
 // Distinguish a genuinely absent optional modification field from an
 // explicitly malformed or contradictory clock. Never backdate an edited
 // article by falling back to publication when the modification is unknown.
 for(const name of names)for(const m of html.matchAll(new RegExp('"'+name+'"\\s*:\\s*(?:"([^"]*)"|([^"\\s,}]+))?',"g")))found.push(m[1]);
 if(!found.length)return undefined;
 if(found.some(x=>typeof x!=="string"||!/T.*(?:Z|[+-]\d\d:\d\d)$/.test(x)||!Number.isFinite(dt(x))))return null;
 const clocks=[...new Set(found.map(dt))];
 return clocks.length===1?new Date(clocks[0]).toISOString():null;
}
function article(html,url,observedAt,count=()=>{}){
 const reject=reason=>{count(reason);return null;};
 if(!allowed(url)||typeof html!=="string"||html.length>5e6)return reject("source_contract");
 const publishedAt=timestamp(html,"published"),modification=timestamp(html,"modified"),modifiedAt=modification===undefined?publishedAt:modification;
 if(publishedAt===undefined)return reject("publication_missing");
 if(!publishedAt)return reject("publication_invalid");
 if(!modifiedAt)return reject("modification_invalid");
 if(!(dt(publishedAt)<=dt(modifiedAt)&&dt(modifiedAt)<=dt(observedAt)))return reject("clock_order_or_future");
 if(dt(observedAt)-dt(publishedAt)>72*H)return reject("publication_stale");
 // Restrict content to the principal headline and initial article paragraphs, not navigation,
 // scripts, related story cards or free-form scraped roster guesses.
 const clean=html.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi,"");
 const h=/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(clean);
 if(!h)return reject("headline_missing");
 const body=clean.slice(h.index+h[0].length).split(/<h[12]\b[^>]*>\s*(?:related|more news|latest news|featured)/i)[0];
 const paragraphs=[...body.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].slice(0,30).map(x=>entity(x[1])).filter(x=>x.length>=15&&x.length<=2000);
 const headline=entity(h[1]);if(!headline)return reject("headline_missing");if(!paragraphs.length)return reject("body_missing");
 return {url,publishedAt,modifiedAt,observedAt,headline,paragraphs,sourceSha256:sha(Buffer.from(html))};
}
function verifyRawArticle(raw,stored){
 if(!Buffer.isBuffer(raw)||!stored||!digest(stored.sourceSha256)||sha(raw)!==stored.sourceSha256)return false;
 const parsed=article(raw.toString("utf8"),stored.url,stored.observedAt);
 return !!parsed&&JSON.stringify(parsed)===JSON.stringify(stored);
}
function links(html,base){
 const out=new Map(),baseHost=new URL(base).hostname,canonicalHost=h=>h.replace(/^www\./,"");
 for(const m of String(html).matchAll(/href\s*=\s*["']([^"']+)["']/gi)){
  try{const u=new URL(m[1],base);u.search="";u.hash="";
   if(canonicalHost(u.hostname)!==canonicalHost(baseHost)||!allowed(u.href))continue;
   if(!/(?:start|quarterback|ruled-out|inactiv|injur|workload|running-back|offensive-line|defensive-line|cornerback|linebacker|safety|kicker|punter|long-snapper|depth-chart|blitz|friday-news|saturday-news|game-status)/i.test(u.pathname)&&!/(?:^|[-/])(?:active|qb|rb|wr|te)(?:-|\/|$)/i.test(u.pathname))continue;
   // Prefer the observed index hostname when both aliases are linked. The
   // selected URL itself remains exactly as observed, without redirects.
   const k=canonicalHost(u.hostname)+u.pathname.replace(/\/$/,"");
   if(!out.has(k)||u.hostname===baseHost&&new URL(out.get(k)).hostname!==baseHost)out.set(k,u.href);
  }catch{}
 }
 return [...out.values()];
}
// Favor explicit game-day status of the nearest verified games over generic
// football headlines, without requesting additional pages or trusting slugs
// as source claims. Exact claim/body/clock binding still happens below.
function targetTeams(events,at){
 // Keep both clubs of each earliest kickoff together. Rotate tied
 // kickoffs across run hours, but never let a game five hours away take
 // the limited club-index slots from a game approaching the cutoff.
 const upcoming=events.filter(e=>dt(e.startAt)>dt(at)+900000).sort((a,b)=>dt(a.startAt)-dt(b.startAt));
 const groups=new Map();
 for(const e of upcoming){const t=dt(e.startAt);(groups.get(t)??groups.set(t,[]).get(t)).push(e);}
 const out=new Set(),hour=Math.floor(dt(at)/H);
 for(const es of groups.values()){
  es.sort((a,b)=>a.teams.slice().sort().join("|").localeCompare(b.teams.slice().sort().join("|")));
  const n=hour%es.length;
  for(const e of [...es.slice(n),...es.slice(0,n)]){
   const available=e.teams.slice().sort().filter(tm=>clubs[tm]&&!out.has(tm));
   if(out.size+available.length>4)continue;
   for(const tm of available)out.add(tm);
   if(out.size===4)return [...out];
  }
 }
 return [...out];
}
function prioritizeLinks(urls,events,at){
 const near=events.filter(e=>dt(e.startAt)>dt(at)+900000&&dt(e.startAt)<=dt(at)+6*H);
 const score=url=>{const p=new URL(url).pathname.toLowerCase(),tokens=p.split(/[-/]+/),own=owner(url);
  const matchTeam=t=>t===own||tokens.includes(clubs[t][0].toLowerCase());
  const match=near.reduce((n,e)=>Math.max(n,e.teams.filter(matchTeam).length),0);
  const nearest=Math.min(...near.filter(e=>e.teams.filter(matchTeam).length===match&&match>0).map(e=>dt(e.startAt)));
  const earliest=Math.min(...near.map(e=>dt(e.startAt)));
  const kickoffBonus=match>0&&Number.isFinite(nearest)&&nearest===earliest?3:0;
  const role=/(?:^|[-/])(?:active|start|starts|starter|starting|inactives|inactive)(?:-|\/|$)/i.test(p)?1:0;
  // Slugs are discovery hints only. An explicit past-week article
  // should not consume an earlier fetch slot when a current-week
  // article for the same matchup is available. Body and clocks still decide.
  const weeks=[...new Set(near.filter(e=>GAME.test(e.eventId??"")&&(!own||e.teams.includes(own))).flatMap(e=>match>0&&!e.teams.some(matchTeam)?[]:[Number(e.eventId.split("_")[1])]))];
  const tagged=[...p.matchAll(/(?:^|[-/])week-(\d{1,2})(?=-|\/|$)/g)].map(x=>Number(x[1]));
  const weekScore=tagged.length===1&&weeks.length?(weeks.includes(tagged[0])?2:-16):0;
  return 4*match+role+weekScore+kickoffBonus;
 };
 return [...urls].map((url,i)=>({url,i,n:score(url)})).sort((a,b)=>b.n-a.n||a.i-b.i).map(x=>x.url);
}
function exactEvents(events,at){
 const m=new Map(),bad=new Set();
 for(const e of events??[]){
  if(e.sport!=="NFL"||!GAME.test(e.eventId??"")||!Array.isArray(e.teams)||e.teams.length!==2||!Array.isArray(e.roster)||!(dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000&&dt(e.startAt)<=dt(at)+96*H))continue;
  const teams=e.teams.map(x=>canon(x.code)).sort();
  if(teams[0]===teams[1]||!teams.every(x=>clubs[x]))continue;
  const p=e.roster.flatMap(x=>ID.test(x.playerId??"")&&teams.includes(canon(x.team))&&typeof x.name==="string"&&norm(x.name).split(" ").length>=2?[{playerId:x.playerId,team:canon(x.team),name:norm(x.name),position:String(x.position??"").toUpperCase()}]:[]);
  const unique=p.filter(x=>!p.some(y=>y!==x&&(y.playerId===x.playerId||y.team===x.team&&y.name.toLowerCase()===x.name.toLowerCase())&&JSON.stringify(x)!==JSON.stringify(y)));
  const roster=[...new Map(unique.map(x=>[x.playerId,x])).values()];
  const old=m.get(e.eventId);
  if(old&&(dt(old.startAt)!==dt(e.startAt)||old.teams.join("|")!==teams.join("|")))bad.add(e.eventId);
  if(!old||dt(e.observedAt)>dt(old.observedAt))m.set(e.eventId,{eventId:e.eventId,startAt:e.startAt,observedAt:e.observedAt,teams,roster});
 }
 return [...m].filter(([id])=>!bad.has(id)).map(([,e])=>e);
}
const positionNames={QB:"quarterback",RB:"running back|halfback",FB:"fullback",WR:"wide receiver|receiver",TE:"tight end",OL:"offensive line|offensive lineman|tackle|guard|center|left tackle|right tackle|left guard|right guard",T:"tackle|left tackle|right tackle",OT:"tackle|left tackle|right tackle",LT:"left tackle",RT:"right tackle",G:"guard|left guard|right guard",OG:"guard|left guard|right guard",LG:"left guard",RG:"right guard",C:"center",DL:"defensive line|defensive lineman|defensive tackle|defensive end|nose tackle",DE:"defensive end|edge",DT:"defensive tackle|nose tackle",NT:"nose tackle",EDGE:"edge|defensive end|outside linebacker",LB:"linebacker|inside linebacker|outside linebacker|middle linebacker",ILB:"inside linebacker|middle linebacker",OLB:"outside linebacker",MLB:"middle linebacker",DB:"defensive back|cornerback|safety|nickelback",CB:"cornerback|corner|nickelback",S:"safety|strong safety|free safety",FS:"free safety",SS:"strong safety",K:"kicker|placekicker",PK:"kicker|placekicker",P:"punter",LS:"long snapper"};
const uncertain=/\b(?:if|unless|might|could|would|may|expected|projected|likely|reportedly|not ruled out|not yet|no longer|uncertain|correction|corrected)\b/i;
function claims(a,events){
 if(!a||!digest(a.sourceSha256)||!allowed(a.url))return [];
 const scope=a.headline+" "+a.paragraphs.slice(0,8).join(" ");
 const clubTeam=owner(a.url);
 const matches=events.filter(e=>(clubTeam?e.teams.includes(clubTeam)&&word(clubs[e.teams.find(t=>t!==clubTeam)][0]).test(scope):e.teams.every(t=>word(clubs[t][0]).test(scope)))&&dt(a.publishedAt)<dt(e.startAt)&&dt(a.observedAt)<dt(e.startAt)-900000&&dt(e.startAt)-dt(a.publishedAt)<=96*H);
 if(matches.length!==1)return [];
 const e=matches[0],club=owner(a.url),out=[];
 const sentences=a.paragraphs.flatMap(x=>x.split(/(?<=[.!?])\s+/)).map(norm);
 // Explicit same-sentence player + role claim. A conditional or negated
 // statement never becomes a source fact. Club reports only certify own team.
 for(const p of e.roster){
  if(club&&p.team!==club)continue;
  const name=esc(p.name),boundary="(?:^|[^A-Za-z0-9])",exact=boundary+name+"(?=$|[^A-Za-z0-9])";
  const tail=String.raw`(?:\s*\([^)]{0,100}\))?\s+`;
  const qb=new RegExp(exact+tail+String.raw`(?:will (?:start|make (?:his |the )?(?:first )?start)|has been named (?:the )?(?:starting quarterback|starter)|is (?:the |officially the )?starting quarterback for)\b`,"i");
  const pos=positionNames[p.position],start=pos?new RegExp(exact+tail+String.raw`(?:will start (?:at|as) (?:the )?(?:`+pos+String.raw`)|(?:has been|was) named (?:the |a )?starting (?:`+pos+String.raw`)|is the starting (?:`+pos+String.raw`)|will start (?:against|versus|for) )\b`,"i"):null;
  const absent=new RegExp(exact+tail+String.raw`(?:will not play|won't play|was ruled out|has been ruled out|is ruled out|will be inactive|is inactive|is out for)\b`,"i");
  const active=new RegExp(exact+tail+String.raw`(?:is (?:officially )?active (?:for|against|to start for)|has been declared active (?:for|against|and will start for))\b`,"i");
  const activeStart=new RegExp(exact+tail+String.raw`(?:is (?:officially )?active to start for|has been declared active and will start for)\b`,"i");
  const increased=new RegExp(String.raw`\b(?:heavier|increased|larger) workload for\s+`+name+String.raw`\b`,"i");
  const add=(kind,s)=>out.push({kind,eventId:e.eventId,startAt:e.startAt,team:p.team,opponent:e.teams.find(t=>t!==p.team),playerId:p.playerId,position:p.position,sourceUrl:a.url,sourceSha256:a.sourceSha256,publishedAt:a.publishedAt,observedAt:a.observedAt,statement:s});
  for(const s of sentences){
   if(!word(p.name).test(s)||uncertain.test(s)||/\b(?:not active|not starting|not going to start|will not start|won't start)\b/i.test(s))continue;
   if(["QB","QUARTERBACK"].includes(p.position)&&qb.test(s)&&!/\b(?:not|never)\s+(?:start|make)\b/i.test(s))add("announced_qb",s);
   if(p.position!=="QB"&&start?.test(s))add("announced_starter",s);
   if(absent.test(s))add("reported_out",s);
   // A first-party positive statement must concern this exact game, not
   // an earlier game mentioned in the article. This is an explicit news
   // report, not a signed whole-team active roster or actual participation.
   const currentActive=!club&&active.test(s)&&!/\binactive\b/i.test(s)&&
     e.teams.every(t=>word(clubs[t][0]).test(s))&&dt(e.startAt)-dt(a.publishedAt)<=6*H;
   if(currentActive){add("explicit_active",s);if(["QB","QUARTERBACK"].includes(p.position)&&activeStart.test(s))add("announced_qb",s);}
   if(increased.test(s))add("qualitative_workload_increase",s);
  }
 }
 return [...new Map(out.map(x=>[JSON.stringify([x.kind,x.eventId,x.team,x.playerId,x.sourceSha256]),x])).values()];
}
// Historical schedule starting QB identifiers are only admitted for completed
// regular-season games. A future schedule name/ID cannot become a current starter.
// Keep role evidence on the same season clock as native history and grading.
function readRoleHistory(root,at){
 const {readDocs,nflSeason}=require("../scripts/build-current-prop-nfl-rush-context.cjs"),year=nflSeason(at);
 return readDocs(root,[year-1,year],{notAfter:at,allowMissing:true});
}
function scheduleRows(parsed,at){
 const fields=["season","game_type","week","game_id","gameday","gametime","home_team","away_team","home_score","away_score","home_qb_id","away_qb_id"];
 if(!fields.every(x=>parsed.headers.includes(x))||new Set(parsed.headers).size!==parsed.headers.length)throw Error("schedule_missing_fields");
 const out=new Map(),year=require("../scripts/build-current-prop-nfl-rush-context.cjs").nflSeason(at);
 for(const tuple of parsed.rows){
  const r=Object.fromEntries(fields.map(x=>[x,tuple[parsed.headers.indexOf(x)]]));
  const h=canon(r.home_team),a=canon(r.away_team),id=r.game_id;
  if(r.game_type!=="REG"||!GAME.test(id)||!Number.isInteger(+r.season)||+r.season<year-4||+r.season>year||!clubs[h]||!clubs[a]||h===a||!/^\d{4}-\d{2}-\d{2}$/.test(r.gameday)||!/^\d{2}:\d{2}$/.test(r.gametime)||!/^\d{1,2}$/.test(r.home_score)||!/^\d{1,2}$/.test(r.away_score)||!ID.test(r.home_qb_id)||!ID.test(r.away_qb_id)||r.home_qb_id===r.away_qb_id||dt(r.gameday+"T"+r.gametime+":00Z")>dt(at)-2*H)continue;
  if(out.has(id))out.set(id,null);else out.set(id,{eventId:id,season:+r.season,week:+r.week,home:h,away:a,day:r.gameday,time:r.gametime,homeQB:r.home_qb_id,awayQB:r.away_qb_id});
 }
 return [...out.values()].filter(Boolean);
}
module.exports={clubs,canon,allowed,owner,article,verifyRawArticle,links,targetTeams,prioritizeLinks,exactEvents,claims,scheduleRows,readRoleHistory,sha,digest};

