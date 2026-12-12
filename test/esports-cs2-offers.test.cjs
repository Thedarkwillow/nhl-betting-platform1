"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const S=require("../scripts/esports-cs2-offers.cjs");
const DAY=86400000,T0=Date.parse("2026-11-01T12:00:00Z");
const P1=["101","102","103","104","105"],P2=["201","202","203","204","205"],P3=["301","302","303","304","305"];
const names=new Map([...P1.map((p,i)=>[p,"alpha"+i]),...P2.map((p,i)=>[p,"bravo"+i]),...P3.map((p,i)=>[p,"charlie"+i])]);
function match(mid,t,teamA,teamB,pa,pb,k=16){const maps=[];
 for(let g=0;g<2;g++)maps.push({matchId:String(mid),gameId:String(mid*10+g),team1Id:teamA,team2Id:teamB,score1:13,score2:9,score1Match:2,score2Match:0,startAt:new Date(t+g*3600000).toISOString(),
  players:[...pa.map((p,i)=>({playerId:p,teamId:teamA,kills:k+i,deaths:14})),...pb.map((p,i)=>({playerId:p,teamId:teamB,kills:k-2+i,deaths:16}))]});return maps;}
function history(extra=[]){const r=[];for(let i=0;i<40;i++){r.push(...match(1000+i,T0+i*DAY/2,"10","20",P1,P2));r.push(...match(2000+i,T0+i*DAY/2+3600000*3,"20","30",P2,P3));}
 return {manifest:{datasetVersion:14,license:"CC BY-SA 4.0",upstreamSource:"unstated_by_uploader"},records:[...r,...extra],names};}
function memArchive(){const s=new Map();return {s,read:async(k,{missingOk}={})=>{if(!s.has(k)){if(missingOk)return null;throw Error("missing:"+k);}return s.get(k);},putIfAbsent:async(k,b)=>{if(s.has(k))return false;s.set(k,Buffer.from(b));return true;}};}
const START="2026-11-25T18:00:00Z",NOW=new Date("2026-11-25T12:00:00Z");
const offer=(pid,name,team,line=33.5)=>({projectionId:"pj"+pid,providerGameId:"g1",providerPlayerId:"pp"+pid,player:name,team,stat:"kills",maps:[1,2],line,eventStartsAt:START,market:"MAPS 1-2 Kills",tier:"Standard"});
const KEY="morning/esports-partner-offers-v1/2026-11-25/0400-CS2.json";
function capture(rows){return Buffer.from(JSON.stringify({kind:"restricted_partner_esports_offer_capture_v1",title:"CS2",capturedAt:"2026-11-25T12:00:00Z",rows}));}
test("toDocs numbers maps by game id and drops incomplete series",()=>{
 const recs=match(7,T0,"10","20",P1,P2);const {docs}=S.toDocs([...recs,{...recs[0],matchId:"8",gameId:"81"}]);
 assert.equal(docs.length,1);assert.deepEqual(docs[0].games.map(g=>g.gameNum),[1,2]);assert.equal(docs[0].players.length,20);
});
test("binding needs 3+ unique exact names on exactly two teams with consistent labels",()=>{
 const h=history(),idx=S.recentIndex(h.records,names,NOW.getTime());
 const ok=S.bindGame([offer("101","Alpha0","A"),offer("102","alpha1","A"),offer("201","bravo0","B"),offer("999","nobody","B")],idx);
 assert.equal(ok.status,"bound");assert.deepEqual(ok.teams.sort(),["10","20"]);
 assert.equal(S.bindGame([offer("101","alpha0","A"),offer("102","alpha1","A")],idx).status,"too_few_exact_names");
 assert.equal(S.bindGame([offer("101","alpha0","A"),offer("102","alpha1","A"),offer("301","charlie0","C"),offer("201","bravo0","B")],idx).status,"more_than_two_teams");
 assert.equal(S.bindGame([offer("101","alpha0","A"),offer("102","alpha1","B"),offer("201","bravo0","B")],idx).status,"team_label_conflict");
});
test("freeze writes one prospective forecast doc, then grades from a later dataset version",async()=>{
 const a=memArchive();a.s.set(KEY,capture([offer("101","alpha0","A"),offer("102","alpha1","A"),offer("201","bravo0","B")]));
 const r=await S.freeze(a,KEY,{now:()=>NOW,history:history()});
 assert.equal(r.status,"frozen_immutable_readback_verified");assert.equal(r.binding.boundOffers,3);assert.equal(r.forecasts.forecast,3);
 const doc=JSON.parse(a.s.get(r.key).toString());assert.equal(doc.rows[0].bp.rule,"recent_team_rosters_exact_name");assert.ok(doc.rows[0].forecast.model.pHigher>0);
 assert.ok(!r.key.includes("alpha")&&!a.s.get(r.key).toString().includes("alpha0"));
 assert.equal((await S.freeze(a,KEY,{now:()=>NOW,history:history()})).forecasts.alreadyFrozen,3);
 const pending=await S.grade(a,{now:()=>new Date("2026-11-26T12:00:00Z"),history:history()});assert.equal(pending.pending.dataset_not_yet_past_start,3);assert.equal(pending.written,0);
 const later=history(match(9999,Date.parse(START)+1800000,"20","10",P2,P1,20));
 const g=await S.grade(a,{now:()=>new Date("2026-12-05T12:00:00Z"),history:later});
 assert.equal(g.graded.higher+g.graded.lower,3);assert.equal(g.written,1);
});
test("stale history blocks freezing",async()=>{
 const a=memArchive();a.s.set(KEY,capture([offer("101","alpha0","A")]));
 const r=await S.freeze(a,KEY,{now:()=>new Date("2027-02-01T00:00:00Z"),history:history()});
 assert.ok(["history_stale","nothing_upcoming"].includes(r.status));
});
test("full-style dataset names also match on the quoted nickname",()=>{
 assert.deepEqual(S.nameKeys('Oleksandr "s1mple" Kostyliev').sort(),["oleksandrs1mplekostyliev","s1mple"]);
 assert.deepEqual(S.nameKeys("Nikola ‘NiKo’ Kovač").includes("niko"),true);
 assert.deepEqual(S.nameKeys("dev1ce"),["dev1ce"]);
});
test("parenthesised names give the single-word side as a nickname key",()=>{
 assert.ok(S.nameKeys("s1mple (Oleksandr Kostyliev)").includes("s1mple"));
 assert.ok(S.nameKeys("Oleksandr Kostyliev (s1mple)").includes("s1mple"));
 assert.ok(!S.nameKeys("Oleksandr Kostyliev (Ukraine team)").includes("ukraine"));
});
test("nickname before the first parenthesis even with trailing text",()=>{assert.ok(S.nameKeys("ZywOo (Mathieu Herbaut) FR").includes("zywoo"));});
