"use strict";
// Who started in goal in every finished NHL regular-season game, from the league's own final boxscores. It feeds the
// starting-goalie probability in scripts/context-holds.cjs. The NHL stats API that supplied these rows has refused
// game-level queries since mid-December. One cumulative document per run that found new games; counts only in the log.
const {dayClock}=require("./public-morning-readiness.cjs");
const dt=Date.parse,DAY=86400000,KIND="restricted_nhl_goalie_start_rows_v1",API="https://api-web.nhle.com/v1/",key=(date,i)=>"morning/nhl-goalie-starts-v1/"+date+"/"+i+".json";
const seasonOf=t=>{const d=new Date(t),y=d.getUTCMonth()>=8?d.getUTCFullYear():d.getUTCFullYear()-1;return String(y)+String(y+1);};
// Exactly one starter per team, otherwise the game is not used.
function rowsOf(b,id){
 if(String(b?.id)!==String(id)||b.gameType!==2||!["OFF","FINAL"].includes(b.gameState)||!Number.isFinite(dt(b.startTimeUTC)))return null;
 const out=[];for(const side of ["homeTeam","awayTeam"]){
  const s=(b.playerByGameStats?.[side]?.goalies??[]).filter(g=>g.starter===true);if(s.length!==1||!Number.isSafeInteger(s[0].playerId)||!/^[A-Z]{3}$/.test(b[side]?.abbrev??""))return null;
  out.push({gameId:String(id),gamesStarted:1,teamAbbrev:b[side].abbrev,playerId:s[0].playerId,goalieFullName:s[0].name?.default??null,startAt:b.startTimeUTC});}
 return out;
}
async function load(a,at,{lookbackDays=10,complete=false}={}){
 const t=dt(at),season=seasonOf(t);
 for(let d=0;d<=lookbackDays;d++){const date=dayClock(t-d*DAY).date;let best=null;
  for(let i=0;i<50;i++){const b=await a.read(key(date,i),{missingOk:true});if(!b)break;const x=JSON.parse(b);if(x.kind===KIND&&x.season===season&&Array.isArray(x.rows)&&dt(x.observedAt)<=t&&(!complete||x.complete===true))best=x;}
  if(best)return best;}
 return null;
}
async function run(a,{now=Date.now,fetcher=fetch,delayMs=250,maxRequests=1500,protectedWindow=require("./challenger-pregame-snapshot.cjs").protectedWindow}={}){
 const t=now(),season=seasonOf(t),out={kind:"nhl_goalie_starts_run_v1",season,games:0,known:0,added:0,unusable:0,requests:0,failures:{},stoppedBy:null};
 if(protectedWindow(t))return {...out,stoppedBy:"protected_window"};
 const get=async path=>{
  if(protectedWindow(now())){out.stoppedBy="protected_window";return null;}if(out.requests>=maxRequests){out.stoppedBy="request_limit";return null;}
  if(out.requests++&&delayMs)await new Promise(r=>setTimeout(r,delayMs));
  try{const r=await fetcher(API+path,{headers:{accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error("http_"+r.status);return await r.json();}
  catch(e){const k=/^http_\d+$/.test(e?.message??"")?e.message:"unavailable";out.failures[k]=(out.failures[k]??0)+1;if(/^http_(401|402|403|429)$/.test(k))out.stoppedBy=k;return null;}};
 const prior=await load(a,new Date(t).toISOString()),rows=[...(prior?.rows??[])],have=new Set(rows.map(r=>r.gameId)),games=new Set();
 let day=season.slice(0,4)+"-10-01";
 while(day&&dt(day)<=t&&!out.stoppedBy){const s=await get("schedule/"+day);if(!s)break;
  for(const d of s.gameWeek??[])for(const g of d.games??[])if(g.gameType===2&&["OFF","FINAL"].includes(g.gameState)&&dt(g.startTimeUTC)<t)games.add(String(g.id));
  day=s.nextStartDate>day?s.nextStartDate:null;}
 out.games=games.size;
 for(const id of games){if(have.has(id)){out.known++;continue;}if(out.stoppedBy)break;const b=await get("gamecenter/"+encodeURIComponent(id)+"/boxscore");if(!b)continue;const r=rowsOf(b,id);if(!r){out.unusable++;continue;}rows.push(...r);out.added++;}
 // Complete means every finished game was looked at. A complete read is renewed daily, so the reader can refuse old ones.
 const complete=!out.stoppedBy&&!Object.keys(out.failures).length,renew=complete&&(prior?.complete!==true||t-dt(prior.observedAt)>20*3600000);out.complete=complete;
 if(!rows.length||!out.added&&!renew||protectedWindow(now()))return out;
 const observedAt=new Date(now()).toISOString(),b=Buffer.from(JSON.stringify({kind:KIND,season,observedAt,complete,source:"Official NHL final boxscores",rows})+"\n"),{date}=dayClock(dt(observedAt));
 for(let i=0;i<50;i++)if(await a.putIfAbsent(key(date,i),b)){const got=await a.read(key(date,i));if(!got||!b.equals(got))throw Error("readback_mismatch");return {...out,stored:true};}
 throw Error("goalie_start_slots");
}
module.exports={run,load,rowsOf};
if(require.main===module)run(require("./morning-board-identity-join.cjs").archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error("Goalie starts stopped safely:",/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified");process.exitCode=1;});
