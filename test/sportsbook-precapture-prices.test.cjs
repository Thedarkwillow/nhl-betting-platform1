"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const S=require("../scripts/sportsbook-precapture-prices.cjs");
test("budget never touches the DFS allotment or reserve",()=>{
 const t=Date.parse("2026-12-10T13:35:00Z"); // 05:35 PT; 44 DFS slots remain this month incl. 06 today
 a.equal(S.budget(15587,t),Math.min(60,Math.floor((15587-2000-45*280)/44)));
 a.equal(S.budget(2000+45*280,t),0);a.equal(S.budget(null,t),0);a.ok(S.budget(1e6,t)<=60);
});
test("slots are only before the protected windows",()=>{
 a.equal(S.slotOf(Date.parse("2026-12-10T13:35:00Z")),"06");a.equal(S.slotOf(Date.parse("2026-12-10T13:49:00Z")),null);
 a.equal(S.slotOf(Date.parse("2026-12-10T16:40:00Z")),"09");a.equal(S.slotOf(Date.parse("2026-12-10T15:00:00Z")),null);
});
test("round-robin allocation gives every event a first market",()=>{
 const p=S.allocate([{sport:"NBA",e:{}},{sport:"NHL",e:{}},{sport:"NFL",e:{}}],5);
 a.deepEqual(p.map(x=>x.markets.length),[2,2,1]);a.equal(p[0].markets[0],"player_points");
});
test("normalize keeps only complete two-sided book prices",()=>{
 const at="2026-12-10T13:36:00Z",d={bookmakers:[{key:"draftkings",markets:[{key:"player_points",last_update:"2026-12-10T13:30:00Z",outcomes:[
  {name:"Over",description:"A B",point:20.5,price:1.87},{name:"Under",description:"A B",point:20.5,price:1.95},{name:"Over",description:"C D",point:9.5,price:1.9}]}]},{key:"pinnacle",markets:[]}]};
 const r=S.normalize(d,{},["player_points"],at);a.equal(r.rows.length,1);a.equal(r.rows[0].overPrice,1.87);
});
