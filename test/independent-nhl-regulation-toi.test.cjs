"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {reconcile,select}=require("../scripts/independent-nhl-regulation-toi.cjs");
const id="2026020331",at="2026-12-02T01:00:00Z",g={event:{eventId:id,startAt:"2026-11-29T20:00:00Z",teams:[{abbr:"DAL"},{abbr:"SEA"}]},rows:[{playerId:"100",team:"DAL",appeared:true,listedGamePosition:"C",toi:"02:15"},{playerId:"101",team:"SEA",appeared:true,listedGamePosition:"G",toi:"02:15"}]};
const shift=(id,period,startTime,endTime,duration,playerId=100,teamAbbrev="DAL")=>({id,gameId:Number(g.event.eventId),playerId,teamAbbrev,period,startTime,endTime,duration,typeCode:517});
const rows=[shift(1,1,"00:00","01:00","01:00"),shift(2,2,"00:00","00:30","00:30"),shift(3,3,"00:00","00:30","00:30"),shift(4,4,"00:00","00:15","00:15")];
const pages=rs=>[{total:rs.length,data:rs}];
test("regulation ice time excludes overtime and reconciles exact full-game seconds",()=>{
 const [x]=reconcile(g,pages(rows));a.equal(x.regulationSeconds,120);a.equal(x.totalSeconds,135);a.equal(x.value,200);a.deepEqual(x.periodSeconds,[60,30,30,15]);
 a.equal(reconcile(g,pages(rows.slice(0,3))).length,0);a.equal(reconcile(g,pages([...rows.slice(0,3),{...rows[3],teamAbbrev:"SEA"}])).length,0);
 a.equal(reconcile(g,pages([...rows.slice(0,3),{...rows[3],startTime:"00:01"}])).length,0);
 a.throws(()=>reconcile(g,[{total:5,data:rows}]),/pagination/);
 a.equal(reconcile(g,pages([...rows.slice(0,2),{...rows[2],period:1},rows[3]])).length,0);
 const regulation={...g,rows:[{...g.rows[0],toi:"02:00"}]};a.equal(reconcile(regulation,pages(rows.slice(0,3)))[0].value,200);
});
test("bounded queue skips accepted and recently attempted games",()=>{
 a.equal(select([g],[],at).length,1);
 a.equal(select([g],[{doc:{kind:"independent_nhl_regulation_toi_v1",eventId:id,observedAt:at}}],at).length,0);
 a.equal(select([g],[{doc:{kind:"independent_nhl_regulation_toi_attempt_v1",eventId:id,observedAt:at}}],at).length,0);
});
