"use strict";
const {test}=require('node:test'),a=require('node:assert/strict'),A=require('../scripts/audit-nhl-shot-quality-context.cjs');
const t='2026-12-21T12:00:00Z';
const clock=()=>t,digest='a'.repeat(64);
function game(i,opts={}){
 const startAt=new Date(Date.UTC(2026,10,1+i)).toISOString(),eventId='202602'+String(i).padStart(4,'0');
 const g={kind:'nhl_official_shot_quality_research_v1',eventId,startAt,readbackAt:'2026-12-21T08:00:00Z',boxDigest:digest,pbpDigest:digest,ppDigest:digest,completeCoordinates:true,completeAttempts:true,roster:[{id:10,team:1,unblocked:2,blocked:1,missed:1},{id:11,team:1,unblocked:0,blocked:0,missed:0},{id:20,team:2,unblocked:1,blocked:0,missed:0}],teams:[{id:1,code:'BOS'},{id:2,code:'TOR'}],shots:[{playerId:10,highDangerGeometry:true},{playerId:10,highDangerGeometry:false},{playerId:20,highDangerGeometry:true}],...opts};return g;
}
function fixture(n=5){const values=Array.from({length:n},(_,i)=>game(i)),m=new Map(),arc={read:async k=>m.get(k),putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,v);return true;}},store=async(a,k,v)=>m.set(k,v),read=async(a,gs)=>values.filter(v=>gs.some(g=>v.eventId===g.eventId));return {values,m,arc,store,read};}
test('strict deduplicated scope suppresses conflicting clock/team identities and future games',()=>{const g=game(0);const x=A.scope([g,{...g,startAt:new Date(Date.parse(g.startAt)+1000).toISOString()},game(1),game(1),game(2,{startAt:'2027-01-01T00:00:00Z'})],t);a.equal(x.conflicts,1);a.equal(x.games.length,1);a.equal(x.games[0].eventId,game(1).eventId);});
test('observed historical shots and opponent defense are rates only; no retrospective xG leakage',()=>{let gs=Array.from({length:5},(_,i)=>game(i)),x=A.summarize(gs,t);a.equal(x.summary.completeGames,5);a.equal(x.summary.heldoutGames,0);a.equal(x.summary.geometricHighDangerAttempts,10);a.equal(x.summary.chronologicalXgProfiles,0);a.equal(x.profiles.find(p=>p.playerId==='10').unblockedPerGame,2);a.equal(x.profiles.find(p=>p.playerId==='11').unblockedPerGame,0);a.equal(x.profiles.find(p=>p.playerId==='10').chronologicalXgPerGame,null);a.equal(x.defense.find(p=>p.teamId===2).allowedUnblockedPerGame,2);gs[0].completeAttempts=false;x=A.summarize(gs,t);a.equal(x.summary.completeGames,4);a.equal(x.profiles.length,0);});
test('only source-verified prior archive evidence with five complete appearances produces restricted profile and receipt',async()=>{const f=fixture(),r=await A.run(f.arc,f.values,{clock,store:f.store,read:f.read});a.equal(r.status,'research_profile_readback_verified');a.equal(r.readbackGames,5);a.equal(r.requests,0);a.equal(r.modelApproved,false);a.equal(f.m.size,3);const body=[...f.m.values()].map(x=>JSON.parse(x)).find(x=>x.kind.endsWith('profiles_v1'));a.equal(body.profiles.length,3);a.equal(body.sources.length,5);a.equal(body.modelApproved,false);a.equal(r.profiles,undefined);});
test('partial budget, corrupt archives and held games never publish misleading profiles',async()=>{const f=fixture(6);let r=await A.run(f.arc,f.values,{clock,store:f.store,read:f.read,maxGames:5});a.equal(r.status,'archive_scan_partial');a.equal(r.unscannedGames,1);a.equal(f.m.size,0);r=await A.run(f.arc,f.values,{clock,store:f.store,read:async(a,gs)=>{if(gs[0].eventId===f.values[5].eventId)throw Error('shot_packet_digest');return f.read(a,gs);}});a.equal(r.status,'archive_scan_partial');a.equal(r.invalid.shot_packet_digest,1);a.equal(f.m.size,0);r=await A.run(f.arc,f.values,{clock,store:f.store,read:f.read,protectedWindow:()=>true});a.equal(r.status,'protected_window_skip');a.equal(r.inspectedGames,0);});
test('genuine heldout shots require prior archived reads and are compared to a league rate',()=>{const gs=Array.from({length:30},(_,i)=>{const g=game(i),readbackAt=new Date(Date.parse(g.startAt)+4*3600000).toISOString();return {...g,readbackAt,shots:Array.from({length:100},(_,j)=>({playerId:10,goal:j%10===0?1:0,goalieId:21,distance:j%2?30:10,angle:0,highDangerGeometry:j%2===0}))};});const g=game(31,{startAt:'2026-12-05T00:00:00Z',readbackAt:'2026-12-05T05:00:00Z',shots:[{playerId:10,goal:1,goalieId:21,distance:10,angle:0,highDangerGeometry:true}]});const x=A.summarize([...gs,g],t);a.equal(x.summary.heldoutGames,1);a.equal(x.summary.heldoutShots,1);a.ok(Number.isFinite(x.summary.brier));a.ok(Number.isFinite(x.summary.leagueRateBrier));a.equal(x.summary.chronologicalXgProfiles,0);});

test('profile index is discoverable only after its true availability and expires; corrupted source fails closed',async()=>{const f=fixture(),r=await A.run(f.arc,f.values,{clock,store:f.store,read:f.read});a.equal(r.indexed,true);a.equal(await A.readProfiles(f.arc,t),null);const p=await A.readProfiles(f.arc,'2026-12-21T12:10:00Z');a.equal(p.profiles.length,3);a.equal(p.teams.find(t=>t.teamId===1).team,'BOS');a.equal(await A.readProfiles(f.arc,'2026-12-22T13:10:00Z'),null);const k=[...f.m.keys()].find(k=>k.endsWith(r.digest+'.json'));f.m.set(k,Buffer.from('{}'));await a.rejects(A.readProfiles(f.arc,'2026-12-21T12:10:00Z'),/shot_profile_digest/);});

test("full production-sized scope is scanned without weakening profile or corruption gates",async()=>{
 const f=fixture(5),scope=Array.from({length:278},(_,i)=>game(i,{startAt:new Date(Date.UTC(2026,10,1)+i*3600000).toISOString()}));
 const r=await A.run(f.arc,scope,{clock,store:f.store,read:f.read});
 a.equal(r.candidateGames,278);a.equal(r.inspectedGames,278);a.equal(r.unscannedGames,0);a.equal(r.unavailableGames,273);a.equal(r.readbackGames,5);a.equal(r.status,"research_profile_readback_verified");a.equal(r.modelApproved,false);
});

test("exact 36-skater final game receipts provide a separate recent team defense sample, not a season standings substitute",async()=>{
 const f=fixture(36);
 f.values=f.values.map((g,i)=>{
  const [home,away]=i<6?[{id:1,code:"BOS"},{id:3,code:"BUF"}]:i<12?[{id:2,code:"TOR"},{id:4,code:"NYR"}]:[{id:3,code:"BUF"},{id:4,code:"NYR"}];
  const teams=[{...home,goals:2},{...away,goals:1}],roster=teams.flatMap((team,j)=>Array.from({length:18},(_,k)=>({id:j*100+k+1,team:team.id,goals:k===0?team.goals:0,actualGoals:k===0?team.goals:0,sog:k<3?3:1,actualSog:k<3?3:1,unblocked:3,blocked:0,missed:0})));
  return {...g,startAt:new Date(Date.UTC(2026,10,10+i)).toISOString(),teams,roster,shots:[]};
 });
 const read=async(a,gs)=>f.values.filter(v=>gs.some(g=>v.eventId===g.eventId));
 const r=await A.run(f.arc,f.values,{clock,store:f.store,read});
 a.equal(r.status,"research_profile_readback_verified");
 const p=await A.readProfiles(f.arc,"2026-12-21T12:10:00Z");
 a.equal(p.teamMatchupGames.length,36);
 a.equal(p.teamMatchupGames[0].teams[0].sog,24);
 const T=require("../src/nhl-reconciled-team-matchup.cjs"),at="2026-12-21T12:10:00Z",startAt="2026-12-21T23:00:00Z",o={sport:"NHL",market:"sog",period:"full_game",playerId:"1",eventId:"2026020999",team:"BOS",opponent:"TOR",line:2.5,startAt};
 const past=Array.from({length:8},(_,i)=>({sport:"NHL",market:"sog",playerId:"1",eventId:"old"+i,value:3,officialFinal:true,startAt:"2026-12-01T20:00:00Z",availableAt:"2026-12-02T02:00:00Z"}));
 const current={sport:"NHL",eventId:o.eventId,startAt,observedAt:t,teams:[{code:"BOS"},{code:"TOR"}],roster:[{playerId:"1",team:"BOS"}],identityProofs:[digest,"b".repeat(64)]};
 const look=T.prepare(p,at,past,[current]),score=look(o);
 a.equal(score.revision,T.REV);a.equal(score.scope,T.SCOPE);a.equal(score.ownGames,6);a.equal(score.opponentGames,6);a.equal(score.referenceGames,24);
 a.equal(score.researchOnly,true);a.equal(score.approved,false);a.equal(look({...o,market:"assists"}),null);a.equal(look({...o,opponent:"BUF"}),null);
 a.equal(T.prepare(p,at,past,[current,{...current,startAt:"2026-12-22T01:00:00Z"}])(o),null);
 a.equal(T.prepare({...p,teamMatchupGames:undefined},at,past,[current])(o),null);
 const {candidate,archivedCandidate,historyIndex}=require("../src/model-parity-context.cjs"),mass={higher:.5,lower:.5,tie:0};
 const input={...o,tier:"standard",asOf:at,probability:mass,estimatedOutcomeMass:mass,teamMatchupShadow:score},index=historyIndex(past,at);
 a.equal(candidate(input,index,at).verifiedSpecialists.length,0);
 a.equal(archivedCandidate(input,index,at).verifiedSpecialists[0]?.revision,T.REV);
 const actual={...input,offerId:"goblin-1",tier:"goblin"},board={sport:"NHL",date:"2026-12-21",observedAt:at};
 const r2=await require("../scripts/archived-all-tier-context.cjs").attach(f.arc,board,[actual],[current],past);
 a.equal(r2.features.nhlReconciledTeamMatchup,1);
 a.equal(actual.archivedContextShadow.verifiedSpecialists[0].revision,T.REV);
 a.deepEqual(actual.estimatedOutcomeMass,mass);
 const threshold={...o,nativeEventId:o.eventId,nativePlayerId:o.playerId,identityEvidenceAt:t,identityEvidenceAfterCapture:false,statLine:o.line,historyContext:{},shadowProbability:mass};
 const r3=await require("../scripts/odds-dfs-context-features.cjs").attach(f.arc,board,[threshold],[current],past);
 a.equal(r3.nhlReconciledTeamMatchup,1);
 a.equal(threshold.independentContext.teamMatchup.revision,T.REV);
 a.equal(threshold.archivedContextShadow.originalOfferVerified,false);
 const bad={...f.values[0],roster:f.values[0].roster.slice(1)};
 a.equal(A.summarize([bad],t).teamMatchupGames.length,0);
});

test("archive profile reports retrospective xG separately from genuine pregame validation; shootout scoreboard is not team matchup evidence",()=>{
 const gs=Array.from({length:31},(_,i)=>{const g=game(i,{startAt:new Date(Date.UTC(2026,10,1+i)).toISOString()});return {...g,shots:Array.from({length:100},(_,j)=>({playerId:10,goal:j%10===0?1:0,goalieId:21,distance:j%2?30:10,angle:0,highDangerGeometry:j%2===0}))};});
 const x=A.summarize(gs,t);
 a.equal(x.summary.heldoutGames,0);a.equal(x.summary.chronologicalXgProfiles,0);a.equal(x.summary.retrospectiveShotQuality.testGames,1);a.equal(x.summary.retrospectiveShotQuality.testShots,100);a.equal(x.summary.retrospectiveShotQuality.prospective,false);a.equal(x.summary.retrospectiveShotQuality.modelApproved,false);
 const T=require("../src/nhl-reconciled-team-matchup.cjs"),g=gs[0],teams=[{id:1,code:"BOS",goals:2},{id:2,code:"TOR",goals:1}],roster=teams.flatMap((tm,j)=>Array.from({length:18},(_,k)=>({id:j*100+k+1,team:tm.id,goals:k===0?1:0,actualGoals:k===0?1:0,sog:1,actualSog:1})));
 a.equal(T.gameTotals({...g,shootout:true,teams,roster}),null);
});

test("bounded discovery retains distinct intact profiles and rejects older corruption",async()=>{
 const f=fixture(),first=await A.run(f.arc,f.values,{clock,store:f.store,read:f.read});
 const later=()=>new Date(Date.parse(clock())+3600000).toISOString(),second=await A.run(f.arc,f.values,{clock:later,store:f.store,read:f.read});
 const at=new Date(Date.parse(clock())+3660000).toISOString();
 const packets=await A.readProfiles(f.arc,at,{maxPackets:3});
 a.deepEqual(packets.map(x=>x.digest),[second.digest,first.digest]);
 a.equal((await A.readProfiles(f.arc,at)).digest,second.digest);
 await a.rejects(A.readProfiles(f.arc,at,{maxPackets:4}),/shot_profile_packet_limit/);
 a.deepEqual(await A.readProfiles(f.arc,t,{maxPackets:3}),[]);
 const k=[...f.m.keys()].find(k=>k.endsWith(first.digest+".json"));f.m.set(k,Buffer.from("{}"));
 a.equal((await A.readProfiles(f.arc,at)).digest,second.digest);
 await a.rejects(A.readProfiles(f.arc,at,{maxPackets:3}),/shot_profile_digest/);
});

test("reconciled team goals and SOG survive missing geometry without admitting shot-quality profiles",async()=>{
 const f=fixture(24);
 f.values=f.values.map((g,i)=>{
  const teams=[{id:1,code:"BOS",goals:2},{id:2,code:"TOR",goals:1}];
  const roster=teams.flatMap((team,j)=>Array.from({length:18},(_,k)=>({id:j*100+k+1,team:team.id,goals:k===0?team.goals:0,actualGoals:k===0?team.goals:0,sog:k<3?3:1,actualSog:k<3?3:1,unblocked:3,blocked:0,missed:0})));
  return {...g,teams,roster,completeCoordinates:false,completeAttempts:false,shots:[]};
 });
 const read=async(a,gs)=>f.values.filter(v=>gs.some(g=>v.eventId===g.eventId));
 const x=A.summarize(f.values,t);
 a.equal(x.teamMatchupGames.length,24);
 a.equal(x.summary.teamMatchupOnlyGames,24);
 a.equal(x.summary.completeGames,0);
 a.equal(x.profiles.length,0);a.equal(x.defense.length,0);
 a.ok(x.source.every(s=>s.teamTotalsOnly===true));
 const r=await A.run(f.arc,f.values,{clock,store:f.store,read});
 a.equal(r.status,"research_profile_readback_verified");
 const p=await A.readProfiles(f.arc,"2026-12-21T12:10:00Z");
 a.equal(p.teamMatchupGames.length,24);a.equal(p.profiles.length,0);
 const bad={...f.values[0],roster:f.values[0].roster.map((row,i)=>i?row:{...row,actualSog:row.sog+1})};
 a.equal(A.summarize([bad],t).teamMatchupGames.length,0);
 a.equal(A.summarize([{...f.values[0],shootout:true}],t).teamMatchupGames.length,0);
});

test("chronological xG diagnoses missing prior fit, partial goalie evidence and insufficient player appearances separately",()=>{
 const prior=Array.from({length:30},(_,i)=>{const g=game(i,{startAt:new Date(Date.UTC(2026,9,1+i)).toISOString()});return {...g,readbackAt:new Date(Date.parse(g.startAt)+4*3600000).toISOString(),shots:Array.from({length:100},(_,j)=>({playerId:10,goal:j%10===0?1:0,goalieId:21,distance:j%2?30:10,angle:0,highDangerGeometry:j%2===0}))};});
 const later=(i,shots)=>game(30+i,{startAt:new Date(Date.UTC(2026,10,1+i)).toISOString(),shots});
 const shot={playerId:10,goal:1,goalieId:21,distance:10,angle:0,highDangerGeometry:true};
 const partial=later(0,[shot,{...shot,goalieId:null}]),full=later(1,[shot]),empty=later(2,[]);
 const x=A.summarize([...prior,partial,full,empty],t).summary;
 a.equal(x.chronologicalXgNoPriorFitGames,30);
 a.equal(x.chronologicalXgPartialGoalieGames,1);
 a.equal(x.chronologicalXgFullyScoredGames,1);
 a.equal(x.chronologicalXgNoScorableShotsGames,1);
 a.equal(x.chronologicalXgProfilesWith1To4Games,3);
 a.equal(x.chronologicalXgProfiles,0);
 a.equal(x.heldoutGames,2);
});

test("a clock-only scope cannot hide later conflicting independently supplied team scopes",()=>{
 const g=game(0),clockOnly={...g,teams:undefined},conflicting={...g,teams:[{id:1,code:"BOS"},{id:3,code:"BUF"}]};
 for(const ordered of [[clockOnly,g,conflicting],[g,clockOnly,conflicting],[conflicting,clockOnly,g],[clockOnly,conflicting,g]]){
  const x=A.scope(ordered,t);
  a.equal(x.conflicts,1);a.deepEqual(x.games,[]);
 }
 for(const ordered of [[clockOnly,g],[g,clockOnly]])a.deepEqual(A.scope(ordered,t).games[0].teams,g.teams);
});

test("mixed non-string event identities never enter the exact shot audit scope",()=>{
 const g=game(0),h=game(1);
 const x=A.scope([g,{...g,eventId:Number(g.eventId)},h,{...h,eventId:[h.eventId]}],t);
 a.equal(x.conflicts,0);a.deepEqual(x.games,[h,g]);
});

test("missing shots get a bounded candidate-only diagnostic, never a successful profile",async()=>{
 const f=fixture(5),scope=Array.from({length:24},(_,i)=>game(i));
 let calls=0;
 const inspectCandidate=async(a,g,day,at)=>{calls++;return calls===1?{status:"parser_rejected",reason:"shot_player_totals_sog_below_box"}:calls===2?{status:"parser_passed_no_receipt"}:{status:"candidate_missing"};};
 const r=await A.run(f.arc,scope,{clock,store:f.store,read:f.read,inspectCandidate});
 a.equal(r.readbackGames,5);a.equal(r.unavailableGames,19);a.equal(r.candidateAudit.inspectedGames,8);a.equal(calls,16);
 a.deepEqual(r.candidateAudit.statusCounts,{parser_rejected:1,parser_passed_no_receipt:1,candidate_missing:14});
 a.deepEqual(r.candidateAudit.rejectionReasons,{shot_player_totals_sog_below_box:1});a.equal(r.candidateAudit.unscannedMissingGames,11);
 a.equal(r.requests,0);a.equal(r.modelApproved,false);
 const payload=JSON.parse([...f.m.values()].find(x=>JSON.parse(x).kind==="restricted_nhl_shot_quality_prior_profiles_v1"));
 a.equal(payload.sources.length,5);
});

test("bounded candidate audit rotates across twelve missing receipts without repeating the same prefix every hour",async()=>{
 const f=fixture(5),scope=Array.from({length:17},(_,i)=>game(i));
 const union=new Set(),selections=[],diagnostics=[];
 for(const hour of [0,1]){
  const seen=new Set(),calls=[],at=new Date(Date.parse(t)+hour*3600000).toISOString();
  const r=await A.run(f.arc,scope,{clock:()=>at,store:f.store,read:f.read,inspectCandidate:async(a,g,day,asOf)=>{a;seen.add(g.eventId);calls.push(day);return {status:"candidate_missing"};}});
  a.equal(r.unavailableGames,12);a.equal(r.candidateAudit.inspectedGames,8);
  a.equal(calls.length,16);a.equal(seen.size,8);a.equal(r.candidateAudit.unscannedMissingGames,4);diagnostics.push(r.candidateAudit);
  selections.push(seen);for(const id of seen)union.add(id);
 }
 a.equal(union.size,12);a.notDeepEqual(selections[0],selections[1]);
 for(const d of diagnostics){a.equal(d.fullyInspectedGames,8);a.equal(d.claimDayProbes,16);}
});
test("candidate audit distinguishes a partly probed game when the time guard closes between UTC claim days",async()=>{
 const f=fixture(0),scope=[game(0),game(1)];let stopped=false,calls=0;
 const r=await A.run(f.arc,scope,{clock,store:f.store,read:f.read,protectedWindow:()=>stopped,inspectCandidate:async()=>{calls++;stopped=true;return {status:"candidate_missing"};}});
 a.equal(calls,1);a.equal(r.candidateAudit.inspectedGames,1);a.equal(r.candidateAudit.fullyInspectedGames,0);
 a.equal(r.candidateAudit.partiallyInspectedGames,1);a.equal(r.candidateAudit.claimDayProbes,1);a.equal(r.candidateAudit.unscannedMissingGames,1);a.equal(r.candidateAudit.notFullyInspectedMissingGames,2);
 a.equal(r.requests,0);a.equal(f.m.size,0);
});

test("a later same-hour profile with NEW verified game scope is discoverable without overwriting the earlier pointer",async()=>{
 const f=fixture(10),first=await A.run(f.arc,f.values.slice(0,5),{clock,store:f.store,read:f.read});
 const later=()=>'2026-12-21T12:10:00Z';
 const second=await A.run(f.arc,f.values.slice(5),{clock:later,store:f.store,read:f.read});
 a.equal(second.indexed,true);a.equal(second.indexDisposition,"same_hour_expanded_scope");
 a.deepEqual((await A.readProfiles(f.arc,'2026-12-21T12:09:59Z',{maxPackets:3})).map(p=>p.digest),[first.digest]);
 const packets=await A.readProfiles(f.arc,'2026-12-21T12:11:00Z',{maxPackets:3});
 a.deepEqual(packets.map(p=>p.digest),[second.digest,first.digest]);
 a.deepEqual(packets.map(p=>p.sources.length),[5,5]);
 // Keep the legacy single-packet consumer unchanged.
 a.equal((await A.readProfiles(f.arc,'2026-12-21T12:11:00Z')).digest,first.digest);
 const extras=[...f.m.keys()].filter(k=>k.endsWith("-extra.json"));a.equal(extras.length,1);
 const third=await A.run(f.arc,f.values,{clock:()=>'2026-12-21T12:20:00Z',store:f.store,read:f.read});
 a.equal(third.indexed,false);a.equal([...f.m.keys()].filter(k=>k.endsWith("-extra.json")).length,1);
 a.deepEqual((await A.readProfiles(f.arc,'2026-12-21T12:21:00Z',{maxPackets:3})).map(p=>p.digest),[second.digest,first.digest]);
});

test("same-hour duplicate scope does not consume the expansion slot; conflicting source proof holds",async()=>{
 const f=fixture(6),first=await A.run(f.arc,f.values.slice(0,5),{clock,store:f.store,read:f.read});
 const later=()=>'2026-12-21T12:10:00Z';
 const duplicate=await A.run(f.arc,f.values.slice(0,5),{clock:later,store:f.store,read:f.read});
 a.equal(duplicate.indexDisposition,"same_hour_scope_already_covered");a.equal(duplicate.indexed,false);
 a.equal([...f.m.keys()].filter(k=>k.endsWith("-extra.json")).length,0);
 const altered=f.values.map((g,i)=>i===0?{...g,pbpDigest:'b'.repeat(64)}:g);
 const conflict=await A.run(f.arc,altered,{clock:later,store:f.store,read:async(a,gs)=>altered.filter(v=>gs.some(g=>v.eventId===g.eventId))});
 a.equal(conflict.indexDisposition,"same_hour_source_conflict");a.equal(conflict.indexed,false);
 a.equal([...f.m.keys()].filter(k=>k.endsWith("-extra.json")).length,0);
 const expanded=await A.run(f.arc,f.values,{clock:later,store:f.store,read:f.read});
 a.equal(expanded.indexed,true);
 const p=await A.readProfiles(f.arc,'2026-12-21T12:11:00Z',{maxPackets:3});
 a.deepEqual(p.map(x=>x.digest),[expanded.digest,first.digest]);
 const k=[...f.m.keys()].find(k=>k.endsWith("-extra.json"));f.m.set(k,Buffer.from("{}"));
 await a.rejects(A.readProfiles(f.arc,'2026-12-21T12:11:00Z',{maxPackets:3}),/shot_profile_index_contract/);
});

test("multi-packet reader independently rejects a relabelled primary pointer as a same-hour expansion",async()=>{
 const f=fixture(),first=await A.run(f.arc,f.values,{clock,store:f.store,read:f.read});
 const k=[...f.m.keys()].find(k=>/index\/.+\.json$/.test(k)),extra=k.replace(/\.json$/,"-extra.json");
 const pointer=JSON.parse(f.m.get(k));pointer.indexAt="2026-12-21T12:10:00Z";
 f.m.set(extra,Buffer.from(JSON.stringify(pointer)));
 a.equal((await A.readProfiles(f.arc,"2026-12-21T12:11:00Z")).digest,first.digest);
 await a.rejects(A.readProfiles(f.arc,"2026-12-21T12:11:00Z",{maxPackets:3}),/shot_profile_extra_scope_contract/);
});


test("current archive cross-fit xG is separately stamped, uses only fully reconciled shots from earlier-day training, and is never historical pregame xG",()=>{
 const gs=Array.from({length:36},(_,i)=>game(i,{
  roster:[{id:10,team:1,unblocked:100,blocked:0,missed:0},{id:11,team:1,unblocked:0,blocked:0,missed:0},{id:20,team:2,unblocked:0,blocked:0,missed:0}],
  shots:Array.from({length:100},(_,j)=>({playerId:10,teamId:1,goal:j%10===0?1:0,goalieId:21,distance:j%2?30:10,angle:0,highDangerGeometry:j%2===0}))
 }));
 // Six later days, but the last has unresolved goalie attribution.
 gs[35].shots[0].goalieId=null;
 const x=A.summarize(gs,t),p=x.profiles.find(q=>q.playerId==="10"),z=x.profiles.find(q=>q.playerId==="11");
 a.equal(x.summary.chronologicalXgProfiles,0);
 a.equal(p.chronologicalXgPerGame,null);
 a.equal(x.summary.currentArchiveCrossFitXgFullyReconciledGames,5);
 a.equal(p.currentArchiveCrossFitXgResearch.games,5);
 a.equal(p.currentArchiveCrossFitXgResearch.sourceReadbackCutoff,t);
 a.equal(p.currentArchiveCrossFitXgResearch.historicalPregameEvidence,false);
 a.equal(p.currentArchiveCrossFitXgResearch.modelApproved,false);
 a.deepEqual(p.currentArchiveCrossFitXgResearch.eventIds,gs.slice(30,35).map(g=>g.eventId));
 a.ok(p.currentArchiveCrossFitXgResearch.xgPerGame>0);
 a.equal(z.currentArchiveCrossFitXgResearch.xgPerGame,0);
 // A receipt written after the current cutoff cannot supply a fifth game.
 gs[34].readbackAt="2026-12-22T00:00:00Z";
 a.equal(A.summarize(gs,t).profiles.find(q=>q.playerId==="10").currentArchiveCrossFitXgResearch,undefined);
});

test("current cross-fit research packet is readable only after actual archive publication",async()=>{
 const f=fixture(35);
 f.values.splice(0,f.values.length,...Array.from({length:35},(_,i)=>game(i,{
  roster:[{id:10,team:1,unblocked:100,blocked:0,missed:0},{id:11,team:1,unblocked:0,blocked:0,missed:0},{id:20,team:2,unblocked:0,blocked:0,missed:0}],
  shots:Array.from({length:100},(_,j)=>({playerId:10,teamId:1,goal:j%10===0?1:0,goalieId:21,distance:j%2?30:10,angle:0,highDangerGeometry:j%2===0}))
 })));
 const written=await A.run(f.arc,f.values,{clock,store:f.store,read:f.read});
 a.ok(written.digest);
 a.equal(await A.readProfiles(f.arc,t),null);
 const p=await A.readProfiles(f.arc,"2026-12-21T12:01:00Z");
 a.equal(p.digest,written.digest);
 a.equal(p.profiles.find(x=>x.playerId==="10").currentArchiveCrossFitXgResearch.games,5);
 a.equal(p.profiles.find(x=>x.playerId==="10").chronologicalXgPerGame,null);
});
