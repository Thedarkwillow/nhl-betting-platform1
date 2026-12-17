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
