"use strict";
// One lineup pull shortly before each group of game starts. NBA teams file starters 30 minutes before tip-off and NHL
// teams confirm dressed players and goalies around warmups, so a run at an arbitrary quarter hour usually misses them.
// This job waits until LEAD minutes before the next start time in today's archived snapshots, collects the free
// PropLine lineups and injuries once and the free backup feeds (scripts/collect-free-lineups.cjs), reads the free
// sportsbook backup prices of the games about to start, then runs the V5 near-game rescore for those games. The collector's
// own daily quota ledger, reserve and access holds apply unchanged. Morning forecasts are never modified, protected
// capture windows are skipped, and the rescore still refuses rows starting within 15 minutes.
const dt=Date.parse,MIN=60000,LEAD=22*MIN,LATEST=20*MIN,LOOKAHEAD=45*MIN,MAX_AGE=100*MIN,HORIZON=50*MIN;
// ESPN marked no NBA starters 25 minutes before a start and all ten 23 minutes before (December 28, 2026). A pull and
// rescore take up to about four minutes, and rows less than 15 minutes from the start are refused.
// NFL teams publish inactives 90 minutes before kickoff.
const NFL_LEAD=85*MIN,NFL_LATEST=60*MIN;
// Pull times still useful at t: each start gives LEAD (and for NFL also NFL_LEAD); a missed one is taken at once until LATEST.
function targets(starts,t,{protectedWindow=()=>false,done=new Set()}={}){
 const out=new Map();
 for(const {sport,startAt} of starts){const s=dt(startAt);if(!Number.isFinite(s))continue;
  for(const [lead,latest] of [[LEAD,LATEST],...(sport==="NFL"?[[NFL_LEAD,NFL_LATEST]]:[])]){
   const key=s+"|"+lead,at=Math.max(t,s-lead);
   if(done.has(key)||at>s-latest||at-t>LOOKAHEAD||protectedWindow(at))continue;
   const g=out.get(at)??{at,keys:[],horizon:0};g.keys.push(key);g.horizon=Math.max(g.horizon,s-at+5*MIN,HORIZON);out.set(at,g);}}
 return [...out.values()].sort((a,b)=>a.at-b.at);
}
async function run(a,{now=()=>Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),starts=null,collect=null,backup=null,prices=null,rescore=null}={}){
 const S=require("./challenger-pregame-snapshot.cjs"),{dayClock}=require("./public-morning-readiness.cjs"),began=now(),done=new Set(),pulls=[];
 if(S.protectedWindow(began))return {status:"protected_window_skip",pulls};
 starts??=async()=>{const m=new Map();for(const s of await S.readSnapshots(a,dayClock(now()).date))for(const x of s.rows??[])if(!x.secondarySource&&dt(x.startAt)>now())m.set(x.sport+x.startAt,{sport:x.sport,startAt:x.startAt});return [...m.values()];};
 collect??=()=>require("./collect-propline-lineups.cjs").collect(a,{includeInjuries:true,includeOdds:false,includeShotZones:false});
 backup??=horizon=>require("./collect-free-lineups.cjs").collect(a,{horizon});
 prices??=()=>require("./sportsbook-backup-prices.cjs").run(a,{withinMinutes:30,runMax:20,paced:true});
 rescore??=horizon=>require("./v5-pregame-rescore.cjs").run(a,{horizon});
 const games=await starts();
 while(now()-began<=MAX_AGE){
  const [next]=targets(games,now(),{protectedWindow:S.protectedWindow,done});if(!next)break;
  if(next.at>now())await sleep(next.at-now());
  if(S.protectedWindow(now()))break;
  next.keys.forEach(k=>done.add(k));
  const pull={at:new Date(now()).toISOString(),minutesBeforeStart:[...new Set(next.keys.map(k=>Math.round((Number(k.split("|")[0])-now())/MIN)))]};pulls.push(pull);
  // A failed or held source still leaves the rescore with the evidence already retained.
  // Another workflow may be mid-request on the shared quota ledger; that clears within a minute.
  try{let r=await collect();for(let i=0;i<3&&/^quota_(prior_call_unverified|claim_conflict)$/.test(r.status);i++){await sleep(20000);r=await collect();}pull.source={status:r.status,requests:r.requests,paidRequests:r.paidRequests,...(r.holdDiagnostics?{holdDiagnostics:r.holdDiagnostics}:{}),lineups:r.sports,injuries:r.injuries};}
  catch(e){pull.source={status:"source_failed",reason:/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified"};}
  const reason=e=>/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified";
  // The backups are independent of PropLine and of each other; a failure in one never stops the rescore.
  try{pull.backup=await backup(next.horizon);}catch(e){pull.backup={status:"source_failed",reason:reason(e)};}
  if(next.keys.some(k=>Number(k.split("|")[1])===LEAD))try{pull.prices=await prices();}catch(e){pull.prices={status:"source_failed",reason:reason(e)};}
  try{pull.rescore=await rescore(next.horizon);}
  catch(e){pull.rescore={status:"rescore_failed",reason:/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified"};}
  console.log(JSON.stringify(pull));
 }
 return {status:pulls.length?pulls.some(p=>p.rescore.status==="rescore_failed")?"near_game_pull_failed":"near_game_pulls_completed":"no_start_soon",pulls:pulls.length,paidRequests:0};
}
if(require.main===module)run(require("./morning-board-identity-join.cjs").archiveFrom(process.env)).then(r=>{console.log(JSON.stringify(r));if(r.status==="near_game_pull_failed")process.exitCode=1;})
 .catch(e=>{console.error(JSON.stringify({status:"near_game_pull_failed",reason:/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run,targets};
