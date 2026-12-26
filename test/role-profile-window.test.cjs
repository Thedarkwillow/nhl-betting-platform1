"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),S=require("../src/role-profile-window.cjs");
const PP=require("../scripts/collect-nhl-power-play-workload.cjs"),N=require("../scripts/nhl-pp-final-schedule.cjs"),{createHash}=require("node:crypto");
const at="2026-12-22T03:00:00Z",clock=Date.parse(at),e=(sport,h)=>({sport,startAt:new Date(clock+h*3600000).toISOString(),observedAt:"2026-12-22T02:50:00Z",teams:[{code:"BOS"},{code:"TOR"}]});
test("no near games still prepares only the next verified slate within 24h; never makes distant NFL live",()=>{
 const events=[e("NBA",20),e("NBA",22),e("NBA",30),e("NHL",17),e("NHL",23),e("NFL",17),e("NBA",-.5),{...e("NHL",19),observedAt:"2026-12-22T04:00:00Z"}];
 const q=S.scopes(events,clock);a.equal(q.near.length,0);a.equal(q.history.NBA.mode,"archive_only");a.equal(q.history.NBA.events.length,2);a.equal(q.history.NHL.events.length,2);
});
test("near-game collection retains original six-hour scope; no added tomorrow live calls",()=>{
 const q=S.scopes([e("NBA",1),e("NBA",21),e("NHL",23),e("NFL",4)],clock);
 a.equal(q.near.length,2);a.equal(q.history.NBA.mode,"near_game");a.equal(q.history.NBA.events.length,1);a.equal(q.history.NHL.mode,"archive_only");
});
test("NHL existing archive selectors default to six hours; only explicit archive mode admits next-day teams",async()=>{
 const event=e("NHL",20),digest="a".repeat(64),startAt="2026-12-14T00:00:00Z",eventId="2026020123";
 const rp={packetSha256:digest,readbackAt:"2026-12-22T02:00:00Z",rows:Array.from({length:36},(_,i)=>({eventId,startAt,team:i<18?"BOS":"TOR",opponent:i<18?"TOR":"BOS",playerId:String(i+1),minutes:15}))};
 a.equal(PP.eligible(rp,[event],at).length,0);a.equal(PP.eligible(rp,[event],at,{lookaheadHours:24}).length,1);a.throws(()=>PP.eligible(rp,[event],at,{lookaheadHours:48}),/nhl_profile_lookahead/);
 const day=N.anchors(at)[1],k="morning/nhl-pp-workload-v1/schedules/"+day,raw=Buffer.from(JSON.stringify({gameWeek:[{games:[{id:Number(eventId),startTimeUTC:startAt,gameState:"OFF",awayTeam:{abbrev:"BOS"},homeTeam:{abbrev:"TOR"}}]}]})),hash=createHash("sha256").update(raw).digest("hex");
 const arc={read:async path=>path===k+"/receipt.json"?Buffer.from(JSON.stringify({kind:"nhl_pp_official_schedule_receipt_v1",digest:hash,observedAt:"2026-12-20T02:00:00Z",readbackAt:"2026-12-20T02:01:00Z"})):path===k+"/"+hash+".json"?raw:null};
 a.equal((await N.read(arc,[event],at)).length,0);a.equal((await N.read(arc,[event],at,{lookaheadHours:24})).length,1);
});

test("only explicitly enabled early NBA injury scope invokes PropLine when no game is near",()=>{
 const nba=S.scopes([e("NBA",15),e("NHL",17),e("NFL",18)],clock);
 a.equal(nba.near.length,0);
 a.equal(S.propLinePlan(nba,false),null);
 a.deepEqual(S.propLinePlan(nba,true),{earlyNBAInjuriesOnly:true,includeInjuries:true,includeOdds:false,includeShotZones:false});
 a.equal(S.propLinePlan(S.scopes([e("NBA",25),e("NHL",15),e("NFL",17)],clock),true),null);
 a.equal(S.propLinePlan(S.scopes([e("NBA",15),e("NFL",3)],clock),true).includeOdds,undefined);
 a.deepEqual(S.propLinePlan(S.scopes([e("NBA",3)],clock),false),{});
});

test("time-sensitive current source runs before historical profile scan can consume the pregame window",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const tick=clock,events=[e("NBA",17/60),e("NFL",3)],calls=[];
 let t=tick;
 const deps={
  "./morning-board-identity-join.cjs":{},
  "./challenger-pregame-snapshot.cjs":{protectedWindow:()=>false},
  "./current-independent-identity.cjs":{read:async()=>({events})},
  "../src/role-profile-window.cjs":S,
  "./collect-nfl-lineup-role-evidence.cjs":{run:async()=>{calls.push("nflRole");return {status:"fixture"};}},
  "./collect-nfl-position-snaps.cjs":{collect:async()=>{calls.push("nflSnaps");t+=60*1000;return {status:"fixture"};}},
  "./research-nba-reconciled-fouls.cjs":{run:async()=>{calls.push("nbaFouls");t+=3*60*1000;return {status:"fixture"};}},
  "./collect-propline-lineups.cjs":{collect:async(_,opts)=>{
    calls.push("propLine");
    return {status:Date.parse(events[0].startAt)-Date.parse(opts.clock())>900000?"eligible":"cutoff_elapsed"};
  }}
 };
 const module={exports:{}};
 const load=p=>{if(Object.hasOwn(deps,p))return deps[p];throw Error("unexpected fixture dependency "+p);};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../scripts/collect-role-source-context.cjs"),"utf8"),{module,require:load,Date,Buffer,process:{env:{PROPLINE_INJURIES:"1"}}});
 const result=await module.exports.run({}, {clock:()=>t});
 a.equal(result.propLine.status,"eligible");
 a.deepEqual(calls,["nflRole","propLine","nflSnaps","nbaFouls"]);
});

test("source plan distinguishes missing immutable receipts, no verified upcoming games, and verified games beyond collection windows",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 async function run(events,digests){
  const deps={"./morning-board-identity-join.cjs":{},"./challenger-pregame-snapshot.cjs":{protectedWindow:()=>false},"./current-independent-identity.cjs":{read:async()=>({events,digests})},"../src/role-profile-window.cjs":S};
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../scripts/collect-role-source-context.cjs"),"utf8"),{module,require:p=>{if(Object.hasOwn(deps,p))return deps[p];throw Error("unexpected provider access "+p);},Date,Buffer,process:{env:{PROPLINE_INJURIES:"1"}}});
  return module.exports.run({}, {clock:()=>clock});
 }
 const missing=await run([],[]);a.equal(missing.scopeDiagnostics.reason,"no_current_identity_receipt");
 const empty=await run([],["a".repeat(64)]);a.equal(empty.scopeDiagnostics.reason,"no_verified_upcoming_in_current_receipts");
 const distant=await run([e("NBA",30),e("NHL",26),e("NFL",17)],["a".repeat(64)]);
 a.equal(distant.status,"no_verified_upcoming_events");
 a.equal(distant.scopeDiagnostics.reason,"verified_games_outside_collection_scope");
 a.equal(distant.scopeDiagnostics.identityReceiptCount,1);
 for(const sport of ["NBA","NHL","NFL"]){const d=distant.scopeDiagnostics.bySport[sport];a.equal(d.verifiedUpcomingGames,1);a.equal(d.nearGameEligible,0);a.equal(d.archiveOnlyEligible,0);a.equal(d.outsideCollectionScope,1);}
 a.equal(distant.paidRequests,0);
 a.equal(JSON.stringify(distant).includes("a".repeat(64)),false);
});
test("mixed near-game and archive-only scopes count each verified event once and leave later games outside",()=>{
 const events=[e("NBA",3),e("NBA",20),e("NHL",17),e("NHL",24),e("NFL",4),e("NFL",17),e("NBA",-1),{...e("NHL",10),observedAt:"2026-12-22T04:00:00Z"}];
 const q=S.diagnostics(events,["a".repeat(64),"a".repeat(64)],clock);
 a.equal(q.identityReceiptCount,1);a.equal(q.reason,"verified_collection_scope_available");
 a.deepEqual(q.bySport,{
  NBA:{verifiedUpcomingGames:2,nearGameEligible:1,archiveOnlyEligible:0,outsideCollectionScope:1},
  NHL:{verifiedUpcomingGames:2,nearGameEligible:0,archiveOnlyEligible:2,outsideCollectionScope:0},
  NFL:{verifiedUpcomingGames:2,nearGameEligible:1,archiveOnlyEligible:0,outsideCollectionScope:1}
 });
});


test("archive-only preparation includes later verified games within 24 hours without widening live windows",()=>{
 const q=S.scopes([e("NBA",10),e("NBA",18),e("NBA",24),e("NBA",24.1),e("NHL",10),e("NHL",18),e("NFL",19),
   {...e("NBA",14),observedAt:"2026-12-22T04:00:00Z"}],clock);
 a.equal(q.near.length,0);
 a.deepEqual(q.history.NBA.events.map(x=>Date.parse(x.startAt)-clock),[10,18,24].map(h=>h*3600000));
 a.equal(q.history.NHL.events.length,2);
 a.deepEqual(S.propLinePlan(q,true),{earlyNBAInjuriesOnly:true,includeInjuries:true,includeOdds:false,includeShotZones:false});
 a.equal(S.diagnostics([e("NBA",10),e("NBA",18),e("NBA",24),e("NBA",25)],[],clock).bySport.NBA.archiveOnlyEligible,3);
 const near=S.scopes([e("NBA",1),e("NBA",10),e("NBA",18)],clock);
 a.equal(near.history.NBA.events.length,1);a.equal(near.near.length,1);
});

test("archive-only NHL role run claims PP reuse separately from shot research without calling live collectors",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path"),events=[e("NHL",17)],calls=[],keys=new Set(),archive={putIfAbsent:async k=>{if(keys.has(k))return false;keys.add(k);return true;}};
 const deps={
  "./morning-board-identity-join.cjs":{},"./challenger-pregame-snapshot.cjs":{protectedWindow:()=>false},
  "./current-independent-identity.cjs":{read:async()=>({events,digests:["a".repeat(64)]})},"../src/role-profile-window.cjs":S,
  "./collect-nhl-power-play-workload.cjs":{prewarmRetained:async(arc,rp,ev,opts)=>{calls.push("pp");a.equal(arc,archive);a.equal(ev.length,1);a.equal(Date.parse(opts.clock()),clock);return {status:"archive_only_pp_workload_reuse",requests:0,readbackGames:1};},candidateScope:async()=>{calls.push("shot");return {games:[{}],heldIds:new Set(),identityConflictIds:0};}},
  "./morning-court-ice-role-shadow.cjs":{readPacket:async()=>{calls.push("read");return {};}},
  "./nhl-pp-final-schedule.cjs":{read:async()=>[]},
  "./audit-nhl-shot-quality-context.cjs":{run:async()=>({status:"research_receipt_readback_verified",requests:0})}
 };
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../scripts/collect-role-source-context.cjs"),"utf8"),{module,require:p=>{if(Object.hasOwn(deps,p))return deps[p];throw Error("unexpected live provider "+p);},Date,Buffer,process:{env:{PROPLINE_INJURIES:"1"}}});
 const first=await module.exports.run(archive,{clock:()=>clock});
 a.equal(first.nhlPowerPlayPrewarm.readbackGames,1);a.equal(first.nhlPowerPlayPrewarm.requests,0);a.equal(first.nhlShotQualityResearch.requests,0);a.deepEqual(calls,["read","pp","shot"]);
 a.equal(keys.size,2);a.ok([...keys].some(k=>k.endsWith("/NHL-pp-reuse.json")));a.ok([...keys].some(k=>k.endsWith("/NHL.json")));
 const repeat=await module.exports.run(archive,{clock:()=>clock});
 a.equal(repeat.nhlPowerPlayPrewarm.status,"archive_only_hour_already_claimed");a.equal(repeat.nhlShotQualityResearch.status,"archive_only_hour_already_claimed");a.deepEqual(calls,["read","pp","shot"]);
});


test("mixed NBA historical prewarm uses spare capacity once per UTC hour without expanding live scope",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const far={...e("NBA",20),teams:[{code:"NYK"},{code:"LAL"}]},events=[e("NBA",1),far,e("NBA",25),{...e("NBA",18),observedAt:"2026-12-22T04:00:00Z"}];
 const calls=[],keys=new Set(),archive={putIfAbsent:async k=>{if(keys.has(k))return false;keys.add(k);return true;}};
 const deps={"./morning-board-identity-join.cjs":{},"./challenger-pregame-snapshot.cjs":{protectedWindow:()=>false},
 "./current-independent-identity.cjs":{read:async()=>({events})},"../src/role-profile-window.cjs":S,
 "./collect-propline-lineups.cjs":{collect:async(_,opts)=>{calls.push(["live",opts.earlyNBAInjuriesOnly]);return {};}},
 "./research-nba-reconciled-fouls.cjs":{run:async(_,ev,opts)=>{calls.push(["history",ev.map(e=>e.startAt),opts.priorityTeams]);return {status:"fixture"};}}};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../scripts/collect-role-source-context.cjs"),"utf8"),{module,require:p=>{if(Object.hasOwn(deps,p))return deps[p];throw Error("unexpected provider "+p);},Date,Buffer,process:{env:{PROPLINE_INJURIES:"1"}}});
 const first=await module.exports.run(archive,{clock:()=>clock});
 a.equal(first.eligibleNearGames,1);a.equal(first.mixedNBAHistoricalEligible,1);a.equal(first.mixedNBAHistoricalExpanded,true);
 a.deepEqual(calls,[["live",undefined],["history",[events[0].startAt,far.startAt],["BOS","TOR"]]]);
 a.equal(keys.size,1);a.ok([...keys][0].endsWith("/NBA.json"));
 const repeat=await module.exports.run(archive,{clock:()=>clock});
 a.equal(repeat.mixedNBAHistoricalExpanded,false);
 a.deepEqual(calls.slice(2),[["live",undefined],["history",[events[0].startAt],undefined]]);
});


test("archive-only NHL preparation includes all verified 24h games through a gap without expanding live collection",()=>{
 const events=[e("NHL",10),e("NHL",18),e("NHL",24),e("NHL",24.1),{...e("NHL",20),observedAt:"2026-12-22T04:00:00Z"}];
 const q=S.scopes(events,clock);
 a.equal(q.near.length,0);
 a.deepEqual(q.history.NHL.events.map(x=>Date.parse(x.startAt)-clock),[10,18,24].map(h=>h*3600000));
 a.equal(S.diagnostics(events,[],clock).bySport.NHL.archiveOnlyEligible,3);
 a.equal(S.propLinePlan(q,true),null);
});

test("mixed NHL historical archive prewarm includes later teams without widening live PP or PBP requests",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
 const far={...e("NHL",20),teams:[{code:"NYR"},{code:"LAK"}]},events=[e("NHL",1),far,e("NHL",25),{...e("NHL",18),observedAt:"2026-12-22T04:00:00Z"}];
 let laterMode="normal";
 const calls=[],keys=new Set(),archive={putIfAbsent:async k=>{if(keys.has(k))return false;keys.add(k);return true;}};
 const deps={"./morning-board-identity-join.cjs":{},"./challenger-pregame-snapshot.cjs":{protectedWindow:()=>false},
 "./current-independent-identity.cjs":{read:async()=>({events})},"../src/role-profile-window.cjs":S,
 "./collect-propline-lineups.cjs":{collect:async()=>{calls.push(["live"]);return {};}},
 "./morning-court-ice-role-shadow.cjs":{readPacket:async()=>({})},
 "./collect-nhl-power-play-workload.cjs":{
  collect:async(_,rp,ev)=>{calls.push(["pp-live",ev.length]);return {};},
  candidateScope:async(_,rp,ev,at,opts={})=>{
   const q=games=>({games,heldIds:new Set(),identityConflictIds:0});
   if(opts.lookaheadHours!==24)return q([{eventId:"near"}]);
   if(laterMode==="read_failed")throw Error("archive_read_failed");
   if(laterMode==="too_large")return q(Array.from({length:513},(_,i)=>({eventId:"far"+i})));
   if(laterMode==="new_conflict")return {games:Array.from({length:513},(_,i)=>({eventId:"far"+i})),heldIds:new Set(["near"]),identityConflictIds:1};
   return q([{eventId:"near"},{eventId:"far"}]);},
  prewarmRetained:async(_,rp,ev)=>{calls.push(["pp-retained",Array.from(ev,x=>x.startAt)]);return {requests:0};}},
 "./nhl-pp-final-schedule.cjs":{read:async()=>[]},
 "./collect-nhl-shot-quality-context.cjs":{collect:async(_,gs)=>{calls.push(["pbp-live",Array.from(gs,x=>x.eventId)]);return {};}},
 "./audit-nhl-shot-quality-context.cjs":{run:async(_,gs)=>{calls.push(["history",Array.from(gs,x=>x.eventId)]);return {requests:0};}}};
 const module={exports:{}};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../scripts/collect-role-source-context.cjs"),"utf8"),{module,require:p=>{if(Object.hasOwn(deps,p))return deps[p];throw Error("unexpected provider "+p);},Date,Buffer,process:{env:{PROPLINE_INJURIES:"1"}}});
 const first=await module.exports.run(archive,{clock:()=>clock});
 a.equal(first.eligibleNearGames,1);a.equal(first.mixedNHLHistoricalEligible,1);a.equal(first.mixedNHLHistoricalExpanded,true);
 a.deepEqual(calls,[["live"],["pp-live",events.length],["pbp-live",["near"]],["pp-retained",[far.startAt]],["history",["near","far"]]]);
 a.equal(keys.size,2);a.ok([...keys].some(k=>k.endsWith("/NHL-pp-reuse.json")));a.ok([...keys].some(k=>k.endsWith("/NHL.json")));
 const repeat=await module.exports.run(archive,{clock:()=>clock});
 a.equal(repeat.mixedNHLHistoricalExpanded,false);
 a.deepEqual(calls.slice(5),[["live"],["pp-live",events.length],["pbp-live",["near"]],["history",["near"]]]);
 for(const [mode,status] of [["read_failed","source_readback_failed"],["too_large","archive_scope_over_existing_cap"]]){
   laterMode=mode;keys.clear();calls.length=0;
   const held=await module.exports.run(archive,{clock:()=>clock});
   a.equal(held.nhlShotQualityArchiveExpansion.status,status);
   a.equal(held.mixedNHLHistoricalExpanded,false);
   a.deepEqual(calls.at(-1),["history",["near"]]);
   a.deepEqual(calls.filter(x=>x[0]==="pbp-live"),[["pbp-live",["near"]]]);
 }
 laterMode="new_conflict";keys.clear();calls.length=0;
 const conflict=await module.exports.run(archive,{clock:()=>clock});
 a.equal(conflict.nhlShotQualityArchiveExpansion.status,"archive_scope_over_existing_cap");
 a.equal(conflict.nhlShotQualityArchiveExpansion.identityConflictIds,1);
 a.equal(calls.some(x=>x[0]==="history"),false);
 a.deepEqual(calls.filter(x=>x[0]==="pbp-live"),[["pbp-live",["near"]]]);
});

test("NBA historical cohort rotation is restricted to the existing archive-only hourly claim",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),path=require("node:path"),calls=[],keys=new Set();
 async function run(events){
  const deps={"./morning-board-identity-join.cjs":{},"./challenger-pregame-snapshot.cjs":{protectedWindow:()=>false},
   "./current-independent-identity.cjs":{read:async()=>({events})},"../src/role-profile-window.cjs":S,
   "./collect-propline-lineups.cjs":{collect:async()=>({status:"fixture"})},
   "./research-nba-reconciled-fouls.cjs":{run:async(_,ev,opts)=>{calls.push([opts.archiveOnly,ev.length]);return {status:"fixture"};}}};
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,"../scripts/collect-role-source-context.cjs"),"utf8"),{module,require:p=>{if(Object.hasOwn(deps,p))return deps[p];throw Error("unexpected source "+p);},Date,Buffer,process:{env:{}}});
  const archive={putIfAbsent:async k=>{if(keys.has(k))return false;keys.add(k);return true;}};
  return module.exports.run(archive,{clock:()=>clock});
 }
 await run([e("NBA",18)]);
 const repeat=await run([e("NBA",18)]);
 a.equal(repeat.nbaReconciledFouls.status,"archive_only_hour_already_claimed");
 await run([e("NBA",1),e("NBA",18)]);
 a.deepEqual(calls,[[true,1],[false,1]]);
 a.equal(keys.size,1);
});
