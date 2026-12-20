"use strict";
const {test}=require("node:test"), assert=require("node:assert/strict");
const D=require("../src/nfl-depth-chart-context.cjs");
const {rosterRole}=require("../scripts/nfl-depth-chart-pregame.cjs");
const a=n=>'<a href="/team/players-roster/'+n.toLowerCase().replace(/ /g,"-")+'/">'+n+'</a>';
const row=(p,...cells)=>'<tr><td>'+p+'</td>'+cells.map(c=>'<td>'+c+'</td>').join("")+'</tr>';
const header=names=>'<tr><th>Position</th>'+names.map(n=>'<th>'+n+'</th>').join("")+'</tr>';
const html=(names=["FIRST","SECOND","THIRD"])=>'<table>'+header(names)+
 row("QB",a("First Quarterback"),a("Second Quarterback"),"")+row("RB",a("First Runner")+a("Shared Runner"),a("Reserve Runner"),a("Third Runner"))+
 row("WR",a("First Receiver"),a("Flexible Receiver"),"")+row("WR",a("Flexible Receiver"),"","")+
 ["LT","LG","C","RG","RT","TE","K","P","LE","LS"].map((p,i)=>row(p,a("Position Player "+i),"","")).join("")+'</table>';
const digest="a".repeat(64);
test("rank slots, co-starters, repeated position and other positions",()=>{
 const c={sha256:digest,rows:D.parse(html())};
 assert.equal(D.lookup(c,"Reserve Runner","RB").rank,2);
 assert.equal(D.lookup(c,"Shared Runner","RB").coRank,true);
 assert.equal(D.lookup(c,"Third Runner","RB").rank,3);
 assert.equal(D.lookup(c,"Flexible Receiver","WR").status,"multiple_depth_ranks");
 assert.equal(D.lookup(c,"Reserve Runner","QB").status,"position_conflict");
 assert.equal(D.lookup(c,"Missing Runner","RB").status,"player_not_listed");
 assert.equal(c.rows.filter(x=>x.position==="WR").length,2);
 assert.equal(c.rows.filter(x=>x.position==="K").length,1);
});
test("Detroit explicitly supported repeated Player headers; reject other unknown headers",()=>{
 assert.throws(()=>D.parse(html(["Player","Player","Player"])),/unrecognized/);
 assert.ok(D.parse(html(["Player","Player","Player"]),{allowRepeatedPlayerHeader:true}).length>=10);
 const padded=html(["Player","Player","Player"]).replace(/<\/th><\/tr>/,"</th><th></th></tr>").replace(/<\/td><\/tr>/g,"</td><td></td></tr>");
 assert.ok(D.parse(padded,{allowRepeatedPlayerHeader:true}).length>=10);
 assert.throws(()=>D.parse("<html>Access denied</html>"),/unrecognized/);
});
test("exact current event and higher teammate identity, no implied starter",()=>{
 const chart={sha256:digest,rows:D.parse(html())},offer={eventId:"e",playerId:"2",startAt:"2026-12-21T00:00:00Z",team:"WAS",opponent:"DAL"};
 const event={sport:"NFL",eventId:"e",startAt:offer.startAt,teams:[{code:"WAS"},{code:"DAL"}],roster:[
  {playerId:"2",name:"Reserve Runner",team:"WAS",position:"RB"},{playerId:"1",name:"First Runner",team:"WAS",position:"RB"},{playerId:"3",name:"Shared Runner",team:"WAS",position:"RB"}]};
 assert.deepEqual(rosterRole(offer,event,chart).higherPeerIds,["1","3"]);
 assert.equal(rosterRole(offer,{...event,roster:event.roster.slice(0,2)},chart).status,"higher_role_identity_unverified");
 assert.equal(rosterRole(offer,{...event,eventId:"other"},chart).status,"event_identity_unverified");
});
test("pure score is isolated, moves with real opportunity-shaped inputs, and never qualifies",()=>{
 // Deliberately synthetic unit-test input only; NOT a source readback or model evidence.
 const at="2026-12-20T20:00:00Z",offer={playerId:"p",team:"WAS",market:"rushing_yards",line:25.5,startAt:"2026-12-21T00:00:00Z"};
 const hist=Array.from({length:10},(_,i)=>({sport:"NFL",playerId:"p",team:"WAS",market:offer.market,eventId:"e"+i,officialFinal:true,startAt:new Date(Date.parse(at)-(i+2)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+1)*86400000).toISOString(),value:i<3?10:50,workload:{unit:"carries",value:i<3?3:12}}));
 const role={status:"verified_listed_role",rank:2},r=D.score(hist,offer,at,role);
 assert.equal(r.approved,false);assert.equal(r.n,10);assert.ok(r.context.higher<r.baseline.higher);assert.ok(r.workloadRatio<1);
 assert.equal(D.score(hist,offer,at,{status:"player_not_listed"}).context,undefined);
 assert.equal(D.score(hist.slice(0,5),offer,at,role).status,"insufficient_verified_workload");
 const future={...hist[0],eventId:"future",availableAt:"2026-12-22T00:00:00Z"};
 assert.equal(D.priorRows([...hist,future],offer,at).length,10);
 const conflict={...hist[0],value:80};assert.equal(D.priorRows([...hist,conflict],offer,at).length,9);
});
