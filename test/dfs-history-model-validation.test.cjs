"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {season,extraNBA}=require("../scripts/dfs-research-history.cjs");
const {nextDay}=require("../scripts/independent-traditional-history-recovery.cjs");
const {clean,compareMarket}=require("../scripts/dfs-history-model-validation.cjs");
test("season and shooting fields use exact game identifiers and reconciled points",()=>{a.equal(season("NBA","2026-01-01T00:00:00Z",22500300),2025);a.equal(season("NHL","2026-01-01T00:00:00Z","2025020300"),2025);a.equal(season("NFL","2026-01-01T00:00:00Z","2025_18_BUF_NYJ"),2025);const s={points:21,fieldGoalsMade:7,fieldGoalsAttempted:12,threePointersMade:3,threePointersAttempted:6,freeThrowsMade:4,freeThrowsAttempted:4};a.equal(extraNBA(s).twoPointersMade,4);a.equal(extraNBA(s).twoPointersAttempted,6);a.deepEqual(extraNBA({...s,points:99}),{});});
test("complete or recently attempted history dates are not requested again",()=>{const at="2026-12-01T22:00:00Z";a.equal(nextDay("NBA",2026,at,[{sport:"NBA",date:"2026-11-30",complete:true}]),"2026-11-29");a.equal(nextDay("NHL",2026,at,[{sport:"NHL",date:"2026-11-30",observedAt:at}]),"2026-11-29");});
test("source-clock diagnostics cannot use facts first available after target",()=>{const at="2026-12-01T22:00:00Z",rows=Array.from({length:15},(_,i)=>({sport:"NBA",market:"points",playerId:"p",eventId:String(i),season:2026,officialFinal:true,startAt:new Date(Date.parse("2026-10-20T18:00:00Z")+i*86400000).toISOString(),availableAt:"2026-11-30T00:00:00Z",value:10+i%3,opponent:"B",workload:{unit:"minutes",value:30}}));a.ok(compareMarket(rows,2026,false).metrics.evaluation.empirical.decisions>0);a.deepEqual(compareMarket(rows,2026,true).metrics,{});const c=clean([...rows,{...rows[0],value:99},rows[0]],at);a.equal(c.conflicts,1);a.equal(c.rows.length,14);});
test("new DFS market mappings do not turn quarter or fantasy props into full game statistics",()=>{const {mapMarket}=require("../scripts/odds-dfs-model-input.cjs");a.equal(mapMarket("NBA","player_blocks_steals"),"blocksSteals");a.equal(mapMarket("NBA","player_frees_made"),"freeThrowsMade");a.equal(mapMarket("NFL","player_rush_longest_alternate"),"rush_longest");a.equal(mapMarket("NHL","player_power_play_points_alternate"),"powerPlayPoints");a.equal(mapMarket("NBA","player_points_q1"),"points_q1");a.equal(mapMarket("NFL","player_fantasy_points"),null);});

test("quarter and defensive markets use exact scope; fantasy and unspecified TOI quote units remain withheld",()=>{const {mapMarket}=require("../scripts/odds-dfs-model-input.cjs");a.equal(mapMarket("NBA","player_points_alternate_q1"),"points_q1");a.equal(mapMarket("NFL","player_reception_yds_alternate_q1"),"receiving_yards_q1");a.equal(mapMarket("NFL","player_defensive_interceptions_alternate"),"defensive_interceptions");a.equal(mapMarket("NFL","player_sacks"),"sacksHalfUnits");a.equal(mapMarket("NHL","player_time_on_ice"),null);a.equal(mapMarket("NFL","player_tackles_assists"),null);});
test("independent shot source requires exact final clock and both team point totals",()=>{const {matchHeader}=require("../scripts/nba-independent-shot-fallback.cjs");const d={startAt:"2026-12-01T01:00:00Z",rows:[{team:"WAS",home:true,points:111},{team:"ORL",home:false,points:101}]};const c={date:d.startAt,status:{type:{completed:true}},competitors:[{homeAway:"home",team:{abbreviation:"WSH"},score:"111"},{homeAway:"away",team:{abbreviation:"ORL"},score:"101"}]};a.equal(matchHeader(c,d),true);a.equal(matchHeader({...c,competitors:[{...c.competitors[0],score:"112"},c.competitors[1]]},d),false);a.equal(matchHeader({...c,status:{type:{completed:false}}},d),false);});

test("completed-season recovery prioritizes regular-season dates and retains the full search interval",()=>{const at="2026-12-02T00:15:00Z";a.equal(nextDay("NBA",2026,at,[]),"2026-11-30");a.equal(nextDay("NBA",2025,at,[]),"2026-04-10");a.equal(nextDay("NHL",2023,at,[{sport:"NHL",date:"2024-04-10",complete:true}]),"2024-04-09");const earlier=[];for(let t=Date.UTC(2025,8,15);t<=Date.UTC(2026,3,10);t+=86400000)earlier.push({sport:"NBA",date:new Date(t).toISOString().slice(0,10),complete:true});a.equal(nextDay("NBA",2025,at,earlier),"2026-05-01");});

test("current published NBA fantasy scoring and book-scoped defensive market mappings are exact",()=>{
 const {nbaFantasyTenths}=require("../scripts/dfs-research-history.cjs"),{mapMarket,withSums}=require("../scripts/odds-dfs-model-input.cjs");
 a.equal(nbaFantasyTenths({points:20,rebounds:5,assists:4,blocks:1,steals:2,turnovers:3}),380);
 a.equal(nbaFantasyTenths({points:0,rebounds:0,assists:0,blocks:0,steals:0,turnovers:2}),-20);
 a.equal(nbaFantasyTenths({points:20}),null);
 for(const book of ["prizepicks","underdog"])a.equal(mapMarket("NBA","player_fantasy_points_alternate",book),"fantasyTenths");
 a.equal(mapMarket("NFL","player_assists","underdog"),"def_tackle_assists");a.equal(mapMarket("NFL","player_tackles_assists","underdog"),"soloPlusAssists");a.equal(mapMarket("NFL","player_tackles_assists","prizepicks"),null);
 const h={sport:"NFL",playerId:"p",eventId:"g",startAt:"2026-11-29T18:00:00Z",availableAt:"2026-11-30T18:00:00Z",officialFinal:true,team:"A",opponent:"B",season:2026,participationBasis:"positive_reconciled_defensive_action"};
 const rows=[{...h,market:"solo_tackles",value:4},{...h,market:"def_tackle_assists",value:3}];
 a.equal(withSums(rows).find(r=>r.market==="soloPlusAssists").value,7);
 a.equal(withSums(rows.slice(0,1)).some(r=>r.market==="soloPlusAssists"),false);
 a.equal(withSums([rows[0],{...rows[1],value:2},rows[1]]).some(r=>r.market==="soloPlusAssists"),false);
});

test("an incomplete day among the last seven is retried after two hours, ahead of unvisited older dates",()=>{
 const rr=[{sport:"NBA",date:"2026-12-06",observedAt:"2026-12-07T08:07:59Z",complete:false}];
 // 09:00 Pacific Dec 7: only 1 hour after the attempt, so the older unvisited date is next.
 a.notEqual(nextDay("NBA",2026,"2026-12-07T09:00:00Z",rr),"2026-12-06");
 // 15:45 Pacific Dec 7: retry Dec 6 first.
 a.equal(nextDay("NBA",2026,"2026-12-07T23:45:00Z",rr),"2026-12-06");
 // Older than seven days: back to the weekly retry.
 a.notEqual(nextDay("NBA",2026,"2026-12-15T23:45:00Z",rr),"2026-12-06");
});
test("latest() matches filter + stable descending sort + slice on clock-ordered history",()=>{
 const {insertByClock,latest}=require("../scripts/dfs-history-model-validation.cjs"),a=require("node:assert/strict");
 let seed=7;const rnd=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
 for(let trial=0;trial<200;trial++){
  const rows=[],list=[];
  for(let i=0;i<Math.floor(rnd()*80);i++){const x={r:{i},t:rnd()<.05?NaN:Math.floor(rnd()*20)*1000,a:Math.floor(rnd()*40)*500,e:String(Math.floor(rnd()*6))};rows.push(x);insertByClock(list,x);}
  const cutoff=Math.floor(rnd()*22)*1000,lim=Math.floor(rnd()*20)*500,ev=String(Math.floor(rnd()*6)),n=1+Math.floor(rnd()*35);
  const keep=x=>x.t<=cutoff&&x.a<=lim&&x.e!==ev;
  a.deepEqual(latest(list,keep,n),rows.filter(keep).sort((x,y)=>y.t-x.t).slice(0,n).map(x=>x.r));
 }
});
test("afternoon and evening passes try today's Pacific date first; the default and older seasons stay on completed days",()=>{
 const at="2026-12-13T23:00:00Z";
 a.equal(nextDay("NHL",2026,at,[]),"2026-12-12");
 a.equal(nextDay("NHL",2026,at,[],{sameDay:true}),"2026-12-13");
 // An incomplete same-day receipt is retried after 2 hours; meanwhile the pass moves on to yesterday.
 const partial=[{sport:"NHL",date:"2026-12-13",complete:false,observedAt:"2026-12-13T21:00:00Z"}];
 a.equal(nextDay("NHL",2026,"2026-12-13T22:30:00Z",partial,{sameDay:true}),"2026-12-12");
 a.equal(nextDay("NHL",2026,"2026-12-13T23:05:00Z",partial,{sameDay:true}),"2026-12-13");
 a.equal(nextDay("NHL",2026,at,[{sport:"NHL",date:"2026-12-13",complete:true}],{sameDay:true}),"2026-12-12");
});
test("same-day NHL recovery fetches only official (OFF) finals and leaves the day incomplete while games remain",async()=>{
 const {run,save,SAME_DAY_FROM_HOUR}=require("../scripts/independent-traditional-history-recovery.cjs");
 a.equal(SAME_DAY_FROM_HOUR,12);
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process");
 // A throwaway git checkout with one committed placeholder per final archive (the recovery reads committed blobs).
 const repo=()=>{const r=fs.mkdtempSync(path.join(os.tmpdir(),"same-day-")),git=(...x)=>execFileSync("git",x,{cwd:r,stdio:"ignore"});
  save(r,"research/pickfinder-public-validation-v1/nba-final-history",{kind:"placeholder"});
  save(r,"research/pickfinder-public-identity-v1/nhl-final-stat-facts",{kind:"placeholder",games:[]});
  git("init","-q");git("add","-A");git("-c","user.name=t","-c","user.email=t@t","commit","-qm","x");return r;};
 const root=repo();
 const g=(id,state)=>({id,startTimeUTC:"2026-12-13T20:00:00Z",gameState:state,homeTeam:{abbrev:"BOS"+id%10,placeName:{default:"A"}},awayTeam:{abbrev:"NYR"+id%10,placeName:{default:"B"}}});
 const urls=[];
 const client=async u=>{urls.push(u);const s=String(u);
  if(s.includes("nba.com")||s.includes("espn.com"))return {ok:false,status:403};
  if(s.endsWith("/v1/schedule/2026-12-13"))return {ok:true,status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify({gameWeek:[{date:"2026-12-13",games:[g(2026020501,"OFF"),g(2026020502,"FINAL"),g(2026020503,"LIVE")]}]}))};
  if(s.includes("/v1/schedule/"))return {ok:true,status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify({gameWeek:[{date:s.slice(-10),games:[]}]}))};
  return {ok:false,status:500};};
 const r=await run(root,{client,now:()=>"2026-12-13T23:00:00.000Z"});
 const boxes=urls.filter(u=>u.includes("/gamecenter/"));
 a.deepEqual(boxes,["https://api-web.nhle.com/v1/gamecenter/2026020501/boxscore"]);
 const today=r.days.find(d=>d.sport==="NHL"&&d.date==="2026-12-13");
 a.equal(today.expectedFinals,3);a.equal(today.scheduleComplete,false);a.equal(today.complete,false);
 const before=await run(repo(),{client,now:()=>"2026-12-13T18:00:00.000Z"});
 a.ok(!before.days.some(d=>d.date==="2026-12-13"),"morning passes never request today's games");
});

test("sport-partitioned history validation preserves full-group comparisons and conflict counts",()=>{
 const {validate,validateSport}=require("../scripts/dfs-history-model-validation.cjs"),{withSums}=require("../scripts/odds-dfs-model-input.cjs");
 const at="2026-12-20T20:00:00Z";
 const rows=["NFL","NBA","NHL"].flatMap(sport=>Array.from({length:16},(_,i)=>({
  sport,market:sport==="NFL"?"rushing_yards":sport==="NBA"?"points":"sog",playerId:"p",
  eventId:sport==="NFL"?"2026_"+String(i+1).padStart(2,"0")+"_ABC_DEF":String(i),
  season:2026,officialFinal:true,startAt:new Date(Date.parse("2026-08-01T00:00:00Z")+i*7*86400000).toISOString(),
  availableAt:new Date(Date.parse("2026-08-02T00:00:00Z")+i*7*86400000).toISOString(),value:10+i%3,opponent:"B"
 })));
 rows.push({...rows[17],value:99});
 const all=clean(withSums(rows),at),expected={};
 for(const r of all.rows){const m=expected[r.sport]??={};(m[r.market]??=[]).push(r);}
 for(const markets of Object.values(expected))for(const [market,rs] of Object.entries(markets)){
  markets[market]={...compareMarket(rs,2026,false),archiveClockMetrics:compareMarket(rs,2026,true).metrics};
 }
 const loaded=[];
 const result=validate("/unused",at,{evaluateSport:(root,clock,sport)=>validateSport(root,clock,sport,(_r,_a,s)=>{loaded.push(s);return rows.filter(x=>x.sport===s);})});
 a.deepEqual(result.sports,expected);a.equal(result.conflictingFactsExcluded,all.conflicts);
 a.deepEqual(loaded,["NFL","NBA","NHL"]);
 a.throws(()=>validateSport("/unused",at,"NBA",()=>rows),/scope_mismatch/);
});
test("a late NBA start keeps the official scheduled clock only when ID, teams and both scores match",()=>{
 const {lateStartGame}=require("../scripts/independent-traditional-history-recovery.cjs");
 const g={gameId:22600380,startAt:"2026-12-17T02:47Z",home:"MIN",away:"LAL",status:3};
 const page=(x={})=>({game:{gameId:"0022600380",gameStatus:3,gameTimeUTC:"2026-12-17T02:30:00Z",homeTeam:{teamTricode:"MIN",score:118},awayTeam:{teamTricode:"LAL",score:121},...x}});
 const espn=(home="118")=>({events:[{competitions:[{date:g.startAt,status:{type:{name:"STATUS_FINAL",completed:true}},competitors:[{homeAway:"home",team:{abbreviation:"MIN"},score:home},{homeAway:"away",team:{abbreviation:"LAL"},score:"121"}]}]}]});
 a.deepEqual(lateStartGame(page(),g,espn()),{...g,startAt:"2026-12-17T02:30Z"});
 a.equal(lateStartGame(page(),g,espn("117")),null);
 a.equal(lateStartGame(page({gameId:"0022600381"}),g,espn()),null);
 a.equal(lateStartGame(page({awayTeam:{teamTricode:"LAC",score:121}}),g,espn()),null);
 a.equal(lateStartGame(page({gameTimeUTC:"2026-12-17T00:30:00Z"}),g,espn()),null);// over two hours
 a.equal(lateStartGame(page({gameTimeUTC:"2026-12-17T03:30:00Z"}),g,espn()),null);// official clock later
 a.equal(lateStartGame(page({gameTimeUTC:g.startAt}),g,espn()),null);// no gap: ordinary path
 a.equal(lateStartGame(null,g,espn()),null);
});
