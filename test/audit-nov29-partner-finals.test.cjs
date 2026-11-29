"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto");
const {decode,matchGame,scope,auditSport,nhlBox,run}=require("../scripts/audit-nov29-partner-finals.cjs");
const {COLUMNS,SOURCE}=require("../src/partner-prizepicks-board.cjs");
const capturedAt="2026-11-29T14:28:25.737Z";
const start="2026-11-29T18:00:00Z", end="2026-11-29T23:59:00Z";
const makeOffer=(over={})=>({projectionId:"restricted-id",providerPlayerId:"restricted-player-id",player:"Sample Player",team:"CHI",
 opponent:"DET",eventStartsAt:start,period:"Full",market:"Receiving Yards",line:4,
 lineUpdatedAt:"2026-11-29T14:10:00Z",tier:"standard",offeredWagerTypes:"under_or_over",status:"pre_game",inGame:false,isLive:false,...over});
test("requires the byte-exact archive and rejects repeated source IDs",()=>{
 const encode=rows=>Buffer.from(JSON.stringify({kind:"original_partner_projection_snapshot_v1",sport:"NFL",observedAt:capturedAt,
  source:SOURCE,nativeAppEntitlementVerified:false,columns:COLUMNS,rows:rows.map(r=>COLUMNS.map(k=>r[k]??null))}));
 const makeExpected=(b,count)=>({sha256:createHash("sha256").update(b).digest("hex"),count,observedAt:capturedAt});
 const bytes=encode([makeOffer()]);
 a.equal(decode(bytes,"NFL",makeExpected(bytes,1)).rows[0].projectionId,"restricted-id");
 a.throws(()=>decode(bytes,"NFL",{...makeExpected(bytes,1),sha256:"0".repeat(64)}),/digest/);
 const dup=encode([makeOffer(),makeOffer()]);
 a.throws(()=>decode(dup,"NFL",makeExpected(dup,2)),/integrity/);
});
const status={type:{name:"STATUS_FINAL",completed:true}};
const official={id:"1",homeAway:"home",team:{abbreviation:"CHI"},score:"14"};
const visit={id:"2",homeAway:"away",team:{abbreviation:"DET"},score:"10"};
const ev=(o={})=>({id:"100",date:start,status,competitors:[official,visit],...o});
const scoreboard={events:[{id:"100",competitions:[ev()]}]};
const summary={header:{competitions:[ev()]},boxscore:{players:[{team:{abbreviation:"CHI"},statistics:[
 {name:"receiving",labels:["REC","YDS","LONG"],athletes:[{athlete:{id:"1",displayName:"Sample Player"},stats:["2","4","5"]}]},
 {name:"kicking",labels:["FG","XP","LONG","PTS"],athletes:[{athlete:{id:"2",displayName:"Sample Kicker"},stats:["2/3","2/2","48","8"]}]}
]}]}};
test("uses same event and exact player plus named final stat, not a different period or inferred zero",async()=>{
 const o=[makeOffer(),makeOffer({projectionId:"2",market:"Receiving Yards",period:"1Q"}),
  makeOffer({projectionId:"3",market:"Receiving Touchdowns"}),makeOffer({projectionId:"4",player:"Unknown"}),
  makeOffer({projectionId:"5",player:"Sample Kicker",providerPlayerId:"k",market:"FG Made",line:1.5}),
  makeOffer({projectionId:"6",market:"Receptions",line:2.5,tier:"goblin",offeredWagerTypes:"over"}),
  makeOffer({projectionId:"7",status:"live"}),makeOffer({projectionId:"8",inGame:true}),
  makeOffer({projectionId:"9",lineUpdatedAt:end}),makeOffer({projectionId:"10",opponent:"NYJ"})];
 const get=async u=>u.includes("scoreboard")?scoreboard:summary;
 const r=await auditSport("NFL",{capturedAt,rows:o},{now:end,get});
 a.equal(r.exactStatMatches,3);a.deepEqual(r.outcome,{higher:1,equal:1,lower:1});
 a.equal(r.statMatchesByMarket.fg_made,1);a.equal(r.reason.period_result_not_supported,1);
 a.equal(r.reason.exact_stat_missing_no_zero_inference,1);a.equal(r.reason.no_exact_final_player_name,1);
 a.equal(r.reason.not_partner_pregame,2);a.equal(r.reason.offer_identity_direction_line_or_clock_missing,1);
 a.equal(r.reason.no_independent_event_match,1);a.equal(r.boxscoresRead,1);a.doesNotMatch(JSON.stringify(r),/restricted-id|Sample Player/);
});
test("pending games do not fetch a box or infer a missing result; schedule outages stay explicit",async()=>{
 const rows=[makeOffer()],seen=[];
 const get=async u=>{seen.push(u);return {events:[{id:"100",competitions:[ev({status:{type:{name:"STATUS_SCHEDULED",completed:false}}})]}]};};
 const r=await auditSport("NFL",{capturedAt,rows},{now:"2026-11-29T16:00:00Z",get});
 a.equal(r.pendingRows,1);a.equal(r.reason.scheduled_not_started,1);a.equal(r.exactStatMatches,0);a.equal(seen.length,1);
 const bad=await auditSport("NFL",{capturedAt,rows},{now:end,get:async()=>{throw Error("network");}});
 a.equal(bad.reason.schedule_unavailable_or_outside_bound,1);
});
test("NHL confirms full name via independent roster ID and leaves bench goalie participation unverified",()=>{
 const g={gameId:"2026020428",h:"CHI",a:"MIN"};
 const box={id:Number(g.gameId),gameState:"OFF",homeTeam:{id:16,abbrev:"CHI"},awayTeam:{id:30,abbrev:"MIN"},
 playerByGameStats:{homeTeam:{forwards:[{playerId:40,name:{default:"E. Skater"},toi:"12:02",hits:2,sog:1}],
 goalies:[{playerId:41,name:{default:"E. Backup"},toi:"00:00",saves:0}]},awayTeam:{}}};
 const pbp={id:Number(g.gameId),gameState:"OFF",rosterSpots:[{playerId:40,teamId:16,firstName:{default:"Exact"},lastName:{default:"Skater"}}]};
 const rows=nhlBox(g,box,pbp);
 a.equal(rows[0].name,"Exact Skater");a.equal(rows[0].stats.hits,2);a.equal(rows[0].played,true);a.equal(rows[1].played,false);
 a.equal(scope("NHL",makeOffer({market:"Shots"})).supported,false);
 a.equal(scope("NHL",makeOffer({period:"Period 1",market:"Hits"})).supported,false);
 const startMs=Date.parse(start),games=new Map([[g.gameId,{...g,start:startMs,final:false}]]);
 a.equal(matchGame("NHL",makeOffer({opponent:"MIN",gameExternalId:"2026020429"}),games).reason,"external_game_id_conflict");
});
test("read failures stay distinct from zero matches and never write R2",async()=>{
 const paths=[];
 const r=await run({}, {make:()=>({read:async path=>{paths.push(path);throw Error("no read");}}),get:async()=>{throw Error("should not request");}});
 a.equal(r.sports.NHL.status,"restricted_r2_read_failed");a.equal(r.sports.NFL.status,"restricted_r2_read_failed");
 a.equal(paths.length,2);a.equal(r.r2Writes,0);a.equal(r.newPartnerRequests,0);
});

test("explicit offsets and numeric epochs normalize without guessing a timezone",async()=>{
 const {clock}=require("../scripts/audit-nov29-partner-finals.cjs");
 const epoch=Date.parse(start);
 for(const v of ["2026-11-29T18:00:00.000000+00:00","2026-11-29 13:00:00-0500","2026-11-29T18:00:00+0000",epoch,epoch/1000])
  a.equal(clock(v),epoch);
 a.ok(Number.isNaN(clock("2026-11-29 18:00:00")));
 const r=await auditSport("NFL",{capturedAt,rows:[makeOffer({eventStartsAt:"2026-11-29T13:00:00-05:00",
  lineUpdatedAt:"2026-11-29T14:10:00.000000+0000"}),makeOffer({projectionId:"2",eventStartsAt:"2026-11-29T18:00:00"})]},
 {now:end,get:async u=>u.includes("scoreboard")?scoreboard:summary});
 a.equal(r.exactStatMatches,1);
 a.equal(r.reason.invalid_event_clock,1);
 a.deepEqual(r.captureFieldFormats.eventStart,{explicit_offset:1,no_timezone:1});
});

test("uses exact game references only with anchors on both teams and the same player; combos stay ungraded",async()=>{
 const p=makeOffer({gameExternalId:"game-A"});
 const visitor=makeOffer({projectionId:"2",providerPlayerId:"vis",player:"Visiting Player",team:"DET",opponent:"CHI",gameExternalId:"game-A"});
 const missed=makeOffer({projectionId:"3",opponent:null,gameExternalId:"game-A"});
 const combo=makeOffer({projectionId:"4",team:null,opponent:null,player:"Sample Player + Visiting Player",combo:true,gameExternalId:"game-A"});
 const collision=makeOffer({projectionId:"5",opponent:null,gameExternalId:"game-A",player:"Other Player"});
 const rows=[p,visitor,missed,combo,collision];
 const r=await auditSport("NFL",{capturedAt,rows},{now:end,get:async u=>u.includes("scoreboard")?scoreboard:summary});
 a.deepEqual(r.nflUnmatchedCrosswalk,{recovered_same_player_and_exact_event:1,combo_shared_event_only_components_unverified:1,archived_team_or_name_conflict:1});
 a.equal(r.eventMatchMethods.exact_start_with_corroborated_archive_references,1);
 a.equal(r.exactStatMatches,2);
 const oneSide=await auditSport("NFL",{capturedAt,rows:[p,missed,combo]},{now:end,get:async u=>u.includes("scoreboard")?scoreboard:summary});
 a.equal(oneSide.eventMatched,1);
 a.equal(oneSide.nflUnmatchedCrosswalk.combo_no_time_corroborated_reference,1);
});

test("counts prior original partner lines without confusing app entitlement or a closing line",async()=>{
 const rows=[makeOffer(),makeOffer({projectionId:"2",tier:"demon",offeredWagerTypes:"over"}),
  makeOffer({projectionId:"3",combo:true}),makeOffer({projectionId:"4",lineUpdatedAt:end}),
  makeOffer({projectionId:"5",tier:"mystery"}),makeOffer({projectionId:"6",opponent:"NYJ"})];
 const r=await auditSport("NFL",{capturedAt,rows},{now:"2026-11-29T16:00:00Z",get:async()=>({
  events:[{id:"100",competitions:[ev({status:{type:{name:"STATUS_SCHEDULED",completed:false}}})]}]})});
 a.deepEqual(r.archivedLines,{timestampedIndividualPartnerLines:2,supportedStatScope:2,byTier:{standard:1,demon:1},
  sourceOfferedSides:3,twoSidedRows:1,excluded:{components_unverified:1,invalid_line_update_clock:1,
  offered_side_or_tier_unverified:1,no_independent_event_match:1},authenticatedNativeAppLinesVerified:0,observedOpenOrCloseVerified:0});
 a.equal(r.exactStatMatches,0);
});
