"use strict";
const test=require("node:test"),a=require("node:assert/strict"),B=require("../scripts/dunk-nba-lineup-backup.cjs");
const at="2026-12-26T23:30:00Z",start="2026-12-26T23:55:00Z",date="2026-12-26";
const e={sport:"NBA",eventId:"22601216",startAt:start,observedAt:"2026-12-26T22:00:00Z",identityProofs:["a".repeat(64),"b".repeat(64)],teams:[{code:"CHA",homeAway:"home"},{code:"NYK",homeAway:"away"}],roster:Array.from({length:10},(_,i)=>({playerId:String(100+i),name:"Player "+i,team:i<5?"CHA":"NYK"}))};
const source=()=>({data:{date,count:1,games:[{date,nba_game_id:"0022601216",game_id:"401937107",starts_at:start,away:"NY",home:"CHA",teams:["CHA","NYK"].map((team,j)=>({team,lineup_status:"Confirmed",confirmed_at:"2026-12-26T23:25:00Z",starters:e.roster.slice(j*5,j*5+5).map(p=>({nba_player_id:p.playerId,player_name:p.name}))}))}]}});
const env={NBA_DUNK_LINEUPS_FREE_ONLY_CONFIRMED:"1",NBA_DUNK_LINEUPS_FREE_MONTH:"2026-12",NBA_DUNK_LINEUPS_FREE_REMAINING:"2",NBA_DUNKAPI_API_KEY:"test-only"};
const archive=()=>{const map=new Map();return {map,read:async k=>map.get(k)??null,putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,Buffer.from(b));return true;}}};
test("exact NBA ID and all five starters, no inferred bench or participation",()=>{const r=B.normalize(source(),[e],at,date);a.equal(r.rows.length,10);a.equal(r.stats.confirmedTeams,2);a.ok(r.rows.every(x=>x.positiveParticipationVerified===false&&x.kind==="nba_published_starter"&&x.source==="DunkAPI"));});
test("expected, wrong native player id, duplicate team or post-observation clock cannot confirm",()=>{
 for(const change of [s=>s.data.games[0].teams[0].lineup_status="Expected",s=>s.data.games[0].teams[0].starters[0].nba_player_id="999",s=>s.data.games[0].teams[0].confirmed_at="2026-12-26T23:31:00Z",s=>delete s.data.games[0].teams[0].starters[0].nba_player_id]){
  const s=source();change(s);a.equal(B.normalize(s,[e],at,date).rows.length,5);
 }
 const s=source();s.data.games[0].nba_game_id="0022601217";a.equal(B.normalize(s,[e],at,date).rows.length,0);
});
test("primary precedence is team-wide; adverse status never overridden",()=>{const rows=B.normalize(source(),[e],at,date).rows;a.equal(B.fallback([rows[0]],rows).length,5);a.equal(B.fallback([{...rows[0],providerStatus:"reported",kind:"out",reportScope:"current_team_injury_report"}],rows).length,5);a.equal(B.fallback([],rows.slice(0,4)).length,0);});
test("free-only and budget gates are fail-closed; one request round trip, no retry",async()=>{
 const r=archive();let requests=0;const client=async()=>{requests++;return {ok:true,headers:{get:k=>({"x-credits-used":"2","x-credits-remaining":"498"})[k]??null},arrayBuffer:async()=>Buffer.from(JSON.stringify(source()))};};
 const opts={clock:()=>at,events:[e],primary:[],client,protect:()=>false};
 a.equal((await B.collect(r,{...opts,env:{}})).status,"free_allowance_or_credential_unverified");a.equal(requests,0);
 a.equal((await B.collect(r,{...opts,env})).status,"backup_readback_verified");a.equal(requests,1);
 a.equal((await B.read(r,at)).length,10);
 const second=await B.collect(r,{...opts,env});a.equal(second.requests,0);a.equal(requests,1);
 a.equal((await B.read(r,"2026-12-26T23:41:00Z")).length,0);
 const rawKey=[...r.map.keys()].find(k=>k.includes("/raw-"));r.map.set(rawKey,Buffer.from("{}"));
 await a.rejects(()=>B.read(r,at),/dunk_lineup_raw_digest/);
});
test("failed metered response consumes reservation and cannot be retried",async()=>{
 const r=archive();let calls=0;const client=async()=>{calls++;throw Error("unknown");};
 const opts={clock:()=>at,events:[e],primary:[],client,protect:()=>false,env};
 a.equal((await B.collect(r,opts)).status,"request_attempted_outcome_unverified");
 a.equal((await B.collect(r,opts)).requests,0);a.equal(calls,1);
});
test("no call during protected window, stale source or primary coverage",async()=>{
 const r=archive(),opts={clock:()=>at,events:[e],primary:B.normalize(source(),[e],at,date).rows,client:()=>{throw Error("must not call");},env};
 a.equal((await B.collect(r,{...opts,protect:()=>true})).status,"protected_window_skip");
 a.equal((await B.collect(r,{...opts,protect:()=>false})).status,"primary_or_backup_already_covers");
});
test("immutable reader supplies fallback five to existing lineup consumer",async()=>{
 const r=archive(),client=async()=>({ok:true,headers:{get:k=>({"x-credits-used":"2","x-credits-remaining":"498"})[k]??null},arrayBuffer:async()=>Buffer.from(JSON.stringify(source()))});
 await B.collect(r,{clock:()=>at,events:[e],primary:[],client,protect:()=>false,env});
 const diagnostics={},rows=await require("../scripts/role-propline-archive-reader.cjs").read(r,"NBA",at,{diagnostics});
 a.equal(rows.length,10);a.equal(diagnostics.dunkLineupAdmittedRows,10);a.ok(rows.every(x=>x.source==="DunkAPI"));
});
test("automatic trigger requires retained valid primary hold; waits near game without duplicate pull",async()=>{
 const r=archive();let t=Date.parse(at),calls=0;
 const opts={now:()=>t,sleep:async ms=>{t+=ms;},env,identity:async()=>[e],pull:async()=>{calls++;return {requests:1,maxFreeCreditsReserved:2};},requireHold:true};
 a.equal((await B.runNear(r,opts)).status,"primary_hold_not_verified");a.equal(calls,0);
 r.map.set("morning/propline-lineups-v1/quota_hold/2026-12-26.json",Buffer.from(JSON.stringify({status:"free_quota_unverified",observedAt:"2026-12-26T00:10:00Z"})));
 const z=await B.runNear(r,opts);a.equal(z.requests,1);a.equal(calls,1);
});
// Real reader receipt shape; no mocked positive participation, and no
// provider request occurs unless a recent exact expected five is read back.
const hash=b=>require("node:crypto").createHash("sha256").update(b).digest("hex");
function primaryReceipt(r,{event=e,reported="2026-12-26T23:28:00Z",retained="2026-12-26T23:29:00Z",scope="CHA",kind="expected",count=5}={}){
 const k="morning/propline-lineups-v1/NBA/"+new Date(Math.floor(Date.parse(reported)/900000)*900000).toISOString().slice(0,16).replace("T","/").replace(":","/");
 const raw=Buffer.from("{\"test\":true}\n"),sourceDigest=hash(raw);
 const rows=event.roster.filter(x=>x.team===scope).slice(0,count).map(p=>({sport:"NBA",eventId:event.eventId,startAt:event.startAt,team:scope,playerId:p.playerId,providerRole:"starter",providerStatus:kind,kind:kind==="expected"?null:"nba_published_starter",role:kind==="expected"?null:"starter",positivePregameRosterVerified:kind==="confirmed",positiveParticipationVerified:false,identityDigests:event.identityProofs,reportedAt:reported,observedAt:reported}));
 const b=Buffer.from(JSON.stringify({kind:"restricted_propline_lineups_v1",sport:"NBA",sourceUrl:"https://api.prop-line.com/v1/sports/basketball_nba/lineups",sourceDigest,observedAt:reported,positiveParticipationVerified:false,rows}));
 const digest=hash(b);r.map.set(k+"/raw-"+sourceDigest+".json",raw);r.map.set(k+"/"+digest+".json",b);r.map.set(k+"/receipt.json",Buffer.from(JSON.stringify({kind:"restricted_propline_lineup_receipt_v1",digest,retainedAt:retained})));
}
test("recent exact expected primary five triggers one late free backup even without a provider hold",async()=>{
 const r=archive();primaryReceipt(r);let t=Date.parse(at),calls=0,when;
 const z=await B.runNear(r,{now:()=>t,sleep:async ms=>{t+=ms;},env,identity:async()=>[e],pull:async()=>{calls++;when=t;return {requests:1,maxFreeCreditsReserved:2};},requireHold:true});
 a.equal(calls,1);a.equal(z.requests,1);a.equal(when,Date.parse(start)-21*60000);a.equal(z.pulls[0].triggerReason,"primary_expected_five");
});
test("no automatic backup on stale, partial, mismatched or confirmed-only primary receipt",async()=>{
 for(const options of [{reported:"2026-12-26T23:05:00Z",retained:"2026-12-26T23:06:00Z"},{count:4},{event:{...e,eventId:"22601217"}},{kind:"confirmed"}]){
  const r=archive();primaryReceipt(r,options);let t=Date.parse(at),calls=0;
  const z=await B.runNear(r,{now:()=>t,sleep:async ms=>{t+=ms;},env,identity:async()=>[e],pull:async()=>{calls++;return {requests:1};},requireHold:true});
  a.equal(calls,0);a.equal(z.requests,0);
 }
});
test("unverified quota hold prevents another distinct time slot after uncertain first result",async()=>{
 const r=archive();let calls=0;const client=async()=>{calls++;throw Error("unknown");};
 await B.collect(r,{clock:()=>at,events:[e],primary:[],client,protect:()=>false,env});
 const later="2026-12-27T00:00:00Z",next={...e,eventId:"22601217",startAt:"2026-12-27T00:25:00Z"};
 const q=await B.collect(r,{clock:()=>later,events:[next],primary:[],client,protect:()=>false,env});
 a.equal(q.status,"unverified_free_quota_hold");a.equal(calls,1);
});

test("missing provider credits headers holds further calls even if response body exists",async()=>{
 const r=archive();let calls=0;const client=async()=>{calls++;return {ok:true,headers:{get:()=>null},arrayBuffer:async()=>Buffer.from(JSON.stringify(source()))};};
 const opts={clock:()=>at,events:[e],primary:[],client,protect:()=>false,env};
 a.equal((await B.collect(r,opts)).status,"free_quota_response_unverified");
 a.equal((await B.collect(r,opts)).status,"unverified_free_quota_hold");
 a.equal(calls,1);a.equal((await B.read(r,at)).length,0);
});

test("corrupt latest expected-five packet cannot trigger fallback",async()=>{
 const r=archive();primaryReceipt(r);
 const raw=[...r.map.keys()].find(k=>k.includes("/raw-"));r.map.set(raw,Buffer.from("{}"));
 let t=Date.parse(at),calls=0;
 const z=await B.runNear(r,{now:()=>t,sleep:async ms=>{t+=ms;},env,identity:async()=>[e],pull:async()=>{calls++;},requireHold:true});
 a.equal(z.status,"primary_evidence_read_failed");a.equal(calls,0);
});
test("an expected five cannot authorize fallback with roster conflicts or invalid native IDs",async()=>{
 for(const event of [{...e,roster:[...e.roster,{...e.roster[0],team:"NYK"}]},{...e,roster:e.roster.map((p,i)=>i===0?{...p,playerId:"invalid"}:p)}]){
  const r=archive();primaryReceipt(r,{event});
  let t=Date.parse(at),calls=0;
  const z=await B.runNear(r,{now:()=>t,sleep:async ms=>{t+=ms;},env,identity:async()=>[event],pull:async()=>{calls++;},requireHold:true});
  a.equal(z.requests,0);a.equal(calls,0);
 }
});

test("late primary readback gets one bounded archive-only recheck before request cutoff",async()=>{
 const r=archive();let t=Date.parse(at),calls=0,when;
 const z=await B.runNear(r,{now:()=>t,sleep:async ms=>{t+=ms;if(t===Date.parse(start)-20*60000)primaryReceipt(r,{reported:"2026-12-26T23:31:00Z",retained:"2026-12-26T23:34:30Z"});},env,identity:async()=>[e],pull:async()=>{calls++;when=t;return {requests:1,maxFreeCreditsReserved:2};},requireHold:true});
 a.equal(calls,1);a.equal(when,Date.parse(start)-20*60000);a.equal(z.pulls[0].triggerReason,"primary_expected_five");
});

test("backup source identity accepts only scalar native IDs and exact ISO clocks",()=>{
 const g=source();g.data.games[0].teams[0].starters[0].nba_player_id=["100"];
 a.equal(B.normalize(g,[e],at,date).rows.length,5);
 const g2=source();g2.data.games[0].nba_game_id=["0022601216"];
 a.equal(B.normalize(g2,[e],at,date).rows.length,0);
 const badTeam=source();badTeam.data.games[0].away=["NY"];a.equal(B.normalize(badTeam,[e],at,date).rows.length,0);
 const g3=source();g3.data.games[0].teams[0].starters[0].nba_player_id=100;
 a.equal(B.normalize(g3,[e],at,date).rows.length,10);
});

test("latest backup receipt suppresses old evidence for its own game only; unrelated current five remains available",async()=>{
 const r=archive(),first={...e,startAt:"2026-12-27T00:02:00Z"};
 const v=source();v.data.games[0].starts_at=first.startAt;
 const env4={...env,NBA_DUNK_LINEUPS_FREE_REMAINING:"4"};
 const opts={primary:[],protect:()=>false,env:env4,client:async()=>({ok:true,headers:{get:k=>({"x-credits-used":"2","x-credits-remaining":"498"})[k]??null},arrayBuffer:async()=>Buffer.from(JSON.stringify(v))})};
 a.equal((await B.collect(r,{...opts,clock:()=>at,events:[first]})).admittedRows,10);
 const b={...e,eventId:"22601217",startAt:"2026-12-27T00:10:00Z",teams:[{code:"LAL",homeAway:"home"},{code:"BOS",homeAway:"away"}],roster:e.roster.map((p,i)=>({...p,playerId:String(200+i),team:i<5?"LAL":"BOS"}))};
 const braw=source();Object.assign(braw.data.games[0],{nba_game_id:"0022601217",starts_at:b.startAt,home:"LAL",away:"BOS",teams:[{team:"LAL",lineup_status:"Expected"},{team:"BOS",lineup_status:"Expected"}]});
 const later="2026-12-26T23:45:00Z";
 const second=await B.collect(r,{...opts,clock:()=>later,events:[first,b],client:async()=>({ok:true,headers:{get:k=>({"x-credits-used":"2","x-credits-remaining":"496"})[k]??null},arrayBuffer:async()=>Buffer.from(JSON.stringify(braw))})});
 a.equal(second.status,"backup_readback_verified");a.equal(second.admittedRows,0);
 const still=await B.read(r,later);
 a.equal(still.length,10);a.ok(still.every(x=>x.eventId===first.eventId));
 a.equal((await B.read(r,"2026-12-26T23:47:00Z")).length,0);
});


test("a newer expected-only observation for the same event never resurrects an earlier confirmed five",async()=>{
 const early=archive(),late=archive(),event={...e,startAt:"2026-12-27T00:10:00Z"};
 const v=source();v.data.games[0].starts_at=event.startAt;
 const opts={primary:[],protect:()=>false,env:{...env,NBA_DUNK_LINEUPS_FREE_REMAINING:"4"}};
 const collect=async(r,at,raw)=>B.collect(r,{...opts,clock:()=>at,events:[event],client:async()=>({ok:true,headers:{get:k=>({"x-credits-used":"2","x-credits-remaining":"498"})[k]??null},arrayBuffer:async()=>Buffer.from(JSON.stringify(raw))})});
 await collect(early,at,v);
 const next="2026-12-26T23:45:00Z";
 a.equal((await B.read(early,next)).length,10);
 const expected=source();expected.data.games[0].starts_at=event.startAt;for(const tm of expected.data.games[0].teams)tm.lineup_status="Expected";
 await collect(late,next,expected);
 for(const [k,b] of late.map)if(k.startsWith(B.slot(next)+"/"))early.map.set(k,b);
 a.equal((await B.read(early,next)).length,0);
});

test("ordinary shared collector must not reserve free credit without timely retained primary evidence",async()=>{
 const r=archive();let calls=0;
 const now="2026-12-26T23:34:00Z";
 const opts={clock:()=>now,events:[e],primary:[],protect:()=>false,env,requirePrimaryEvidence:true,client:async()=>{calls++;return {ok:true,headers:{get:k=>({"x-credits-used":"2","x-credits-remaining":"498"})[k]??null},arrayBuffer:async()=>Buffer.from(JSON.stringify(source()))};}};
 const held=await B.collect(r,opts);a.equal(held.status,"primary_hold_not_verified");a.equal(held.requests,0);a.equal(calls,0);a.equal(r.map.size,0);
 primaryReceipt(r);
 const early=await B.collect(r,{...opts,clock:()=>at});a.equal(early.status,"no_near_verified_nba_events");a.equal(early.requests,0);a.equal(calls,0);
 const accepted=await B.collect(r,opts);a.equal(accepted.status,"backup_readback_verified");a.equal(accepted.requests,1);a.equal(calls,1);a.equal(accepted.admittedRows,10);
});
test("shared automatic collector holds corrupt primary proof and accepts only verified retained hold",async()=>{
 const r=archive();let calls=0;
 const now="2026-12-26T23:34:00Z";
 const opts={clock:()=>now,events:[e],primary:[],protect:()=>false,env,requirePrimaryEvidence:true,client:async()=>{calls++;return {ok:true,headers:{get:k=>({"x-credits-used":"2","x-credits-remaining":"498"})[k]??null},arrayBuffer:async()=>Buffer.from(JSON.stringify(source()))};}};
 primaryReceipt(r);const raw=[...r.map.keys()].find(k=>k.includes("/raw-"));r.map.set(raw,Buffer.from("{}"));
 const corrupt=await B.collect(r,opts);a.equal(corrupt.status,"primary_evidence_read_failed");a.equal(calls,0);a.ok([...r.map.keys()].every(k=>!k.includes("dunk-nba")));
 r.map.set("morning/propline-lineups-v1/quota_hold/2026-12-26.json",Buffer.from(JSON.stringify({status:"free_quota_unverified",observedAt:"2026-12-26T00:10:00Z"})));
 const held=await B.collect(r,opts);a.equal(held.status,"backup_readback_verified");a.equal(held.triggerReason,"primary_verified_hold");a.equal(calls,1);
});
test("shared automatic collector never requests after the T-19 boundary even inside the same slot",async()=>{
 const r=archive();primaryReceipt(r);let t="2026-12-26T23:34:00Z",calls=0;
 const old=r.putIfAbsent;r.putIfAbsent=async(k,b)=>{const ok=await old(k,b);if(k.includes("/budget-month/"))t="2026-12-26T23:36:01Z";return ok;};
 const result=await B.collect(r,{clock:()=>t,events:[e],primary:[],protect:()=>false,env,requirePrimaryEvidence:true,client:async()=>{calls++;throw Error("must not call");}});
 a.equal(result.status,"clock_changed_after_reservation");a.equal(result.requests,0);a.equal(calls,0);
});
