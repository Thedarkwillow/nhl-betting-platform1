"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {scopes}=require("../scripts/independent-current-context-readiness.cjs");
test("readiness uses only pregame identity and already known historical observations",()=>{
 const at="2026-12-01T23:00:00Z",e={sport:"NBA",eventId:"g",startAt:"2026-12-02T02:00:00Z",observedAt:"2026-12-01T22:00:00Z",teams:[{code:"AAA"},{code:"BBB"}],roster:[{playerId:"p",team:"AAA",position:"PG"}]};
 const h=Array.from({length:7},(_,i)=>({sport:"NBA",market:"points",playerId:"p",eventId:"old"+i,officialFinal:true,value:20,startAt:new Date(Date.parse(at)-(i+4)*86400000).toISOString(),availableAt:"2026-12-01T20:00:00Z"}));
 a.equal(scopes([e],h,at,"NBA").length,1);a.equal(scopes([e],h,at,"NBA")[0].line,20.5);
 a.equal(scopes([{...e,observedAt:"2026-12-02T00:00:00Z"}],h,at,"NBA").length,0);
 a.equal(scopes([e],h.map(r=>({...r,availableAt:"2026-12-02T00:00:00Z"})),at,"NBA").length,0);
 a.equal(scopes([e,{...e,startAt:"2026-12-02T03:00:00Z"}],h,at,"NBA").length,0);
});

test("readiness samples both full-game and quarter markets with actual historical context",()=>{
 const at="2026-12-01T23:00:00Z",e={sport:"NBA",eventId:"g",startAt:"2026-12-02T02:00:00Z",observedAt:"2026-12-01T22:00:00Z",teams:[{code:"AAA"},{code:"BBB"}],roster:Array.from({length:180},(_,i)=>({playerId:String(i),team:"AAA"}))};
 const h=e.roster.flatMap(p=>["points","points_q1"].flatMap(m=>Array.from({length:7},(_,i)=>({sport:"NBA",market:m,playerId:p.playerId,eventId:"old"+i,officialFinal:true,value:20,opponent:"BBB",season:2026,workload:{unit:m.endsWith("q1")?"quarter_minutes":"minutes",value:8},startAt:new Date(Date.parse(at)-(i+4)*86400000).toISOString(),availableAt:"2026-12-01T20:00:00Z"}))));
 const rows=scopes([e],h,at,"NBA");a.equal(rows.length,150);a.equal(rows.filter(r=>r.market==="points_q1").length,75);a.equal(rows.find(r=>r.market==="points_q1").period,"q1");a.equal(rows[0].historyContext.headToHead.n,7);a.equal(rows[0].historyContext.recentRecordedWorkload.average,8);a.equal(rows[0].historyContext.confirmedPregameWorkload,false);
});

test("BDL archive crosswalk counts exact NBA home/away and clocks only, not official player IDs",()=>{
 const {nbaCrosswalk}=require("../scripts/archived-source-evidence-readiness.cjs");
 const at="2026-12-03T22:00:00Z",start="2026-12-04T03:00:00Z",game={id:1,season:2026,datetime:start,postponed:false,status_state:"scheduled",home_team:{abbreviation:"POR"},visitor_team:{abbreviation:"UTA"}};
 const e={sport:"NBA",eventId:"official",observedAt:at,startAt:start,teams:[{code:"POR",homeAway:"home"},{code:"UTA",homeAway:"away"}]};
 const x=nbaCrosswalk([{game,knownAt:at},{game:{...game,id:2,datetime:"2026-12-04T03:10:00Z"},knownAt:at},{game:{...game,id:3},knownAt:"2026-12-04T01:00:00Z"}],[e],at);
 a.equal(x.futureProviderGames,2);a.equal(x.exactScheduleMatches,1);a.equal(x.unmatched,1);
});
test("archive readiness refuses to imply independent esports bindings from a provider archive",async()=>{
 const {audit}=require("../scripts/archived-source-evidence-readiness.cjs");
 const x=await audit({},[],"2026-12-03T22:00:00Z",{scan:async()=>({complete:false,rows:0})});
 a.equal(x.bindingsProduced,0);a.equal(x.paidRequests,0);a.equal(x.esports.CS2.independentReviewVerified,false);a.equal(x.esports.COD.status,"not_in_bdl_archive_contract");
});

test("readiness expands, cleans and attaches one sport at a time with former all-sport parity",async()=>{
 const fs=require("node:fs"),vm=require("node:vm"),{createRequire}=require("node:module"),file=require.resolve("../scripts/independent-current-context-readiness.cjs");
 const actual=createRequire(file),{clean}=actual("./dfs-history-model-validation.cjs"),{withSums,historyContext}=actual("./odds-dfs-model-input.cjs");
 const at="2026-12-21T15:00:00Z",sports=["NBA","NHL","NFL"],events=sports.map(sport=>({sport,eventId:sport+"-g",startAt:"2026-12-21T23:00:00Z",observedAt:at,teams:[{code:"AAA"},{code:"BBB"}],roster:[{playerId:"shared",team:"AAA"}]}));
 const markets={NBA:["points","points_q1"],NHL:["powerPlayPoints","regulationToiHundredths"],NFL:["passing_yards","rushing_yards","receiving_yards","solo_tackles","def_tackle_assists"]};
 const history=sports.flatMap(sport=>markets[sport].flatMap(market=>Array.from({length:8},(_,i)=>({sport,market,playerId:"shared",eventId:"old"+i,startAt:new Date(Date.parse(at)-(i+2)*86400000).toISOString(),availableAt:"2026-12-20T20:00:00Z",officialFinal:true,value:i+1,team:"AAA",opponent:"BBB",season:2026,participationBasis:"positive_reconciled_defensive_action",workload:{unit:"minutes",value:i+3}}))));
 // A duplicate, a conflicting exact event and a future observation must retain old cleaning behavior.
 history.push({...history[0]},{...history[8],value:99},{...history[1],availableAt:"2026-12-22T20:00:00Z"});
 const expected=clean(withSums(history),at).rows,loads=[],seen=[];
 const noop=async()=>null,stub={
 "./morning-board-identity-join.cjs":{},"./build-current-prop-nfl-rush-context.cjs":{ROOT:"unused"},"./build-current-prop-identity-context.cjs":{},
 "./dfs-research-history.cjs":{load:(r,t,s,options)=>{loads.push(s);a.equal(t,at);a.deepEqual(options,s==="NFL"?{oneCutoff:true}:undefined);return history.filter(x=>x.sport===s);}},
 "./dfs-history-model-validation.cjs":{clean},"./odds-dfs-model-input.cjs":{withSums,historyContext},
 "./morning-goalie-saves-shadow.cjs":{readGoalie:noop},"./odds-dfs-context-features.cjs":{attach:async(a0,board,rows,e,h)=>{
  a.deepEqual(h,e.length?expected.filter(x=>x.sport===board.sport):[]);a.deepEqual(rows,scopes(e,expected,at,board.sport));seen.push(board.sport);return {rows:rows.length};
 }},
 "./public-morning-readiness.cjs":{dayClock:()=>({date:"2026-12-21"})},"./morning-team-matchup-paper.cjs":{readPacket:noop},
 "./morning-court-ice-role-shadow.cjs":{readPacket:noop},"./nba-shot-zone-paper.cjs":{readPackets:noop},"./morning-prop-evidence-audit.cjs":{readStatuses:noop},
 "./collect-independent-nhl-preview.cjs":{pinnedEvents:async()=>[]},"./current-independent-identity.cjs":{read:async()=>({events,digests:[]}),current:x=>x},
 "./collect-independent-nba-position.cjs":{},"./collect-independent-nba-injury-morning.cjs":{},"./collect-independent-nfl-status.cjs":{}
 };
 const m={exports:{}},req=x=>{if(!(x in stub))throw Error("unexpected_test_dependency");return stub[x];};
 vm.runInThisContext("(function(require,module,exports){"+fs.readFileSync(file,"utf8")+"\n})",{filename:file})(req,m,m.exports);
 const report=await m.exports.run({}, {now:()=>at,recover:false});
 a.deepEqual(loads,sports);a.deepEqual(seen,sports);a.deepEqual(report.failures,{});
 for(const s of sports)a.equal(report.sports[s].syntheticScopes,scopes(events,expected,at,s).length);
 a.ok(report.sports.NHL.markets.powerPlayPoints);a.ok(report.sports.NHL.markets.regulationToiHundredths);
 a.ok(report.sports.NFL.markets.pass_rush_yards);a.ok(report.sports.NFL.markets.soloPlusAssists);
 a.equal(report.syntheticOnly,true);a.equal(report.prospectiveFreeze,false);a.equal(report.modelApproved,false);
 // CLI's sequential worker boundary uses exactly the same clock and membership.
 const workerOrder=[];let active=0;
 const viaWorker=await m.exports.run({}, {now:()=>at,recover:false,auditSport:async(a0,s,t,e)=>{
  a.equal(++active,1);a.equal(t,at);a.deepEqual(e,events.filter(x=>x.sport===s));workerOrder.push(s);
  const result=await m.exports.auditSportDirect(a0,s,t,e);active--;return result;
 }});
 a.deepEqual(workerOrder,sports);a.deepEqual(viaWorker,report);
 // No eligible events: still read source packet coverage and report the
 // identical zero scopes; do not expand a full season just to return zero.
 stub["./current-independent-identity.cjs"].read=async()=>({events:events.filter(x=>x.sport!=="NFL"),digests:[]});
 loads.length=0;const empty=await m.exports.run({}, {now:()=>at,recover:false});
 a.deepEqual(loads,["NBA","NHL"]);a.equal(empty.sports.NFL.syntheticScopes,0);a.equal(empty.sports.NFL.eligibleEvents,0);a.deepEqual(empty.sports.NFL.contextCounts,{rows:0});
 // Child failure prevents any partial public report and subsequent workers.
 const failed=[];await a.rejects(m.exports.run({}, {now:()=>at,recover:false,auditSport:async(a0,s,t,e)=>{failed.push(s);if(s==="NHL")throw Error("worker_failed");return m.exports.auditSportDirect(a0,s,t,e);}}),/worker_failed/);
 a.deepEqual(failed,["NBA","NHL"]);
});


test("readiness worker sends exact events only by local stdin and rejects incomplete or failed process output",()=>{
 const {workerAudit}=require("../scripts/independent-current-context-readiness.cjs");
 const at="2026-12-21T15:00:00Z",events=[{sport:"NBA",eventId:"fixture",startAt:"2026-12-21T23:00:00Z"}];
 const ok={sport:"NBA",result:{eligibleEvents:1,syntheticScopes:0},failures:{}};
 const stub=(bin,args,options)=>{
  a.equal(bin,process.execPath);a.equal(args[1],"--readiness-worker");a.equal(args.length,2);a.deepEqual(JSON.parse(options.input),{sport:"NBA",at,events});
  a.deepEqual(options.stdio,["pipe","pipe","inherit"]);return {status:0,stdout:JSON.stringify(ok)};
 };
 a.deepEqual(workerAudit({},"NBA",at,events,null,stub),ok);
 for(const out of [{status:1,stdout:JSON.stringify(ok)},{status:0,stdout:""},{status:0,stdout:JSON.stringify({...ok,result:{eligibleEvents:0,syntheticScopes:0}})},{status:null,signal:"SIGABRT"}])a.throws(()=>workerAudit({},"NBA",at,events,null,()=>out),/context_readiness_worker_(failed|unverified)/);
});


test("real CLI worker performs only an isolated read-only audit and returns a bounded counts-only result",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
 const {workerAudit}=require("../scripts/independent-current-context-readiness.cjs");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"readiness-worker-fixture-"));
 try{
  const preload=path.join(dir,"preload.cjs");
  fs.writeFileSync(preload,`const Module=require("node:module"),old=Module._load,noop=async()=>null;
 const stub={"./morning-board-identity-join.cjs":{archiveFrom:()=>({})},"./build-current-prop-nfl-rush-context.cjs":{ROOT:"fixture"},"./build-current-prop-identity-context.cjs":{},"./dfs-research-history.cjs":{load:()=>{throw Error("empty sports must not load history");}},"./dfs-history-model-validation.cjs":{},"./odds-dfs-model-input.cjs":{},"./morning-goalie-saves-shadow.cjs":{readGoalie:noop},"./odds-dfs-context-features.cjs":{attach:async(a,b,r)=>({rows:r.length})},"./public-morning-readiness.cjs":{dayClock:()=>({date:"fixture"})},"./morning-team-matchup-paper.cjs":{readPacket:noop},"./morning-court-ice-role-shadow.cjs":{readPacket:noop},"./nba-shot-zone-paper.cjs":{readPackets:noop},"./morning-prop-evidence-audit.cjs":{readStatuses:noop},"./collect-independent-nhl-preview.cjs":{},"./current-independent-identity.cjs":{refresh:()=>{throw Error("must not recover in worker");}},"./collect-independent-nba-position.cjs":{},"./collect-independent-nba-injury-morning.cjs":{},"./collect-independent-nfl-status.cjs":{}};
 Module._load=function(id,parent,...rest){if(parent?.filename.endsWith("/independent-current-context-readiness.cjs")&&Object.hasOwn(stub,id))return stub[id];return old.call(this,id,parent,...rest);};`);
  let diagnostic;
  const spawn=(bin,args,o)=>{const x=spawnSync(bin,["--require",preload,...args],{...o,env:{PATH:process.env.PATH},stdio:["pipe","pipe","pipe"]});diagnostic=x.stderr;return x;};
  const out=workerAudit({},"NFL","2026-12-21T15:00:00Z",[],null,spawn);
  a.equal(out.result.eligibleEvents,0);a.deepEqual(out.result.contextCounts,{rows:0});a.deepEqual(out.failures,{});
  a.deepEqual(diagnostic.trim().split("\n").map(x=>JSON.parse(x).phase),["history_load","scope_build","context_attach","complete"]);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
