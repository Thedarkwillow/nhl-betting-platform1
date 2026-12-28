"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto"),F=require("../scripts/research-nba-reconciled-fouls.cjs");
const at="2026-12-20T22:00:00Z",make=i=>{
 const gameId=String(100+i),startAt="2026-12-"+String(10+i)+"T00:00:00Z",home="BOS",away="NYK";
 const players=[{playerId:"1",team:home,pf:3,pts:10,tpm:1,minutes:30},{playerId:"2",team:away,pf:2,pts:6,tpm:0,minutes:20}];
 const doc={kind:"nba_official_web_final_history_v1",rows:players.map(x=>({playerId:x.playerId,team:x.team,home:x.team===home,appeared:true,points:x.pts,threePointersMade:x.tpm,minutes:x.minutes}))};
 return {target:{gameId,startAt,home,away,doc},d:{kind:"nba_espn_reconciled_game_v1",gameId,startAt,observedAt:"2026-12-19T00:00:00Z",responseSha256:"a".repeat(64),home,away,players,teams:{home:{team:home,pf:3,pts:10},away:{team:away,pf:2,pts:6}}}};
};
test("ESPN PF remains source-labelled and drawn fouls are unknown; mismatched official identity or total rejects",()=>{
 let {d,target}=make(0);const rows=F.reconcile(d,target,at);a.equal(rows[0].personalFouls,3);a.equal(rows[0].foulsDrawn,null);d.teams.home.pf=4;a.throws(()=>F.reconcile(d,target,at),/foul_box_totals/);
 ({d,target}=make(0));d.players[0].playerId="3";a.throws(()=>F.reconcile(d,target,at),/foul_player_identity/);a.throws(()=>F.reconcile(make(0).d,target,"2026-12-18T00:00:00Z"),/foul_game_identity/);
});
test("archived receipts yield prior-only rates and reject invalid digests without any new source call",async()=>{
 const entries=Array.from({length:6},(_,i)=>make(i)),mem=new Map(),base="morning/nba-espn-history-v1";
 for(const {target:t,d} of entries){const raw=Buffer.from(JSON.stringify(d)),h=createHash("sha256").update(raw).digest("hex").slice(0,16),key=base+"/games/2026-12/"+t.gameId+"-"+h+".json";mem.set(key,raw);mem.set(base+"/done/"+t.gameId+".json",Buffer.from(JSON.stringify({gameId:t.gameId,key,players:2})));if(t.gameId==="105")mem.set(key,Buffer.from("{}"));}
 const archive={read:async k=>mem.get(k)??null,putIfAbsent:async(k,v)=>{if(mem.has(k))return false;mem.set(k,v);return true;}},r=await F.run(archive,[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}],{clock:()=>at,targets:()=>entries.map(x=>x.target),store:async(a,k,b)=>mem.set(k,b),protectedWindow:()=>false});
 a.equal(r.readbackGames,5);a.equal(r.scopedTeams,2);a.equal(r.targetPoolGames,6);a.equal(r.targetPoolTeams,2);a.equal(r.attemptedTeams,2);a.equal(r.readbackTeams,2);a.equal(r.historicalStarterUniqueTeams,0);a.equal(r.invalid.foul_digest,1);a.equal(r.playersWithFiveGames,2);a.equal(r.paidRequests,0);
 const receipt=JSON.parse([...mem.entries()].find(([k])=>k.startsWith("morning/nba-espn-foul-research-v1/"))[1]);a.equal(receipt.rates.find(x=>x.team==="BOS").personalFoulsPer36,3.6);a.equal(receipt.rates[0].foulsDrawnPer36,null);a.equal(receipt.researchOnly,true);a.equal(r.indexedTeams,2);
 const before=await F.readTeam(archive,"BOS",at);a.equal(before,null);
 const after=await F.readTeam(archive,"BOS","2026-12-20T22:05:00Z");a.equal(after.rates.length,1);a.equal(after.rates[0].personalFoulsPer36,3.6);a.equal(after.rates[0].foulsDrawnPer36,null);a.equal(after.availableAt,at);a.equal(after.modelApproved,false);
 a.equal(await F.readTeam(archive,"LAL","2026-12-20T22:05:00Z"),null);a.equal(await F.readTeam(archive,"BOS","2026-12-22T22:05:00Z"),null);
 const next=await F.run(archive,[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}],{clock:()=>"2026-12-20T22:10:00Z",targets:()=>entries.map(x=>x.target),store:async(a,k,b)=>mem.set(k,b),protectedWindow:()=>false});a.equal(next.indexedTeams,0);a.equal(next.existingTeamSlots,2);a.equal((await F.readTeam(archive,"BOS","2026-12-20T22:15:00Z")).availableAt,at);
 const index=[...mem.keys()].find(k=>k.endsWith("/BOS.json"));mem.set(index,Buffer.from(JSON.stringify({...JSON.parse(mem.get(index)),digest:"b".repeat(64)})));await a.rejects(()=>F.readTeam(archive,"BOS","2026-12-20T22:05:00Z"),/foul_profile_digest/);
});

test("official archived fractional numeric minutes stay exact; no tolerance or identity relaxation",()=>{
 const makeFractional=()=>{const {d,target}=make(0);target.doc.rows[0].minutes=30.15;target.doc.rows[1].minutes=19.75;d.players[0].minutes=30;d.players[1].minutes=20;return {d,target};};
 let {d,target}=makeFractional();a.equal(F.reconcile(d,target,at).length,2);
 for(const invalid of [null,NaN,Infinity,-1,true,"30.15","30:99"]){({d,target}=makeFractional());target.doc.rows[0].minutes=invalid;a.throws(()=>F.reconcile(d,target,at),/foul_player_identity/);}
 ({d,target}=makeFractional());target.doc.rows[0].minutes=31.01;a.throws(()=>F.reconcile(d,target,at),/foul_player_identity/);
 ({d,target}=makeFractional());target.doc.rows[0].minutes="30:09";a.equal(F.reconcile(d,target,at).length,2);
 ({d,target}=makeFractional());target.doc.rows[0].minutes=30.15;d.players[0].pts=11;a.throws(()=>F.reconcile(d,target,at),/foul_player_identity/);
});

test("explicit zero-minute ESPN appearance uses only exact positive sub-minute official exposure",()=>{
 const {d,target}=make(0);d.players[0].minutes=0;target.doc.rows[0].minutes=0.2;
 const rows=F.reconcile(d,target,at);a.equal(rows[0].minutes,0.2);a.equal(rows[0].minutesSource,"official_positive_subminute_espn_zero");a.equal(rows[0].personalFouls,3);a.equal(rows[1].minutesSource,"espn_box");
 for(const m of [0,1,1.01,null,-1,Infinity,true]){target.doc.rows[0].minutes=m;a.throws(()=>F.reconcile(d,target,at),/foul_player_identity/);}
 target.doc.rows[0].minutes=0.2;
 for(const m of [null,true,"0",-1,Infinity,NaN]){d.players[0].minutes=m;a.throws(()=>F.reconcile(d,target,at),/foul_player_identity_espn_minutes/);}
 d.players[0].minutes=0;target.doc.rows[0].appeared=false;a.throws(()=>F.reconcile(d,target,at),/foul_roster/);
});

test("sub-minute recovery preserves digest, true positive denominator, and source counts on archive replay",async()=>{
 const entries=Array.from({length:5},(_,i)=>make(i)),mem=new Map(),base="morning/nba-espn-history-v1";
 entries[0].d.players[0].minutes=0;entries[0].target.doc.rows[0].minutes=0.25;
 for(const {target:t,d} of entries){const raw=Buffer.from(JSON.stringify(d)),h=createHash("sha256").update(raw).digest("hex").slice(0,16),key=base+"/games/2026-12/"+t.gameId+"-"+h+".json";mem.set(key,raw);mem.set(base+"/done/"+t.gameId+".json",Buffer.from(JSON.stringify({gameId:t.gameId,key,players:2})));}
 const archive={read:async k=>mem.get(k)??null,putIfAbsent:async(k,v)=>{if(mem.has(k))return false;mem.set(k,v);return true;}};
 const r=await F.run(archive,[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}],{clock:()=>at,targets:()=>entries.map(x=>x.target),store:async(a,k,b)=>mem.set(k,b),protectedWindow:()=>false});
 a.equal(r.status,"research_receipt_readback_verified");a.equal(r.readbackGames,5);a.equal(r.officialSubMinutePlayerGames,1);a.equal(r.paidRequests,0);
 const profile=await F.readTeam(archive,"BOS","2026-12-20T22:05:00Z");a.equal(profile.rates[0].officialSubMinuteGames,1);a.equal(profile.rates[0].minutes,120.25);a.equal(profile.rates[0].personalFoulsPer36,15*36/120.25);a.equal(profile.rates[0].foulsDrawnPer36,null);a.equal(profile.modelApproved,false);
});


test("counts-only archive rejection taxonomy identifies the exact failed condition without accepting it",async()=>{
 const cases=[
  ["official_member_count",({d})=>{d.players[0].playerId="3";}],
  ["pf_invalid",({d})=>{d.players[0].pf=null;}],
  ["points",({d})=>{d.players[0].pts++;}],
  ["threes",({d})=>{d.players[0].tpm++;}],
  ["espn_minutes",({d})=>{d.players[0].minutes=0;}],
  ["official_minutes",({target})=>{target.doc.rows[0].minutes=null;}],
  ["minutes_mismatch",({target})=>{target.doc.rows[0].minutes=31.01;}],
  ["id_invalid",({d})=>{d.players[0].playerId="not-a-source-id";}],
  ["duplicate",({d,target})=>{d.players[1].playerId=d.players[0].playerId;target.doc.rows[1].playerId=d.players[0].playerId;}]
 ];
 const mem=new Map(),entries=[],base="morning/nba-espn-history-v1";
 for(let i=0;i<cases.length;i++){
  const [reason,mutate]=cases[i],entry=make(i%5);
  entry.target.gameId=entry.d.gameId=String(200+i);mutate(entry);
  a.throws(()=>F.reconcile(entry.d,entry.target,at),new RegExp("^Error: foul_player_identity_"+reason+"$"));
  const raw=Buffer.from(JSON.stringify(entry.d)),h=createHash("sha256").update(raw).digest("hex").slice(0,16),key=base+"/games/2026-12/"+entry.target.gameId+"-"+h+".json";
  mem.set(key,raw);mem.set(base+"/done/"+entry.target.gameId+".json",Buffer.from(JSON.stringify({gameId:entry.target.gameId,key,players:2})));entries.push(entry.target);
 }
 const archive={read:async k=>mem.get(k)??null,putIfAbsent:async()=>{throw Error("unexpected write");}};
 const r=await F.run(archive,[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}],{clock:()=>at,targets:()=>entries,store:async()=>{throw Error("unexpected write");},protectedWindow:()=>false});
 a.equal(r.readbackGames,0);a.equal(r.playerGames,0);a.equal(r.requests,0);a.equal(r.paidRequests,0);
 a.deepEqual(r.invalid,Object.fromEntries(cases.map(([reason])=>["foul_player_identity_"+reason,1])));
});



test("explicit final starter five retained separately with immutable pre-asOf index and no new source call",async()=>{
 const {target:t,d}=make(0);
 d.players=[t.home,t.away].flatMap((team,i)=>Array.from({length:6},(_,j)=>({playerId:String(i*10+j+1),team,pf:1,pts:4,tpm:0,minutes:10,starter:j<5})));
 t.doc.rows=d.players.map(p=>({playerId:p.playerId,team:p.team,home:p.team===t.home,appeared:true,points:p.pts,threePointersMade:p.tpm,minutes:p.minutes}));
 d.teams={home:{team:t.home,pf:6,pts:24},away:{team:t.away,pf:6,pts:24}};
 const good=F.historicalStarterRoles(d,t,at);a.equal(good.length,2);a.equal(good[0].starterIds.length,5);a.ok(!good[0].starterIds.includes("6"));a.ok(!("position" in good[0]));
 for(const v of [false,"true",null]){const q=structuredClone(d);q.players[0].starter=v;a.deepEqual(F.historicalStarterRoles(q,t,at),[]);}
 const zero=structuredClone(t);zero.doc.rows[0].minutes=0;const short=structuredClone(d);short.players[0].minutes=0.5;a.deepEqual(F.historicalStarterRoles(short,zero,at),[]);
 const q=structuredClone(d);q.players[5].starter=true;a.deepEqual(F.historicalStarterRoles(q,t,at),[]);
 const raw=Buffer.from(JSON.stringify(d)),h=createHash("sha256").update(raw).digest("hex").slice(0,16),base="morning/nba-espn-history-v1",key=base+"/games/2026-12/"+t.gameId+"-"+h+".json";
 const mem=new Map([[key,raw],[base+"/done/"+t.gameId+".json",Buffer.from(JSON.stringify({gameId:t.gameId,key,players:12}))]]);
 const archive={read:async k=>mem.get(k)??null,putIfAbsent:async(k,v)=>{if(mem.has(k))return false;mem.set(k,v);return true;}};
 const r=await F.run(archive,[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}],{clock:()=>at,targets:()=>[t],store:async(a,k,b)=>mem.set(k,b),protectedWindow:()=>false});
 a.deepEqual(r.starterTeamProof,{candidates:2,exactFive:2,heldByOpponent:0,rejected:{}});a.equal(r.historicalStarterTeams,2);a.equal(r.historicalStarterUniqueTeams,2);a.equal(r.historicalStarterGames,1);a.equal(r.starterIndexedTeams,2);a.equal(r.indexedTeams,0);a.equal(r.paidRequests,0);
 a.deepEqual(await F.readStarterTeam(archive,"BOS",at),[]);
 const later="2026-12-20T22:05:00Z",roles=await F.readStarterTeam(archive,"BOS",later);
 a.equal(roles.length,1);a.equal(roles[0].retainedAt,at);a.equal(roles[0].digest,r.digest);a.deepEqual(roles[0].starterIds,good[0].starterIds);a.equal(await F.readTeam(archive,"BOS",later),null);
 const idx=[...mem.keys()].find(k=>k.includes("/starter-index/")&&k.endsWith("/BOS.json"));mem.set(idx,Buffer.from(JSON.stringify({...JSON.parse(mem.get(idx)),digest:"b".repeat(64)})));
 await a.rejects(()=>F.readStarterTeam(archive,"BOS",later),/foul_profile_digest/);
});


test("wider archive-only team coverage never increases the prior bounded game read budget",async()=>{
 const games=[make(0).target,make(1).target],calls=[];
 const events=[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]},
  {sport:"NBA",startAt:"2026-12-21T12:00:00Z",teams:[{code:"LAL"},{code:"DEN"}]}];
 const archive={read:async k=>{calls.push(k);return null;},putIfAbsent:async()=>{throw Error("unexpected write");}};
 const r=await F.run(archive,events,{clock:()=>at,targets:()=>games,maxGames:1,store:async()=>{throw Error("unexpected write");},protectedWindow:()=>false});
 a.equal(r.scopedTeams,4);a.equal(r.targetPoolGames,2);a.equal(r.targetPoolTeams,2);
 a.equal(r.candidateGames,1);a.equal(r.attemptedTeams,2);a.equal(r.readbackTeams,0);a.equal(r.missingArchive,1);
 a.equal(calls.length,1);a.equal(r.requests,0);a.equal(r.paidRequests,0);
});

test("source diagnostics separate exact starter-team proof from two-team packet hold without granting partial roles",async()=>{
 const {target:t,d}=make(0);
 d.players=[t.home,t.away].flatMap((team,i)=>Array.from({length:6},(_,j)=>({playerId:String(i*10+j+1),team,pf:1,pts:4,tpm:0,minutes:10,starter:j<5})));
 t.doc.rows=d.players.map(p=>({playerId:p.playerId,team:p.team,home:p.team===t.home,appeared:true,points:p.pts,threePointersMade:p.tpm,minutes:p.minutes}));
 d.teams={home:{team:t.home,pf:6,pts:24},away:{team:t.away,pf:6,pts:24}};
 d.players[6].starter=false;
 const raw=Buffer.from(JSON.stringify(d)),h=createHash("sha256").update(raw).digest("hex").slice(0,16),base="morning/nba-espn-history-v1",key=base+"/games/2026-12/"+t.gameId+"-"+h+".json";
 const mem=new Map([[key,raw],[base+"/done/"+t.gameId+".json",Buffer.from(JSON.stringify({gameId:t.gameId,key,players:12}))]]);
 const archive={read:async k=>mem.get(k)??null,putIfAbsent:async(k,v)=>{if(mem.has(k))return false;mem.set(k,v);return true;}};
 const r=await F.run(archive,[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}],{clock:()=>at,targets:()=>[t],store:async(a,k,b)=>mem.set(k,b),protectedWindow:()=>false});
 a.equal(r.readbackGames,1);a.equal(r.historicalStarterTeams,0);a.equal(r.starterTeamProof.candidates,2);a.equal(r.starterTeamProof.exactFive,1);a.equal(r.starterTeamProof.heldByOpponent,1);a.deepEqual(r.starterTeamProof.rejected,{explicit_five_count:1});
 a.equal(mem.size,2);a.equal(r.requests,0);a.equal(r.paidRequests,0);
});


test("bounded mixed historical scan retains all near-team targets first and uses only spare capacity",async()=>{
 const near=make(0).target,near2=make(1).target,far={...make(4).target,home:"LAL",away:"MIA"};
 const events=[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]},
 {sport:"NBA",startAt:"2026-12-21T12:00:00Z",teams:[{code:"LAL"},{code:"MIA"}]}];
 const calls=[],archive={read:async k=>{calls.push(k);return null;}};
 const opts={clock:()=>at,targets:()=>[far,near,near2],store:async()=>{throw Error("unexpected write");},protectedWindow:()=>false,maxGames:2};
 const first=await F.run(archive,events,{...opts,priorityTeams:["BOS","NYK"]});
 a.equal(first.candidateGames,2);a.equal(first.attemptedTeams,2);a.deepEqual(calls.map(k=>k.split("/").pop()),[near2.gameId+".json",near.gameId+".json"]);
 calls.length=0;
 const spare=await F.run(archive,events,{...opts,priorityTeams:["BOS","NYK"],maxGames:3});
 a.equal(spare.candidateGames,3);a.equal(spare.attemptedTeams,4);a.deepEqual(calls.map(k=>k.split("/").pop()),[near2.gameId+".json",near.gameId+".json",far.gameId+".json"]);
 calls.length=0;
 await F.run(archive,events,opts);
 a.deepEqual(calls.map(k=>k.split("/").pop()),[far.gameId+".json",near2.gameId+".json"]);
});

test("bounded starter history preserves complementary verified recent profiles, but not foul-rate scope",async()=>{
 const root="morning/nba-espn-foul-research-v1",m=new Map(),reads=[];
 function put(hour,eventIds,opts={}){
  const time="2026-12-20T"+hour+":00:00Z",sources=eventIds.map(eventId=>({eventId,espnDocSha256:"a".repeat(64),officialDocSha256:"b".repeat(64)}));
  const starterRoles=eventIds.map(eventId=>({eventId,team:"BOS",startAt:"2026-12-19T00:00:00Z",starterIds:opts.starterIds??["1","2","3","4","5"],source:"espn_final_explicit_starters_official_roster_reconciled"}));
  const raw=Buffer.from(JSON.stringify({kind:"restricted_nba_espn_foul_research_v1",asOf:time,researchOnly:true,sources,rates:[],starterRoles})),digest=createHash("sha256").update(raw).digest("hex"),k=root+"/2026-12-20/"+digest+".json";
  m.set(k,raw);m.set(k.replace(/\.json$/,"-receipt.json"),Buffer.from(JSON.stringify({kind:"restricted_nba_foul_profile_receipt_v1",digest,asOf:time,readbackAt:time})));
  m.set(root+"/starter-index/2026-12-20/"+hour+"/BOS.json",Buffer.from(JSON.stringify({kind:"restricted_nba_starter_profile_team_index_v1",team:"BOS",digest,asOf:time,readbackAt:time,indexAt:time})));
  return k;
 }
 put("22",["101"]);put("21",["101","102"]);put("20",["103"]);put("19",["104"]);
 const archive={read:async k=>{reads.push(k);return m.get(k)??null;}},cutoff="2026-12-20T22:05:00Z";
 a.deepEqual((await F.readStarterTeam(archive,"BOS",cutoff)).map(r=>r.eventId),["101"]);
 const rows=await F.readStarterTeam(archive,"BOS",cutoff,{history:true});
 a.deepEqual(rows.map(r=>r.eventId),["101","102","103"]);
 a.ok(!reads.some(k=>k.includes("/19/BOS.json")));
 a.equal(rows[0].retainedAt,"2026-12-20T22:00:00Z");a.equal(rows[1].retainedAt,"2026-12-20T21:00:00Z");
 a.equal(await F.readTeam(archive,"BOS",cutoff),null);
 const key=put("21",["101","102"],{starterIds:["1","2","3","4","6"]});
 const conflicting=await F.readStarterTeam(archive,"BOS",cutoff,{history:true});
 a.equal(conflicting.filter(r=>r.eventId==="101").length,2); // both conflicting claims reach the existing quarantine
 m.set(key,Buffer.from("{}"));await a.rejects(()=>F.readStarterTeam(archive,"BOS",cutoff,{history:true}),/foul_profile_digest/);
 a.deepEqual((await F.readStarterTeam(archive,"BOS",cutoff)).map(r=>r.eventId),["101"]);
});

test("archive-only hourly cohorts read complementary distinct games without replacing recent foul rates",async()=>{
 const entries=Array.from({length:15},(_,i)=>{
  const {target:t,d}=make(0);
  t.gameId=d.gameId=String(300+i);t.startAt=d.startAt="2026-12-"+String(i+1).padStart(2,"0")+"T00:00:00Z";
  d.players=[t.home,t.away].flatMap((team,j)=>Array.from({length:6},(_,p)=>({playerId:String(j*10+p+1),team,pf:1,pts:4,tpm:0,minutes:10,starter:i<7?p!==4:p<5})));
  t.doc.rows=d.players.map(p=>({playerId:p.playerId,team:p.team,home:p.team===t.home,appeared:true,points:p.pts,threePointersMade:p.tpm,minutes:p.minutes}));
  d.teams={home:{team:t.home,pf:6,pts:24},away:{team:t.away,pf:6,pts:24}};
  return {target:t,d};
 });
 const base="morning/nba-espn-history-v1",mem=new Map(),reads=[];
 for(const {target:t,d} of entries){
  const raw=Buffer.from(JSON.stringify(d)),key=base+"/games/2026-12/"+t.gameId+"-"+createHash("sha256").update(raw).digest("hex").slice(0,16)+".json";
  mem.set(key,raw);mem.set(base+"/done/"+t.gameId+".json",Buffer.from(JSON.stringify({gameId:t.gameId,key,players:12})));
 }
 const archive={read:async k=>{if(k.startsWith(base+"/done/"))reads.push(k);return mem.get(k)??null;},putIfAbsent:async(k,v)=>{if(mem.has(k))return false;mem.set(k,v);return true;}};
 // Pick actual consecutive UTC hours starting on phase zero.
 const start=Math.floor(Date.parse("2026-12-20T21:00:00Z")/3600000/3)*3*3600000;
 const stamp=i=>new Date(start+i*3600000).toISOString();
 const events=[{sport:"NBA",startAt:"2026-12-21T23:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}];
 // Duplicates cannot consume a cohort position; stale/future targets remain excluded.
 const targets=()=>[...entries.map(x=>x.target),entries[14].target,{...entries[0].target,gameId:"901",startAt:"2026-10-01T00:00:00Z"},{...entries[0].target,gameId:"902",startAt:"2026-12-22T00:00:00Z"}];
 const opts={targets,maxGames:5,store:async(a,k,b)=>mem.set(k,b),protectedWindow:()=>false};
 for(let i=0;i<3;i++){
  const r=await F.run(archive,events,{...opts,clock:()=>stamp(i),archiveOnly:true});
  a.equal(r.targetPoolGames,15);a.equal(r.candidateGames,5);a.equal(r.readbackGames,5);
  a.deepEqual(reads.slice(i*5).map(k=>k.split("/").pop()),Array.from({length:5},(_,j)=>String(314-i*5-j)+".json"));
  a.equal(r.starterCohortOffset,5*i);a.equal(r.starterCohortCount,3);a.equal(r.starterOnlyHistory,i>0);
  a.equal(r.indexedTeams,i===0?2:0);a.equal(r.starterIndexedTeams,2);a.equal(r.requests,0);a.equal(r.paidRequests,0);
 }
 a.equal(reads.length,15);a.equal(new Set(reads).size,15);
 const cutoff=new Date(start+2*3600000+600000).toISOString(),roles=await F.readStarterTeam(archive,"BOS",cutoff,{history:true});
 a.equal(roles.length,15);a.equal(roles.filter(r=>r.starterIds.includes("6")).length,7);a.equal(roles.filter(r=>!r.starterIds.includes("6")).length,8);
 const rates=await F.readTeam(archive,"BOS",cutoff);
 a.equal(rates.availableAt,stamp(0));a.equal(rates.rates.length,6);a.deepEqual(rates.rates[0].eventIds,["314","313","312","311","310"]);
 // Default near-game mode stays recent-first even in the older hourly phase.
 reads.length=0;
 const recent=await F.run(archive,events,{...opts,clock:()=>stamp(2)});
 a.equal(recent.starterCohortOffset,0);a.equal(recent.starterOnlyHistory,false);
 a.deepEqual(reads.map(k=>k.split("/").pop()),["314.json","313.json","312.json","311.json","310.json"]);
});

test("short archive-only pools never select an empty cohort or exceed the game cap",async()=>{
 const targets=[make(0).target,make(1).target,make(2).target],calls=[];
 const archive={read:async k=>{calls.push(k);return null;}},events=[{sport:"NBA",startAt:"2026-12-21T23:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}];
 const opts={targets:()=>targets,store:async()=>{throw Error("unexpected write");},protectedWindow:()=>false,archiveOnly:true,maxGames:2};
 for(let i=0;i<2;i++){
  calls.length=0;const clock=()=>new Date(Date.parse(at)+i*3600000).toISOString();
  const r=await F.run(archive,events,{...opts,clock});a.equal(r.starterCohortCount,2);a.ok(r.candidateGames>=1&&r.candidateGames<=2);a.equal(calls.length,r.candidateGames);a.equal(r.paidRequests,0);
 }
 calls.length=0;
 const q=await F.run(archive,events,{...opts,clock:()=>at,protectedWindow:()=>true});
 a.equal(q.status,"protected_window_skip");a.equal(calls.length,0);
});

test("same-cap selection balances each club's newest verified candidate history, never prioritizes stale over recent within a club",()=>{
 const mk=(gameId,home,away,age)=>({gameId:String(gameId),home,away,startAt:new Date(Date.UTC(2026,11,20)-age*86400000).toISOString()});
 const ts=[...Array.from({length:12},(_,i)=>mk(i+1,"BOS","NYK",i+1)),...Array.from({length:10},(_,i)=>mk(i+20,"LAL","DEN",i+10))].sort((a,b)=>Date.parse(b.startAt)-Date.parse(a.startAt));
 const selected=F.balanceTargets(ts,new Set(["BOS","NYK","LAL","DEN"]),new Set(),10);
 const first=selected.slice(0,10);a.equal(first.filter(t=>t.home==="BOS").length,5);a.equal(first.filter(t=>t.home==="LAL").length,5);
 a.deepEqual(first.filter(t=>t.home==="LAL").map(t=>t.gameId),["20","21","22","23","24"]);
 a.equal(new Set(selected.map(t=>t.gameId)).size,ts.length);
 const priority=F.balanceTargets(ts,new Set(["BOS","NYK","LAL","DEN"]),new Set(["BOS","NYK"]),10);
 a.ok(priority.slice(0,10).every(t=>t.home==="BOS"));
});

test("bounded archive intake yields four genuine fixture team foul-rate receipts instead of starving older slate clubs",async()=>{
 const entries=Array.from({length:22},(_,i)=>{
  const {target:t,d}=make(0),far=i>=12;
  t.gameId=d.gameId=String(500+i);
  t.startAt=d.startAt=new Date(Date.UTC(2026,11,19)-(far?12+(i-12):i)*86400000).toISOString();
  d.observedAt=new Date(Date.parse(t.startAt)+4*3600000).toISOString();
  if(far){
   t.home=d.home=d.teams.home.team="LAL";t.away=d.away=d.teams.away.team="DEN";
   d.players[0].team="LAL";d.players[0].playerId="3";d.players[1].team="DEN";d.players[1].playerId="4";
   t.doc.rows[0].team="LAL";t.doc.rows[0].playerId="3";t.doc.rows[1].team="DEN";t.doc.rows[1].playerId="4";
  }
  return {target:t,d};
 });
 const mem=new Map(),base="morning/nba-espn-history-v1";
 for(const {target:t,d} of entries){const raw=Buffer.from(JSON.stringify(d)),k=base+"/games/"+t.startAt.slice(0,7)+"/"+t.gameId+"-"+createHash("sha256").update(raw).digest("hex").slice(0,16)+".json";mem.set(k,raw);mem.set(base+"/done/"+t.gameId+".json",Buffer.from(JSON.stringify({gameId:t.gameId,key:k,players:2})));}
 const archive={read:async k=>mem.get(k)??null,putIfAbsent:async(k,v)=>{if(mem.has(k))return false;mem.set(k,v);return true;}};
 const events=[["BOS","NYK"],["LAL","DEN"]].map(teams=>({sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:teams.map(code=>({code}))}));
 const r=await F.run(archive,events,{maxGames:10,clock:()=>at,targets:()=>entries.map(x=>x.target),store:async(a,k,b)=>mem.set(k,b),protectedWindow:()=>false});
 a.equal(r.status,"research_receipt_readback_verified");a.equal(r.candidateGames,10);a.equal(r.readbackGames,10);a.equal(r.indexedTeams,4);a.equal(r.requests,0);a.equal(r.paidRequests,0);
 for(const team of ["BOS","NYK","LAL","DEN"]){const p=await F.readTeam(archive,team,"2026-12-20T22:10:00Z");a.equal(p.rates[0].games,5);a.equal(p.rates[0].foulsDrawnPer36,null);a.equal(p.modelApproved,false);}
});

test("archive-only minute replay separates possible legacy rounding from material and exact-source conflicts",async()=>{
 const entries=Array.from({length:4},(_,i)=>make(i)),base="morning/nba-espn-history-v1",mem=new Map();
 // Original collector parsed 30:01. Its former rounded receipt could not
 // preserve the accepted 1-minute boundary; never reconstruct the missing source value.
 for(const {target,d} of entries){target.doc.rows[0].minutes=29+1/60;d.players[0].minutes=30.02;}
 entries[1].d.players[0].minutes=32;
 entries[2].target.doc.rows[0].minutes=29;
 entries[2].d.players[0].sourceMinutesUnrounded=30+1/60;
 entries[3].d.players[0].sourceMinutesUnrounded=30+1/60;
 for(const {target:t,d} of entries){const raw=Buffer.from(JSON.stringify(d)),h=createHash("sha256").update(raw).digest("hex").slice(0,16),key=base+"/games/2026-12/"+t.gameId+"-"+h+".json";mem.set(key,raw);mem.set(base+"/done/"+t.gameId+".json",Buffer.from(JSON.stringify({gameId:t.gameId,key,players:2})));}
 const archive={read:async k=>mem.get(k)??null,putIfAbsent:async()=>{throw Error("unexpected write")}};
 const r=await F.run(archive,[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}],{clock:()=>at,targets:()=>entries.map(x=>x.target),store:async()=>{throw Error("unexpected write")},protectedWindow:()=>false});
 a.equal(r.readbackGames,1);a.equal(r.playerGames,2);a.equal(r.invalid.foul_player_identity_minutes_mismatch,3);
 a.deepEqual(r.minuteReplayDetails,{legacy_rounding_boundary_possible:1,legacy_difference_exceeds_rounding:1,exact_source_outside_tolerance:1});
 a.equal(r.requests,0);a.equal(r.paidRequests,0);
});
