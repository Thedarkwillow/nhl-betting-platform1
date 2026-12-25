"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {check,complete}=require("../scripts/snapshot-already-covered.cjs");
const now=Date.parse("2026-12-24T23:14:00Z"),start="2026-12-26T01:00:00Z",six="2026-12-24T14:05:00Z",nine="2026-12-24T17:05:00Z";
const offer=(id,asOf=six,startAt=start)=>({platform:"PrizePicks",offerId:id,asOf,startAt});
const scored={v1:"scored",v2:"scored",v3:"scored",v4:"scored",v5:"scored"};
const snap=(rows,x={})=>({readbackAt:"2026-12-24T20:00:00Z",modelStatus:scored,rows,...x});
const go=(rows,snaps,ledger=[])=>check({},{now:()=>now,readSnapshots:async()=>snaps,todaysRows:async()=>rows,readLedger:async(_,__,slot)=>({rows:slot==="09"?ledger:[]})});
test("skips only when complete snapshots together hold every open frozen offer",async()=>{
 const rows=[offer("a"),offer("b",nine)];
 a.equal((await go(rows,[snap([rows[0]]),snap([rows[1]])])).skip,true);
 const missing=await go(rows,[snap([rows[0]])]);a.equal(missing.skip,false);a.equal(missing.missing,1);
 // The same offer frozen again at 09 is a new forecast.
 a.equal((await go([offer("a"),offer("a",nine)],[snap([offer("a")])])).skip,false);
 // Started or nearly started games need no forecast.
 a.equal((await go([rows[0],offer("late",six,"2026-12-24T23:30:00Z")],[snap([rows[0]])])).skip,true);
});
test("an incomplete, failed or later snapshot never counts",async()=>{
 const rows=[offer("a")];
 a.equal((await go(rows,[])).skip,false);
 a.equal((await go(rows,[snap(rows,{modelStatus:{...scored,v4:"failed:Error"}})])).skip,false);
 a.equal((await go(rows,[snap(rows,{modelStatus:{...scored,unscored:{v4:[2]}}})])).skip,false);
 a.equal((await go(rows,[snap(rows,{readbackAt:"2026-12-24T23:15:00Z"})])).skip,false);
 a.equal((await go(rows,[snap(rows,{modelStatus:undefined})])).skip,false);
 a.equal((await go([],[snap(rows)])).skip,false);
 a.equal(complete({modelStatus:{...scored,v5:"no_predictions"}}),false);
 await a.rejects(check({},{now:()=>now,readSnapshots:async()=>{throw Error("r2");}}));
});
test("secondary thresholds: a short-history drop is accepted, an unread ledger frame is not",async()=>{
 const O=require("../src/odds-threshold-slice.cjs");
 const line=(player,asOf)=>({book:"prizepicks",sport:"NBA",period:"full_game",operatorSettlementVerified:false,tierVerified:false,statLine:5.5,market:"points",nativeEventId:"e",nativePlayerId:player,asOf,startAt:start});
 const [kept]=O.offers([line("1",nine)]),native=offer("a");
 const r=await go([native],[snap([native,kept])],[line("1",nine),line("2",nine)]);
 a.equal(r.skip,true);a.equal(r.secondaryWithoutHistory,1);
 a.equal((await go([native],[snap([native,kept])],[line("1",nine),line("2",six)])).skip,false);
 a.equal((await go([native],[snap([native])],[line("1",nine)])).skip,false);
});
test("workflow: only cron runs are gated and every doubt runs",()=>{
 const w=fs.readFileSync(path.join(__dirname,"../.github/workflows/challenger-pregame-snapshot.yml"),"utf8");
 a.match(w,/run: \$\{\{ steps\.gate\.outputs\.run \|\| 'run' \}\}/);
 a.match(w,/id: gate[\s\S]*?if: github\.event_name == 'schedule'[\s\S]*?continue-on-error: true/);
 a.match(w,/\|\| run=run\n/);
 a.equal(w.split("if: needs.clock.outputs.run == 'run'").length-1,2);
});
