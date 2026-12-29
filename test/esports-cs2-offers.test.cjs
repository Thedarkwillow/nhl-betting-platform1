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
test("results under changed team ids grade the original forecast, and a dry run writes nothing",async()=>{
 const a=memArchive();a.s.set(KEY,capture([offer("101","alpha0","A"),offer("102","alpha1","A"),offer("201","bravo0","B")]));
 const frozen=(await S.freeze(a,KEY,{now:()=>NOW,history:history()})).key,original=a.s.get(frozen).toString();
 const changed=history(match(9999,Date.parse(START)+1800000,"77","88",P2,P1,20)),at={now:()=>new Date("2026-12-05T12:00:00Z")};
 changed.records.push(...match(9998,Date.parse(START)+3*DAY,"30","40",P3,["401","402","403","404","405"]));
 assert.equal((await S.grade(a,{...at,history:changed,dry:true})).pending.match_absent_from_dataset_after_start,3);
 const label={"10":"Alpha","88":"Alpha","20":"Bravo","77":"Bravo","30":"Charlie","40":"Delta"};
 changed.teamLabels=new Map(changed.records.flatMap(r=>[r.team1Id,r.team2Id].map(t=>[r.matchId+"|"+t,label[t]])));
 const size=a.s.size,dry=await S.grade(a,{...at,history:changed,dry:true});assert.equal(a.s.size,size);assert.equal(dry.written+dry.partialWritten,0);assert.equal(dry.gradedUnderChangedTeamId,3);
 const g=await S.grade(a,{...at,history:changed});assert.equal(g.graded.higher+g.graded.lower,3);assert.equal(g.written,1);assert.equal(g.teamIdentity.linked,2);
 const doc=JSON.parse([...a.s].find(([k])=>/\/grades\/[0-9a-f]+\.json$/.test(k))[1].toString());assert.ok(doc.results.every(r=>r.teamIdentity.changedTeamId===true&&r.matchId===9999));
 assert.equal(a.s.get(frozen).toString(),original);assert.equal((await S.grade(a,{...at,history:changed})).alreadyGraded,1);
});
test("new forecasts bind teams across changed ids",async()=>{
 const h=history(match(9990,Date.parse("2026-11-24T18:00:00Z"),"77","30",P1,P3));
 h.teamLabels=new Map(h.records.flatMap(r=>[r.team1Id,r.team2Id].map(t=>[r.matchId+"|"+t,{"10":"Alpha","77":"Alpha","20":"Bravo","30":"Charlie"}[t]])));
 const a=memArchive();a.s.set(KEY,capture([offer("101","alpha0","A"),offer("102","alpha1","A"),offer("201","bravo0","B")]));
 const r=await S.freeze(a,KEY,{now:()=>NOW,history:h});assert.equal(r.history.teamIdentity.linked,1);assert.equal(r.binding.boundOffers,3);
 assert.ok(JSON.parse(a.s.get(r.key).toString()).rows.every(x=>["10","20"].includes(String(x.bp.teamId))));
});
test("a match without a series score stays pending, and voids report their map scope",async()=>{
 const a=memArchive();a.s.set(KEY,capture([offer("101","alpha0","A"),offer("102","alpha1","A"),offer("201","bravo0","B")]));await S.freeze(a,KEY,{now:()=>NOW,history:history()});
 const at={now:()=>new Date("2026-12-05T12:00:00Z"),dry:true},m=match(9999,Date.parse(START),"20","10",P2,P1,20);
 const unknown=await S.grade(a,{...at,history:history(m.slice(0,1).map(r=>({...r,score1Match:null,score2Match:null})))});assert.equal(unknown.pending.series_score_unknown,3);
 const one=await S.grade(a,{...at,history:history(m.slice(0,1).map(r=>({...r,score1Match:1,score2Match:0,bestOf:1})))});assert.deepEqual(one.voidScopes,{"offered 1+2, played 1, best of 1":3});
});
const LABELS={"10":"Alpha","20":"Bravo Esports","30":"Charlie"};
const labelled=(h,l=LABELS)=>{h.teamLabels=new Map(h.records.flatMap(r=>[r.team1Id,r.team2Id].map(t=>[r.matchId+"|"+t,l[t]])));return h;};
const oneTeam=(opponent,team="Alpha")=>["101","102","103"].map((p,i)=>({...offer(p,"alpha"+i,team),opponent}));
const freezeOne=async(rows,h)=>{const a=memArchive();a.s.set(KEY,capture(rows));return {a,r:await S.freeze(a,KEY,{now:()=>NOW,history:h})};};
test("a game listing one team binds only through an exact, unique opponent label, under its own rule and score group",async()=>{
 const {a,r}=await freezeOne(oneTeam("BRAVO esports"),labelled(history()));
 assert.equal(r.binding.bound_opponent_label,1);assert.equal(r.binding.boundOffers,3);assert.deepEqual(r.binding.oneTeam,{bound_opponent_label:1});
 for(const x of JSON.parse(a.s.get(r.key).toString()).rows){assert.equal(x.bp.rule,"one_team_roster_exact_opponent_label");assert.equal(String(x.bp.teamId),"10");assert.equal(String(x.bp.opponentId),"20");}
 const later=labelled(history(match(9999,Date.parse(START),"20","10",P2,P1,20))),g=await S.grade(a,{now:()=>new Date("2026-12-05T12:00:00Z"),history:later});
 assert.equal(g.graded.higher+g.graded.lower,3);assert.ok(Object.keys(g.scores).every(k=>k.endsWith(":opponent_label")));
});
test("one-team games stay unbound when the opponent label is absent, partial, shared, mixed or the same team",async()=>{
 const reason=async(rows,h=labelled(history()))=>{const {r}=await freezeOne(rows,h);assert.equal(r.binding.boundOffers,0);assert.equal(r.status,"nothing_to_freeze");return Object.keys(r.binding.oneTeam)[0];};
 assert.equal(await reason(oneTeam(null)),"label_missing_or_mixed");
 assert.equal(await reason(oneTeam("Bravo")),"opponent_label_not_found");
 assert.equal(await reason(oneTeam("Alpha")),"same_label");
 assert.equal(await reason(oneTeam("Alpha","ALP")),"opponent_is_same_team_own_label_differs");
 assert.equal(await reason([...oneTeam("Charlie").slice(0,2),oneTeam("Bravo Esports")[2]]),"label_missing_or_mixed");
 assert.equal(await reason(oneTeam("Bravo Esports"),labelled(history(),{...LABELS,"30":"Bravo Esports"})),"opponent_label_ambiguous");
 assert.equal(await reason(oneTeam("Bravo Esports"),history()),"opponent_label_not_found_own_label_differs");
});
// An earlier game frozen on two exact rosters, in which the partner calls team 20 "BRV".
const EARLIER="morning/esports-partner-offers-v1/2026-11-24/0400-CS2.json",BEFORE=new Date("2026-11-24T12:00:00Z");
async function withEarlierGame(h,bravo="BRV",opponent="BRV"){
 const a=memArchive(),at=o=>({...o,providerGameId:"g0",projectionId:"e"+o.projectionId,eventStartsAt:"2026-11-24T18:00:00Z"});
 a.s.set(EARLIER,Buffer.from(JSON.stringify({kind:"restricted_partner_esports_offer_capture_v1",title:"CS2",capturedAt:BEFORE.toISOString(),rows:[offer("101","alpha0","Alpha"),offer("102","alpha1","Alpha"),offer("201","bravo0",bravo)].map(at)})));
 assert.equal((await S.freeze(a,EARLIER,{now:()=>BEFORE,history:h})).binding.bound,1);
 a.s.set(KEY,capture(["301","302","303"].map((p,i)=>({...offer(p,"charlie"+i,"Charlie"),opponent}))));return a;
}
test("a one-team game binds through a partner label learned from an earlier two-roster game, under its own rule and score group",async()=>{
 const h=labelled(history()),a=await withEarlierGame(h),r=await S.freeze(a,KEY,{now:()=>NOW,history:h});
 assert.equal(r.binding.bound_learned_label,1);assert.equal(r.binding.boundOffers,3);assert.deepEqual(r.binding.learnedLabels,{docs:1,captureMismatch:0,games:1,labels:2,ambiguous:0,inactiveTeamRows:0});
 for(const x of JSON.parse(a.s.get(r.key).toString()).rows){assert.equal(x.bp.rule,"one_team_roster_label_from_bound_game");assert.equal(String(x.bp.teamId),"30");assert.equal(String(x.bp.opponentId),"20");}
 const later=labelled(history(match(9999,Date.parse(START),"20","30",P2,P3,20))),g=await S.grade(a,{now:()=>new Date("2026-12-05T12:00:00Z"),history:later});
 assert.equal(g.scores["prospective:Standard:learned_label"]?.n,3);
});
test("a learned label is refused when it is unseen, points to two teams, is the same team, or its capture changed",async()=>{
 const h=labelled(history()),run=async(a)=>{const r=await S.freeze(a,KEY,{now:()=>NOW,history:h});assert.equal(r.binding.boundOffers,0);return r.binding;};
 assert.deepEqual((await run(await withEarlierGame(h,"BRV","Bravo"))).similarDatasetLabelNotUsed,{yes:1,no:0});
 assert.deepEqual((await run(await withEarlierGame(h,"BRV","Unknown Five"))).similarDatasetLabelNotUsed,{yes:0,no:1});
 const changed=await withEarlierGame(h);changed.s.set(EARLIER,Buffer.concat([changed.s.get(EARLIER),Buffer.from("\n")]));
 assert.equal((await run(changed)).learnedLabels.captureMismatch,1);
 const idx=S.recentIndex(h.records,names,NOW.getTime()),rows=oneTeam("BRV"),b=S.bindGame(rows,idx),none=new Map();
 assert.equal(S.bindOneTeam(rows,b,none,new Map([["brv",new Set(["20","30"])]])).reason,"learned_label_ambiguous");
 assert.equal(S.bindOneTeam(rows,b,none,new Map([["brv",new Set(["10"])]])).reason,"opponent_is_same_team");
 const stale=await S.learnedLabels(await withEarlierGame(h),{canon:x=>x,active:new Set(["10"]),beforeMs:NOW.getTime()});assert.equal(stale.idx.has("brv"),false);assert.equal(stale.stats.inactiveTeamRows,1);
});
test("a map with one missing player settles the players it holds and never voids the missing one",async()=>{
 const a=memArchive();a.s.set(KEY,capture([offer("101","alpha0","A"),offer("102","alpha1","A"),offer("201","bravo0","B")]));await S.freeze(a,KEY,{now:()=>NOW,history:history()});
 const at={now:()=>new Date("2026-12-05T12:00:00Z"),dry:true},late=match(9998,Date.parse(START)+3*DAY,"30","40",P3,["401","402","403","404","405"]);
 const m=match(9999,Date.parse(START)+1800000,"20","10",P2,P1,20).map(r=>({...r,partial:true,players:r.players.filter(p=>p.playerId!=="102")}));
 const without=await S.grade(a,{...at,history:history(late)});assert.equal(without.pending.match_absent_from_dataset_after_start,3);
 const g=await S.grade(a,{...at,history:{...history(late),partial:m}});assert.equal(g.incompleteMapsRead,2);assert.equal(g.graded.higher+g.graded.lower,2);assert.deepEqual(g.void,{});assert.equal(g.pending.player_missing_from_incomplete_map,1);
});
test("a side known only from one player who has not played for a month is not bound",async()=>{
 const run=async days=>{const a=memArchive(),h=history(match(50,NOW.getTime()-days*DAY,"60","61",["601","602","603","604","605"],["611","612","613","614","615"]));h.names=new Map([...names,["601","delta0"]]);
  a.s.set(KEY,capture([offer("101","alpha0","A"),offer("102","alpha1","A"),offer("103","alpha2","A"),offer("601","delta0","D")]));return (await S.freeze(a,KEY,{now:()=>NOW,history:h,dry:true})).binding;};
 const stale=await run(58),fresh=await run(10);assert.equal(stale.one_stale_player_side,1);assert.equal(stale.boundOffers,0);assert.equal(fresh.bound,1);assert.equal(fresh.boundOffers,4);
});
