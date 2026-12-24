"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {run,discover,normalize}=require("../scripts/odds-dfs-board-recovery.cjs");
const at="2026-12-01T17:30:00Z",e={id:"a".repeat(32),sport_key:"basketball_nba",home_team:"A",away_team:"B",commence_time:"2026-12-02T02:00:00Z"};
const env={GITHUB_REF:"refs/heads/main",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ATTEMPT:"1",GITHUB_RUN_ID:"123",ODDS_API_KEY:"fake"};
const d={...e,bookmakers:[{key:"prizepicks",markets:[{key:"player_points",last_update:at,outcomes:[{description:"Player A",name:"Over",point:20.5,price:1.8,multiplier:1}]}]}]};
test("only target DFS player markets and fresh pregame rows",()=>{a.deepEqual(discover(d),["player_points"]);a.equal(normalize(d,e,["player_points"],at).length,1);a.throws(()=>normalize(d,{...e,id:"b".repeat(32)},["player_points"],at));});
test("authorized capture archives and reuses without repeated paid requests",async()=>{const m=new Map(),v={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)??null};let balance=1000,charged=0;const client=async u=>{const p=new URL(u).pathname;let body,cost=0;if(p.endsWith("/sports"))body=[{key:e.sport_key,active:true}];else if(p.endsWith("/events"))body=[e];else if(p.endsWith("/markets")){body=d;cost=1;}else if(p.endsWith("/odds")){body=d;cost=1;}else throw Error("unexpected");balance-=cost;charged+=cost;return new Response(JSON.stringify(body),{headers:{"x-requests-last":String(cost),"x-requests-remaining":String(balance)}});};const opts={client,make:()=>v,clock:()=>at};const r=await run(env,opts);a.equal(r.status,"dfs_source_observations_archived");a.equal(r.sports.NBA.prizepicks,1);a.equal(r.creditsUsed,2);a.equal(r.events[0].archiveReadbackVerified,true);a.equal(r.originalOfferIdsVerified,false);a.equal((await run({...env,GITHUB_RUN_ID:"124"},opts)).creditsUsed,0);a.equal(charged,2);});
test("pull requests never access provider",async()=>{const r=await run({...env,GITHUB_EVENT_NAME:"pull_request"},{clock:()=>at,client:()=>{throw Error("unexpected");}});a.equal(r.status,"outside_authorized_run");});

test("esports discovery uses active provider keys and distinguishes missing listings",()=>{const {esportsDiscovery}=require("../scripts/odds-dfs-board-recovery.cjs");const x=esportsDiscovery([{group:"Esports",title:"Counter-Strike 2",key:"esports_cs2_test",active:true},{group:"Esports",title:"Valorant",key:"esports_val_test",active:false},{group:"Esports",title:"Dota 2",key:"esports_dota_test",active:true},{group:"Other",title:"League of Legends",key:"unrelated",active:true}]);a.deepEqual(x.CS2,{status:"active_provider_listing",keys:["esports_cs2_test"]});a.equal(x.VALORANT.status,"listed_not_active");a.equal(x.DOTA2.status,"active_provider_listing");a.equal(x.LOL.status,"not_listed_by_provider");a.equal(x.COD.status,"not_listed_by_provider");});

test("duplicate exact rows collapse; conflicting prices are quarantined without losing unrelated selections",()=>{const x=structuredClone(d);const m=x.bookmakers[0].markets[0];m.outcomes.push({...m.outcomes[0]},{...m.outcomes[0],price:2},{...m.outcomes[0],description:"Player B"});const r=normalize(x,e,["player_points"],at);a.equal(r.length,1);a.equal(r[0].player,"Player B");a.deepEqual(r.quality,{identicalDuplicates:1,conflictingSelections:1});});
test("DFS threshold model uses independent identities and past-only history, never an original offer ID",()=>{const {evaluate}=require("../scripts/odds-dfs-model-input.cjs");const event={sport:"NBA",eventId:"official-game",startAt:e.commence_time,observedAt:at,teams:[{code:"AAA",aliases:["A"]},{code:"BBB",aliases:["B"]}],roster:[{playerId:"official-player",team:"AAA",name:"Player A"}]};const rows=normalize(d,e,["player_points"],at);const hist=Array.from({length:8},(_,i)=>({sport:"NBA",market:"points",playerId:"official-player",eventId:"old-"+i,startAt:new Date(Date.parse(at)-(i+3)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+2)*86400000).toISOString(),value:22,officialFinal:true}));hist.push({...hist[0],eventId:"future",availableAt:e.commence_time,value:0});const r=evaluate({event:e,observedAt:at,rows},"NBA",[event],hist);a.equal(r.rows.length,1);a.equal(r.rows[0].lineHistory.allAvailable.n,8);a.equal(r.rows[0].statLine,r.rows[0].line);const half=evaluate({event:e,observedAt:at,rows:rows.map(x=>({...x,line:21.5}))},"NBA",[event],hist);a.equal(half.rows[0].statLine,21.5);a.equal(r.rows[0].originalOfferId,null);a.equal(r.rows[0].prospectiveFreeze,false);a.equal(evaluate({event:e,observedAt:at,rows},"NBA",[],hist).rows.length,0);});

test("scheduled credits are paced across remaining monthly slots",()=>{const {scheduleBudget}=require("../scripts/odds-dfs-board-recovery.cjs");a.ok(scheduleBudget(at,18720)>0);a.ok(scheduleBudget(at,18720)<=280);a.equal(scheduleBudget(at,2000),0);a.equal(scheduleBudget(at,null),0);a.equal(scheduleBudget("2026-12-31T17:30:00Z",10000),280);});
test("scheduled snapshots are separate, fallback does not spend twice, late and push runs cannot capture",async()=>{const m=new Map(),v={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)??null};let balance=18720,charged=0,t="2026-12-02T14:01:00Z";const future={...e,commence_time:"2026-12-03T02:00:00Z"};const client=async u=>{const p=new URL(u).pathname;let body,cost=0;if(p.endsWith("/sports"))body=[{key:e.sport_key,active:true}];else if(p.endsWith("/events"))body=[future];else {body={...d,...future,bookmakers:[{...d.bookmakers[0],markets:[{...d.bookmakers[0].markets[0],last_update:t}]}]};cost=1;}balance-=cost;charged+=cost;return new Response(JSON.stringify(body),{headers:{"x-requests-last":String(cost),"x-requests-remaining":String(balance)}});};const opts={client,make:()=>v,clock:()=>t},sch={...env,GITHUB_EVENT_NAME:"schedule",GITHUB_EVENT_SCHEDULE:"0 6 * * *"};const first=await run(sch,opts);a.equal(first.scheduledCaptureVerified,true);a.equal(first.targetSlot,"06");a.equal(first.archiveLane,"odds-dfs-scheduled");a.equal(charged,2);t="2026-12-02T14:13:00Z";a.equal((await run({...sch,GITHUB_EVENT_SCHEDULE:"12 6 * * *",GITHUB_RUN_ID:"456"},opts)).status,"scheduled_slot_already_claimed");a.equal(charged,2);t="2026-12-02T17:01:00Z";a.equal((await run(sch,opts)).status,"outside_authorized_run");const second=await run({...sch,GITHUB_EVENT_SCHEDULE:"0 9 * * *",GITHUB_RUN_ID:"789"},opts);a.equal(second.scheduledCaptureVerified,true);a.equal(second.targetSlot,"09");a.equal(charged,4);a.ok(m.has("morning/2026-12-02/06/odds-dfs-scheduled/run-receipt.json"));a.ok(m.has("morning/2026-12-02/09/odds-dfs-scheduled/run-receipt.json"));t="2026-12-02T21:37:00Z";const late=await run({...sch,GITHUB_RUN_ID:"999",ODDS_API_KEY:""},opts);a.equal(late.status,"late_schedule_existing_verified_capture");a.equal(late.priorSlot,"06");a.equal(late.requests,0);a.equal(late.creditsUsed,0);a.equal(late.scheduledCaptureVerified,false);a.equal(charged,4);m.delete("morning/2026-12-02/06/odds-dfs-scheduled/run-receipt.json");a.equal((await run({...sch,GITHUB_RUN_ID:"998"},opts)).status,"outside_authorized_run");a.equal((await run({...env,GITHUB_EVENT_NAME:"push"},opts)).status,"outside_authorized_run");});

test("independent event matching requires oriented teams for clock tolerance and distinguishes later evidence",()=>{const {matchEvent}=require("../scripts/odds-dfs-model-input.cjs");const p={event:e,observedAt:at};const evidence={sport:"NBA",startAt:"2026-12-02T02:15:00Z",observedAt:"2026-12-01T18:00:00Z",teams:[{code:"AAA",homeAway:"home",aliases:["A"]},{code:"BBB",homeAway:"away",aliases:["B"]}],identityProofs:["a".repeat(64),"b".repeat(64)]};const o={allowLaterIdentity:true,identityCutoff:"2026-12-01T18:01:00Z"};a.equal(matchEvent(p,"NBA",[evidence]),null);a.equal(matchEvent(p,"NBA",[evidence],o),evidence);a.equal(matchEvent(p,"NBA",[{...evidence,teams:evidence.teams.map(t=>({...t,homeAway:t.homeAway==="home"?"away":"home"}))}],o),null);a.equal(matchEvent(p,"NBA",[evidence,evidence],o),null);a.equal(matchEvent(p,"NBA",[{...evidence,identityProofs:[]}],o),null);});
test("official schedule parser rejects non-pregame and team aliases preserve league identity",()=>{const {officialNBA,clubs,uniqueRoster}=require("../scripts/odds-dfs-independent-identity.cjs");const g={gameId:"0022600305",gameStatus:1,gameDateTimeUTC:e.commence_time,homeTeam:{teamTricode:"LAC",teamCity:"LA",teamName:"Clippers"},awayTeam:{teamTricode:"PHI",teamCity:"Philadelphia",teamName:"76ers"}};a.equal(officialNBA({leagueSchedule:{gameDates:[{games:[g,{...g,gameStatus:3}]}]}}).length,1);a.ok(clubs("NHL",[{abbr:"VGK",name:"Vegas",homeAway:"home"}])[0].aliases.includes("Vegas Golden Knights"));a.equal(uniqueRoster([{name:"A",playerId:"1",team:"B"},{name:"A",playerId:"2",team:"B"}]).length,0);});

test("NFL combined categories require same-player same-game observed components; missing is not zero",()=>{const {withSums,mapMarket,historyContext}=require("../scripts/odds-dfs-model-input.cjs");const base={sport:"NFL",playerId:"p",eventId:"g",startAt:"2026-11-20T20:00:00Z",availableAt:"2026-11-21T01:00:00Z",officialFinal:true,season:2026,opponent:"DAL"};const h=[{...base,market:"rushing_yards",value:40,workload:{unit:"carries",value:10}},{...base,market:"receiving_yards",value:12}];a.equal(mapMarket("NFL","player_rush_reception_yds_alternate"),"rush_receive_yards");a.equal(mapMarket("NFL","player_pats"),"pat_made");a.equal(mapMarket("NFL","player_pass_yds_q1"),"passing_yards_q1");a.equal(withSums(h).find(x=>x.market==="rush_receive_yards").value,52);a.equal(withSums(h).some(x=>x.market==="pass_rush_receive_yards"),false);a.equal(withSums([h[0],{...h[1],eventId:"different"}]).some(x=>x.market==="rush_receive_yards"),false);a.equal(historyContext([h[0]],30,"DAL").headToHead.higher,1);a.equal(historyContext([h[0]],30,"DAL").recentRecordedWorkload.average,10);});
test("morning movement compares exact variant and price without inventing original offer ID or alternate line moves",()=>{const {comparison}=require("../scripts/odds-dfs-morning-movement.cjs");const r={book:"prizepicks",player:"Player A",market:"player_points",side:"Over",line:20.5,price:1.8,multiplier:1};const alt={...r,market:"player_points_alternate",line:15.5};const first={rows:[r,alt,{...alt,line:16.5}]};const second={rows:[{...r,line:21.5},{...alt,price:1.7,multiplier:.8},{...alt,line:17.5}]};const d=comparison(first,second);a.equal(d.counts.observedLineChanges,1);a.equal(d.counts.multiplierChanges,1);a.equal(d.counts.priceChanges,1);a.equal(d.counts.ambiguousVariantGroups,1);a.equal(d.counts.laterOnlyThresholds,2);a.equal(d.counts.earlierOnlyThresholds,2);});
test("morning comparison cannot substitute an absent opening archive",async()=>{const {compare}=require("../scripts/odds-dfs-morning-movement.cjs");const result=await compare({read:async()=>null},"2026-12-01");a.equal(result.status,"missing_verified_slot");a.equal(result.paidCredits,0);});

test("reuse only uniquely matched pregame current identity receipts, retaining original observation clocks",()=>{
 const assert=require("node:assert/strict"),{reuseCurrent}=require("../scripts/replay-odds-dfs-identities.cjs");
 const at="2026-12-02T02:00:00Z",observedAt="2026-12-01T17:00:00Z",startAt="2026-12-04T01:00:00Z";
 const d={sport:"NFL",observedAt,event:{home_team:"CIN",away_team:"NO",commence_time:startAt}};
 const e={sport:"NFL",eventId:"2026_13_NO_CIN",observedAt:at,startAt,teams:[{code:"CIN",homeAway:"home"},{code:"NO",homeAway:"away"}],identityProofs:["a".repeat(64),"b".repeat(64)],roster:[]};
 const cached={events:[],sourceProofs:[],requests:0};
 const p={events:[e],digests:["c".repeat(64)]};
 const r=reuseCurrent(cached,[d],p,at);assert.equal(r.events.length,1);assert.equal(r.events[0].observedAt,at);assert.equal(r.reusedCurrentIdentityEvents,1);
 assert.deepEqual(r.reusedCurrentIdentityDigests,p.digests);
 assert.equal(reuseCurrent(r,[d],p,at).events.length,1);
 assert.equal(reuseCurrent(cached,[d],{...p,events:[e,{...e,eventId:"conflict"}]},at).events.length,0);
 assert.equal(reuseCurrent(cached,[d],p,startAt).events.length,0);
 assert.equal(reuseCurrent(cached,[d],{...p,events:[{...e,observedAt:"2026-12-02T03:00:00Z"}]},at).events.length,0);
 assert.equal(d.observedAt,observedAt);
});

test("owner one-time NBA fallback requires today's verified manual refusal and never charges other sports or duplicates",async()=>{
 const at="2026-12-03T17:45:00Z",base="morning/manual-recovery/2026-12-03/v1/summary.json",m=new Map(),
 v={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)??null};
 const ev={...e,commence_time:"2026-12-04T02:00:00Z"},next={...e,id:"b".repeat(32),commence_time:"2026-12-05T02:00:00Z"};
 const payload={...d,...ev,bookmakers:[{...d.bookmakers[0],markets:[{...d.bookmakers[0].markets[0],last_update:at}]}]};
 let balance=5000,calls=0,charged=0;
 const client=async u=>{calls++;const p=new URL(u).pathname;let body,cost=0;
  if(p.endsWith("/sports"))body=[{key:e.sport_key,active:true},{key:"icehockey_nhl",active:true}];
  else if(p.endsWith("/basketball_nba/events"))body=[ev,next];
  else if(p.includes(ev.id)&&(/\/markets$|\/odds$/.test(p))){body=payload;cost=1;}else throw Error("unexpected scope");
  balance-=cost;charged+=cost;return new Response(JSON.stringify(body),{headers:{"x-requests-last":String(cost),"x-requests-remaining":String(balance)}});
 };
 const opts={client,make:()=>v,clock:()=>at},owner={...env,GITHUB_EVENT_NAME:"push",DEC03_NBA_MANUAL_FALLBACK:"true"};
 a.equal((await run(owner,opts)).status,"manual_nba_fallback_not_qualified");a.equal(calls,0);
 m.set(base,Buffer.from(JSON.stringify({kind:"manual_board_recovery_receipt_v1",status:"manual_recovery_evaluated",trigger:"push",scheduledCaptureVerified:false,originalSlot:null,startedAt:"2026-12-03T17:28:22Z",scopes:[{platform:"PrizePicks",sport:"NBA",status:"provider_refused_429"}]})));
 const result=await run(owner,opts);a.equal(result.status,"dfs_source_observations_archived");a.equal(result.sports.NBA.prizepicks,1);a.equal(result.events.length,1);a.equal(result.cap,120);a.equal(result.reserve,2000);a.equal(result.scheduledCaptureVerified,false);a.equal(result.originalOfferIdsVerified,false);a.equal(charged,2);
 a.equal((await run({...owner,GITHUB_RUN_ID:"456"},opts)).status,"manual_nba_fallback_already_claimed");a.equal(charged,2);
 a.equal((await run(owner,{...opts,clock:()=>"2026-12-04T17:45:00Z"})).status,"outside_authorized_run");
});

test("owner request push path triggers collection without unavailable head_commit file arrays",()=>{
 const fs=require("node:fs"),path=require("node:path");
 const y=fs.readFileSync(path.join(__dirname,"../.github/workflows/odds-dfs-board-recovery.yml"),"utf8");
 a.match(y,/push:\s*\n\s*branches: \[main\]\s*\n\s*paths: \['\.github\/requests\/dec03-nba-paid-fallback\.txt'\]/);
 a.doesNotMatch(y,/github\.event\.head_commit\.added/);
 a.match(y,/if: \(github\.event_name == 'schedule' \|\| github\.event_name == 'workflow_dispatch' \|\| github\.event_name == 'push'\) && github\.ref == 'refs\/heads\/main' && github\.run_attempt == 1/);
});

test("NBA primary manual lane is actual-time per run, only NBA, keeps reserve and never repeats the same run",async()=>{
 const m=new Map(),v={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)??null};
 const now="2026-12-03T23:50:00Z",ev={...e,commence_time:"2026-12-04T04:00:00Z"};
 const payload={...d,...ev,bookmakers:[{...d.bookmakers[0],markets:[{...d.bookmakers[0].markets[0],last_update:now}]}]};
 let balance=5000,cost=0;
 const client=async u=>{const p=new URL(u).pathname;let body,c=0;
  if(p.endsWith("/sports"))body=[{key:e.sport_key,active:true},{key:"icehockey_nhl",active:true}];
  else if(p.endsWith("/basketball_nba/events"))body=[ev];
  else if(p.includes(ev.id)){body=payload;c=1;}else throw Error("unexpected scope");
  balance-=c;cost+=c;return new Response(JSON.stringify(body),{headers:{"x-requests-last":String(c),"x-requests-remaining":String(balance)}});
 };
 const opt={client,make:()=>v,clock:()=>now},manual={...env,NBA_PRIMARY_MANUAL:"true"};
 const result=await run(manual,opt);a.equal(result.archiveLane,"odds-dfs-nba-manual-123");a.equal(result.reserve,2000);a.equal(result.creditsUsed,2);a.equal(result.originalOfferIdsVerified,false);
 a.equal((await run(manual,opt)).status,"manual_nba_primary_already_claimed");a.equal(cost,2);
 const second=await run({...manual,GITHUB_RUN_ID:"456"},opt);a.equal(second.creditsUsed,2);a.equal(cost,4);
});

test("delayed known cron can use actual 09 hour only with explicit recovery; no late paid access",async()=>{
 const sch={...env,GITHUB_EVENT_NAME:"schedule",GITHUB_EVENT_SCHEDULE:"27 6 * * *",ACTUAL_HOUR_RECOVERY:"true"};
 const m=new Map(),v={putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;},read:async k=>m.get(k)??null};let t="2026-12-02T17:01:00Z",calls=0;
 const client=async u=>{calls++;return new Response(JSON.stringify([]),{headers:{"x-requests-last":"0","x-requests-remaining":"18720"}});};
 const r=await run(sch,{clock:()=>t,client,make:()=>v});a.equal(r.targetSlot,"09");a.equal(r.triggerIdentification,"actual_hour_schedule_recovery");a.equal(r.scheduledCaptureVerified,false);a.equal(calls,1);
 a.equal((await run({...sch,GITHUB_EVENT_SCHEDULE:"0 9 * * *",GITHUB_RUN_ID:"456"},{clock:()=>t,client,make:()=>v})).status,"scheduled_slot_already_claimed");
 t="2026-12-02T18:01:00Z";a.equal((await run(sch,{clock:()=>t,client,make:()=>v})).status,"outside_authorized_run");a.equal(calls,1);
});

test("unmatched archive event never loads historical data; no event cache retains all sport histories",async()=>{
 const {integrate}=require("../scripts/odds-dfs-model-input.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs");
 const source={kind:"restricted_odds_dfs_event_v1",source:"The Odds API",event:e,date:"2026-12-01",targetSlot:"09",observedAt:at,rows:normalize(d,e,["player_points"],at)};
 const raw=Buffer.from(JSON.stringify(source)),digest=sha(raw),base="morning/2026-12-01/09/odds-dfs/NBA/"+e.id,mem=new Map([[base+".json",raw],[base+"-receipt.json",Buffer.from(JSON.stringify({sha256:digest,eventId:e.id,rows:source.rows.length,observedAt:at,readbackAt:at}))]]);
 const store={read:async k=>mem.get(k)??null,putIfAbsent:async(k,v)=>{if(mem.has(k))return false;mem.set(k,v);return true;}};
 const report={date:source.date,targetSlot:"09",archiveLane:"odds-dfs",events:[{sport:"NBA",eventId:e.id,sha256:digest,archiveReadbackVerified:true}]};
 let calls=0;const result=await integrate(report,store,{identities:async()=>[],prior:()=>{calls++;throw Error("history must not load");}});
 a.equal(calls,0);a.equal(result.events[0].eventMatched,false);a.equal(result.events[0].sourceRows,1);a.equal(result.researchRows,0);
});
test("NFL events use the single-cutoff history reader; NBA and NHL keep the ordinary one",async()=>{
 const {integrate}=require("../scripts/odds-dfs-model-input.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs");
 const got=[];
 for(const sport of ["NFL","NBA","NHL"]){
  const source={kind:"restricted_odds_dfs_event_v1",source:"The Odds API",event:e,date:"2026-12-01",targetSlot:"09",observedAt:at,rows:normalize(d,e,["player_points"],at)};
  const raw=Buffer.from(JSON.stringify(source)),digest=sha(raw),base="morning/2026-12-01/09/odds-dfs/"+sport+"/"+e.id,mem=new Map([[base+".json",raw],[base+"-receipt.json",Buffer.from(JSON.stringify({sha256:digest,eventId:e.id,rows:source.rows.length,observedAt:at,readbackAt:at}))]]);
  const store={read:async k=>mem.get(k)??null,putIfAbsent:async(k,v)=>{if(mem.has(k))return false;mem.set(k,v);return true;}};
  const matched={sport,eventId:"g",startAt:e.commence_time,observedAt:new Date(Date.parse(at)-60000).toISOString(),roster:[],teams:[{code:e.home_team,homeAway:"home"},{code:e.away_team,homeAway:"away"}]};
  const result=await integrate({date:source.date,targetSlot:"09",archiveLane:"odds-dfs",events:[{sport,eventId:e.id,sha256:digest,archiveReadbackVerified:true}]},store,
   {identities:async()=>[matched],loadHistory:(root,clock,s,options)=>{got.push([s,clock,options]);return [];}});
  a.equal(result.events[0].eventMatched,true);
 }
 a.deepEqual(got,[["NFL",at,{oneCutoff:true}],["NBA",at,{}],["NHL",at,{}]]);
});
test("sport-scoped history rejects invalid sports before archive access",()=>{
 a.throws(()=>require("../scripts/dfs-research-history.cjs").load("/missing",at,"CS2"),/history_sport/);
 a.throws(()=>require("../scripts/morning-paper-research.cjs").history("/missing",at,{sport:"CS2"}),/history_sport/);
});

 test("later exact NBA roster supplements missing original names without backdating or overriding conflicts",()=>{
 const {evaluate}=require("../scripts/odds-dfs-model-input.cjs");
 const event={sport:"NBA",eventId:"game",startAt:e.commence_time,observedAt:at,teams:[{code:"AAA",homeAway:"home",aliases:["A"]},{code:"BBB",homeAway:"away",aliases:["B"]}],roster:[]};
 const laterAt=new Date(Date.parse(at)+60000).toISOString(),later={...event,observedAt:laterAt,identityProofs:["a".repeat(64),"b".repeat(64)],roster:[{playerId:"p",name:"Player A",team:"AAA"}]};
 const doc={event:e,observedAt:at,rows:normalize(d,e,["player_points"],at)},hist=Array.from({length:8},(_,i)=>({sport:"NBA",market:"points",playerId:"p",eventId:"old-"+i,startAt:new Date(Date.parse(at)-(i+3)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+2)*86400000).toISOString(),value:22,officialFinal:true}));
 const opt={laterEvent:later,identityCutoff:laterAt},result=evaluate(doc,"NBA",[event],hist,opt);a.equal(result.rows.length,1);a.equal(result.rows[0].identityEvidenceAt,laterAt);a.equal(result.rows[0].observedAt,at);a.equal(result.rows[0].prospectiveFreeze,false);a.equal(result.rows[0].identityEvidenceAfterCapture,true);
 a.equal(evaluate(doc,"NBA",[event],hist,{...opt,laterEvent:{...later,eventId:"other"}}).rows.length,0);
 a.equal(evaluate(doc,"NBA",[event],hist,{...opt,laterEvent:{...later,identityProofs:["a".repeat(64),"a".repeat(64)]}}).rows.length,0);
 a.equal(evaluate(doc,"NBA",[{...event,roster:[{playerId:"x",name:"Player A",team:"AAA"},{playerId:"y",name:"Player A",team:"AAA"}]}],hist,opt).rows.length,0);
 });
test("scheduled captures rotate today's events evenly across sports before later events",()=>{
 const {scheduledOrder}=require("../scripts/odds-dfs-board-recovery.cjs");
 const ev=(sport,iso)=>({sport,key:sport,e:{id:sport+iso,commence_time:iso}});
 const q=[ev("NBA","2026-12-13T00:00:00Z"),ev("NBA","2026-12-13T00:30:00Z"),ev("NBA","2026-12-13T01:00:00Z"),ev("NHL","2026-12-13T00:10:00Z"),ev("NHL","2026-12-13T00:40:00Z"),ev("NFL","2026-12-13T21:00:00Z"),ev("NFL","2026-12-14T18:00:00Z")];
 a.deepEqual(scheduledOrder(q,"2026-12-12").map(x=>x.sport),["NBA","NHL","NBA","NHL","NBA","NFL","NFL"]);
 a.deepEqual(scheduledOrder(q,"2026-12-12").slice(0,2).map(x=>x.e.id),["NBA2026-12-13T00:00:00Z","NHL2026-12-13T00:10:00Z"]);
});
