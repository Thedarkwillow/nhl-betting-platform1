"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const S=require("../src/propline-lineup-source.cjs"),C=require("../scripts/collect-propline-lineups.cjs"),A=require("../scripts/lineup-conditioned-receipts.cjs"),M=require("../src/lineup-conditioned-research.cjs");
const at="2026-12-20T19:05:00Z",obs="2026-12-20T18:55:00Z",startAt="2026-12-20T22:00:00Z",since="2026-12-20T18:50:00Z",h="a".repeat(64),j="b".repeat(64),teams=[{code:"AAA",homeAway:"home"},{code:"BBB",homeAway:"away"}];
const nba=()=>{
 const e={sport:"NBA",eventId:"22600123",startAt,observedAt:obs,teams,identityProofs:[h,j],roster:[]};
 const g={event_id:369,source_game_id:"0022600123",game_date:"2026-12-20",teams:[]};
 for(const [k,tm] of ["AAA","BBB"].entries()){
  const t={team_abbr:tm,home:k===0,status:"confirmed",updated_at:obs,players:[]};
  for(let i=0;i<7;i++){
   const id=String(k*10+i+1),name="Test Player "+id,position=["PG","SG","SF","PF","C","SG","PF"][i];
   e.roster.push({playerId:id,name,position,team:tm});
   t.players.push({player_id:"nba:"+id,player_name:name,position,status:"confirmed",since,role:i<5?"starter":i===5?"bench":"inactive"});
  }
  g.teams.push(t);
 }
 return {e,doc:{sport:"basketball_nba",count:1,games:[g]}};
};
const nfl=()=>{
 const tc=[{code:"BUF",homeAway:"home"},{code:"MIA",homeAway:"away"}],gameId="2026_15_MIA_BUF",e={sport:"NFL",eventId:gameId,startAt,observedAt:obs,teams:tc,identityProofs:[h,j],roster:[]};
 const g={event_id:444,source_game_id:"401777111",game_date:"2026-12-20",teams:[]};
 const rosters=[];
 for(const [k,{code:tm}] of tc.entries()){
  const t={team_abbr:tm,home:k===0,status:"confirmed",updated_at:obs,players:[]};
  for(let i=0;i<3;i++){
   const n=k*10+i+1,id="00-"+String(n).padStart(7,"0"),name="Example "+n,position=["QB","G","CB"][i],espnId=String(n+100);
   e.roster.push({playerId:id,name,position,team:tm});rosters.push({gsisId:id,espnId,name,week:15,team:tm});
   t.players.push({player_id:"espn:"+espnId,player_name:name,position,status:"confirmed",since,role:i===2?"inactive":"starter"});
  }
  g.teams.push(t);
 }
 return {e,doc:{sport:"football_nfl",games:[g]},nfl:[{digest:h,doc:{observedAt:obs,games:[{gameId,espnEventId:"401777111",startAt,home:"BUF",away:"MIA",week:15,completedScoreObserved:false}],rosters}}]};
};
const nhl=()=>{
 const e={sport:"NHL",eventId:"2026020123",startAt,observedAt:obs,teams,identityProofs:[h,j],roster:[]};
 const g={source_game_id:e.eventId,game_date:"2026-12-20",teams:[]};
 for(const [k,tm] of ["AAA","BBB"].entries()){
  const t={team_abbr:tm,home:k===0,status:"confirmed",updated_at:obs,players:[]};
  for(let i=0;i<3;i++){const id=String(k*10+i+1),name="Hockey "+id,position=i===0?"G":"D";e.roster.push({playerId:id,name,position,team:tm});t.players.push({player_id:"nhl:"+id,player_name:name,position,status:"confirmed",since,role:["starting_goalie","active","scratched"][i]});}
  g.teams.push(t);
 }
 return {e,doc:{sport:"hockey_nhl",games:[g]}};
};
test("NBA verified 5 each, confirmed bench and inactive; keep expected without promoting",()=>{
 const {e,doc}=nba(),r=S.normalize(doc,"NBA",[e],[],at);
 assert.equal(r.matched,1);assert.equal(r.rows.filter(x=>x.kind==="nba_published_starter").length,10);
 assert.equal(r.rows.filter(x=>x.kind==="nba_not_listed_starter").length,2);assert.equal(r.rows.filter(x=>x.kind==="out").length,2);
 doc.games[0].teams[0].status="expected";assert.equal(S.normalize(doc,"NBA",[e],[],at).rows.filter(x=>x.team==="AAA"&&x.kind).length,0);
});
test("partial/mismatched five, changed team, missing player, duplicate game and late clock rejected",()=>{
 const {e,doc}=nba();doc.games[0].teams[0].players[0].player_name="Wrong";
 assert.equal(S.normalize(doc,"NBA",[e],[],at).rows.filter(x=>x.team==="AAA"&&x.kind==="nba_published_starter").length,0);
 assert.equal(S.normalize(doc,"NBA",[{...e,startAt:at}],[],at).rows.length,0);
 assert.equal(S.normalize(doc,"NBA",[{...e,identityProofs:[h]}],[],at).rows.length,0);
 doc.games.push(structuredClone(doc.games[0]));assert.equal(S.normalize(doc,"NBA",[e],[],at).rows.length,0);
});
test("NFL exact ESPN-to-GSIS game and weekly roster crosswalk supports QB, OL and defensive inactive",()=>{
 const x=nfl(),r=S.normalize(x.doc,"NFL",[x.e],x.nfl,at);
 assert.equal(r.rows.filter(y=>y.kind==="announced_qb").length,2);assert.equal(r.rows.filter(y=>y.kind==="announced_starter").length,2);
 assert.equal(r.rows.filter(y=>y.kind==="out").length,2);
 assert.equal(S.normalize(x.doc,"NFL",[x.e],[],at).rows.length,0);
 x.nfl[0].doc.rosters[0].week=14;assert.equal(S.normalize(x.doc,"NFL",[x.e],x.nfl,at).rows.filter(y=>y.kind==="announced_qb").length,1);
});
test("NHL scratches and confirmed starting goalie, no projective forward lines or inferred out status",()=>{
 const x=nhl(),r=S.normalize(x.doc,"NHL",[x.e],[],at);
 assert.equal(r.rows.filter(y=>y.kind==="confirmed_goalie").length,2);assert.equal(r.rows.filter(y=>y.kind==="out").length,2);
 assert.equal(r.rows.filter(y=>y.providerRole==="active"&&y.kind==="available"&&y.positivePregameRosterVerified===true&&y.positiveParticipationVerified===false).length,2);
 assert.equal(r.rows.filter(y=>y.providerRole==="active"&&y.kind!=="available").length,0);
});
function mem(){
 const map=new Map(),a={read:async k=>map.get(k)??null,putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;}};
 return {a,map,store:async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");assert.deepEqual(await a.read(k),b);}};
}
const headers=(used=10)=>new Headers({"X-Daily-Limit":"1000","X-Daily-Used":String(used),"X-Daily-Remaining":String(1000-used),"X-Daily-Reset":String(Date.parse("2026-12-21T00:00:00Z")/1000)});
function seed(map,remaining=991){map.set("morning/propline-lineups-v1/quota/2026-12-20/operator-seed.json",Buffer.from(JSON.stringify({kind:"operator_dashboard_quota_observation_v1",day:"2026-12-20",remaining,observedAt:at,providerVerified:false})));}
test("all three free endpoint calls, immutable source/receipt readback, dedup and scorer consumption",async()=>{
 const f=[nba(),nfl(),nhl()],{a,map,store}=mem(),events=f.map(x=>x.e),seen=[];
 seed(map);const opts={clock:()=>at,key:"fixture-only",identity:async()=>events,nfl:async()=>f[1].nfl,store,client:async(url,options)=>{seen.push(url);assert.equal(options.headers["X-API-Key"],"fixture-only");const x=f.find(x=>url.endsWith("/"+x.doc.sport+"/lineups"));return new Response(JSON.stringify(x.doc),{headers:headers(9+seen.length)});}};
 const summary=await C.collect(a,opts);assert.equal(summary.requests,3);assert.equal(summary.sports.NBA.actionable,14);assert.equal(summary.sports.NFL.actionable,6);assert.equal(summary.sports.NHL.actionable,4);
 assert.equal((await C.collect(a,opts)).requests,0);assert.equal(seen.length,3);
 const providerClaims=await C.read(a,"NBA",at),board={sport:"NBA",observedAt:at},o={sport:"NBA",market:"points",playerId:"1",team:"AAA",opponent:"BBB",eventId:f[0].e.eventId,startAt,line:11.5,tier:"standard",archivedContextShadow:{status:"paper_challenger",knownThrough:at,probability:{higher:.45,lower:.55,tie:0}}};
 const lookup=A.bind({board,events,providerClaims}),claims=lookup(o);assert.equal(claims.filter(x=>x.source==="PropLine").length,26);
 assert.equal(claims.filter(x=>x.source==="PropLine"&&x.kind==="available"&&x.positivePregameRosterVerified===true).length,12);
 assert.ok(claims.every(x=>x.positiveParticipationVerified!==true));
 const hist=[],rows=[];
 for(let i=0;i<18;i++){const st=new Date(Date.parse(at)-(24-i)*86400000).toISOString(),starter=i%2===0;rows.push({...o,eventId:"past"+i,startAt:st,availableAt:new Date(Date.parse(st)+4*3600000).toISOString(),officialFinal:true,value:starter?22:7,workload:{unit:"minutes",value:starter?36:16}});hist.push({eventId:"past"+i,team:"AAA",startAt:st,retainedAt:obs,digest:h,starterIds:[starter?"1":"6","2","3","4","5"]});}
 const result=A.attach(board,[o],rows,{lineupClaims:lookup,nbaHistoryRoles:hist});
 assert.equal(result.changed,1);assert.equal(o.lineupConditionedShadow.status,"scored");assert.notEqual(o.lineupConditionedShadow.probability.higher,.45);assert.equal(o.lineupConditionedShadow.approved,false);
 assert.equal((await C.read(a,"NBA","2026-12-20T20:30:00Z")).length,0);
 const rec=JSON.parse(map.get(C.slot("NBA",at)+"/receipt.json"));map.set(C.slot("NBA",at)+"/"+rec.digest+".json",Buffer.from("tampered"));
 await assert.rejects(C.read(a,"NBA",at),/propline_digest/);
});
test("protected window, missing key, quota proof, durable hold on 403 and no repeated source access",async()=>{
 const {a,map,store}=mem(),x=nba(),opts={clock:()=>at,key:"fixture",store,identity:async()=>[x.e],nfl:async()=>[],client:async()=>new Response("",{status:403})};
 assert.equal((await C.collect(a,{...opts,clock:()=>"2026-12-20T17:00:00Z"})).requests,0);
 assert.equal((await C.collect(a,{...opts,key:""})).status,"credential_missing");
 assert.equal(C.quota(new Headers(),at),null);assert.equal(C.quota(headers(),at).left,990);
 assert.equal((await C.collect(a,opts)).status,"quota_seed_required");seed(map);assert.equal((await C.collect(a,opts)).requests,1);assert.equal((await C.collect(a,opts)).status,"provider_hold");
});
test("NHL PropLine-confirmed opposing starter changes independent goalie cohort projection",()=>{
 const x=nhl(),board={sport:"NHL",observedAt:at},offer={sport:"NHL",market:"sog",eventId:x.e.eventId,playerId:"2",team:"AAA",opponent:"BBB",startAt,line:3.5,tier:"standard",archivedContextShadow:{status:"paper_challenger",knownThrough:at,probability:{higher:.45,lower:.55,tie:0}}};
 const claims=S.normalize(x.doc,"NHL",[x.e],[],at).rows.filter(r=>r.kind==="confirmed_goalie").map(r=>({...r,digest:h,retainedAt:at})),lookup=A.bind({board,events:[x.e],providerClaims:claims});
 const rows=[],goalieHistory=[];
 for(let i=0;i<18;i++){const st=new Date(Date.parse(at)-(24-i)*86400000).toISOString(),final=new Date(Date.parse(st)+4*3600000).toISOString(),same=i%2===0;rows.push({...offer,eventId:"past"+i,startAt:st,availableAt:final,officialFinal:true,value:same?2:4,workload:{unit:"ice_minutes",value:18}});goalieHistory.push({eventId:"past"+i,team:"BBB",playerId:same?"11":"15",startAt:st,availableAt:final,retainedAt:obs,digest:h,started:true});}
 const res=A.attach(board,[offer],rows,{lineupClaims:lookup,goalieHistory});assert.equal(res.changed,1);assert.ok(offer.lineupConditionedShadow.goalieRole);assert.equal(offer.lineupConditionedShadow.approved,false);
});
test("NFL PropLine QB switch reaches receiver model through current verified crosswalk",()=>{
 const x=nfl(),board={sport:"NFL",observedAt:at},p="00-0000002",qb="00-0000001",old="00-0000100";
 // Add a fictional receiver to the verified fixture roster; the forecast is
 // intentionally made on the same mock event and not a real betting offer.
 x.e.roster.find(r=>r.playerId===p).position="WR";
 const o={sport:"NFL",market:"receiving_yards",eventId:x.e.eventId,playerId:p,team:"BUF",opponent:"MIA",startAt,line:15.5,tier:"standard",archivedContextShadow:{status:"paper_challenger",knownThrough:at,probability:{higher:.45,lower:.55,tie:0}}};
 const claims=S.normalize(x.doc,"NFL",[x.e],x.nfl,at).rows.filter(r=>r.kind==="announced_qb").map(r=>({...r,digest:h,retainedAt:at})),lookup=A.bind({board,events:[x.e],providerClaims:claims});
 const rows=[],games=[],rosters=[],playerRows=[],qbRows=[],fmt=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
 for(let i=0;i<18;i++){const st=new Date(Date.parse(at)-(24-i)*86400000).toISOString(),final=new Date(Date.parse(st)+4*3600000).toISOString(),g="past"+i,starting=i>=12?qb:old,targets=starting===qb?12:4,parts=Object.fromEntries(fmt.formatToParts(new Date(st)).map(x=>[x.type,x.value]));
  rows.push({...o,eventId:g,startAt:st,availableAt:final,officialFinal:true,value:targets*2,workload:{unit:"targets",value:targets}});
  games.push({gameId:g,week:i+1,season:2026,home:"BUF",away:"MIA",startAt:st,completedScoreObserved:true});
  for(const id of [p,starting])rosters.push({week:i+1,gsisId:id,team:"BUF"});
  playerRows.push({gameId:g,playerId:p,team:"BUF",opponent:"MIA",gameStartAt:st,stats:{attempts:0,carries:0,targets}},{gameId:g,playerId:starting,team:"BUF",opponent:"MIA",gameStartAt:st,stats:{attempts:30,carries:0,targets:0}});
  qbRows.push({eventId:g,season:2026,week:i+1,home:"BUF",away:"MIA",day:parts.year+"-"+parts.month+"-"+parts.day,time:parts.hour+":"+parts.minute,homeQB:starting,awayQB:"00-0000999"});
 }
 const res=A.attach(board,[o],rows,{lineupClaims:lookup,qbRows,nflDocs:[{digest:h,doc:{season:2026,observedAt:obs,games,rosters,playerRows}}]});assert.equal(res.changed,1);assert.equal(o.lineupConditionedShadow.qb.kind,"same_team_announced_qb_cohort");assert.equal(o.lineupConditionedShadow.approved,false);
});

test("near-reserve seed blocks all requests",async()=>{const {a,map,store}=mem();seed(map,100);const r=await C.collect(a,{clock:()=>at,key:"fixture",store,client:async()=>{throw Error("must not call")}});assert.equal(r.requests,0);assert.equal(r.status,"quota_seed_invalid");});
test("daily bootstrap makes one documented free request, persists actual quota, resumes same ledger without operator input",async()=>{
 const {a,map,store}=mem(),x=nba(),calls=[];
 const opts={clock:()=>at,key:"fixture-only",autoBootstrap:true,identity:async()=>[x.e],nfl:async()=>[],store,
  client:async(url)=>{calls.push(url);return new Response(JSON.stringify(url.endsWith("/sports")?[]:x.doc),{headers:headers(9+calls.length)});}};
 const s=await C.collect(a,opts);assert.equal(s.requests,2);assert.equal(s.bootstrapQuotaRemaining,990);assert.equal(s.sports.NBA.quotaRemaining,989);
 assert.ok(map.has("morning/propline-lineups-v1/quota/2026-12-20/bootstrap/response.json"));
 assert.equal((await C.collect(a,opts)).requests,0);assert.equal(calls.length,2);
});
test("daily bootstrap does not retry unknown, non-free or reserve-exhausted responses",async()=>{
 const x=nba();
 for(const [response,status] of [[new Response("",{status:429}),"quota_bootstrap_http_429"],[new Response("",{headers:headers(900)}),"daily_reserve"],[new Response("",{headers:new Headers()}),"quota_bootstrap_unverified"]]){
  const {a,store}=mem();let calls=0;const opts={clock:()=>at,key:"fixture-only",autoBootstrap:true,identity:async()=>[x.e],nfl:async()=>[],store,client:async()=>{calls++;return response;}};
  assert.equal((await C.collect(a,opts)).status,status);
  assert.equal((await C.collect(a,opts)).requests,0);assert.equal(calls,1);
 }
});
test("PropLine adverse injuries bind exact roster for all sports; NBA official status and time are honored",()=>{
 for(const f of [nba(),nfl(),nhl()]){
  const p=f.doc.games[0].teams[0].players[0],tm=f.doc.games[0].teams[0].team_abbr;
  const d={sport:f.doc.sport,count:1,players:[{player_name:p.player_name,player_id:p.player_id,team_abbr:tm,position:p.position,status_code:"out",source_updated_at:obs}]};
  const r=S.normalizeInjuries(d,f.e.sport,[f.e],f.nfl??[],at);assert.equal(r.rows.length,1);assert.equal(r.rows[0].kind,"out");assert.equal(r.rows[0].positiveParticipationVerified,false);
  assert.equal(S.normalizeInjuries(d,f.e.sport,[{...f.e,roster:[]}],f.nfl??[],at).rows.length,0);
  if(f.e.sport==="NBA"){
   Object.assign(d.players[0],{official_game_at:startAt,official_report_at:at,official_status:"Available"});
   assert.equal(S.normalizeInjuries(d,"NBA",[f.e],[],at).rows.length,0);
   d.players[0].official_status="Questionable";assert.equal(S.normalizeInjuries(d,"NBA",[f.e],[],at).rows[0].kind,"questionable");
  }
 }
});
test("injury source archived and raw readback changes availability hold without treating roster report as actual participation",async()=>{
 const {a,map,store}=mem(),f=nba(),p=f.doc.games[0].teams[0].players[0],calls=[];
 const injury={sport:f.doc.sport,count:1,players:[{player_name:p.player_name,player_id:p.player_id,team_abbr:"AAA",status_code:"out",source_updated_at:obs}]};
 seed(map);
 const opts={clock:()=>at,key:"fixture-only",includeInjuries:true,identity:async()=>[f.e],nfl:async()=>[],store,client:async(url)=>{calls.push(url);return new Response(JSON.stringify(url.endsWith("/injuries")?injury:f.doc),{headers:headers(9+calls.length)});}};
 const s=await C.collect(a,opts);assert.equal(s.requests,2);assert.equal(s.injuries.NBA.rows,1);
 const R=require("../scripts/role-propline-archive-reader.cjs"),providerClaims=await R.read(a,"NBA",at);
 const board={sport:"NBA",observedAt:at},o={sport:"NBA",market:"points",playerId:"1",team:"AAA",opponent:"BBB",eventId:f.e.eventId,startAt,line:11.5,tier:"standard",archivedContextShadow:{status:"paper_challenger",knownThrough:at,probability:{higher:.45,lower:.55,tie:0}}};
 const lookup=A.bind({board,events:[f.e],providerClaims}),claims=lookup(o);assert.ok(claims.some(x=>x.playerId==="1"&&x.kind==="out"&&x.reportScope==="current_team_injury_report"));
 assert.ok(M.currentClaims===undefined||!M.currentClaims(o,claims,at).some(x=>x.playerId==="1"&&x.kind==="available"));
 const summary=A.attach(board,[o],[],{lineupClaims:lookup});assert.equal(summary.states.withheld_player_availability,1);
 const k=C.slot("NBA",at).replace("propline-lineups-v1","propline-injuries-v1"),r=JSON.parse(map.get(k+"/receipt.json"));
 const data=JSON.parse(map.get(k+"/"+r.digest+".json"));map.set(k+"/raw-"+data.sourceDigest+".json",Buffer.from("tampered"));
 await assert.rejects(R.read(a,"NBA",at),/propline_injury_raw_digest/);
});

test("counts-only NHL event and player diagnostics preserve the exact roster gate",()=>{
 const f=nhl(),good=S.normalize(f.doc,"NHL",[f.e],[],at);
 assert.equal(good.diagnostics.counts.matched_event,1);
 assert.equal(good.diagnostics.counts.retained_rows,good.rows.length);
 const bad=structuredClone(f.doc);bad.games[0].source_game_id="2026029999";
 const missing=S.normalize(bad,"NHL",[f.e],[],at);
 assert.equal(missing.rows.length,0);assert.equal(missing.diagnostics.counts.event_source_id_crosswalk_missing,1);
 const wrong=structuredClone(f.doc);wrong.games[0].teams[0].players[0].player_name="Unmatched";
 const partial=S.normalize(wrong,"NHL",[f.e],[],at);
 assert.equal(partial.diagnostics.counts.exact_player_identity_unmatched,1);
 assert.equal(partial.rows.length,good.rows.length-1);
 assert.ok(!JSON.stringify(partial.diagnostics).includes("Unmatched"));
});

test("lineup rejections distinguish current identity, explicit team-pair conflict and exact date conflict",()=>{
 const f=nhl(),badDate=structuredClone(f.doc),badTeam=structuredClone(f.doc);
 badDate.games[0].game_date="2026-12-19";
 badTeam.games[0].teams[0].team_abbr="CCC";
 const cases=[[f.doc,[],"no_current_sport_identity"],[f.doc,[{...f.e,identityProofs:[h]}],"current_identity_proof_or_clock_unverified"],[badTeam,[f.e],"source_game_id_team_pair_conflict"],[badDate,[f.e],"source_game_id_game_date_conflict"]];
 for(const [doc,events,reason] of cases){const r=S.normalize(doc,"NHL",events,[],at);assert.equal(r.rows.length,0);assert.equal(r.diagnostics.counts.no_current_exact_team_date_identity,1);assert.equal(r.diagnostics.counts[reason],1);}
 const good=S.normalize(f.doc,"NHL",[f.e],[],at);assert.equal(good.diagnostics.counts.matched_event,1);
});

test("early NBA injury collection permits only exact timely official event reports, not generic team news",async()=>{
 const f=nba(),early="2026-12-21T03:30:00Z";f.e.startAt=early;
 const p=f.doc.games[0].teams[0].players[0],claim={player_name:p.player_name,player_id:p.player_id,team_abbr:"AAA",status_code:"out",source_updated_at:obs,official_game_at:early,official_report_at:at,official_status:"Questionable"};
 const doc={sport:f.doc.sport,count:1,players:[claim]};
 const exact=S.normalizeInjuries(doc,"NBA",[f.e],[],at);
 assert.equal(exact.rows[0]?.kind,"questionable");assert.equal(exact.diagnostics.counts.retained_official_game_rows,1);assert.equal(exact.diagnostics.counts.retained_early_official_game_rows,1);
 const missingReport=S.normalizeInjuries({...doc,players:[{...claim,official_game_at:null}]},"NBA",[f.e],[],at);
 assert.equal(missingReport.rows.length,0);assert.equal(missingReport.diagnostics.counts.early_nba_official_game_or_report_clock_unverified,1);
 for(const bad of [{official_game_at:startAt},{official_report_at:"2026-12-20T19:06:00Z"},{official_status:"Available"},{official_report_at:"2026-12-19T20:00:00Z"},{official_game_at:null}]){
   assert.equal(S.normalizeInjuries({...doc,players:[{...claim,...bad}]},"NBA",[f.e],[],at).rows.length,0);
 }
 assert.equal(S.normalizeInjuries(doc,"NBA",[{...f.e,identityProofs:[h]}],[],at).rows.length,0);
 const other={...f.e,eventId:"22600124",startAt:"2026-12-22T03:30:00Z"};
 assert.equal(S.normalizeInjuries({...doc,players:[{...claim,official_game_at:other.startAt}]},"NBA",[other],[],at).rows.length,0);
 const {a,map,store}=mem(),calls=[];
 const opts={clock:()=>at,key:"fixture",includeInjuries:true,includeOdds:true,autoBootstrap:true,includeShotZones:false,identity:async()=>[f.e],nfl:async()=>[],store,client:async url=>{
   calls.push(url);return new Response(JSON.stringify(url.endsWith("/sports")?[]:doc),{headers:headers(9+calls.length)});
 }};
 const s=await C.collect(a,opts);assert.equal(s.requests,2);
 assert.equal(s.injuries.NBA.rows,1);assert.equal(s.sports.NBA.status,"no_upcoming_identity");assert.equal(s.odds.NBA.status,"no_upcoming_identity");
 assert.equal(s.paidRequests,0);
 assert.deepEqual(calls,["https://api.prop-line.com/v1/sports","https://api.prop-line.com/v1/sports/basketball_nba/injuries"]);
 const rows=await require("../scripts/role-propline-archive-reader.cjs").read(a,"NBA",at);
 assert.equal(rows.length,1);assert.equal(rows[0].reportScope,"nba_official_game_injury_report");assert.equal(rows[0].positiveParticipationVerified,false);
 assert.equal((await C.collect(a,opts)).requests,0);
});

test("early-only trigger cannot call other endpoints when new near-game identities arrive",async()=>{
 const f=nba(),n=nfl(),{a,map,store}=mem(),calls=[],p=f.doc.games[0].teams[0].players[0];
 const doc={sport:f.doc.sport,count:1,players:[{player_name:p.player_name,player_id:p.player_id,team_abbr:"AAA",status_code:"out",source_updated_at:obs}]};
 seed(map);
 const r=await C.collect(a,{clock:()=>at,key:"fixture-only",earlyNBAInjuriesOnly:true,includeOdds:true,includeShotZones:true,identity:async()=>[f.e,n.e],nfl:async()=>{throw Error("unexpected NFL lookup")},store,client:async url=>{calls.push(url);return new Response(JSON.stringify(doc),{headers:headers(9+calls.length)});}});
 assert.equal(r.requests,1);
 assert.deepEqual(calls,["https://api.prop-line.com/v1/sports/basketball_nba/injuries"]);
 assert.equal(r.paidRequests,0);
});



test("exact official NBA injury selects only its game during overlapping early and near-game windows",async()=>{
 const f=nba(),near=f.e,early={...near,eventId:"22600124",startAt:"2026-12-21T18:00:00Z"};
 const p=f.doc.games[0].teams[0].players[0],claim={player_name:p.player_name,player_id:p.player_id,team_abbr:"AAA",status_code:"out",source_updated_at:obs,official_game_at:early.startAt,official_report_at:at,official_status:"Questionable"};
 const doc={sport:f.doc.sport,count:1,players:[claim]},events=[near,early];
 const actual=S.normalizeInjuries(doc,"NBA",events,[],at);
 assert.equal(actual.rows.length,1);
 assert.equal(actual.rows[0].eventId,early.eventId);
 assert.equal(actual.rows[0].kind,"questionable");
 assert.equal(actual.rows[0].positiveParticipationVerified,false);
 assert.equal(actual.rows[0].positivePregameRosterVerified,false);
 assert.equal(actual.diagnostics.counts.retained_early_official_game_rows,1);
 // A matching official available status is not an adverse claim about the earlier game.
 assert.equal(S.normalizeInjuries({...doc,players:[{...claim,official_status:"Available"}]},"NBA",events,[],at).rows.length,0);
 // Ambiguous exact clock, or missing exact roster, must not fall back to the other game's roster.
 assert.equal(S.normalizeInjuries(doc,"NBA",[near,early,{...early,eventId:"22600125"}],[],at).rows.length,0);
 assert.equal(S.normalizeInjuries(doc,"NBA",[near,{...early,roster:[]}],[],at).rows.length,0);
 const generic={...doc,players:[{...claim,official_game_at:null,official_report_at:null,official_status:null}]};
 assert.equal(S.normalizeInjuries(generic,"NBA",events,[],at).rows[0]?.eventId,near.eventId);
 // Existing collector's immutable raw/normalized receipt and archive reader preserve exact event.
 const {a,map,store}=mem();seed(map);
 const summary=await C.collect(a,{clock:()=>at,key:"fixture-only",earlyNBAInjuriesOnly:true,identity:async()=>events,store,
 client:async url=>{assert.ok(url.endsWith("/injuries"));return new Response(JSON.stringify(doc),{headers:headers(10)});}});
 assert.equal(summary.requests,1);assert.equal(summary.paidRequests,0);assert.equal(summary.injuries.NBA.rows,1);
 const rows=await require("../scripts/role-propline-archive-reader.cjs").read(a,"NBA",at);
 assert.equal(rows.length,1);assert.equal(rows[0].eventId,early.eventId);assert.equal(rows[0].positiveParticipationVerified,false);
});

test("unverified free quota reports the exact safe reason and route, and holds the rest of the UTC day without replay",async()=>{
 const f=nba(), cases=[
  [h=>h.delete("x-daily-used"),"header_missing"],
  [h=>h.set("x-daily-used","private-invalid-value"),"header_not_integer"],
  [h=>h.set("x-daily-limit","2000"),"unexpected_daily_limit"],
  [h=>{h.set("x-daily-used","0");h.set("x-daily-remaining","1000");},"invalid_quota_counts"],
  [h=>h.set("x-daily-remaining","991"),"quota_arithmetic_mismatch"],
  [h=>h.set("x-daily-reset","1"),"reset_outside_window"],
  [h=>h.set("x-daily-reset",String(Number(h.get("x-daily-reset"))-3600)),"reset_changed"],
  [h=>{h.set("x-daily-used","8");h.set("x-daily-remaining","992");},"usage_not_increased"]
 ];
 for(const [mutate,reason] of cases){
  const {a,map,store}=mem(),head=headers();mutate(head);seed(map);
  let calls=0;const opts={clock:()=>at,key:"fixture-only",identity:async()=>[f.e],nfl:async()=>[],store,includeInjuries:true,includeOdds:true,client:async()=>{calls++;return new Response(JSON.stringify(f.doc),{headers:head});}};
  const r=await C.collect(a,opts);
  assert.equal(r.status,"free_quota_unverified");assert.equal(r.requests,1);assert.equal(r.paidRequests,0);
  assert.deepEqual(r.quotaFailure,{sport:"NBA",sourceKind:"lineups",reason});
  assert.deepEqual(r.sports.NBA,{status:"free_quota_unverified",reason});
  assert.ok(!JSON.stringify(r).includes("private-invalid-value"));
  assert.ok(!map.has(C.slot("NBA",at)+"/receipt.json"));
  assert.ok(!map.has("morning/propline-lineups-v1/quota/2026-12-20/0/response.json"));
  const repeat=await C.collect(a,opts);
  assert.equal(repeat.status,"provider_hold");assert.equal(repeat.requests,0);assert.deepEqual(repeat.quotaFailure,r.quotaFailure);assert.equal(calls,1);assert.deepEqual(repeat.holdDiagnostics,{scope:"utc_day",reason:"free_quota_unverified",observedAt:new Date(at).toISOString()});
 }
});

test("bootstrap failure exposes only its fixed quota reason and still never retries unknown call",async()=>{
 const f=nba(),{a,map,store}=mem();let calls=0;
 const opts={clock:()=>at,key:"fixture-only",autoBootstrap:true,identity:async()=>[f.e],nfl:async()=>[],store,client:async()=>{calls++;return new Response("[]",{headers:new Headers()});}};
 const r=await C.collect(a,opts);assert.equal(r.status,"quota_bootstrap_unverified");assert.deepEqual(r.quotaFailure,{sport:null,sourceKind:"bootstrap",reason:"header_missing"});
 assert.ok(!map.has("morning/propline-lineups-v1/quota/2026-12-20/bootstrap/response.json"));
 assert.equal((await C.collect(a,opts)).status,"quota_bootstrap_prior_call_unverified");assert.equal(calls,1);
});

test("legacy or tampered quota hold remains effective but does not expose arbitrary stored reason",async()=>{
 const {a,map,store}=mem(),hold="morning/propline-lineups-v1/quota_hold/2026-12-20.json";
 for(const b of [Buffer.from("not-json"),Buffer.from(JSON.stringify({status:"free_quota_unverified",quotaFailure:{sport:"NBA",sourceKind:"odds",reason:"private-host-value"}}))]){
  map.set(hold,b);
  const r=await C.collect(a,{clock:()=>at,key:"fixture-only",store,client:async()=>{throw Error("must not call");}});
  assert.equal(r.status,"provider_hold");assert.equal(r.requests,0);assert.equal(r.quotaFailure,undefined);
 }
});

test("third-call NBA odds quota failure preserves earlier verified lineup and injury receipts",async()=>{
 const f=nba(),{a,map,store}=mem();seed(map);const calls=[];
 const opts={clock:()=>at,key:"fixture-only",identity:async()=>[f.e],nfl:async()=>[],store,includeInjuries:true,includeOdds:true,client:async url=>{
  calls.push(url);
  if(url.includes("/lineups"))return new Response(JSON.stringify(f.doc),{headers:headers(10)});
  if(url.includes("/injuries"))return new Response(JSON.stringify({sport:f.doc.sport,count:0,players:[]}),{headers:headers(11)});
  return new Response("[]",{headers:headers(10)});
 }};
 const r=await C.collect(a,opts);
 assert.equal(r.requests,3);assert.equal(r.sports.NBA.status,"readback_verified");assert.equal(r.injuries.NBA.status,"readback_verified");
 assert.equal(r.odds.NBA.status,"free_quota_unverified");assert.deepEqual(r.quotaFailure,{sport:"NBA",sourceKind:"odds",reason:"usage_not_increased"});
 assert.ok(map.has(C.slot("NBA",at)+"/receipt.json"));assert.ok(map.has(C.slot("NBA",at).replace("propline-lineups-v1","propline-injuries-v1")+"/receipt.json"));
 assert.ok(!map.has(C.slot("NBA",at).replace("propline-lineups-v1","propline-sportsbook-odds-v1")+"/receipt.json"));
 assert.equal((await C.collect(a,opts)).requests,0);assert.equal(calls.length,3);
});


test("retained HTTP access and UTC-day holds distinguish their exact scope, without another request",async()=>{
 for(const status of [401,403,429]){
  const {a,map,store}=mem(),f=nba();seed(map);let calls=0;
  const opts={clock:()=>at,key:"fixture",store,identity:async()=>[f.e],nfl:async()=>[],client:async()=>{calls++;return new Response("",{status});}};
  assert.equal((await C.collect(a,opts)).requests,1);
  const saved=[...map].map(([k,v])=>[k,Buffer.from(v)]);
  const repeat=await C.collect(a,opts);
  assert.equal(repeat.status,"provider_hold");assert.equal(repeat.requests,0);assert.equal(calls,1);
  assert.deepEqual(repeat.holdDiagnostics,{scope:status===429?"utc_day":"global_access",reason:"http_"+status,observedAt:new Date(at).toISOString()});
  assert.deepEqual([...map],saved);
  if(status!==429){
   const later=await C.collect(a,{...opts,clock:()=>"2026-12-21T19:05:00Z"});
   assert.deepEqual(later.holdDiagnostics,repeat.holdDiagnostics);assert.equal(later.requests,0);assert.equal(calls,1);
  }
 }
});

test("invalid retained hold is never cleared or treated as proof of a specific HTTP response",async()=>{
 const {a,map,store}=mem(),key="morning/propline-lineups-v1/source_access_hold.json";
 const daily="morning/propline-lineups-v1/quota_hold/2026-12-20.json";
 for(const v of [Buffer.from("private-body"),Buffer.from(JSON.stringify({status:"403",observedAt:at})),Buffer.from(JSON.stringify({status:403,observedAt:"2026-12-21T19:05:00Z"})),Buffer.from(JSON.stringify({status:429,observedAt:at}))]){
  map.set(key,v);map.set(daily,Buffer.from(JSON.stringify({status:429,observedAt:at})));
  const r=await C.collect(a,{clock:()=>at,key:"fixture",store,client:async()=>{throw Error("unexpected request");}});
  assert.equal(r.status,"provider_hold");assert.equal(r.requests,0);assert.deepEqual(r.holdDiagnostics,{scope:"global_access",reason:"unclassified"});
  assert.equal(map.get(key),v);assert.ok(!JSON.stringify(r).includes("private-body"));
 }
 map.delete(key);
 map.set(daily,Buffer.from(JSON.stringify({status:429,observedAt:"2026-12-19T19:05:00Z"})));
 const dailyInvalid=await C.collect(a,{clock:()=>at,key:"fixture",store,client:async()=>{throw Error("unexpected request");}});
 assert.deepEqual(dailyInvalid.holdDiagnostics,{scope:"utc_day",reason:"unclassified"});
});
test("an uncounted free call with an identical quota receipt continues, and the ledger accepts it on the next run",async()=>{
 const f=nba(),{a,map,store}=mem();seed(map);let calls=0;
 const opts={clock:()=>at,key:"fixture-only",identity:async()=>[f.e],nfl:async()=>[],store,includeInjuries:true,includeOdds:true,client:async url=>{calls++;
  return new Response(url.includes("/lineups")?JSON.stringify(f.doc):url.includes("/injuries")?JSON.stringify({sport:f.doc.sport,count:0,players:[]}):"[]",{headers:headers(10)});}};
 const r=await C.collect(a,opts);
 assert.equal(r.status,"completed");assert.equal(r.quotaFailure,undefined);assert.equal(r.requests,3);assert.equal(r.odds.NBA.status,"readback_verified");
 const next=await C.collect(a,opts);assert.notEqual(next.status,"provider_hold");assert.notEqual(next.status,"quota_prior_call_unverified");assert.equal(calls,3);
});


test("NHL lineup joins exact registry aliases while requiring original official ID, game date, sides and player roster",()=>{
 const aliases={UTAH:"UTA",MON:"MTL",NAS:"NSH",WAS:"WSH",CLS:"CBJ",VEG:"VGK"};
 for(const [alias,code] of Object.entries(aliases)){
  const x=nhl(),g=x.doc.games[0],home=g.teams[0];
  x.e.teams=structuredClone(x.e.teams);x.e.teams[0].code=code;x.e.teams[1].code="BOS";
  for(const p of x.e.roster)p.team=p.team==="AAA"?code:"BOS";
  g.teams[1].team_abbr="BOS";
  home.team_abbr=alias;
  let r=S.normalize(x.doc,"NHL",[x.e],[],at);
  assert.equal(r.matched,1,alias);assert.equal(r.rows.length,6,alias);
  assert.equal(r.diagnostics.counts.nhl_registry_expanded_alias_event_matched,1);
  assert.equal(r.rows.filter(p=>p.team===code).length,3);
  assert.ok(r.rows.every(p=>p.positiveParticipationVerified===false));
  const wrong=structuredClone(x.doc);wrong.games[0].source_game_id="2026020124";
  assert.equal(S.normalize(wrong,"NHL",[x.e],[],at).rows.length,0);
  const date=structuredClone(x.doc);date.games[0].game_date="2026-12-21";
  assert.equal(S.normalize(date,"NHL",[x.e],[],at).rows.length,0);
  const reversed=structuredClone(x.doc);for(const t of reversed.games[0].teams)t.home=!t.home;
  assert.equal(S.normalize(reversed,"NHL",[x.e],[],at).rows.length,0);
  assert.equal(S.normalize(x.doc,"NHL",[{...x.e,identityProofs:[h]}],[],at).rows.length,0);
  const changed=structuredClone(x.doc);changed.games[0].teams[0].players[0].player_name="Different Player";
  assert.equal(S.normalize(changed,"NHL",[x.e],[],at).rows.length,5);
  const missing=structuredClone(x.doc);delete missing.games[0].teams[0].team_abbr;
  assert.equal(S.normalize(missing,"NHL",[x.e],[],at).rows.length,0);
  const duplicate=structuredClone(x.doc);duplicate.games[0].teams[1].team_abbr=alias;
  assert.equal(S.normalize(duplicate,"NHL",[x.e],[],at).rows.length,0);
 }
});

test("NHL lineup coverage distinguishes absent official ID from conflicting team pair without admitting either",()=>{
 const x=nhl();
 x.doc.games[0].teams[0].team_abbr="ZZZ";
 let r=S.normalize(x.doc,"NHL",[x.e],[],at);
 assert.equal(r.rows.length,0);
 assert.equal(r.diagnostics.counts.source_game_id_team_pair_conflict,1);
 x.doc.games[0].source_game_id="2026020999";
 r=S.normalize(x.doc,"NHL",[x.e],[],at);
 assert.equal(r.rows.length,0);
 assert.equal(r.diagnostics.counts.nhl_source_game_id_current_scope_missing,1);
});

test("exact provider player failure stages stay distinct and held in lineups",()=>{
 for(const [mut,reason] of [
  [q=>{q.doc.games[0].teams[0].players[0].player_id="bad:101"},"player_identity_source_id_invalid"],
  [q=>{q.nfl[0].doc.rosters[0].espnId="999"},"player_identity_nfl_espn_id_missing"],
  [q=>{q.nfl[0].doc.rosters[0].week=14},"player_identity_nfl_week_mismatch"],
  [q=>{q.nfl[0].doc.rosters[0].team="NYJ"},"player_identity_nfl_team_mismatch"],
  [q=>{q.nfl[0].doc.rosters[0].gsisId="bad"},"player_identity_nfl_gsis_invalid"],
  [q=>{q.doc.games[0].teams[0].players[0].player_name="Different Name"},"player_identity_nfl_name_mismatch"],
  [q=>{q.nfl[0].doc.rosters.push({...q.nfl[0].doc.rosters[0],gsisId:"00-9999999"})},"player_identity_nfl_gsis_ambiguous"],
  [q=>{q.e.roster.shift()},"player_identity_roster_id_missing"],
  [q=>{q.e.roster[0].team="NYJ"},"player_identity_roster_team_mismatch"],
  [q=>{q.e.roster[0].name="Different Name"},"player_identity_roster_name_mismatch"],
  [q=>{q.e.roster.push({...q.e.roster[0]})},"player_identity_roster_id_ambiguous"]
 ]){
  const q=nfl();mut(q);const r=S.normalize(q.doc,"NFL",[q.e],q.nfl,at);
  assert.equal(r.rows.length,5,reason);assert.equal(r.diagnostics.counts.exact_player_identity_unmatched,1,reason);assert.equal(r.diagnostics.counts[reason],1,reason);
  assert.ok(!JSON.stringify(r.diagnostics).includes("Different Name"));
 }
 const q=nfl(),r=S.normalize(q.doc,"NFL",[q.e],q.nfl,at);assert.equal(r.rows.length,6);
 assert.equal(r.diagnostics.counts.exact_player_identity_unmatched,undefined);
});
test("injury source reports exact player rejection details",()=>{
 const q=nfl(),p=q.doc.games[0].teams[0].players[0];p.player_name="Different Name";
 const r=S.normalizeInjuries({sport:"football_nfl",count:1,players:[{player_id:p.player_id,player_name:p.player_name,team_abbr:"BUF",status_code:"out",source_updated_at:obs}]},"NFL",[q.e],q.nfl,at);
 assert.equal(r.rows.length,0);assert.equal(r.diagnostics.counts.player_identity_nfl_name_mismatch,1);assert.equal(r.diagnostics.counts.exact_player_identity_unmatched,1);
});

test("provider lineup event IDs must be exact scalar IDs, never coercible arrays or unsafe numbers",()=>{
 for(const [sport,make] of [["NBA",nba],["NHL",nhl],["NFL",nfl]]){
  const q=make(),g=q.doc.games[0],id=g.source_game_id;
  for(const bad of [[id],{id},true,Number.MAX_SAFE_INTEGER+1]){
   g.source_game_id=bad;
   const r=S.normalize(q.doc,sport,[q.e],q.nfl??[],at);
   assert.equal(r.rows.length,0,sport);assert.equal(r.diagnostics.counts.game_contract_unverified,1,sport);
  }
  g.source_game_id=Number(id);
  assert.equal(S.normalize(q.doc,sport,[q.e],q.nfl??[],at).matched,1,sport);
  g.source_game_id=id;
  assert.equal(S.normalize(q.doc,sport,[q.e],q.nfl??[],at).matched,1,sport);
  if(sport!=="NFL"){
   const malformed={...q.e,eventId:[q.e.eventId]};
   assert.equal(S.normalize(q.doc,sport,[malformed],[],at).rows.length,0,sport);
  }
 }
});

test("unmatched NHL provider games distinguish feed day and retained ineligible identity from absent scope",()=>{
 const q=nhl(),g=q.doc.games[0];g.source_game_id="2026020999";
 for(const [date,reason] of [["2026-12-19","nhl_source_game_date_before_capture_day"],["2026-12-20","nhl_source_game_date_on_capture_day"],["2026-12-21","nhl_source_game_date_after_capture_day"]]){
  g.game_date=date;const r=S.normalize(q.doc,"NHL",[q.e],[],at);
  assert.equal(r.rows.length,0);assert.equal(r.diagnostics.counts[reason],1);
  assert.equal(r.diagnostics.counts.nhl_source_game_id_absent_retained_scope,1);
 }
 g.game_date="2026-12-20";g.source_game_id=q.e.eventId;
 const r=S.normalize(q.doc,"NHL",[{...q.e,startAt:at}],[],at);
 assert.equal(r.rows.length,0);assert.equal(r.diagnostics.counts.nhl_source_game_id_retained_outside_verified_scope,1);
 assert.equal(r.diagnostics.counts.nhl_source_game_id_absent_retained_scope,undefined);
});

test("provider and native roster player IDs must not coerce containers into an exact identity",()=>{
 for(const [sport,make] of [["NBA",nba],["NHL",nhl],["NFL",nfl]]){
  const q=make(),p=q.doc.games[0].teams[0].players[0],id=p.player_id,roster=q.e.roster[0];
  p.player_id=[id];
  let r=S.normalize(q.doc,sport,[q.e],q.nfl??[],at);
  assert.equal(r.diagnostics.counts.player_identity_source_id_invalid,1,sport);
  assert.ok(!r.rows.some(x=>x.playerId===roster.playerId),sport);
  p.player_id=id;const native=roster.playerId;roster.playerId=[native];
  r=S.normalize(q.doc,sport,[q.e],q.nfl??[],at);
  assert.equal(r.diagnostics.counts.player_identity_roster_id_missing,1,sport);
  assert.ok(!r.rows.some(x=>x.playerId===native),sport);
 }
 const q=nfl();q.nfl[0].doc.rosters[0].espnId=[q.nfl[0].doc.rosters[0].espnId];
 assert.equal(S.normalize(q.doc,"NFL",[q.e],q.nfl,at).diagnostics.counts.player_identity_nfl_espn_id_missing,1);
 q.nfl[0].doc.games[0].espnEventId=[q.nfl[0].doc.games[0].espnEventId];
 assert.equal(S.normalize(q.doc,"NFL",[q.e],q.nfl,at).rows.length,0);
});

test("NHL confirmed goalie requires the unique source starter claim before roster filtering",()=>{
 const fixture=nhl(),t=fixture.doc.games[0].teams[0];
 for(const conflicting of [
  {player_id:"nhl:999",player_name:"Unmatched Goalie",position:"G",role:"starting_goalie",status:"confirmed",since},
  {player_id:"nhl:998",player_name:"Unmatched Goalie",position:"G",role:"starter",status:"confirmed",since},
  {...t.players[0],player_id:"nhl:997",player_name:"Unmatched",position:undefined}
 ]){
  const x=structuredClone(fixture);x.doc.games[0].teams[0].players.push(conflicting);
  const q=S.normalize(x.doc,"NHL",[x.e],[],at);
  assert.equal(q.rows.filter(r=>r.team==="AAA"&&r.kind==="confirmed_goalie").length,0);
  assert.equal(q.rows.filter(r=>r.team==="BBB"&&r.kind==="confirmed_goalie").length,1);
  assert.ok(q.rows.some(r=>r.team==="AAA"&&r.providerRole==="active"&&r.positivePregameRosterVerified===true));
  assert.ok(q.rows.every(r=>r.positiveParticipationVerified===false));
  assert.equal(q.diagnostics.counts.nhl_goalie_source_claim_ambiguous_or_unverified,1);
 }
 const clean=structuredClone(fixture);clean.doc.games[0].teams[0].players.push({player_id:"nhl:999",player_name:"Backup Goalie",position:"G",role:"starter",status:"expected",since});
 assert.equal(S.normalize(clean.doc,"NHL",[clean.e],[],at).rows.filter(r=>r.kind==="confirmed_goalie").length,2);
});
