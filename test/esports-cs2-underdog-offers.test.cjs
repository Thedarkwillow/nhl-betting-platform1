"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const U=require("../scripts/esports-cs2-underdog-offers.cjs"),P=require("../scripts/esports-cs2-offers.cjs");
const DAY=86400000,T0=Date.parse("2026-11-01T12:00:00Z"),START="2026-11-25T18:00:00.000Z",NOW=new Date("2026-11-25T14:30:00Z");
const P1=["101","102","103","104","105"],P2=["201","202","203","204","205"],P3=["301","302","303","304","305"];
const names=new Map([...P1.map((p,i)=>[p,"alpha"+i]),...P2.map((p,i)=>[p,"bravo"+i]),...P3.map((p,i)=>[p,"charlie"+i])]);
const LABEL={10:"Alpha Esports",20:"Bravo",30:"Charlie"};
function match(mid,t,A,B,pa,pb,k=16){return [0,1].map(g=>({matchId:String(mid),gameId:String(mid*10+g),team1Id:A,team2Id:B,score1:13,score2:9,score1Match:2,score2Match:0,startAt:new Date(t+g*3600000).toISOString(),
 players:[...pa.map((p,i)=>({playerId:p,teamId:A,kills:k+i,deaths:14})),...pb.map((p,i)=>({playerId:p,teamId:B,kills:k-2+i,deaths:16}))]}));}
function history(extra=[],version=14){const r=[];for(let i=0;i<40;i++){r.push(...match(1000+i,T0-10*DAY+i*DAY/2,"10","20",P1,P2),...match(2000+i,T0-10*DAY+i*DAY/2+3*3600000,"20","30",P2,P3));}
 const records=[...r,...extra],teamLabels=new Map();for(const m of records)for(const id of [m.team1Id,m.team2Id])teamLabels.set(m.matchId+"|"+id,LABEL[id]);
 return {manifest:{datasetVersion:version,license:"CC BY-SA 4.0",upstreamSource:"unstated_by_uploader"},records,names,teamLabels};}
function memArchive(){const s=new Map();return {s,read:async(k,{missingOk}={})=>{if(!s.has(k)){if(missingOk)return null;throw Error("missing:"+k);}return s.get(k);},putIfAbsent:async(k,b)=>{if(s.has(k))return false;s.set(k,Buffer.from(b));return true;}};}
let n=0;
const row=(player,{line="33.5",sides=["Alpha","Bravo"],market="kills",m=[1,1],start=START,id}={})=>({offerId:id??"o"+(++n),providerPlayerId:"u"+n,providerEventId:"e1",
 native:{sourceMarket:market+"_on_maps_1_2",displayMarket:(market==="kills"?"Kills":"Headshots")+" on Maps 1+2",player,startAt:start,threshold:line,lineType:"balanced",updatedAt:"2026-11-25T13:00:00Z",matchup:{sides},
  sides:[{id:"h",side:"higher",payoutMultiplier:m[0]},{id:"l",side:"lower",payoutMultiplier:m[1]}]}});
const board=rows=>({r:{observedAt:"2026-11-25T14:07:00.000Z",readbackAt:"2026-11-25T14:07:05.000Z",sha256:"a".repeat(64)},d:{source:"https://api.underdogfantasy.com/v1/over_under_lines",rows}});
const loader=b=>async(_a,d)=>d==="2026-11-25"?[b]:[];
const four=()=>[row("Alpha0"),row("alpha1"),row("bravo0"),row("bravo1")];
const later=()=>history(match(9999,Date.parse(START)+1800000,"20","10",P2,P1,20),15);
test("only kill offers with a line are read, and tiers are kept apart",()=>{
 const {counts,offers}=U.boardOffers(board([row("alpha0"),row("alpha1",{market:"headshots"}),row("bravo0",{line:null}),row("bravo1",{m:[1.1,0.9]})]));
 assert.deepEqual([counts.supported,counts.headshotsOrOther,counts.noLine],[2,1,1]);assert.deepEqual(offers.map(o=>o.tier),["Standard","Underdog alternate"]);
});
test("binding needs two players per side and no contradicting matchup label",()=>{
 const ctx=U.context(history(),NOW.getTime()),bind=rows=>U.bindGame(U.boardOffers(board(rows)).offers,ctx.idx,ctx.labels);
 const ok=bind(four());assert.equal(ok.status,"bound");assert.equal(ok.labelsMatched,2);
 assert.equal(bind([row("alpha0"),row("alpha1"),row("bravo0")]).status,"one_player_side");
 assert.equal(bind([row("alpha0"),row("alpha1"),row("alpha2")]).status,"one_team_only");
 const sides=["Alpha","Charlie"];assert.equal(bind(["alpha0","alpha1","bravo0","bravo1"].map(p=>row(p,{sides}))).status,"matchup_label_is_another_team");
 const unknown=["Alpha","Someone Else"];assert.equal(bind(["alpha0","alpha1","bravo0","bravo1"].map(p=>row(p,{sides:unknown}))).labelsMatched,1);
});
test("freeze writes its own archive once per board, and the shared grader settles it from a later version",async()=>{
 const a=memArchive(),load=loader(board(four())),h=history();
 const dry=await U.freeze(a,{now:()=>NOW,history:h,load,dry:true});assert.equal(dry.forecasts.forecast,4);assert.equal(a.s.size,0);
 const r=await U.freeze(a,{now:()=>NOW,history:h,load});assert.equal(r.status,"frozen_immutable_readback_verified");assert.equal(r.prospective,4);
 assert.ok([...a.s.keys()].every(k=>k.startsWith(U.BASE+"/")));assert.ok(![...a.s.values()].some(b=>/alpha0|bravo0/i.test(b.toString())));
 const doc=JSON.parse(a.s.get([...a.s.keys()].find(k=>/\/CS2-/.test(k))).toString());assert.equal(doc.platform,"Underdog");assert.equal(doc.rows[0].bp.rule,U.RULE);assert.ok(doc.rows[0].bp.teamId!==doc.rows[0].bp.opponentId);
 assert.equal((await U.freeze(a,{now:()=>NOW,history:h,load})).status,"board_already_processed");
 // A new dataset version reads the board again, but never forecasts the same offer and line twice.
 const again=await U.freeze(a,{now:()=>NOW,history:history([],15),load});assert.equal(again.forecasts.alreadyFrozen,4);assert.equal(again.written,0);
 assert.equal((await U.grade(a,{now:()=>new Date("2026-11-26T12:00:00Z"),history:h})).pending.dataset_not_yet_past_start,4);
 const g=await U.grade(a,{now:()=>new Date("2026-12-05T12:00:00Z"),history:later()});
 assert.equal(g.kind,"esports_cs2_underdog_grading_v1");assert.equal(g.graded.higher+g.graded.lower,4);assert.equal(g.written,1);assert.ok(g.scores["prospective:Standard"]);
 assert.ok(![...a.s.keys()].some(k=>k.startsWith(P.BASE+"/")));
});
test("offers that start within 15 minutes, a missing board and old history freeze nothing",async()=>{
 const a=memArchive(),h=history();
 assert.equal((await U.freeze(a,{now:()=>new Date("2026-11-25T17:50:00Z"),history:h,load:loader(board(four()))})).status,"nothing_upcoming");
 assert.equal((await U.freeze(a,{now:()=>NOW,history:h,load:async()=>[]})).status,"no_board_today");
 const old={...h,records:h.records.filter(r=>Date.parse(r.startAt)<Date.parse("2026-11-01T00:00:00Z"))};
 assert.equal((await U.freeze(a,{now:()=>NOW,history:old,load:loader(board(four()))})).status,"history_stale");assert.equal(a.s.size,0);
});
test("replay writes nothing, holds back the last week of matches and counts a repeated offer once",async()=>{
 const a=memArchive(),b=board(four()),load=async(_a,d)=>d==="2026-11-25"?[b,b]:[],args={load,now:()=>new Date("2026-12-05T12:00:00Z")};
 const r=await U.replay(a,"2026-11-24","2026-11-26",{...args,history:later()});
 assert.equal(a.s.size,0);assert.deepEqual([r.boards,r.offers,r.rows,r.repeatedOffer,r.gradedMatches],[2,8,4,4,1]);assert.equal(r.graded.higher+r.graded.lower,4);
 // Players and results first seen inside the last seven days are not known to the replay.
 const recent=history([...match(9000,Date.parse("2026-11-24T12:00:00Z"),"10","30",P1,P3,40),...match(9999,Date.parse(START)+1800000,"20","10",P2,P1,20)]);
 const base=(await U.replay(a,"2026-11-25","2026-11-25",{...args,history:recent})).scores;assert.deepEqual(base,r.scores);
 await assert.rejects(U.replay(a,"2026-11-25","2026-11-24",{...args,history:later()}),/invalid_range/);
});
test("capture windows are inclusive Pacific times",()=>{
 const w=s=>U.protectedWindow(new Date(s));assert.deepEqual(["2026-12-29T13:49:00Z","2026-12-29T13:50:00Z","2026-12-29T15:40:00Z","2026-12-29T15:41:00Z","2026-12-29T16:50:00Z","2026-12-29T18:40:00Z","2026-12-29T18:41:00Z"].map(w),[false,true,true,false,true,true,false]);
});
