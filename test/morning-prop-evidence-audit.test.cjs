"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {audit, evaluate, movement, readScheduledBoard} = require("../scripts/morning-prop-evidence-audit.cjs");
const {COLUMNS} = require("../src/partner-prizepicks-board.cjs");
const {sha} = require("../scripts/morning-board-identity-join.cjs");

const date = "2026-11-30", opened = date + "T14:06:00.000Z", later = date + "T17:06:00.000Z";
const startAt = "2026-12-01T00:30:00.000Z";
const tuple = (line, id = "provider-1", market = "Points", period = "Full") => {
  const row = {projectionId:id, providerPlayerId:"player-1", player:"Test Person", team:"TOR", position:"PG",
    providerGameId:"game-1", eventStartsAt:startAt, opponent:"BOS", market, period, line, tier:"standard",
    offeredWagerTypes:"under_or_over", status:"pre_game", lineUpdatedAt:opened, isLive:false};
  return COLUMNS.map(k => row[k] ?? null);
};
const board = (rows, observedAt = opened) => ({platform:"PrizePicks", sport:"NBA", date, slot:"06", observedAt, rows});
const identities = [{sport:"NBA", source:"NBA official schedule and independent roster", eventId:"22600315", startAt, observedAt:date+"T13:00:00Z",
  teams:[{code:"TOR"},{code:"BOS"}], roster:[{playerId:"123", name:"Test Person", team:"TOR", position:"PG"}]}];
const past = {sport:"NBA", market:"points", playerId:"123", eventId:"22600001", value:20, officialFinal:true,
  startAt:"2026-11-25T22:00:00Z", availableAt:"2026-11-26T01:00:00Z", opponent:"BOS",
  workload:{unit:"minutes",value:30}};
function storage() {
  const objects = new Map();
  return {objects,
    read: async k => objects.get(k) ?? null,
    putIfAbsent: async (k,v) => { if(objects.has(k))return false; objects.set(k,v); return true; }};
}
function seed(store, slot, time, line) {
  const prefix = "morning/"+date+"/"+slot+"/partner-prizepicks/NBA";
  const cron = slot === "06" ? "3 14 * * *" : "3 17 * * *";
  const body = Buffer.from(JSON.stringify({kind:"original_partner_projection_snapshot_v1", sport:"NBA",
    source:"partner-api.prizepicks.com", observedAt:time, schedule:{runId:"1",cron}, columns:COLUMNS, rows:[tuple(line)]}));
  const receipt = {kind:"scheduled_direct_partner_scope_receipt_v1", date, slot, sport:"NBA",
    observedAt:time, readbackAt:time, count:1, sha256:sha(body), runId:"1",cron};
  store.objects.set(prefix+".json",body);
  store.objects.set(prefix+"-scheduled-receipt.json",Buffer.from(JSON.stringify(receipt)));
}

test("accounts for every row and keeps exact history, missing context, and non-clearance distinct", () => {
  const rows = evaluate(board([tuple(20), tuple(17,"odd","unknown"), tuple(17,"quarter","Points","1Q")]),
    identities,[past,{...past,eventId:"late",availableAt:later},{...past,eventId:"target",startAt,availableAt:later}],{
      status: () => ({status:"available",positiveParticipationVerified:false}), shot: () => null
    });
  assert.equal(rows.length,3);
  assert.equal(rows[0].status,"historical_context_evaluated");
  assert.deepEqual(rows[0].historical.last5,{n:1,higher:0,lower:0,pushes:1});
  assert.equal(rows[0].historical.headToHead.n,1);
  assert.equal(rows[0].historical.workload.minutes.average,30);
  assert.equal(rows[0].evidence.availability.positiveParticipationVerified,false);
  for (const missing of ["positive_pregame_confirmation","shot_zone_defense","exact_sportsbook_quote","exact_entry_payout"])
    assert.ok(rows[0].missing.includes(missing));
  assert.equal(rows[1].status,"unsupported");
  assert.equal(rows[2].historical,null);
});

test("NFL season splits in January still count the season that started last year", () => {
  const start = "2027-01-10T18:00:00.000Z", at = "2027-01-10T14:06:00.000Z";
  const offer = tuple(60.5,"nfl","Receiving Yards");
  offer[COLUMNS.indexOf("eventStartsAt")] = start;
  offer[COLUMNS.indexOf("position")] = "WR";
  const ids = [{...identities[0],sport:"NFL",eventId:"2026_18_TOR_BOS",startAt:start,observedAt:"2027-01-10T13:00:00Z",
    roster:[{...identities[0].roster[0],position:"WR"}]}];
  const game = (season, startAt) => ({...past,sport:"NFL",market:"receiving_yards",eventId:season+startAt,season,startAt,
    availableAt:startAt.replace("T18","T23"),value:70,workload:{unit:"targets",value:8}});
  const [row] = evaluate({...board([offer],at),sport:"NFL"},ids,
    [game(2026,"2026-12-27T18:00:00Z"),game(2026,"2027-01-03T18:00:00Z"),game(2023,"2024-01-07T18:00:00Z")]);
  assert.deepEqual(Object.fromEntries(Object.entries(row.historical.seasons).map(([y,x])=>[y,x.n])),{2023:1,2024:0,2025:0,2026:2});
});

test("records observed moves without using unmatched observations as removals", () => {
  const a = evaluate(board([tuple(19.5),tuple(21.5,"earlier")]),identities,[past]);
  const b = evaluate(board([tuple(20.5),tuple(21.5,"later")],later),identities,[past]);
  const result = movement(a,b);
  assert.deepEqual(result.counts,{comparableOffers:1,lineMoves:1,nativeSideModifierMoves:0,laterOnlyObserved:1,earlierOnlyObserved:1});
  assert.equal(result.changed[0].earlierLine,19.5);
  assert.equal(result.changed[0].laterLine,20.5);
});

test("scheduled archive validates both digests and exports only aggregate coverage", async () => {
  const store = storage();
  seed(store,"06",opened,19.5);
  seed(store,"09",later,20.5);
  const at = date+"T17:45:00.000Z";
  const result = await audit(store,at,{identities:()=>identities,historical:()=>[past],checks:()=>({})});
  const pp=result.results.find(r=>r.sport==="NBA"&&r.platform==="PrizePicks");
  assert.equal(pp.slots[0].offers,1);
  assert.equal(pp.lineHistory.lineMoves,1);
  assert.equal(result.results.length,6);
  assert.equal(result.exactEntryPayoutsVerified,0);
  assert.doesNotMatch(JSON.stringify(result),/provider-1|Test Person|19\.5|20\.5/);
  const key="morning/"+date+"/06/partner-prizepicks/NBA.json";
  store.objects.set(key,Buffer.from("{}"));
  await assert.rejects(readScheduledBoard(store,"PrizePicks","NBA",date,"06",at),/bad_board_digest/);
});

test("history is loaded per sport, one board at a time (bounded memory)", async () => {
  const store = storage();
  seed(store,"06",opened,19.5);
  seed(store,"09",later,20.5);
  let live = 0, peak = 0;
  const calls = [];
  const historical = async (at, sport) => {
    calls.push(sport); live++; peak = Math.max(peak, live);
    await new Promise(r => setTimeout(r, 5));
    live--;
    return [past, {...past, sport: "NHL"}];
  };
  const result = await audit(store,date+"T17:45:00.000Z",{identities:()=>identities,historical,checks:()=>({})});
  assert.equal(peak,1);
  assert.deepEqual([...new Set(calls)],["NBA"]);
  const pp=result.results.find(r=>r.sport==="NBA"&&r.platform==="PrizePicks");
  assert.equal(pp.slots[0].offers,1);
  assert.deepEqual(result.results.map(r=>r.platform+"/"+r.sport),
    ["PrizePicks/NBA","PrizePicks/NHL","PrizePicks/NFL","Underdog/NBA","Underdog/NHL","Underdog/NFL"]);
});

test("archived native modifiers remain separate from sportsbook prices and exact payouts", async () => {
  const store = storage();
  const sourceDigest = "a".repeat(64);
  const keys = ["06","09"];
  for (const [i, time] of [opened,later].entries()) {
    const slot = keys[i], base = "morning/"+date+"/"+slot+"/underdog-native/scheduled/NBA";
    const native = {kind:"restricted_underdog_native_research_v1",platform:"Underdog",sport:"NBA",date,slot,
      trigger:"schedule",at:time,httpDate:time,sourceDigest,appAvailabilityVerified:false,
      source:"https://api.underdogfantasy.com/v1/over_under_lines",rows:[{
        offerId:"ud-offer",providerPlayerId:"ud-player",providerEventId:"ud-game",
        identity:{sport:"NBA",player:"Test Person",team:"TOR",opponent:"BOS",startAt,observedAt:time},
        native:{sourceMarket:"points",displayMarket:"Points",startAt,threshold:20.5,lineType:"balanced",
          sides:[{id:"same-side",side:"higher",payoutMultiplier:i ? 1.15 : 1}]}
      }]};
    const data = Buffer.from(JSON.stringify(native)), archiveDigest = sha(data);
    store.objects.set(base+"-"+archiveDigest+".json",data);
    store.objects.set(base+"-receipt.json",Buffer.from(JSON.stringify({
      kind:"underdog_scheduled_paper_input_v1",date,slot,sport:"NBA",at:time,readbackAt:time,rows:1,sourceDigest,archiveDigest
    })));
  }
  const result = await audit(store,date+"T17:45:00.000Z",{identities:()=>identities,historical:()=>[past],checks:()=>({})});
  const ud = result.results.find(r=>r.sport==="NBA"&&r.platform==="Underdog");
  assert.equal(ud.lineHistory.nativeSideModifierMoves,1);
  assert.equal(ud.lineHistory.lineMoves,0);
  assert.equal(result.sportsbookQuotesVerified,0);
  assert.equal(result.exactEntryPayoutsVerified,0);
  assert.doesNotMatch(JSON.stringify(result),/ud-offer|same-side|1\.15/);
});

test("separate repair availability receipt is readable only after its real readback",async()=>{
 const {readStatuses}=require("../scripts/morning-prop-evidence-audit.cjs");
 const store=storage(),b=Buffer.from(JSON.stringify({kind:"restricted_nfl_official_pregame_status_v1",rows:[],missingIsActive:false,lineupsConfirmed:false,sources:[{url:"https://www.nfl.com/news/nfl-week-13-injury-report-2026-season",sha256:"a".repeat(64),capturedAt:later}]})),digest=sha(b),key="morning/nfl-official-availability-v1/"+date+"/repair/";
 store.objects.set(key+digest+".json",b);store.objects.set(key+"receipt.json",Buffer.from(JSON.stringify({kind:"nfl_official_availability_archive_receipt_v1",sha256:digest,readbackAt:later})));
 assert.equal((await readStatuses(store,{sport:"NFL",date,observedAt:opened})).length,0);
 assert.equal((await readStatuses(store,{sport:"NFL",date,observedAt:later})).length,1);
});

test("prior Pacific date receipt can supply timely exact official NFL status without inferring participation",async()=>{
 const {readStatuses,statusLookup}=require("../scripts/morning-prop-evidence-audit.cjs");
 const store=storage(),reportedAt="2026-12-24T23:00:00Z",capturedAt="2026-12-24T23:05:00Z",
   at="2026-12-26T04:00:00Z",startAt="2026-12-27T21:00:00Z";
 const row={eventId:"2026_16_NE_NYJ",playerId:"00-0000001",team:"NE",startAt,status:"out",reportedAt};
 const seed=(day,slot,clock,rows)=>{const b=Buffer.from(JSON.stringify({kind:"restricted_nfl_official_pregame_status_v1",rows,missingIsActive:false,lineupsConfirmed:false,sources:[{url:"https://www.nfl.com/news/nfl-week-16-injury-report-2026-season",sha256:"a".repeat(64),capturedAt:clock}]})),digest=sha(b),k="morning/nfl-official-availability-v1/"+day+"/"+slot+"/";store.objects.set(k+digest+".json",b);store.objects.set(k+"receipt.json",Buffer.from(JSON.stringify({kind:"nfl_official_availability_archive_receipt_v1",sha256:digest,readbackAt:clock})));};
 seed("2026-12-24","manual",capturedAt,[row]);
 seed("2026-12-25","manual","2026-12-26T04:10:00Z",[{...row,status:"questionable"}]);
 const b={sport:"NFL",date:"2026-12-25",observedAt:at},p=await readStatuses(store,b);
 assert.equal(p.length,1);
 const find=statusLookup(b,p,[],{games:[]});
 assert.equal(find(row).status,"out");assert.equal(find(row).positiveParticipationVerified,false);
 assert.equal(find({...row,playerId:"00-0000002"}),null);
 const expired={...b,date:"2026-12-29",observedAt:"2026-12-29T23:00:00Z"};
 assert.equal((await readStatuses(store,expired)).length,0);
});

test("exact duplicate NBA schedule identities preserve a still-timely injury report across midnight; contradictions hold",async()=>{
 const {readStatuses,statusLookup}=require("../scripts/morning-prop-evidence-audit.cjs");
 const store=storage(),at="2026-12-26T08:15:00Z",startAt="2026-12-26T20:00:00Z",first="2026-12-26T07:35:00Z";
 const game={eventId:"22600315",startAt,home:"BOS",away:"TOR",status:1};
 const doc={kind:"nba_public_official_pregame_availability_v1",rows:[{date:"2026-12-26",match:"TOR@BOS",team:"TOR",player:"Test Person",status:"out"}],scopes:[JSON.stringify(["2026-12-26","TOR@BOS"])],notSubmitted:[],capturedAt:first,sourceResponseSha256:"a".repeat(64),reportPublishedAt:"2026-12-26T07:30:00Z",sourceDocumentUrl:"https://official.nba.com/referee/injury/Injury-Report_2026-12-26_02_30AM.pdf",positiveParticipationVerified:false};
 const raw=Buffer.from(JSON.stringify(doc)),digest=sha(raw),key="morning/nba-official-availability-v1/2026-12-25/manual/";
 store.objects.set(key+digest+".json",raw);store.objects.set(key+"receipt.json",Buffer.from(JSON.stringify({kind:"nba_official_availability_archive_receipt_v1",sha256:digest,readbackAt:first})));
 const b={sport:"NBA",date:"2026-12-26",observedAt:at},packets=await readStatuses(store,b);
 assert.equal(packets.length,1);
 const id={eventId:game.eventId,roster:[{playerId:"123",team:"TOR",name:"Test Person"}]},offer={eventId:game.eventId,playerId:"123",team:"TOR",opponent:"BOS",startAt};
 const good=statusLookup(b,packets,[id,id],{games:[game,{...game,startAt:"2026-12-26T20:00:00.000Z"}]});
 assert.equal(good(offer)?.status,"out");
 assert.equal(good(offer)?.positiveParticipationVerified,false);
 assert.equal(good({...offer,opponent:"NYK"}),null);
 const bad=statusLookup(b,packets,[id],{games:[game,{...game,away:"NYK"}]});
 assert.equal(bad(offer),null);
});
