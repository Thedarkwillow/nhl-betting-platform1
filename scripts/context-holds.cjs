"use strict";
// Context completeness and abstention (research only; no wagers; frozen forecasts are never modified).
// 1. snapshot: archives free ESPN injury reports for NBA, NHL and NFL (three unauthenticated requests).
// 2. decide:  for today's frozen Standard forecasts whose games have not started, writes an immutable decision doc:
//    a completeness score and a HOLD flag per forecast, using only evidence observed before the decision clock:
//      - injury/availability status of the player (ESPN report; exact name, unique in the league list, team must agree)
//      - depth of prior appearances
//      - market weakness measured on graded forecasts that finished before the decision clock
//    Pregame runs (hourly, outside protected windows) refresh holds as reports change. Grading compares held vs kept.
const {createHash}=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const PREFIX="morning/context-snapshot-v1",HOLDS="morning/context-holds-v1",FREEZES="morning/paper-cal-v1";
const SPORTS={NBA:"basketball/nba",NHL:"hockey/nhl",NFL:"football/nfl"};
const LANES=["scheduled","underdog-scheduled","deployment"];
const dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
const minutePT=t=>{const h=Number(dayClock(t).hour);return h*60+Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",minute:"2-digit"}).format(new Date(t)));};
const protectedWindow=t=>{const m=minutePT(t);return (m>=350&&m<=460)||(m>=530&&m<=640);};
// Owner-approved protected-window exceptions (Willow, 2026-12-12 07:41 UTC): one NFL Sunday context run for 10:00 PT
// kickoffs, dispatched by the scheduler at about 09:15 PT. The holds run may start only 09:13-09:29 PT on a Sunday; its
// same-job re-forecast and the V5 near-game rescore that follows may start until 09:49 PT. Anything else stays blocked.
const WINDOW_EXCEPTIONS={nfl_sunday_0915:{weekday:"Sun",start:[553,570],followup:[553,590]}};
function windowException(t,name,phase="start"){
 const w=Object.hasOwn(WINDOW_EXCEPTIONS,String(name??""))?WINDOW_EXCEPTIONS[name]:null,r=w?.[phase];if(!r)return false;
 const wd=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",weekday:"short"}).format(new Date(t)),m=minutePT(t);
 return wd===w.weekday&&m>=r[0]&&m<r[1];
}
// Hold-worthy availability: anything short of a clean status. "Probable" is kept.
const RISK=/out|doubtful|questionable|day.to.day|game.time|suspend|inactive|injured reserve|\bir\b/i;
function parseInjuries(payload,observedAt){
 if(!Array.isArray(payload?.injuries))throw Error("injury_contract");
 const rows=[];
 for(const g of payload.injuries)for(const r of g?.injuries??[]){
  const name=r.athlete?.displayName||[r.athlete?.firstName,r.athlete?.lastName].filter(Boolean).join(" ");
  const status=String(r.status??"").trim();if(!name||!status)continue;
  if(r.date&&dt(r.date)>dt(observedAt)+60000)continue;
  rows.push({name,team:String(r.athlete?.team?.abbreviation??g.abbreviation??"").toUpperCase()||null,status,reportedAt:r.date??null});
 }
 return rows;
}
const etDate=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
// ESPN public scoreboard "probables": reported starting goalies (Confirmed / Probable). Reported, not official.
function parseGoalies(payload,observedAt){
 if(!Array.isArray(payload?.events))throw Error("goalie_contract");
 const rows=[];
 for(const e of payload.events){if(e.status?.type?.state!=="pre")continue;
  for(const c of e.competitions?.[0]?.competitors??[]){const ps=c.probables??[];if(ps.length!==1)continue;
   const g=ps[0],name=g.athlete?.fullName||g.athlete?.displayName,raw=String(g.status?.type||g.status?.name||"").toLowerCase();
   if(!name)continue;rows.push({team:String(c.team?.abbreviation??"").toUpperCase(),name,status:raw==="confirmed"?"confirmed":["probable","expected","projected","likely"].includes(raw)?"expected":"unknown",startAt:e.date});}}
 return rows;
}
// Official NBA injury report: newest available quarter-hour PDF, converted with pdftotext -layout.
async function officialNba(client,t){
 const N=require("../src/nba-official-injury-report.cjs"),{execFileSync}=require("node:child_process"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
 for(const url of N.candidates(t,8)){
  const r=await client(url,{redirect:"error",signal:AbortSignal.timeout(20000)});
  if(r.status===404||r.status===403)continue;if(!r.ok)throw Error("http");
  const b=Buffer.from(await r.arrayBuffer());if(b.length>8e6||b.subarray(0,4).toString()!=="%PDF")throw Error("official_pdf_contract");
  const f=path.join(os.tmpdir(),"nba-injury.pdf");fs.writeFileSync(f,b);
  const text=execFileSync("pdftotext",["-layout",f,"-"],{encoding:"utf8",timeout:30000,maxBuffer:16e6});
  return {url,sha256:sha(b),...N.parse(text)};
 }
 return null;
}
async function snapshot(a,{client=fetch,now=()=>Date.now(),label}){
 const t=now(),{date}=dayClock(t),out={},files={};
 const put=async(name,source,doc)=>{const key=PREFIX+"/"+date+"/"+label+"/"+name+".json",b=Buffer.from(JSON.stringify(doc)+"\n");files[source]={key,sha256:await immutable(a,key,b),observedAt:doc.observedAt};};
 try{const o=await officialNba(client,t);
  if(!o)out.NBAOfficial={status:"no_report_found"};
  else{const observedAt=new Date(now()).toISOString(),reportName=o.url.split("/").pop();
   await put("injuries-NBA-official","NBAOfficial",{kind:"restricted_official_nba_injury_snapshot_v1",date,label,observedAt,report:reportName,sha256:o.sha256,source:"Official NBA injury report",rows:o.rows,notSubmitted:o.notSubmitted});
   out.NBAOfficial={status:"archived",report:reportName,rows:o.rows.length,notSubmitted:o.notSubmitted.length};}
 }catch(e){out.NBAOfficial={status:/^(official_pdf_contract|immutable_)/.test(e.message)?e.message:"unavailable"};}
 try{const rows=[];for(const d of [etDate(t),etDate(t+86400000)]){
   const r=await client("https://site.api.espn.com/apis/site/v2/sports/hockey/nhl/scoreboard?dates="+d.replace(/-/g,""),{headers:{accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(20000)});
   if(!r.ok)throw Error("http");rows.push(...parseGoalies(await r.json(),new Date(now()).toISOString()));}
  const observedAt=new Date(now()).toISOString();
  await put("goalies-NHL","NHLGoalies",{kind:"restricted_goalie_snapshot_v1",date,label,observedAt,source:"ESPN scoreboard probables",rows});
  out.NHLGoalies={status:"archived",rows:rows.length,confirmed:rows.filter(x=>x.status==="confirmed").length};
 }catch(e){out.NHLGoalies={status:/^(goalie_contract|immutable_)/.test(e.message)?e.message:"unavailable"};}
 // Owner-authorized news (Dec 9 PT): ESPN public news feeds and NFL.com official inactives articles.
 const NC=require("../src/news-context.cjs");
 for(const [sport,path] of Object.entries(SPORTS)){
  try{const r=await client("https://site.api.espn.com/apis/site/v2/sports/"+path+"/news?limit=50",{headers:{accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(20000)});
   if(!r.ok)throw Error("http");const articles=NC.parseEspnNews(await r.json());
   await put("news-"+sport,"News"+sport,{kind:"restricted_news_snapshot_v1",sport,date,label,observedAt:new Date(now()).toISOString(),source:"ESPN public news",articles});
   out["News"+sport]={status:"archived",articles:articles.length};
  }catch(e){out["News"+sport]={status:/^(news_contract|immutable_)/.test(e.message)?e.message:"unavailable"};}
 }
 try{const r=await client("https://www.nfl.com/news/",{headers:{accept:"text/html"},redirect:"follow",signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error("http");const links=NC.inactiveLinks(await r.text()),rows=[],teams=new Set(),articles=[];
  for(const u of links){const x=await client(u,{headers:{accept:"text/html"},redirect:"follow",signal:AbortSignal.timeout(20000)});if(!x.ok)continue;
   const b=await x.text(),p=NC.parseNflInactives(b);articles.push({url:u,sha256:sha(Buffer.from(b)),rows:p.rows.length,teams:p.teams,countsByTeam:p.countsByTeam,publishedAt:NC.publishedAt(b),fetchedAt:new Date(now()).toISOString()});rows.push(...p.rows);p.teams.forEach(t=>teams.add(t));}
  await put("inactives-NFL-official","NFLInactives",{kind:"restricted_nfl_inactives_snapshot_v1",date,label,observedAt:new Date(now()).toISOString(),source:"NFL.com inactives articles",articles,teams:[...teams],rows});
  out.NFLInactives={status:"archived",articles:articles.length,teams:teams.size,rows:rows.length};
 }catch(e){out.NFLInactives={status:/^immutable_/.test(e.message)?e.message:"unavailable"};}
 // Official NHL per-game goalie rows (who started each team game this season) for start probabilities.
 try{const G=require("../src/nhl-goalie-start-probability.cjs"),y=Number(date.slice(0,4)),mo=Number(date.slice(5,7)),season=String(mo>=9?y:y-1)+String(mo>=9?y+1:y),rows=[];
  for(let start=0;start<6000;start+=100){
   const u="https://api.nhle.com/stats/rest/en/goalie/summary?"+new URLSearchParams({isAggregate:"false",isGame:"true",start:String(start),limit:"100",sort:JSON.stringify([{property:"gameDate",direction:"ASC"},{property:"gameId",direction:"ASC"},{property:"playerId",direction:"ASC"}]),cayenneExp:"seasonId="+season+" and gameTypeId=2"});
   const r=await client(u,{headers:{accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("http");
   const j=await r.json();if(!Array.isArray(j.data))throw Error("goalie_starts_contract");rows.push(...j.data);if(j.data.length<100)break;}
  const starts=G.starts(rows),observedAt=new Date(now()).toISOString();
  await put("goalie-starts-NHL","NHLGoalieStarts",{kind:"restricted_nhl_goalie_starts_v1",date,label,observedAt,season,source:"Official NHL stats API (per-game goalie rows)",starts,...G.choose(starts)});
  out.NHLGoalieStarts={status:"archived",teamGames:starts.length,...G.choose(starts)};
 }catch(e){out.NHLGoalieStarts={status:/^(goalie_starts_contract|immutable_)/.test(e.message)?e.message:"unavailable"};}
 for(const [sport,path] of Object.entries(SPORTS)){
  try{
   const r=await client("https://site.api.espn.com/apis/site/v2/sports/"+path+"/injuries",{headers:{accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(20000)});
   if(!r.ok)throw Error("http");
   const observedAt=new Date(now()).toISOString(),rows=parseInjuries(await r.json(),observedAt);
   await put("injuries-"+sport,sport,{kind:"restricted_injury_snapshot_v1",sport,date,label,observedAt,source:"ESPN injuries",rows});
   out[sport]={status:"archived",rows:rows.length};
  }catch(e){out[sport]={status:/^(injury_contract|immutable_)/.test(e.message)?e.message:"unavailable"};}
 }
 if(Object.keys(files).length)for(let i=0;i<500;i++)if(await a.putIfAbsent(PREFIX+"/"+date+"/index/"+i+".json",Buffer.from(JSON.stringify({label,files})+"\n")))break;
 return out;
}
const LABELS=()=>["06","09",...Array.from({length:24},(_,h)=>"pregame-"+String(h).padStart(2,"0"))];
async function latestGoalies(a,date,before){return (await latestSnapshots(a,date,before)).NHLGoalies??null;}
// Reported Confirmed starter (ESPN) wins; otherwise the start probability from official start history.
// Saves picks: P(start) >= 0.85 complete, < 0.60 hold (genuinely uncertain), between: incomplete but not held.
function goalieCheck(row,name,snap,teamAliases,oppAliases,{starts=null,playerId=null,variant}={}){
 if(row.sport!=="NHL")return {check:null,status:null};
 const G=require("../src/nhl-goalie-start-probability.cjs");
 const near=g=>Math.abs(dt(g.startAt)-dt(row.startAt))<=3*3600000;
 const own=snap?snap.rows.filter(g=>teamAliases.includes(norm(g.team))&&near(g)):[],opp=snap?snap.rows.filter(g=>oppAliases.includes(norm(g.team))&&near(g)):[];
 if(row.market==="saves"){
  if(own.length===1&&norm(own[0].name)!==norm(name)&&own[0].status==="confirmed")return {check:false,status:"other_goalie_reported_confirmed",startProbability:0};
  if(own.length===1&&norm(own[0].name)===norm(name)&&own[0].status==="confirmed")return {check:true,status:"reported_starter_confirmed",startProbability:1};
  const f=starts?G.predict(starts,row.team,row.startAt,{variant}):null,p=f?.goalies.find(g=>g.playerId===String(playerId))?.p??(f?0:null);
  const reported=own.length===1?(norm(own[0].name)===norm(name)?"reported_starter_":"other_goalie_reported_")+own[0].status:"no_goalie_report";
  if(p==null)return {check:own.length===1&&norm(own[0].name)!==norm(name)?false:null,status:reported,startProbability:null};
  return {check:p>=0.85?true:p<0.6?false:null,status:reported+"|p="+p.toFixed(2),startProbability:Math.round(p*1e3)/1e3};
 }
 if(opp.length===1&&opp[0].status==="confirmed")return {check:true,status:"opponent_goalie_confirmed",opponentTopStartProbability:1};
 const f=starts?G.predict(starts,row.opponent,row.startAt,{variant}):null,top=f?.goalies[0]?.p??null;
 return {check:top!=null&&top>=0.85?true:null,status:(opp.length===1?"opponent_goalie_"+opp[0].status:"no_goalie_report")+(top!=null?"|top_p="+top.toFixed(2):""),opponentTopStartProbability:top==null?null:Math.round(top*1e3)/1e3};
}
// Newest verified snapshot per source observed at or before `before`, from the append-only index.
async function latestSnapshots(a,date,before){
 const best={};
 for(let i=0;i<500;i++){const b=await a.read(PREFIX+"/"+date+"/index/"+i+".json",{missingOk:true});if(!b)break;
  for(const [src,f] of Object.entries(JSON.parse(b).files??{}))if(dt(f.observedAt)<=before&&(!best[src]||dt(f.observedAt)>dt(best[src].observedAt)))best[src]=f;}
 const by={};
 for(const [src,f] of Object.entries(best)){const b=await a.read(f.key,{missingOk:true});if(b&&sha(b)===f.sha256)by[src]=JSON.parse(b);}
 return by;
}
// Context is "fresh" only when every source the sport needs was observed within 30 minutes of the decision.
const NEEDS={NBA:["NBAOfficial","NBA"],NHL:["NHL","NHLGoalies"],NFL:["NFL"]};
function freshness(snaps,sport,t){
 const missing=(NEEDS[sport]??[]).filter(src=>!snaps[src]||t-dt(snaps[src].observedAt)>30*60000);
 return {contextStatus:missing.length?"degraded":"fresh",staleOrMissing:missing};
}
function statusOf(snap,name,team,teamAliases){
 if(!snap)return {status:"no_report",known:false};
 const hits=snap.rows.filter(r=>norm(r.name)===norm(name));
 if(!hits.length)return {status:"not_listed",known:true,observedAt:snap.observedAt};
 if(hits.length>1)return {status:"ambiguous",known:false};
 const h=hits[0];if(h.team&&teamAliases.length&&!teamAliases.includes(norm(h.team)))return {status:"team_mismatch",known:false};
 return {status:h.status,known:true,observedAt:snap.observedAt};
}
// NBA: the official league report wins when it lists the player; a team not yet submitted means "unknown",
// never "healthy". Otherwise fall back to ESPN.
// NFL.com inactives count as complete and event-specific only when one article lists BOTH this team and its
// opponent, the team has 1-12 named inactives, and the article was read within 3 hours before kickoff.
// Even a complete event-specific NFL.com inactives article is negative-only. One article lists both teams,
// names 1-12 inactives for each, carries its own publication time within 4 hours before kickoff, and was read
// before kickoff. An explicitly listed inactive is known; omission never confirms participation.
// The archive keeps the rows of every article in one list, so an article's own rows are recovered from its row count and
// checked against its per-team counts. Only the article for this exact game counts: a player listed inactive for another
// game of the same team is not evidence here. When nothing can be verified the result is "no evidence", never a guess.
function inactivesPartitions(d){
 const arts=d.articles??[],out=[];let i=0;
 if(!arts.every(x=>Number.isSafeInteger(x.rows)&&x.rows>=0)||arts.reduce((n,x)=>n+x.rows,0)!==(d.rows??[]).length)return null;
 for(const x of arts){const rows=d.rows.slice(i,i+=x.rows),n={};for(const r of rows)n[r.team]=(n[r.team]??0)+1;
  const want=x.countsByTeam??{};if([...new Set([...Object.keys(n),...Object.keys(want)])].some(k=>(n[k]??0)!==(want[k]??0)))return null;
  out.push({article:x,rows});}
 return out;
}
function nflInactives(snaps,team,opponent,startAt){
 const d=snaps.NFLInactives;if(!d)return null;
 const k=Date.parse(startAt),n=(x,t)=>x.countsByTeam?.[t]??0,none={complete:false,rows:[],observedAt:d.observedAt};
 const hits=(inactivesPartitions(d)??[]).filter(({article:x})=>x.teams?.includes(team)&&x.teams?.includes(opponent)&&[team,opponent].every(t=>n(x,t)>=1&&n(x,t)<=12)&&
  x.publishedAt&&Date.parse(x.publishedAt)>=k-4*3600000&&Date.parse(x.publishedAt)<k&&Date.parse(x.fetchedAt??d.observedAt)<k&&Date.parse(x.publishedAt)<=Date.parse(x.fetchedAt??d.observedAt))
  .map(x=>x.rows.filter(r=>r.team===team));
 const names=rows=>JSON.stringify(rows.map(r=>norm(r.name)).sort());
 // The same list reached through two links is fine; two lists that disagree, or a repeated name, are not.
 if(!hits.length||hits.some(h=>names(h)!==names(hits[0]))||new Set(hits[0].map(r=>norm(r.name))).size!==hits[0].length)return none;
 return {complete:true,rows:hits[0],observedAt:d.observedAt};
}
function baseStatus(snaps,sport,name,team,aliases,{opponent=null,startAt=null}={}){
 if(sport==="NFL"){const x=nflInactives(snaps,team,opponent,startAt);
  if(x?.rows.some(r=>norm(r.name)===norm(name)))return {status:"Inactive",known:true,observedAt:x.observedAt,source:"nfl_official_inactives"};
  if(x?.complete)return {status:"not_listed_on_official_inactives",known:false,observedAt:x.observedAt,source:"nfl_official_inactives"};}
 const o=sport==="NBA"?snaps.NBAOfficial:null;
 if(o){const hits=o.rows.filter(r=>norm(r.name)===norm(name)&&r.team===team);
  if(hits.length===1)return {status:hits[0].status,known:true,observedAt:o.observedAt,source:"official"};
  if(hits.length>1)return {status:"ambiguous",known:false};
  if(o.notSubmitted.includes(team))return {status:"official_not_yet_submitted",known:false,observedAt:o.observedAt};
  const espn=statusOf(snaps[sport],name,team,aliases);
  return espn.status==="not_listed"?{status:"not_listed",known:true,observedAt:o.observedAt,source:"official"}:espn;}
 const fallback=statusOf(snaps[sport],name,team,aliases);
 return sport==="NFL"&&fallback.status==="not_listed"?{...fallback,known:false}:fallback;
}
// NFL: official inactives win once a team has filed. NBA: official report, ESPN backup. Then news since the freeze:
// a strong availability headline naming the player (ruled out, scratched, inactive...) is treated as a risk status.
function statusFor(snaps,sport,name,team,aliases,{since=null,opponent=null,startAt=null}={}){
 const b=baseStatus(snaps,sport,name,team,aliases,{opponent,startAt}),n=since?require("../src/news-context.cjs").newsFor(snaps["News"+sport]?.articles,name,since):null;
 if(n?.status===require("../src/news-context.cjs").LEFT_GAME&&!(b.known&&RISK.test(b.status)))return {status:n.status,known:true,observedAt:snaps["News"+sport].observedAt,source:"news",news:n};
 if(n?.status==="news_ruled_out"&&!(b.known&&RISK.test(b.status)))return {status:"news_ruled_out",known:true,observedAt:snaps["News"+sport].observedAt,source:"news",news:n};
 return n?{...b,news:n}:b;
}
// weakMarkets is the only reader of graded rows here. Keep just its fields, so the full rows are released before the frozen
// boards, rosters and teammate histories are loaded.
function marketGradeRows(rows){
 return rows.filter(r=>r.tier==="standard"&&["higher","lower"].includes(r.outcome)).map(r=>({sport:r.sport,market:r.market,tier:r.tier,outcome:r.outcome,
  officialFinalAt:r.officialFinalAt,probability:r.probability?{higher:r.probability.higher,lower:r.probability.lower}:null}));
}
function weakMarkets(graded,before){
 const m=new Map();
 for(const r of graded){if(r.tier!=="standard"||!["higher","lower"].includes(r.outcome)||!(dt(r.officialFinalAt)<before))continue;
  const p=r.probability,ph=p&&(p.higher+p.lower)>0?p.higher/(p.higher+p.lower):null;if(ph==null)continue;
  const k=r.sport+"|"+r.market,x=m.get(k)??{n:0,b:0,hits:0};const y=r.outcome==="higher"?1:0;x.n++;x.b+=(ph-y)**2;if((ph>0.5)===(y===1))x.hits++;m.set(k,x);}
 const weak=new Set();
 for(const [k,x] of m)if(x.n>=60&&x.b/x.n>=0.27&&x.hits/x.n<0.47)weak.add(k);
 return {weak,markets:Object.fromEntries([...m].map(([k,x])=>[k,{n:x.n,brier:Math.round(x.b/x.n*1e4)/1e4,hit:Math.round(x.hits/x.n*1e4)/1e4}]))};
}
function assess(row,{injury,priorAppearances,weak,goalie={check:null,status:null}}){
 const checks={identity:true,availability:injury.known?!RISK.test(injury.status):null,history:priorAppearances>=10,market:!weak,...(row.sport==="NHL"?{goalie:goalie.check}:{})};
 const total=Object.keys(checks).length,score=Object.values(checks).filter(v=>v===true).length/total;
 const reasons=[];if(checks.availability===false)reasons.push("availability_risk");if(checks.availability===null)reasons.push("availability_unknown");
 if(!checks.history)reasons.push("thin_history");if(!checks.market)reasons.push("weak_market");
 if(checks.goalie===false)reasons.push("goalie_start_unlikely_or_uncertain");else if(row.sport==="NHL"&&checks.goalie===null)reasons.push("goalie_unconfirmed");
 return {score:Math.round(score*100)/100,hold:checks.availability===false||!checks.market||!checks.history||checks.goalie===false,reasons,goalieStatus:goalie.status,
  ...(goalie.startProbability!==undefined?{goalieStartProbability:goalie.startProbability}:{}),...(goalie.opponentTopStartProbability!==undefined?{opponentGoalieTopStartProbability:goalie.opponentTopStartProbability}:{})};
}
async function frozenRows(a,today,{days=7,diag={}}={}){
 const {verifyRead}=require("./morning-paper-research.cjs"),rows=[];
 // Earlier days matter for NFL: Sunday games are frozen from mid-week boards.
 for(let i=0;i<days;i++){const date=dayClock(dt(today+"T20:00:00Z")-i*86400000).date;
 for(const slot of ["06","09"])for(const sport of Object.keys(SPORTS))for(const lane of LANES){
  const base=[FREEZES,date,slot,sport,lane].join("/"),rb=await a.read(base+"/receipt.json",{missingOk:true});if(!rb)continue;
  const k=date+"|"+sport,d=diag[k]??={receipts:0,unverified:0,rows:0};d.receipts++;
  const r=JSON.parse(rb),fb=await a.read(base+"/frames/"+r.digest+".json",{missingOk:true});if(!fb||sha(fb)!==r.digest){d.unverified++;continue;}
  const f=JSON.parse(fb);if(f.tierMode==="alternate")continue;
  if(!verifyRead(f,r)){d.unverified++;continue;}
  const std=f.rows.filter(x=>x.tier==="standard");d.rows+=std.length;rows.push(...std);
 }}
 return rows;
}
async function decide(a,{now=()=>Date.now(),identities,graded=[],label,teammateHistory=null,phase=()=>{}}){
 const T=require("../src/teammate-absence.cjs"),txCache=new Map(),rosterStatus=new Map();
 const t=now(),{date}=dayClock(t),diag={},rows=(await frozenRows(a,date,{diag})).filter(r=>dt(r.startAt)>t+30*60000);
 phase("frozen_rows",{rows:rows.length});
 if(!rows.length)return {status:"no_open_frozen_rows",date};
 const snaps=await latestSnapshots(a,date,t),gsnap=snaps.NHLGoalies??null,{weak,markets}=weakMarkets(graded,t),cache=new Map(),decisions=[],counts={rows:rows.length,goalieNotStarter:0,goalieConfirmed:0,held:0,availabilityRisk:0,availabilityUnknown:0,thinHistory:0,weakMarket:0};
 for(const r of rows){
  const ck=r.sport+"|"+r.asOf;if(!cache.has(ck))cache.set(ck,await identities(r.asOf,r.sport).catch(()=>[]));
  const ev=cache.get(ck).find(e=>String(e.eventId)===String(r.eventId)),p=ev?.roster?.find(x=>String(x.playerId)===String(r.playerId));
  const team=ev?.teams?.find(x=>x.code===r.team),aliases=team?[team.code,...(team.aliases??[])].map(norm):[];
  const opp=ev?.teams?.find(x=>x.code===r.opponent),oppAliases=opp?[opp.code,...(opp.aliases??[])].map(norm):[];
  const injury=p?statusFor(snaps,r.sport,p.name,r.team,aliases,{since:r.asOf,opponent:r.opponent,startAt:r.startAt}):{status:"identity_name_unavailable",known:false};
  const a1=assess(r,{injury,priorAppearances:r.priorAppearances,weak:weak.has(r.sport+"|"+r.market),goalie:p?goalieCheck(r,p.name,gsnap,aliases,oppAliases,{starts:snaps.NHLGoalieStarts?.starts??null,playerId:r.playerId,variant:snaps.NHLGoalieStarts?.variant}):{check:null,status:"identity_name_unavailable"}});
  if(a1.hold)counts.held++;if(a1.reasons.includes("availability_risk"))counts.availabilityRisk++;if(a1.reasons.includes("availability_unknown"))counts.availabilityUnknown++;
  if(a1.reasons.includes("thin_history"))counts.thinHistory++;if(a1.reasons.includes("weak_market"))counts.weakMarket++;if(a1.reasons.includes("goalie_start_unlikely_or_uncertain"))counts.goalieNotStarter++;if(/confirmed/.test(a1.goalieStatus??""))counts.goalieConfirmed++;
  // Teammate absences: every rostered teammate's current availability, then with/without splits for this pick.
  let tm=null,availabilityIds=null;
  if(ev&&p&&teammateHistory){
   const ik=r.sport;if(!txCache.has(ik)){try{txCache.set(ik,T.index(teammateHistory(r.sport,t)));}catch{txCache.set(ik,null);}phase("teammate_history",{sport:ik,available:!!txCache.get(ik)});}
   const ix=txCache.get(ik);
   if(ix){const sk=ck+"|"+r.eventId+"|"+r.team;if(!rosterStatus.has(sk))rosterStatus.set(sk,(ev.roster??[]).filter(x=>x.team===r.team).map(x=>({playerId:x.playerId,status:statusFor(snaps,r.sport,x.name,r.team,aliases,{since:r.asOf,opponent:r.opponent,startAt:r.startAt}).status})));
    tm=T.impact(ix,r,rosterStatus.get(sk),new Date(t).toISOString());
    // Restricted archive only: pregame availability IDs for V5 redistribution (team and opponent).
    const ok=r.sport+"|"+r.asOf+"|"+r.eventId+"|"+r.opponent;
    if(!rosterStatus.has(ok)){const oppT=ev.teams?.find(x=>x.code===r.opponent),oAl=oppT?[oppT.code,...(oppT.aliases??[])].map(norm):[];
     rosterStatus.set(ok,(ev.roster??[]).filter(x=>x.team===r.opponent).map(x=>({playerId:x.playerId,status:statusFor(snaps,r.sport,x.name,r.opponent,oAl,{since:r.asOf,opponent:r.team,startAt:r.startAt}).status})));}
    availabilityIds={teammatesOut:rosterStatus.get(sk).filter(x=>T.OUT.test(x.status)&&String(x.playerId)!==String(r.playerId)).map(x=>String(x.playerId)),
     teammatesQuestionable:rosterStatus.get(sk).filter(x=>T.UNSURE.test(x.status)&&String(x.playerId)!==String(r.playerId)).map(x=>({id:String(x.playerId),status:x.status})),
     opponentOut:rosterStatus.get(ok).filter(x=>T.OUT.test(x.status)).map(x=>String(x.playerId))};if(tm.teammatesOut)counts.withTeammateOut=(counts.withTeammateOut??0)+1;if(tm.newAbsences)counts.withNewTeammateAbsence=(counts.withNewTeammateAbsence??0)+1;if(tm.establishedAbsences)counts.withEstablishedTeammateAbsence=(counts.withEstablishedTeammateAbsence??0)+1;if(tm.joint)counts.jointAbsence=(counts.jointAbsence??0)+1;if(tm.shift)counts.teammateShift=(counts.teammateShift??0)+1;}
  }
  decisions.push({platform:r.platform,sport:r.sport,slot:r.slot,offerId:r.offerId,asOf:r.asOf,startAt:r.startAt,market:r.market,injuryStatus:injury.status,injuryObservedAt:injury.observedAt??null,injurySource:injury.source??null,newsSinceFreeze:injury.news?.status??null,...(tm?{teammateImpact:tm}:{}),...(availabilityIds?{availabilityIds}:{}),...freshness(snaps,r.sport,t),...a1});
 }
 // Recheck at completion: a decision is only recorded for games that have not started (15-minute margin).
 const completedAt=now(),kept=decisions.filter(x=>dt(x.startAt)>completedAt+15*60000);counts.droppedStartedOrImminent=decisions.length-kept.length;
 counts.degraded=kept.filter(x=>x.contextStatus==="degraded").length;
 const doc=Buffer.from(JSON.stringify({kind:"restricted_context_holds_v1",date,label,startedAt:new Date(t).toISOString(),completedAt:new Date(completedAt).toISOString(),decidedAt:new Date(completedAt).toISOString(),
  evidence:{...Object.fromEntries(Object.entries(snaps).map(([s,d])=>[s,d.observedAt])),NHLGoalies:gsnap?.observedAt??null},weakMarkets:[...weak],marketEvidence:markets,decisions:kept})+"\n");
 await immutable(a,HOLDS+"/"+date+"/"+label+"-"+sha(doc).slice(0,16)+".json",doc);
 // Append-only index so readers can find decision docs without a list API.
 const readbackAt=new Date(now()).toISOString();
 for(let i=0;i<500;i++){if(await a.putIfAbsent(HOLDS+"/"+date+"/index/"+i+".json",Buffer.from(JSON.stringify({key:HOLDS+"/"+date+"/"+label+"-"+sha(doc).slice(0,16)+".json",digest:sha(doc),decidedAt:new Date(completedAt).toISOString(),readbackAt})+"\n")))break;}
 // Start-probability feed for the v4 lane: every upcoming NHL team game among open rows, with reported status.
 if(snaps.NHLGoalieStarts?.starts){const G=require("../src/nhl-goalie-start-probability.cjs"),games=new Map();
  for(const r of rows.filter(x=>x.sport==="NHL"))for(const tm of [r.team,r.opponent]){const k=tm+"|"+r.startAt;if(games.has(k))continue;
   const f=G.predict(snaps.NHLGoalieStarts.starts,tm,r.startAt,{variant:snaps.NHLGoalieStarts.variant});if(!f)continue;
   const rep=(gsnap?.rows??[]).filter(g=>norm(g.team)===norm(tm)||norm(g.team)===norm(({TBL:"TB",LAK:"LA",NJD:"NJ",SJS:"SJ"})[tm]??""));
   games.set(k,{...f,reported:rep.filter(g=>Math.abs(dt(g.startAt)-dt(r.startAt))<=3*3600000).map(g=>({status:g.status}))});}
  if(games.size){const fd=Buffer.from(JSON.stringify({kind:"restricted_nhl_goalie_start_probability_v1",date,label,decidedAt:new Date(completedAt).toISOString(),
    model:"previous-starter repeat rate by rest context + recent-start shares (src/nhl-goalie-start-probability.cjs)",variant:snaps.NHLGoalieStarts.variant,backtests:snaps.NHLGoalieStarts.backtests,
    historyObservedAt:snaps.NHLGoalieStarts.observedAt,reportedObservedAt:gsnap?.observedAt??null,games:[...games.values()]})+"\n");
   const fk="morning/goalie-start-probability-v1/"+date+"/"+label+"-"+sha(fd).slice(0,16)+".json";await immutable(a,fk,fd);
   for(let i=0;i<500;i++)if(await a.putIfAbsent("morning/goalie-start-probability-v1/"+date+"/index/"+i+".json",Buffer.from(JSON.stringify({key:fk,digest:sha(fd),decidedAt:new Date(completedAt).toISOString()})+"\n")))break;
   counts.goalieFeedGames=games.size;counts.goalieVariant=snaps.NHLGoalieStarts.variant;}}
 const byFreezeDate={};for(const r of rows){const k=r.sport+"|"+String(r.asOf).slice(0,10);byFreezeDate[k]=(byFreezeDate[k]??0)+1;}
 return {status:"holds_frozen",date,label,...counts,weakMarkets:weak.size,byFreezeDate,frozenByDate:diag};
}
async function readHolds(a,date){
 const out=[];for(let i=0;i<500;i++){const b=await a.read(HOLDS+"/"+date+"/index/"+i+".json",{missingOk:true});if(!b)break;const x=JSON.parse(b);const d=await a.read(x.key,{missingOk:true});
  // Legacy entries (before readback stamps) use the decision clock; their games were rechecked by start time below.
  if(d&&sha(d)===x.digest)out.push({...JSON.parse(d),readbackAt:x.readbackAt??x.decidedAt});}
 return out;
}
async function main(){
 const a=archiveFrom(process.env),mode=process.argv[2]??"pregame",t=Date.now();
 const exception=process.env.CONTEXT_WINDOW_EXCEPTION||null;
 if(protectedWindow(t)&&!(mode==="pregame"&&windowException(t,exception,"start"))){console.log(JSON.stringify({status:"protected_window_skip"}));return;}
 if(protectedWindow(t))console.log(JSON.stringify({status:"owner_window_exception",exception}));
 const m=minutePT(t),sunday=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",weekday:"short"}).format(new Date(t))==="Sun";
 // Isolated Sunday refresh: 08:30-08:47 PT, after NFL inactives for 10 AM PT kickoffs and before the 08:50 window.
 const label=mode==="precapture"?(m<348?"06":m<528&&m>=480?"09":null):mode==="sunday"?(sunday&&m>=510&&m<528?"sun-"+dayClock(t).hour+String(m%60).padStart(2,"0"):null):mode==="postgame"?"post-"+dayClock(t).hour+String(m%60).padStart(2,"0"):"pg-"+dayClock(t).hour+String(m%60).padStart(2,"0");
 if(!label){console.log(JSON.stringify({status:"outside_"+mode+"_slot"}));process.exitCode=mode==="sunday"?3:0;return;}
 // Counts and heap only, so a later memory failure shows its stage.
 const phase=(name,x={})=>console.log(JSON.stringify({status:"context_holds_phase",phase:name,...x,heapMiB:Math.round(process.memoryUsage().heapUsed/1048576),seconds:Math.round((Date.now()-t)/1000)}));
 const snap=await snapshot(a,{label});phase("snapshot");
 let decision={status:"skipped_"+mode};
 if(!["precapture","postgame"].includes(mode)){
  const {build}=require("./build-current-prop-identity-context.cjs"),{ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
  const identities=async(at,sport)=>(await require("./current-independent-identity.cjs").asOfIdentity(a,at,{local:()=>build(ROOT,at,{sport,cache}).events})).events,cache=new Map();
  let graded=[];try{graded=marketGradeRows((await require("./publish-paper-grade-performance.cjs").load(a,{lookbackDays:21})).rows);}catch{}
  phase("market_grades",{rows:graded.length});
  // Local official box-score history (NBA, NHL, NFL) for teammate with/without splits; nothing after the clock.
  // One cutoff per sport, so retainFiles:false drops the superseded NFL season files (about 1.7 GB; same rows).
  const {history}=require("./morning-paper-research.cjs"),{ROOT:HR}=require("./build-current-prop-nfl-rush-context.cjs");
  const teammateHistory=(sport,at)=>history(HR,new Date(at).toISOString(),{context:true,sport,retainFiles:false});
  decision=await decide(a,{identities,graded,label,teammateHistory,phase});phase("decision");
 }
 console.log(JSON.stringify({snapshot:snap,decision}));
}
module.exports={freshness,NEEDS,statusFor,parseGoalies,goalieCheck,frozenRows,parseInjuries,statusOf,assess,marketGradeRows,weakMarkets,decide,snapshot,readHolds,latestSnapshots,RISK,protectedWindow,windowException,WINDOW_EXCEPTIONS};
if(require.main===module)main().catch(e=>{console.error(JSON.stringify({status:"context_holds_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
