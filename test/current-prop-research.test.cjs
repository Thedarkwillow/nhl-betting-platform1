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

const rosterEvent=(sport,x={})=>({sport,source:"Independent event roster test",eventId:"game-now",startAt:base.startAt,
 observedAt:when(2026,29,13),teams:[{code:"BUF",aliases:["Buffalo"]},{code:"NE",aliases:["New England"]}],
 roster:[{playerId:"1",name:"Test Player",team:"BUF",position:"RB",jersey:"30",matchRoster:true}],...x});
test("name-and-team identities attach one research history card across all eight scopes",()=>{
 const offers=sports.map((sport,i)=>({...base,sport,playerId:undefined,eventId:undefined,offerId:sport,
  player:i<3?"Tést Player":"Test Player",team:"Buffalo",opponent:"New England",position:"RB",jersey:30,
  ...(i>=3?{segment:{id:"map-now",kind:"map",ordinalScope:"map1",mode:sport==="COD"?"HP":undefined}}:{})}));
 const history=offers.map(o=>hist({sport:o.sport,segment:o.segment?{...o.segment,id:"map-then"}:null}));
 const input={offers,identityEvents:sports.map(sport=>rosterEvent(sport)),history};
 const result=run(input);
 a.equal(result.rows.length,8);
 a.ok(result.rows.every(r=>r.profile.records===1&&r.identityEvidence.researchOnly&&!r.identityEvidence.operatorIdVerified));
 a.equal(result.rows[0].identityEvidence.method,"name_team_jersey_position_roster");
 a.equal(result.rows.at(-1).identityEvidence.method,"exact_handle_match_roster");
 const same={...offers[0],platform:"Underdog",offerId:"second-book"};
 a.equal(run({...input,offers:[offers[0],same]}).crossApp.length,0);
});
test("roster lookup fails closed on same-name, wrong jersey, wrong game, future roster and supplied-ID conflicts",()=>{
 const lookup={...base,playerId:undefined,eventId:undefined};
 const same={playerId:"2",name:"Test Player",team:"BUF",position:"WR",jersey:"2"};
 const ev=rosterEvent("NFL");const row=x=>run({offers:[lookup],identityEvents:[ev],...x}).rows[0];
 a.equal(row({identityEvents:[{...ev,roster:[...ev.roster,same]}]}).status,"identity_player_ambiguous");
 a.equal(row({offers:[{...lookup,jersey:2}],identityEvents:[{...ev,roster:[...ev.roster,same]}],history:[hist({playerId:"2"})]}).profile.records,1);
 a.equal(row({offers:[{...lookup,jersey:99}]}).status,"identity_roster_fields_conflict");
 a.equal(row({offers:[{...lookup,opponent:"NYJ"}]}).status,"identity_event_not_matched");
 a.equal(row({identityEvents:[ev,{...ev,eventId:"different"}]}).status,"identity_event_ambiguous");
 a.equal(row({identityEvents:[ev,{...ev,roster:[same]}]}).status,"identity_roster_evidence_conflict");
 a.equal(row({identityEvents:[{...ev,observedAt:when(2026,29,15)}]}).status,"identity_event_not_matched");
 a.equal(row({offers:[{...lookup,playerId:"bogus",identityMatch:"name_team"}]}).status,"identity_supplied_player_conflict");
 a.equal(row({offers:[{...lookup,eventId:"bogus"}]}).status,"identity_supplied_event_conflict");
});
test("esports reject team-only rosters, wrong titles, and fuzzy handles",()=>{
 const offer={...base,sport:"CS2",player:"test.player",playerId:undefined,eventId:undefined,
  segment:{id:"map-now",kind:"map",ordinalScope:"map1"}};
 const player={playerId:"1",name:"Test.Player",team:"BUF",matchRoster:true};
 const source=rosterEvent("CS2",{roster:[player]});
 const row=(o,ev)=>run({offers:[o],identityEvents:[ev]}).rows[0];
 a.equal(row(offer,source).identityEvidence.method,"exact_handle_match_roster");
 a.equal(row({...offer,player:"TestPlayer"},source).status,"identity_player_not_matched");
 a.equal(row(offer,{...source,sport:"DOTA2"}).status,"identity_event_not_matched");
 a.equal(row(offer,{...source,roster:[{...player,matchRoster:false}]}).status,"identity_player_not_matched");
});
test("existing independent archives produce official NBA, NHL and GSIS research identities",()=>{
 const {build:identityContext}=require("../scripts/build-current-prop-identity-context.cjs");
 const {ROOT}=require("../scripts/build-current-prop-nfl-rush-context.cjs");
 const {prepareIdentities}=require("../assets/current-prop-research.js");
 const nba="2026-11-28T21:25:00Z", nfl="2026-11-29T14:28:25.737Z";
 for(const [sport,at,player,expected] of [["NBA",nba,"Grayson Allen","1628960"],
  ["NHL",nfl,"Connor Bedard","8484144"],["NFL",nfl,"Chase Brown","00-0038597"]]){
  const d=identityContext(ROOT,at);
  const e=d.events.find(x=>x.sport===sport&&x.roster.some(p=>p.name===player));
  a.ok(e,sport+" lacks archived independent roster evidence");
  const team=e.roster.find(p=>p.name===player).team;
  const r=prepareIdentities({identityEvents:d.events,offers:[{sport,player,team,
   opponent:e.teams.find(x=>x.code!==team).code,startAt:e.startAt,observedAt:at}]},at)[0];
  a.equal(r.offer?.playerId,expected);
  a.equal(r.evidence.operatorIdVerified,false);
 }
});
test("archive replay exposes only counts and rejects different source IDs for the same player and event",()=>{
 const {summarize}=require("../scripts/replay-current-prop-name-team.cjs");
 const original={providerPlayerId:"private-id",player:"Test Player",team:"BUF",opponent:"NE",position:"RB",
  status:"pre_game",eventStartsAt:base.startAt,line:30,tier:"standard",offeredWagerTypes:"under_or_over"};
 const at=when(2026,29,15),ev=rosterEvent("NFL");
 const r=summarize("NFL",[original,{...original,status:"in_game"}],at,[ev]);
 a.equal(r.counts.research_roster_match,1);
 a.equal(r.counts.not_pregame,1);
 a.equal(JSON.stringify(r).includes("private-id"),false);
 const conflict=summarize("NFL",[original,{...original,providerPlayerId:"another"}],at,[ev]);
 a.equal(conflict.counts.conflicting_source_player_identity,2);
 a.equal(conflict.matchedPlayers,0);
});
test("NHL partner forward class is compatible with official C, L and R, but not defense or goalie",()=>{
 const p={...base,sport:"NHL",position:"F",playerId:undefined,eventId:undefined};
 const row=position=>run({offers:[p],identityEvents:[rosterEvent("NHL",{
  roster:[{playerId:"1",name:"Test Player",team:"BUF",position}]} )]}).rows[0];
 for(const position of ["C","L","R","LW","RW"])a.equal(row(position).identityEvidence.positionMatched,true);
 for(const position of ["D","G"])a.equal(row(position).status,"identity_roster_fields_conflict");
});
test("NBA multi-position tags can corroborate a named roster role without merging incompatible roles",()=>{
 const p={...base,sport:"NBA",playerId:undefined,eventId:undefined};
 const row=(op,rp)=>run({offers:[{...p,position:op}],identityEvents:[rosterEvent("NBA",{
  roster:[{playerId:"1",name:"Test Player",team:"BUF",position:rp}]} )]}).rows[0];
 for(const [one,two] of [["F-C","F"],["C-F","C"],["G-F","G"],["F-G","F"],["F-C","C/F"]])
  a.equal(row(one,two).identityEvidence.positionMatched,true);
 for(const [one,two] of [["F","C"],["G","F"],["F-C","F-G"]])
  a.equal(row(one,two).status,"identity_roster_fields_conflict");
});
test("profile parity shows exact-line recent windows, streaks, named venues and comparable workload splits",()=>{
 const rows=[
  {value:37,venue:"home",c:11},{value:34,venue:"away",c:8},{value:30,venue:"neutral",c:6},
  {value:22,venue:"home",c:4},{value:31,c:5},{value:44,venue:"away",c:3,unit:"minute"},
  {value:33,c:10},{value:40,c:12}
 ].map((r,i)=>hist({eventId:"prior-"+i,eventAt:when(2025,20-i),availableAt:when(2025,21-i),
  value:r.value,venue:r.venue,workload:{metric:"recorded",unit:r.unit??"carry",value:r.c}}));
 const o=run({history:rows}).rows[0].profile;
 a.deepEqual(o.recent.map(r=>r.n),[5,10,15,20]);
 a.deepEqual(o.streak,{outcome:"higher",n:2});
 a.equal(o.venueSplits.home.mean,29.5);
 a.equal(o.venueSplits.neutral.tie,1);
 a.equal(o.venueUnknown,3);
 a.equal(o.workloadSplits,null);
 const coherent=rows.filter(r=>r.workload.unit==="carry");
 const p=run({history:coherent}).rows[0].profile;
 a.equal(p.workloadSplits.at,8);
 a.equal(p.workloadSplits.below.lower,1);
 a.equal(p.workloadSplits.atOrAbove.higher,4);
 a.equal(run({history:coherent,offers:[{...base,line:40}]}).rows[0].profile.streak.outcome,"lower");
 const missing=hist({eventId:"latest",eventAt:when(2025,27),availableAt:when(2025,28),status:"missing",value:null});
 a.equal(run({history:[missing,...coherent]}).rows[0].profile.streak,null);
 a.equal(run({history:[{...coherent[0],venue:"guessed"}]}).diagnostics.historyRejected,1);
});
test("native minutes and ice time attach automatically only to matching exact full-game stat rules",()=>{
 const {terms,rules,fields}=require("../assets/current-prop-native-history.js");
 for(const sport of ["NBA","NHL"]){
  const market=sport==="NBA"?"points":"shotsOnGoal",markets=Object.keys(fields[sport]),rulesId=rules(sport,market);
  const offer={...base,sport,market,rulesId};
  const doc={kind:"current_prop_native_history_v1",sport,markets,rows:[["1","prior","NE","2025",when(2025),when(2025,11),"unknown",22.5,
   markets.map(m=>m===market?35:null)]]};
  const history=terms(doc,sport,[offer]);
  a.equal(history.length,1);
  a.equal(run({offers:[offer],history}).rows[0].profile.workload.mean,22.5);
  a.equal(terms(doc,sport,[{...offer,period:"quarter_1"}]).length,0);
  a.equal(terms(doc,sport,[{...offer,rulesId:"other"}]).length,0);
  a.equal(terms(doc,sport,[{...offer,observedAt:when(2025,10,14)}]).length,0);
 }
});
test("authorized local esports histories attach by title, exact market, maps/mode and compatible rules",()=>{
 const {terms}=require("../assets/current-prop-native-history.js");
 for(const sport of ["CS2","VALORANT","DOTA2","LOL","COD"]){
  const segment={id:"offer-map1",kind:"map",ordinalScope:"map1",...(sport==="COD"?{mode:"hardpoint",edition:"BO7"}:{})};
  const o={...base,sport,market:"kills",period:"map",rulesId:"kills-v1",segment};
  const h={...hist({...o,eventAt:when(2025),availableAt:when(2025,11)}),source:"Authorized result archive",eventId:"prior-1",value:31,
   finalVerified:true,evidenceSha256:"a".repeat(64),segment:{...segment,id:"prior-map1"}};
  const doc={kind:"current_prop_native_history_v1",sport,rows:[h,{...h,finalVerified:false},{...h,segment:{...h.segment,ordinalScope:"map2"}}]};
  const history=terms(doc,sport,[o]);
  a.equal(history.length,1);a.equal(run({offers:[o],history}).rows[0].profile.records,1);
  if(sport==="COD")a.equal(terms(doc,sport,[{...o,segment:{...segment,mode:"control"}}]).length,0);
 }
});
test("native published projections come from content-addressed NBA and NHL final archives",()=>{
 const {archive}=require("../scripts/report-native-workload-matchup.cjs");
 const {project}=require("../scripts/build-current-prop-native-history.cjs");
 const {ROOT}=require("../scripts/build-current-prop-nfl-rush-context.cjs");
 for(const sport of ["NBA","NHL"]){
  const p=project(sport,archive(ROOT,sport),"2026-11-29T17:00:00Z");
  a.ok(new Set(p.rows.map(r=>r[0])).size>100);
  a.ok(p.rows.every(r=>r[7]>0&&Date.parse(r[4])<Date.parse(r[5])));
  a.equal(new Set(p.rows.map(r=>JSON.stringify(r.slice(0,2)))).size,p.rows.length);
 }
});

test("explicit NFL and NBA team-code aliases reconcile only the unique exact-clock roster",()=>{
 const {prepareIdentities}=require("../assets/current-prop-research.js");
 const at="2026-12-03T18:00:00Z",startAt="2026-12-06T18:00:00Z";
 for(const [sport,canonical,alias,opp,oppAlias] of [["NFL","JAX","JAC","WAS","WSH"],["NBA","GSW","GS","NOP","NO"]]){
  const ev={sport,eventId:"game",source:"Independent schedule and roster archive",startAt,observedAt:at,teams:[{code:canonical},{code:opp}],roster:[{playerId:"123",name:"Example Player",team:canonical}]};
  const o={sport,player:"Example Player",team:alias,opponent:oppAlias,startAt,observedAt:at};
  const match=prepareIdentities({identityEvents:[ev],offers:[o]},at)[0];a.equal(match.offer.playerId,"123");a.equal(match.offer.team,canonical);
  a.equal(prepareIdentities({identityEvents:[ev],offers:[{...o,startAt:"2026-12-06T18:01:00Z"}]},at)[0].status,"identity_event_not_matched");
  a.equal(prepareIdentities({identityEvents:[ev,{...ev,eventId:"other"}],offers:[o]},at)[0].status,"identity_event_ambiguous");
 }
});
