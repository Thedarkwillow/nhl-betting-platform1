"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const T=require("../src/esports-cs2-team-identity.cjs"),A=require("../scripts/audit-cs2-grade-gap.cjs"),K=require("../scripts/collect-kaggle-cs2.cjs");
const T0=Date.parse("2026-12-01T12:00:00Z"),DAY=86400000,five=t=>[1,2,3,4,5].map(i=>String(t*10+i));
// One map per match; sides are [teamId, label, players].
function world(...matches){const records=[],labels=new Map();
 for(const [mid,day,...sides] of matches){sides.forEach(([id,name])=>labels.set(T.labelKey(String(mid),id),name));
  records.push({matchId:String(mid),gameId:String(mid*10),team1Id:sides[0][0],team2Id:sides[1][0],startAt:new Date(T0+day*DAY).toISOString(),
   players:sides.flatMap(([id,,ps],i)=>ps.map(p=>({playerId:p,teamId:id,opponentTeamId:sides[1-i][0]})))});}
 return [records,labels];}
const run=(...m)=>T.resolve(...world(...m));
const base=[1,0,["1","Alpha",five(1)],["2","Bravo",five(2)]];
const other=["9","Other",five(9)];
test("a new id joins the team with the same label and lineup, repeatedly",()=>{
 const sub=[...five(1).slice(0,3),"98","99"];
 const r=run(base,[2,5,["71"," alpha ",five(1)],["72","Bravo",five(2)]],[3,6,["81","Alpha",sub],other]);
 assert.deepEqual(["1","2","71","72","81","9"].map(r.canon),["1","2","1","2","1","9"]);assert.equal(r.counts.linked,3);assert.equal(r.canon(555),"555");
});
test("no link without the same label, enough shared players or a recent lineup",()=>{
 const later=(day,name,ps)=>run(base,[2,day,["71",name,ps],other]).canon("71");
 assert.equal(later(5,"Alpha",five(1)),"1");
 assert.equal(later(5,"Alpha Academy",five(1)),"71");assert.equal(later(5,"",five(1)),"71");
 assert.equal(later(5,"Alpha",[...five(1).slice(0,2),"97","98","99"]),"71");assert.equal(later(91,"Alpha",five(1)),"71");
});
test("the word esports in a label does not split a team, other words still do",()=>{
 const as=(first,second)=>run([1,0,["1",first,five(1)],["2","Bravo",five(2)]],[2,5,["71",second,five(1)],other]).canon("71");
 assert.equal(as("Alpha","Alpha Esports"),"1");assert.equal(as("Alpha eSport","Alpha"),"1");assert.equal(as("Alpha E-Sports","alpha esports"),"1");
 assert.equal(as("Alpha","Alpha Academy"),"71");assert.equal(as("Alpha","Team Alpha"),"71");assert.equal(as("Esports","Alpha"),"71");
 assert.equal(run([1,0,["1","Alpha",five(1)],["2","Bravo",five(2)]],[2,5,["71","Alpha Esports",["97","98",...five(1).slice(0,2),"99"]],other]).canon("71"),"71");
});
test("two fitting teams, a same-time clash or one team on both sides give no link",()=>{
 const two=run(base,[2,0,["3","Alpha",five(1)],other],[3,5,["71","Alpha",five(1)],["8","X",five(8)]]);assert.equal(two.canon("71"),"71");assert.equal(two.counts.ambiguous,1);
 const both=run(base,[2,5,["71","Alpha",five(1)],["72","Alpha",[...five(1).slice(0,3),"98","99"]]]);assert.deepEqual([both.canon("71"),both.canon("72")],["71","72"]);
 const clash=run(base,[2,5,["71","Alpha",five(1)],other],[3,5,["71","Bravo",five(2)],["8","X",five(8)]]);assert.equal(clash.canon("71"),"71");
});
test("later matches never change an earlier link, and the source records stay unchanged",()=>{
 const m=[2,5,["71","Alpha",five(1)],other],late=[3,9,["3","Alpha",five(1)],["8","X",five(8)]];
 assert.equal(run(base,m).canon("71"),run(base,m,late).canon("71"));
 const [records,labels]=world(base,m),before=JSON.stringify(records),out=T.apply(records,T.resolve(records,labels));
 assert.equal(JSON.stringify(records),before);assert.equal(out[1].team1Id,"1");assert.ok(out[1].players.some(p=>p.opponentTeamId==="1")&&!JSON.stringify(out).includes('"71"'));
});
test("the collector returns team labels in memory only",()=>{
 const head=["match_id","game_id","team1_id","team1","team2_id","team2","map_name","datetime","is_total","score1_game","score2_game"],row=["5","51","1","Alpha","2","Bravo","m","2026-12-01 12:00:00","False","13","7"];
 for(const s of [1,2])for(let p=1;p<=5;p++){head.push(`team${s}_player${p}_id`,`team${s}_player${p}_kills`);row.push(String(s*10+p),"15");}
 const teamLabels=new Map(),{records}=K.mapRecords([head,row].map(x=>x.join(",")).join("\n"),{teamLabels});
 assert.deepEqual([...teamLabels],[["5|1","Alpha"],["5|2","Bravo"]]);assert.ok(!JSON.stringify(records).includes("Alpha"));
});
test("the audit compares the resolved match with separate lineup evidence",()=>{
 const START=new Date(T0+5*DAY).toISOString(),row=(p,t,o)=>({startAt:START,maps:[1],bp:{teamId:t,opponentId:o,playerId:p}});
 const docs=[{rows:[row("11","1","2"),row("12","1","2"),row("21","2","1"),row("22","2","1")]}];
 const go=(name)=>{const [records,teamLabels]=world(base,[2,5,["71",name,five(1)],["72","Bravo",five(2)]],[3,9,other,["8","X",five(8)]]);
  return A.audit(docs,{records:records.map(r=>({...r,score1Match:1,score2Match:0,score1:13,score2:7,players:r.players.map(p=>({...p,kills:15,deaths:15}))})),raw:[],teamLabels,manifest:{datasetVersion:16}}).resolved.matches;};
 assert.deepEqual(go("Alpha"),{agrees:{series:1,rows:4}});assert.deepEqual(go("Renamed"),{lineup_only:{series:1,rows:4}});
});
