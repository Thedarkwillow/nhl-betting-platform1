"use strict";
const test=require("node:test"),a=require("node:assert/strict");
const {withoutRepeats}=require("../src/repeated-observations.cjs");
const {clean}=require("../scripts/dfs-history-model-validation.cjs"),{withSums}=require("../scripts/odds-dfs-model-input.cjs");
const START="2026-09-10T17:00:00Z",AT="2026-12-24T00:00:00Z",at=n=>"2026-10-"+String(n).padStart(2,"0")+"T00:00:00Z";
const row=(player,market,value,extra={})=>({sport:"NFL",market,playerId:player,eventId:"2026_01_A_B",startAt:START,value,officialFinal:true,season:2026,team:"A",opponent:"B",participationBasis:"positive_reconciled_defensive_action",...extra});
const reader=docs=>out=>{for(const [n,rows] of docs){const d={season:2026,observedAt:at(n)};for(const r of rows)out.push({...r,availableAt:d.observedAt});out.endDocument?.(d);}};
const every=docs=>{const out=[];reader(docs)(out);return out;};
test("unchanged repeats collapse to the earliest copy in first-seen order, and the cleaned history is identical",()=>{
 const p=[row("p","solo_tackles",3),row("p","def_tackle_assists",2)],q=[row("q","solo_tackles",1)];
 // Documents arrive in archive-name order, not clock order. "p" is corrected and then changed back; "q" gains a market.
 const docs=[[9,[...p,...q]],[3,[...p]],[5,[row("p","solo_tackles",4),p[1],...q]],[7,[...p,...q]],[12,[...p,...q,row("q","def_tackle_assists",1)]]];
 const got=withoutRepeats(reader(docs));
 a.deepEqual(got.map(r=>[r.playerId,r.market,r.value,r.availableAt]),[
  ["p","solo_tackles",3,at(3)],["p","def_tackle_assists",2,at(3)],["q","solo_tackles",1,at(5)],
  ["p","solo_tackles",4,at(5)],["p","def_tackle_assists",2,at(5)],["q","solo_tackles",1,at(12)],["q","def_tackle_assists",1,at(12)]]);
 const full=clean(withSums(every(docs)),AT),compact=clean(withSums(got),AT);
 a.deepEqual(compact,full);a.equal(full.conflicts,2);
 a.ok(full.rows.some(r=>r.market==="soloPlusAssists"&&r.playerId==="q"&&r.value===2));
});
test("a clock shared by two documents falls back to reading every copy",()=>{
 const docs=[[2,[row("p","solo_tackles",3)]],[4,[row("p","solo_tackles",3)]],[4,[row("p","def_tackle_assists",2)]]];
 a.deepEqual(withoutRepeats(reader(docs)),every(docs));
});
test("rows must carry their own document's clock",()=>{
 a.throws(()=>withoutRepeats(out=>{out.push({...row("p","solo_tackles",3),availableAt:at(1)});out.endDocument({season:2026,observedAt:at(2)});}),/repeated_observation_clock/);
 a.throws(()=>withoutRepeats(out=>{out.push(row("p","solo_tackles",3));}),/repeated_observation_document_open/);
});
