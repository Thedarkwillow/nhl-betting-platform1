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

test("an incomplete day among the last three is retried after two hours, ahead of unvisited older dates",()=>{
 const rr=[{sport:"NBA",date:"2026-12-06",observedAt:"2026-12-07T08:07:59Z",complete:false}];
 // 09:00 Pacific Dec 7: only 1 hour after the attempt, so the older unvisited date is next.
 a.notEqual(nextDay("NBA",2026,"2026-12-07T09:00:00Z",rr),"2026-12-06");
 // 15:45 Pacific Dec 7: retry Dec 6 first.
 a.equal(nextDay("NBA",2026,"2026-12-07T23:45:00Z",rr),"2026-12-06");
 // Older than three days: back to the weekly retry.
 a.notEqual(nextDay("NBA",2026,"2026-12-11T23:45:00Z",rr),"2026-12-06");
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
