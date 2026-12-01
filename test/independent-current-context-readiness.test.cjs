"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {scopes}=require("../scripts/independent-current-context-readiness.cjs");
test("readiness uses only pregame identity and already known historical observations",()=>{
 const at="2026-12-01T23:00:00Z",e={sport:"NBA",eventId:"g",startAt:"2026-12-02T02:00:00Z",observedAt:"2026-12-01T22:00:00Z",teams:[{code:"AAA"},{code:"BBB"}],roster:[{playerId:"p",team:"AAA",position:"PG"}]};
 const h=Array.from({length:7},(_,i)=>({sport:"NBA",market:"points",playerId:"p",eventId:"old"+i,officialFinal:true,value:20,startAt:new Date(Date.parse(at)-(i+4)*86400000).toISOString(),availableAt:"2026-12-01T20:00:00Z"}));
 a.equal(scopes([e],h,at,"NBA").length,1);a.equal(scopes([e],h,at,"NBA")[0].line,20.5);
 a.equal(scopes([{...e,observedAt:"2026-12-02T00:00:00Z"}],h,at,"NBA").length,0);
 a.equal(scopes([e],h.map(r=>({...r,availableAt:"2026-12-02T00:00:00Z"})),at,"NBA").length,0);
 a.equal(scopes([e,{...e,startAt:"2026-12-02T03:00:00Z"}],h,at,"NBA").length,0);
});
