"use strict";
// Independent league sources only. Archive normalized final facts, not raw vendor responses.
const fs=require("node:fs"),path=require("node:path");
const {sha}=require("./morning-board-identity-join.cjs");
const {archive}=require("./report-native-workload-matchup.cjs");
const {datedFinalGames,finalHistory}=require("./pickfinder-public-model-validation.cjs");
const {parsePage,url:boxUrl}=require("./nba-official-web-boxscore.cjs");
const {nhlEvents,nhlFinal}=require("./pickfinder-public-identity.cjs");
const {extraNBA,season}=require("./dfs-research-history.cjs");
const dt=Date.parse,day=x=>new Date(x).toISOString().slice(0,10),clock=()=>new Date().toISOString();
const ndir="research/pickfinder-public-validation-v1/nba-final-history",hdir="research/pickfinder-public-identity-v1/nhl-final-stat-facts",rdir="research/independent-traditional-history/day-receipts";
const validDay=x=>/^\d{4}-\d\d-\d\d$/.test(x??"")&&Number.isFinite(dt(x));
function save(root,dir,doc){const b=Buffer.from(JSON.stringify(doc)+"\n"),digest=sha(b),folder=path.join(root,dir),p=path.join(folder,digest+".json");fs.mkdirSync(folder,{recursive:true});if(fs.existsSync(p)){if(sha(fs.readFileSync(p))!==digest)throw Error("archive_conflict");}else fs.writeFileSync(p,b,{flag:"wx"});return digest;}
function receipts(root){const p=path.join(root,rdir),out=[];if(!fs.existsSync(p))return out;for(const f of fs.readdirSync(p)){if(!/^[a-f0-9]{64}\.json$/.test(f))continue;const b=fs.readFileSync(path.join(p,f));if(sha(b)!==f.slice(0,64))throw Error("receipt_conflict");const d=JSON.parse(b);if(d.kind==="independent_traditional_day_recovery_v1"&&validDay(d.date))out.push(d);}return out;}
// Use the previous Pacific calendar day by default. With sameDay (afternoon and evening passes of the active season) today's
// Pacific date is tried first, so finished games grade the same evening; only verified finals are archived, unfinished games
// leave the day incomplete and it is retried after 2 hours like any other recent day.
// Prioritize the regular-season portion of completed seasons, but retain
// every date in the original search interval (including later April dates).
const SAME_DAY_FROM_HOUR=12;
// ESPN moves its clock to the actual tip when a game starts late (Dec 16 2026 LAL at MIN: scheduled 02:30Z, ESPN 02:47Z), while
// the official page and our frozen forecasts keep the scheduled time. Use the official clock when the page's own game ID,
// both teams and both final scores match ESPN's final and the start was at most 2 hours late. Anything else stays refused.
const MAX_LATE_START_MS=2*3600000;
function lateStartGame(parsed,g,espn){
 const p=parsed?.game,late=dt(g.startAt)-dt(p?.gameTimeUTC);
 if(!(late>300000&&late<=MAX_LATE_START_MS)||Number(p.gameId)!==g.gameId||p.gameStatus!==3)return null;
 const teams=require("../src/nba-research-pipeline-v1.cjs").teams;
 const same=(espn?.events??[]).filter(e=>{const c=e.competitions?.[0],s=c?.status?.type,side=h=>c.competitors?.filter(x=>x.homeAway===h)??[];
  return c?.date===g.startAt&&s?.name==="STATUS_FINAL"&&s.completed===true&&[["home",g.home,p.homeTeam],["away",g.away,p.awayTeam]].every(([h,team,t])=>{const x=side(h);
   return x.length===1&&teams(x[0].team?.abbreviation)===team&&t?.teamTricode===team&&/^\d+$/.test(String(x[0].score))&&Number(x[0].score)===t.score;});});
 return same.length===1?{...g,startAt:new Date(dt(p.gameTimeUTC)).toISOString().replace(":00.000Z","Z")}:null;
}
function nextDay(s,y,at,rr,{sameDay=false}={}){
 const {date:local}=require("./public-morning-readiness.cjs").dayClock(dt(at));
 const first=Date.UTC(y,8,15),last=Math.min(Date.UTC(y+1,4,1),dt(local)-(sameDay?0:86400000));
 const anchor=last>=Date.UTC(y+1,4,1)?Date.UTC(y+1,3,10):last;
 const dates=[];
 for(let t=anchor;t>=first;t-=86400000)dates.push(t);
 for(let t=last;t>anchor;t-=86400000)dates.push(t);
 let retry=null;
 // Incomplete days are retried after 7 days, except the last 7 days, which grading needs: those
 // are retried after 2 hours and ahead of older retries.
 for(const t of dates){const date=day(t),old=rr.filter(r=>r.sport===s&&r.date===date);if(!old.length)return date;if(old.some(r=>r.complete===true))continue;
  const age=dt(at)-Math.max(...old.map(r=>dt(r.observedAt))),fresh=dt(local)-t<=7*86400000;
  if(fresh&&age>=2*3600000)return date;
  if(age<7*86400000)continue;retry??=date;}
 return retry;
}
async function run(root,{client=fetch,now=clock}={}){
 const at=now(),active=new Date(dt(at)).getUTCFullYear()-(new Date(dt(at)).getUTCMonth()<6?1:0),years=[active-3,active-2,active-1,active],rr=receipts(root),denied=new Set(),failures={},stats={NBA:{games:0,rows:0},NHL:{games:0,rows:0}},MAX=120,MAX_GAMES=40,MAX_ROUNDS=5;let requests=0;
 const fail=k=>failures[k]=(failures[k]??0)+1;
 async function get(url,accept){const host=new URL(url).hostname;if(denied.has(host)||requests>=MAX)return null;requests++;try{const r=await client(url,{redirect:"error",signal:AbortSignal.timeout(15000),headers:{Accept:accept,"User-Agent":"independent-sport-history/1.0"}});if(!r.ok){if([401,403,429].includes(r.status))denied.add(host);throw Error("http_"+r.status);}const b=Buffer.from(await r.arrayBuffer());if(b.length>8e6)throw Error("size");return {b,digest:sha(b),at:now()};}catch(e){fail(host+":"+(/^http_\d+$/.test(e.message)?e.message:"unavailable"));return null;}}
 const nhlGames=archive(root,"NHL").filter(d=>d.kind==="nhl_official_recent_final_stats_v1").flatMap(d=>d.games??[]);
 const known={NBA:new Set(archive(root,"NBA").filter(d=>d.kind==="nba_official_web_final_history_v1"&&d.officialFinalClockVerified===true).map(d=>String(d.gameId))),NHL:new Set(nhlGames.filter(g=>g.event?.completed===true&&g.event?.status==="post").map(g=>String(g.event.eventId)))};
 const daily=[],clockNow=require("./public-morning-readiness.cjs").dayClock(dt(at)),today=clockNow.date,sameDay=Number(clockNow.hour)>=SAME_DAY_FROM_HOUR;
 for(let round=0;round<MAX_ROUNDS&&requests<MAX;round++)for(const y of [active,active-1,active-2,active-3])for(const s of ["NBA","NHL"]){
  if(y!==active&&requests>=MAX-24)continue;
  if(requests+2>MAX||stats[s].games>=MAX_GAMES)continue;
  if(s==="NBA"&&(denied.has("www.nba.com")||denied.has("site.api.espn.com"))||s==="NHL"&&denied.has("api-web.nhle.com"))continue;
  const date=nextDay(s,y,at,[...rr,...daily],{sameDay:sameDay&&y===active});if(!date)continue;
  const receipt={kind:"independent_traditional_day_recovery_v1",sport:s,season:y,date,observedAt:at,scheduleDigests:[],expectedFinals:0,alreadyArchived:0,newGames:0,sourceRows:0,complete:false,paidRequests:0};
  let games=[],espn=null;
  if(s==="NBA"){
   const h=await get("https://www.nba.com/games?date="+date,"text/html"),e=await get("https://site.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates="+date.replaceAll("-","")+"&limit=100","application/json");
   if(!h||!e){receipt.status="schedule_unavailable";receipt.observedAt=now();save(root,rdir,receipt);daily.push(receipt);continue;}
   try{const d=espn=JSON.parse(e.b);if(!Array.isArray(d.events)||d.events.length>15)throw Error("schedule");receipt.scheduleDigests=[h.digest,e.digest];const expected=d.events.filter(x=>x.competitions?.[0]?.status?.type?.name==="STATUS_FINAL"&&x.competitions[0].status.type.completed===true).length;const all=datedFinalGames(h.b.toString("utf8"),d,date,{historicalSeasonTypes:true});games=all.filter(g=>season("NBA",g.startAt,g.gameId)===y);receipt.expectedFinals=games.length;receipt.scheduleComplete=all.length===expected&&d.events.every(x=>x.competitions?.[0]?.status?.type?.completed===true);receipt.scheduleDigests=[h.digest,e.digest];}catch{fail("nba_schedule_schema");receipt.status="schedule_unverified";receipt.observedAt=now();save(root,rdir,receipt);daily.push(receipt);continue;}
  }else{
   const v=await get("https://api-web.nhle.com/v1/schedule/"+date,"application/json");if(!v){receipt.status="schedule_unavailable";receipt.observedAt=now();save(root,rdir,receipt);daily.push(receipt);continue;}
   try{const d=JSON.parse(v.b),matches=d.gameWeek?.filter(x=>x.date===date);if(matches?.length!==1||!Array.isArray(matches[0].games))throw Error("schedule");const one=matches[0],raw=one.games.filter(g=>String(g.id).startsWith(String(y)+"02"));games=nhlEvents({gameWeek:[{games:date===today?raw.filter(g=>g.gameState==="OFF"):raw}]}).filter(g=>g.completed===true&&g.status==="post");receipt.expectedFinals=raw.length;receipt.scheduleComplete=games.length===raw.length;receipt.scheduleDigests=[v.digest];}catch{fail("nhl_schedule_schema");receipt.status="schedule_unverified";receipt.observedAt=now();save(root,rdir,receipt);daily.push(receipt);continue;}
  }
  for(const g of games){
   const id=String(g.gameId??g.eventId);
   if(known[s].has(id)){receipt.alreadyArchived++;continue;}
   if(stats[s].games>=MAX_GAMES||requests>=MAX)break;
   try{
    if(s==="NBA"){
     const u=boxUrl(g),q=await get(u,"text/html");if(!q)continue;const pw={},parsed=parsePage(q.b.toString("utf8"),pw);if(!parsed){if(pw.minutesShape)(receipt.minutesShapes??=[]).push({gameId:id,...pw.minutesShape});throw Error("nba_box_schema_"+(pw.reason??"unknown"));}
     const why={},late=lateStartGame(parsed,g,espn),d=finalHistory(parsed,late??g,q.at,q.digest,{sameDay:date===today,why});if(!d){(receipt.refusedGames??=[]).push({gameId:id,...why});throw Error("nba_box_unverified");}
     const raw=new Map([parsed.game.homeTeam,parsed.game.awayTeam].flatMap(t=>t.players.map(p=>[p.personId,p.statistics])));
     d.kind="nba_official_web_final_history_v1";d.source="nba.com official game box score";d.sourceUrl=u;d.scheduleEvidence={source:"NBA dated game route plus ESPN final",routeResponseSha256:receipt.scheduleDigests[0],independentResponseSha256:receipt.scheduleDigests[1],...(late?{lateStartObservedAt:g.startAt}:{})};
     d.rows=d.rows.map(p=>({...p,...extraNBA(raw.get(p.playerId))}));save(root,ndir,d);receipt.sourceRows+=d.rows.length;
    }else{
     const q=await get("https://api-web.nhle.com/v1/gamecenter/"+id+"/boxscore","application/json");if(!q)continue;const raw=JSON.parse(q.b);
     if(raw.homeTeam?.abbrev!==g.teams.find(t=>t.homeAway==="home")?.abbr||raw.awayTeam?.abbrev!==g.teams.find(t=>t.homeAway==="away")?.abbr)throw Error("nhl_box_team_mismatch");
     const rows=nhlFinal(raw,g),players=new Map(Object.values(raw.playerByGameStats).flatMap(t=>["forwards","defense","defensemen","goalies"].flatMap(k=>(t[k]??[]).map(p=>[String(p.playerId),p]))));
     for(const p of rows){const v=players.get(p.playerId);for(const k of ["faceoffsWon","powerPlayPoints"])if(Number.isSafeInteger(v?.[k])&&v[k]>=0)p.stats[k]=v[k];if(["C","L","R","LW","RW","D","G"].includes(v?.position))p.listedGamePosition=v.position;}
     if(g.teams.some(t=>rows.filter(p=>p.team===t.abbr).length<6))throw Error("nhl_incomplete_sides");
     nhlGames.push({event:g,observedAt:q.at,sourceDigest:q.digest,rows});
     save(root,hdir,{kind:"nhl_official_recent_final_stats_v1",observedAt:q.at,games:[{event:g,observedAt:q.at,sourceDigest:q.digest,rows}],originalPlatformSettlementVerified:false});receipt.sourceRows+=rows.length;
    }
    known[s].add(id);receipt.newGames++;stats[s].games++;
   }catch(e){const k=/^(nba_|nhl_)[a-z_]+$/.test(e.message)?e.message:"box_unverified";fail(k);(receipt.failedGames??=[]).push({gameId:id,reason:k});}
  }
  receipt.complete=receipt.scheduleComplete===true&&receipt.alreadyArchived+receipt.newGames===receipt.expectedFinals;receipt.observedAt=now();stats[s].rows+=receipt.sourceRows;save(root,rdir,receipt);daily.push(receipt);
 }
 // Use only remaining requests and the same host refusal guard. Never hold up ordinary finals on a missing summary.
 try{stats.NHL.powerPlay=await require("../src/nhl-power-play-history.cjs").recover(root,nhlGames,now(),get,save);}
 catch{fail("nhl_pp_recovery_failed");}
 return {kind:"independent_traditional_history_recovery_v1",observedAt:now(),years,requests,failures,stats,days:daily,paidRequests:0,rawProviderResponsesPublished:0,maxRequests:MAX,maxRounds:MAX_ROUNDS,maxGamesPerSport:MAX_GAMES,completeSeasonClaim:false,modelApproved:false};
}
if(require.main===module)run(process.cwd()).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("Independent history recovery failed closed");process.exitCode=1;});
module.exports={run,nextDay,save,lateStartGame,SAME_DAY_FROM_HOUR};
