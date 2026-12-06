"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const {PROTOCOL,assertUntouched,assertDevelopment}=require("../src/nfl-snap-protocol-v2.cjs");
const rows=(n,season=2026)=>Array.from({length:n},(_,i)=>({season,gameId:"g"+(i%70),playerId:"p"+(i%400)}));
test("2023-2025 can never be presented as untouched",()=>{assert.throws(()=>assertUntouched(rows(2000,2025)),/not_untouched/);assert.throws(()=>assertUntouched([]),/empty/);});
test("too little 2026 data is reported ineligible, not evaluated",()=>{assert.equal(assertUntouched(rows(100)).eligible,false);assert.equal(assertUntouched(rows(2000)).eligible,true);});
test("development data is restricted to 2023-2025 and the protocol is frozen",()=>{assert.ok(assertDevelopment(rows(5,2024)));assert.throws(()=>assertDevelopment(rows(5,2026)),/out_of_scope/);assert.throws(()=>{"use strict";PROTOCOL.baseline=5;},TypeError);});
