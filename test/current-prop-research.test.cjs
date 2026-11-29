"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {build}=require("../assets/current-prop-research.js");
const {project}=require("../scripts/build-current-prop-nfl-rush-context.cjs");
const when=(year,day=10,h=12)=>year+"-11-"+String(day).padStart(2,"0")+"T"+String(h).padStart(2,"0")+":00:00Z";
const sports=["NBA","NHL","NFL","CS2","VALORANT","DOTA2","LOL","COD"];
const base={platform:"PrizePicks",source:"Archive test",sourceClass:"operator_native",sport:"NFL",offerId:"p",playerId:"1",
 player:"Test Player",eventId:"game-now",team:"BUF",opponent:"NE",market:"rushing_yards",period:"full_game",
 rulesId:"core-v1",line:30,side:"higher",tier:"standard",role:"RB",startAt:when(2026,29,18),observedAt:when(2026,29,14),available:true};
const hist=(x={})=>({sport:"NFL",source:"independent finals",playerId:"1",eventId:"old",opponent:"NE",
 market:base.market,period:base.period,rulesId:"core-v1",season:"2025",eventAt:when(2025),availableAt:when(2025,11),
 status:"played",value:30,...x});
const nfl={completed:["2023","2024","2025"],active:"2026"};
const run=x=>build({kind:"current_prop_research_inputs_v1",offers:[base],seasons:{NFL:nfl},...x},when(2026,29,15));
test("same scale for both apps, counts 30 as a tie and recalculates for a different line",()=>{
 const u={...base,platform:"Underdog",offerId:"u",line:32.5};
 const history=[hist(),hist({eventId:"2",value:31}),hist({eventId:"3",value:29}),hist({eventId:"4",status:"dnp",value:null}),
  hist({eventId:"5",season:"2026",value:38}),hist({eventId:"6",season:"2022",value:100}),
  hist({eventId:"7",value:100,availableAt:when(2026,29,16)}),hist({eventId:"8",period:"quarter_1",value:100})];
 const r=run({offers:[base,u],history});
 const p=r.rows[0].profile;
 a.deepEqual([p.completedSeasons.higher,p.completedSeasons.tie,p.completedSeasons.lower,p.completedSeasons.dnp,p.completedSeasons.played],[1,1,1,1,3]);
 a.equal(p.activeSeason.higher,1);
 a.equal(r.rows[1].profile.completedSeasons.lower,3);
 a.equal(r.crossApp[0].sameThreshold,false);
 a.equal(r.historicalProbabilityClaimed,false);
});
test("each title rejects neighboring markets, incompatible scoring, wrong maps and COD mode",()=>{
 const scopeFor=sport=>sports.indexOf(sport)<3?{}:{segment:{id:"map-now",kind:"map",ordinalScope:"map1",mode:sport==="COD"?"HP":undefined}};
 const offers=sports.map(sport=>({...base,sport,...scopeFor(sport),offerId:sport}));
 const history=offers.flatMap(o=>{
  const s=o.segment?{...o.segment,id:"map-then"}:null;
  return [hist({sport:o.sport,segment:s}),hist({sport:o.sport,eventId:"wrong",segment:s,
    ...(s?{segment:{...s,ordinalScope:"map2"}}:{rulesId:"unsupported-rules"}),value:99})];
 });
 const r=run({offers,history});
 a.equal(r.rows.length,8);a.ok(r.rows.every(x=>x.profile.records===1));
 const cod=offers.at(-1);
 a.equal(run({offers:[{...cod,segment:{...cod.segment,mode:undefined}}],history}).rows[0].status,"offer_scope_clock_or_availability_unverified");
 a.equal(run({offers:[{...base,available:false}]}).rows.length,1);
});
test("requires unambiguous results, does not let a role or per-attempt metric substitute",()=>{
 const rulesId="nfl_full_rush_yards_v1";
 const h=hist({rulesId,workload:{metric:"recorded_carries",value:7,unit:"carry"}});
 const context={sport:"NFL",source:"nflverse",market:base.market,period:base.period,rulesId,
  season:"2026",defense:"NE",role:"all_rushers",eventId:"prior",eventAt:when(2026,1),availableAt:when(2026,2),
  allowed:100,opportunities:20,opportunityUnit:"carry"};
 const r=run({offers:[{...base,rulesId}],history:[h,{...h,value:77},{...h,eventId:"valid"}],defense:[context]});
 a.equal(r.diagnostics.historyConflicts,1);
 a.equal(r.rows[0].profile.defense.role,"all_rushers");
 a.equal(r.rows[0].profile.defense.allowedPerOpportunity,5);
 a.equal(r.rows[0].profile.workload.mean,7);
 a.equal(run({defense:[{...context,rulesId:base.rulesId}]}).rows[0].profile.defense,null);
});
test("NFL native packet does not turn zero opportunity into a historical miss",()=>{
 const eventAt=when(2025,1), availableAt=when(2025,2);
 const games=[{gameId:"g",home:"BUF",away:"NE",startAt:eventAt,completedScoreObserved:true,season:2025}];
 const row=(playerId,team,opponent,carries,rushing_yards)=>({playerId,team,opponent,gameId:"g",gameStartAt:eventAt,stats:{carries,rushing_yards}});
 const d={kind:"nflverse_public_native_history_v1",season:2025,observedAt:availableAt,
   attribution:{url:"https://github.com/nflverse/nflverse-data",licenseUrl:"https://creativecommons.org/licenses/by/4.0/"},
   games,playerRows:[row("00-0000001","BUF","NE",7,31),row("00-0000002","NE","BUF",6,21),row("00-0000003","BUF","NE",0,0)]};
 const p=project([{doc:d,digest:"a".repeat(64)}],[2023,2024,2025,2026]);
 a.equal(p.history.length,2);a.equal(p.defense.length,2);
 a.equal(p.defense.find(x=>x.defense==="NE").allowed,31);
 a.equal(p.defense.find(x=>x.defense==="NE").opportunities,7);
});
test("native NFL category packets preserve distinct field-goal, PAT and kicking-point denominators",()=>{
 const {nflTerms,NFL_STATS,nflScope}=require("../assets/current-prop-research.js");
 const {compact}=require("../scripts/build-current-prop-nfl-market-context.cjs");
 a.equal(Object.keys(NFL_STATS).length,17);
 const eventAt=when(2025,1),availableAt=when(2025,2);
 const games=[{gameId:"g",home:"BUF",away:"NE",startAt:eventAt,completedScoreObserved:true,season:2025}];
 const rows=["BUF","NE"].map((team,i)=>({playerId:"00-000000"+(i+1),gameId:"g",gameStartAt:eventAt,
  team,opponent:i?"BUF":"NE",stats:{fg_made:2,fg_att:3,pat_made:1,pat_att:2}}));
 const doc={kind:"nflverse_public_native_history_v1",season:2025,observedAt:availableAt,games,playerRows:rows,
  attribution:{url:"https://github.com/nflverse/nflverse-data",licenseUrl:"https://creativecommons.org/licenses/by/4.0/"}};
 const item={doc,digest:"a".repeat(64)};
 for(const [market,line,op] of [["fg_made",2,3],["pat_made",1,2],["kicking_points",7,5]]){
  const offer={...base,...nflScope({sport:"NFL",market,period:"full_game"}),playerId:rows[0].playerId,line};
  const packet=compact(project([item],[2023,2024,2025,2026],market,true));
  const data=nflTerms(packet,[offer]);
  a.equal(data.history.length,1);a.equal(data.history[0].workload.value,op);
  const r=run({offers:[offer],history:data.history,defense:data.defense});
  a.equal(r.rows[0].profile.completedSeasons.tie,1);
  a.equal(r.rows[0].profile.defense.allowedPerOpportunity,line/op);
 }
});
