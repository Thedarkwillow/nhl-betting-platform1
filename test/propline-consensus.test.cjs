"use strict";
const t=require("node:test"),a=require("node:assert/strict"),C=require("../src/propline-consensus.cjs"),R=require("../scripts/read-propline-consensus.cjs"),Schedule=require("../scripts/nhl-pp-final-schedule.cjs"),{createHash}=require("node:crypto");
const at="2026-12-20T22:45:00Z",game="2026-12-21T02:00:00Z",fresh="2026-12-20T22:42:00Z",h="a".repeat(64),j="b".repeat(64);
function fixture(){
 const e={sport:"NHL",eventId:"2026020584",startAt:game,observedAt:fresh,identityProofs:[h,j],teams:[{homeAway:"home",code:"COL",aliases:["Colorado Avalanche"]},{homeAway:"away",code:"SEA",aliases:["Seattle Kraken"]}],roster:[{playerId:"12345",name:"Test Skater",team:"SEA",position:"C"}]};
 const outcomes=[["Over",-120],["Under",110]].map(([name,price])=>({name,price,point:.5,description:"Test Skater",player_id:"nhl:12345",player_team:"Seattle Kraken",last_seen_at:fresh}));
 const g={id:"provider-game",sport_key:"hockey_nhl",commence_time:game,live:false,home_team:"Colorado Avalanche",away_team:"Seattle Kraken",bookmakers:["draftkings","fanduel","prizepicks","betrivers"].map(key=>({key,markets:[{key:"player_power_play_points",period:null,line_type:"alternate",last_update:fresh,suspended_at:null,outcomes:structuredClone(outcomes)}]}))};
 return {e,g,o:{sport:"NHL",eventId:e.eventId,startAt:game,market:"powerPlayPoints",line:.5,team:"SEA",playerId:"12345",period:"full_game"}};
}
t("exact fresh conventional two-sided sports book pairs, no DFS, no invented prices",()=>{
 const {e,g,o}=fixture(),x=C.normalize([g],"NHL",[e],[],at);a.equal(x.rows.length,3);
 const p=C.forOffer(x.rows.map(q=>({...q,digest:h,retainedAt:at})),o,at);
 a.equal(p.bookCount,3);a.ok(Math.abs(p.probabilityHigher-((1/(1+100/120))/(1/(1+100/120)+1/2.1)))<1e-12);a.equal(p.fit,null);a.equal(p.approved,false);
 for(const change of [{period:"p1"},{line:1.5},{team:"COL"},{playerId:"999"},{eventId:"different"}])a.equal(C.forOffer(x.rows.map(q=>({...q,digest:h,retainedAt:at})),{...o,...change},at),null);
 a.equal(C.forOffer(x.rows.slice(0,1).map(q=>({...q,digest:h,retainedAt:at})),o,at),null);
});
t("reject duplicate event, suspended, stale/withdrawn, one-sided, wrong exact ID, milestone, partial periods",()=>{
 for(const change of [m=>m.suspended_at=fresh,m=>m.last_update="2026-12-20T22:00:00Z",m=>m.outcomes[0].last_seen_at="2026-12-20T22:41:00Z",m=>m.outcomes.pop(),m=>m.outcomes[0].player_id="nhl:999",m=>m.outcomes.push(m.outcomes[0]),m=>m.line_type="milestone",m=>m.period="p1"]){
  const {e,g}=fixture();g.bookmakers.forEach(b=>change(b.markets[0]));a.equal(C.normalize([g],"NHL",[e],[],at).rows.length,0);
 }
 const {e,g}=fixture();a.equal(C.normalize([g,g],"NHL",[e],[],at).rows.length,0);
 a.equal(C.normalize([{...g,commence_time:"2026-12-21T02:05:00Z"}],"NHL",[e],[],at).rows.length,0);
});
t("receipt and raw digests, no fallback to prior stale odds, no model fit fabricated",async()=>{
 const {e,g,o}=fixture(),rows=C.normalize([g],"NHL",[e],[],at).rows,m=new Map(),sha=b=>createHash("sha256").update(b).digest("hex");
 const k=R.path("NHL",at),raw=Buffer.from(JSON.stringify([g])),sourceDigest=sha(raw),doc=Buffer.from(JSON.stringify({kind:"restricted_propline_sportsbook_odds_v1",sport:"NHL",sourceUrl:C.endpoint("NHL"),sourceDigest,sourceRights:"internal_modeling_only",observedAt:at,rows})),digest=sha(doc);
 m.set(k+"/receipt.json",Buffer.from(JSON.stringify({kind:"restricted_propline_sportsbook_odds_receipt_v1",digest,retainedAt:at})));m.set(k+"/"+digest+".json",doc);m.set(k+"/raw-"+sourceDigest+".json",raw);
 const archive={read:async k=>m.get(k)??null};const q=await R.read(archive,"NHL",at);a.equal(q.length,3);a.equal(C.forOffer(q,o,at).fit,null);
 m.set(k+"/raw-"+sourceDigest+".json",Buffer.from("tampered"));await a.rejects(R.read(archive,"NHL",at),/raw_digest/);
});
t("historical official schedule only completed games before cutoff, never infer played or postgame PP unit",()=>{
 const g={id:2026020567,gameState:"OFF",startTimeUTC:"2026-12-19T17:00:00Z",awayTeam:{abbrev:"BOS"},homeTeam:{abbrev:"NJD"}};
 const v=Schedule.parse({gameWeek:[{games:[g,{...g,id:2026020568,gameState:"LIVE"}]}]},at);
 a.equal(v.length,1);a.equal(v[0].eventId,"2026020567");a.deepEqual(v[0].roster,[]);
 a.equal(Schedule.parse({gameWeek:[{games:[g,{...g,startTimeUTC:"2026-12-19T18:00:00Z"}]}]},at).length,0);
});
t("odds endpoint shares existing free quota ledger, one call per sport/slot with no retries",async()=>{
 const {e,g}=fixture(),map=new Map(),a0={read:async k=>map.get(k)??null,putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;}},store=async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");};
 let calls=[];const client=async url=>{
  calls.push(String(url));const used=calls.length,headers={"x-daily-limit":"1000","x-daily-used":String(used),"x-daily-remaining":String(1000-used),"x-daily-reset":String(Date.parse("2026-12-21T00:00:00Z")/1000)};
  const v=url.endsWith("/sports")?[]:url.includes("/lineups")?{sport:"hockey_nhl",games:[]}:url.includes("/injuries")?{sport:"hockey_nhl",count:0,players:[]}:[g];
  return new Response(JSON.stringify(v),{headers});
 };
 const opts={clock:()=>at,client,key:"fixture",identity:async()=>[e],nfl:async()=>[],store,autoBootstrap:true,includeInjuries:true,includeOdds:true};
 const Q=require("../scripts/collect-propline-lineups.cjs"),r=await Q.collect(a0,opts);
 a.equal(r.requests,4);a.equal(r.odds.NHL.rows,3);a.equal(r.odds.NHL.quotaRemaining,996);a.equal(calls.filter(x=>x.includes("/odds?")).length,1);
 const again=await Q.collect(a0,opts);a.equal(again.requests,0);a.equal((await R.read(a0,"NHL",at)).length,3);
});
t("NBA native ID and exact NFL weekly crosswalk are required for consensus",()=>{
 const {e,g}=fixture();
 const team=e.teams.map((x,i)=>({...x,code:i?"AWY":"HOM",aliases:[i?"Away Name":"Home Name"]}));
 for(const sport of ["NBA","NFL"]){
  const id=sport==="NBA"?"1620000":"00-0000001",pid=sport==="NBA"?"nba:1620000":"espn:1234",sportKey=sport==="NBA"?"basketball_nba":"football_nfl",eventId=sport==="NBA"?"22600123":"2026_15_AWY_HOM";
  const ee={...e,sport,eventId,teams:team,roster:[{playerId:id,name:"Test Skater",team:"AWY",position:sport==="NFL"?"WR":"SG"}]};
  const gg={...g,sport_key:sportKey,home_team:"Home Name",away_team:"Away Name",bookmakers:g.bookmakers.map(b=>({...b,markets:b.markets.map(m=>({...m,key:sport==="NBA"?"player_points":"player_reception_yds",outcomes:m.outcomes.map(q=>({...q,player_id:pid,player_team:"Away Name"}))}))}))};
  const docs=[{digest:h,doc:{observedAt:fresh,games:[{gameId:eventId,startAt:game,home:"HOM",away:"AWY",week:15,completedScoreObserved:false}],rosters:[{espnId:"1234",gsisId:id,week:15,team:"AWY",name:"Test Skater"}]}}];
  a.equal(C.normalize([gg],sport,[ee],docs,at).rows.length,3);
  if(sport==="NFL")a.equal(C.normalize([gg],sport,[ee],[],at).rows.length,0);
 }
});

t("bounded odds body accepts an NBA-size payload above the lineup limit and fails closed over its own ceiling",async()=>{
 const {boundedBody}=require("../scripts/collect-propline-lineups.cjs");
 const size=5*1024*1024+100,body=JSON.stringify([{padding:"x".repeat(size)}]);
 a.equal((await boundedBody(new Response(body),32*1024*1024)).length,Buffer.byteLength(body));
 await a.rejects(boundedBody(new Response(body),5e6),/payload_too_large/);
 await a.rejects(boundedBody(new Response("[]",{headers:{"content-length":"40000000"}}),32*1024*1024),/payload_too_large/);
});

t("counts-only diagnostics distinguish exact event, market and pair rejections, without changing acceptance",()=>{
 const {e,g}=fixture(),ok=C.normalize([g],"NHL",[e],[],at);
 a.equal(ok.diagnostics.byMarket.powerPlayPoints.verified_quote_pair,3);
 a.equal(ok.diagnostics.counts.book_identity_or_schema,1);
 const reject=(mut,reason,n,market=true)=>{const {e,g}=fixture();mut(g);const r=C.normalize([g],"NHL",[e],[],at);a.equal(r.rows.length,0);a.equal((market?r.diagnostics.byMarket.powerPlayPoints:r.diagnostics.counts)[reason],n);};
 reject(g=>g.commence_time="2026-12-21T02:05:00Z","event_identity_or_clock_unmatched",1,false);
 reject(g=>g.bookmakers.forEach(b=>b.markets[0].last_update="2026-12-20T22:00:00Z"),"market_clock_stale_or_invalid",3);
 reject(g=>g.bookmakers.forEach(b=>b.markets[0].outcomes[0].last_seen_at="2026-12-20T22:41:00Z"),"outcome_clock_mismatch",3);
 reject(g=>g.bookmakers.forEach(b=>b.markets[0].outcomes.pop()),"missing_two_sided_pair",3);
 a.ok(!JSON.stringify(ok.diagnostics).includes("Test Skater"));
});

t("exact verified event-team codes and retained aliases bind the same quote, not missing or conflicting teams",()=>{
 const {e,g}=fixture();e.teams[1].aliases.push("SEA Kraken");
 const mutate=label=>g.bookmakers.forEach(b=>b.markets[0].outcomes.forEach(q=>{q.player_team=label;}));
 const original=C.normalize([g],"NHL",[e],[],at).rows;
 for(const label of ["SEA","SEA Kraken"," seattle kraken "]){
  mutate(label);const r=C.normalize([g],"NHL",[e],[],at);
  a.deepEqual(r.rows,original);a.equal(r.diagnostics.byMarket.powerPlayPoints.player_team_exact_alias_matched,6);
 }
 for(const [label,reason] of [[undefined,"player_team_missing"],["Seattle","player_team_label_unrecognized"],["COL","exact_player_identity_unmatched"]]){
  mutate(label);const r=C.normalize([g],"NHL",[e],[],at);a.equal(r.rows.length,0);a.equal(r.diagnostics.byMarket.powerPlayPoints[reason],6);
 }
 e.teams[0].aliases.push("SEA Kraken");mutate("SEA Kraken");
 const amb=C.normalize([g],"NHL",[e],[],at);a.equal(amb.rows.length,0);a.equal(amb.diagnostics.byMarket.powerPlayPoints.player_team_alias_ambiguous,6);
 mutate("SEA");g.bookmakers.forEach(b=>b.markets[0].outcomes.forEach(q=>q.player_id="nhl:999"));
 a.equal(C.normalize([g],"NHL",[e],[],at).rows.length,0);
});



t("ordinary NBA odds intake retains a bounded large slate without refetching the claimed slot",async()=>{
 const {e,g}=fixture(),ee={...e,sport:"NBA",eventId:"22600123",teams:e.teams.map((x,i)=>({...x,code:i?"AWY":"HOM",aliases:[i?"Away Name":"Home Name"]})),roster:[{playerId:"1620000",name:"Test Skater",team:"AWY",position:"SG"}]};
 const gg={...g,sport_key:"basketball_nba",home_team:"Home Name",away_team:"Away Name",bookmakers:g.bookmakers.map(b=>({...b,markets:b.markets.map(m=>({...m,key:"player_points",outcomes:m.outcomes.map(q=>({...q,player_id:"nba:1620000",player_team:"Away Name"}))}))}))};
 // Synthetic transport padding isolates the size regression from market schema and exact quote acceptance.
 const raw=JSON.stringify([{...gg,padding:"x".repeat(33*1024*1024)}]);
 const map=new Map(),archive={read:async k=>map.get(k)??null,putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;}},store=async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");};
 let calls=[];const client=async url=>{
  calls.push(String(url));const used=calls.length,headers={"x-daily-limit":"1000","x-daily-used":String(used),"x-daily-remaining":String(1000-used),"x-daily-reset":String(Date.parse("2026-12-21T00:00:00Z")/1000)};
  return new Response(url.endsWith("/sports")?"[]":url.endsWith("/lineups")?JSON.stringify({sport:"basketball_nba",games:[]}):raw,{headers});
 };
 const opts={clock:()=>at,client,key:"fixture",identity:async()=>[ee],nfl:async()=>[],store,autoBootstrap:true,includeInjuries:false,includeOdds:true,includeShotZones:false};
 const Q=require("../scripts/collect-propline-lineups.cjs"),r=await Q.collect(archive,opts);
 a.equal(r.requests,3);a.equal(r.odds.NBA.status,"readback_verified");a.equal(r.odds.NBA.rows,3);a.equal(r.odds.NBA.payloadBytes,Buffer.byteLength(raw));a.equal(r.paidRequests,0);
 a.equal((await R.read(archive,"NBA",at)).length,3);
 a.equal((await Q.collect(archive,opts)).requests,0);
 a.equal(calls.filter(x=>x.includes("/odds?")).length,1);
});

t("body size errors distinguish advertised bytes from actually read bytes and retain hard ceilings",async()=>{
 const {boundedBody,payloadLimit}=require("../scripts/collect-propline-lineups.cjs");
 a.equal(payloadLimit("NBA","odds"),64*1024*1024);
 a.equal(payloadLimit("NHL","odds"),32*1024*1024);
 a.equal(payloadLimit("NFL","odds"),32*1024*1024);
 a.equal(payloadLimit("NBA","lineups"),5e6);a.equal(payloadLimit("NBA","injuries"),5e6);
 await a.rejects(boundedBody(new Response("[]",{headers:{"content-length":"70000000"}}),payloadLimit("NBA","odds")),e=>e.message==="payload_too_large"&&e.payloadDeclaredBytes===70000000&&e.payloadReadBytes===0);
 const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(6));c.enqueue(new Uint8Array(6));c.close();}});
 await a.rejects(boundedBody(new Response(stream),10),e=>e.message==="payload_too_large"&&e.payloadDeclaredBytes===null&&e.payloadReadBytes===12);
});


t("indexed current-offer join retains exact benchmark parity and explains mutually exclusive holds",()=>{
 const {e,g,o}=fixture(),rows=C.normalize([g],"NHL",[e],[],at).rows.map(q=>({...q,digest:h,retainedAt:at}));
 const cases=[
  [rows,o,"matched"],[[] ,o,"source_no_sport_rows"],
  [rows,{...o,eventId:"unknown"},"event_unmatched"],
  [rows,{...o,playerId:"other"},"player_team_unmatched"],
  [rows,{...o,team:"COL"},"player_team_unmatched"],
  [rows,{...o,market:"assists"},"market_unmatched"],
  [rows,{...o,line:1.5},"line_unmatched"],
  [rows,{...o,line:1},"offer_contract"],
  [rows,{...o,period:"p1"},"offer_contract"],
  [rows,{...o,startAt:"2026-12-21T02:10:00Z"},"clock_or_receipt_unverified"],
  [rows.map(x=>({...x,retainedAt:"2026-12-20T22:46:00Z"})),o,"clock_or_receipt_unverified"],
  [rows.slice(0,1),o,"insufficient_distinct_books"],
  [[...rows,rows[0]],o,"duplicate_book"]
 ];
 for(const [quotes,offer,reason] of cases){
  const seen=[],lookup=C.prepareOfferLookup(quotes);
  a.deepEqual(lookup(offer,at,r=>seen.push(r)),C.forOffer(quotes,offer,at));
  a.deepEqual(seen,[reason]);
 }
 // Original order, equivalent clock formatting and numeric/string IDs preserved.
 const q={...o,eventId:Number(o.eventId),playerId:Number(o.playerId),startAt:"2026-12-21T02:00:00.000Z"};
 a.deepEqual(C.prepareOfferLookup(rows)(q,at),C.forOffer(rows,o,at));
});

t("known milestone, absent and unsupported line-type diagnostics remain excluded",()=>{
 const {e,g}=fixture();
 for(const [value,reason] of [["milestone","line_type_milestone"],[undefined,"line_type_missing"],["other","line_type_other"]]){
  g.bookmakers.forEach(b=>b.markets[0].line_type=value);
  const r=C.normalize([g],"NHL",[e],[],at);
  a.equal(r.rows.length,0);a.equal(r.diagnostics.counts.line_type_unverified,3);a.equal(r.diagnostics.counts[reason],3);
 }
});

t("zero-coverage odds event diagnostics isolate the failed exact-match stage, retaining the aggregate hold",()=>{
 const {e,g}=fixture();
 const cases=[
  [{...g,sport_key:"wrong"},[e],"event_contract","event_contract_sport"],
  [{...g,live:undefined},[e],"event_contract","event_contract_live_unverified"],
  [{...g,is_outright:true},[e],"event_contract","event_contract_outright"],
  [{...g,id:123},[e],"event_contract","event_contract_provider_id_type"],
  [{...g,home_team:g.away_team},[e],"event_contract","event_contract_team_labels"],
  [{...g,commence_time:"invalid"},[e],"event_outside_pregame_horizon","event_clock_invalid"],
  [g,[],"event_identity_or_clock_unmatched","event_identity_no_sport_receipts"],
  [g,[{...e,startAt:"2026-12-21T02:05:00Z"}],"event_identity_or_clock_unmatched","event_identity_team_pair_clock_mismatch"],
  [{...g,home_team:"Other Club"},[e],"event_identity_or_clock_unmatched","event_identity_clock_team_pair_mismatch"],
  [{...g,home_team:"Other Club",commence_time:"2026-12-21T02:05:00Z"},[e],"event_identity_or_clock_unmatched","event_identity_no_exact_team_pair_or_clock"],
  [g,[{...e,roster:null}],"event_identity_or_clock_unmatched","event_identity_roster_unverified"],
  [g,[{...e,roster:null,teams:[{...e.teams[0],aliases:"bad"},e.teams[1]]}],"event_identity_or_clock_unmatched","event_identity_clock_team_pair_mismatch"],
  [g,[{...e,identityProofs:[h,h]}],"event_identity_or_clock_unmatched","event_identity_proofs_unverified"],
  [g,[{...e,observedAt:"2026-12-20T22:46:00Z"}],"event_identity_or_clock_unmatched","event_identity_receipt_clock_unverified"]
 ];
 for(const [source,events,aggregate,detail] of cases){
  const r=C.normalize([source],"NHL",events,[],at);a.equal(r.rows.length,0);a.equal(r.diagnostics.counts[aggregate],1);a.equal(r.diagnostics.counts[detail],1,detail);
  a.ok(!JSON.stringify(r.diagnostics).includes("Other Club"));
 }
 const ok=C.normalize([g],"NHL",[e],[],at);a.equal(ok.rows.length,3);a.equal(ok.diagnostics.counts.event_identity_or_clock_unmatched,undefined);
});

t("malformed independent identity shape cannot poison an otherwise valid exact odds event",()=>{
 const {e,g}=fixture(),other={...e,eventId:"2026020585"};
 for(const malformed of [
  {...other,teams:[{...other.teams[0],aliases:"Colorado Avalanche"},other.teams[1]]},
  {...other,teams:[null,other.teams[1]]},
  {...other,teams:{length:2}},
  {...other,identityProofs:"a".repeat(64)},
 ]){
  const r=C.normalize([g],"NHL",[malformed,e],[],at);
  a.equal(r.rows.length,3);
  a.equal(r.matched,1);
  a.deepEqual(r.rows,C.normalize([g],"NHL",[e],[],at).rows);
  a.equal(C.normalize([g],"NHL",[malformed],[],at).rows.length,0);
 }
});

t("clock mismatch counts report only fixed signed offsets against a unique proven team pair",()=>{
 const {e,g}=fixture();
 for(const [offset,reason] of [[600000,"provider_earlier_10m"],[-600000,"provider_later_10m"],[300000,"provider_earlier_le5m"],[-1800000,"provider_later_le60m"],[1,"provider_earlier_le1m"],[86400000,"provider_earlier_gt60m"]]){
  const c={...e,startAt:new Date(Date.parse(game)+offset).toISOString()};
  const r=C.normalize([g],"NHL",[c],[],at);
  a.equal(r.rows.length,0);
  a.equal(r.diagnostics.counts.event_identity_team_pair_clock_mismatch,1);
  a.equal(r.diagnostics.counts["event_clock_offset_"+reason],1);
 }
 const c={...e,startAt:"2026-12-21T02:10:00Z"};
 for(const [events,reason] of [[[c,{...c,eventId:"2026020585",startAt:"2026-12-21T02:20:00Z"}],"ambiguous"],[[{...c,identityProofs:[h,h]}],"unverified"],[[{...c,startAt:"invalid"}],"unverified"]]){
  const r=C.normalize([g],"NHL",events,[],at);
  a.equal(r.rows.length,0);a.equal(r.diagnostics.counts["event_clock_offset_"+reason],1);
 }
});

function nbaClockBridgeFixture(){
 const {e,g}=fixture(),ee={...e,sport:"NBA",eventId:"22600123",teams:e.teams.map((x,i)=>({...x,code:i?"AWY":"HOM",aliases:[i?"Away Name":"Home Name"]})),roster:[{playerId:"1620000",name:"Test Skater",team:"AWY",position:"SG"}]};
 const gg={...g,id:"412345",sport_key:"basketball_nba",commence_time:"2026-12-21T02:10:00Z",home_team:"Home Name",away_team:"Away Name",bookmakers:g.bookmakers.map(b=>({...b,markets:b.markets.map(m=>({...m,key:"player_points",outcomes:m.outcomes.map(q=>({...q,player_id:"nba:1620000",player_team:"Away Name"}))}))}))};
 const lineup={sport:"basketball_nba",games:[{event_id:412345,source_game_id:"0022600123",game_date:"2026-12-20",teams:[{team:"Home Name",team_abbr:"HOM",home:true,status:"expected",updated_at:fresh,players:[]},{team:"Away Name",team_abbr:"AWY",home:false,status:"expected",updated_at:fresh,players:[{player_name:"Test Skater",player_id:"nba:1620000",role:"starter",status:"expected",since:fresh}]}]}]};
 return {ee,gg,lineup};
}
async function collectClockBridge(change=()=>{},{crossBoundary=false}={}){
 const {ee,gg,lineup}=nbaClockBridgeFixture(),e={ee,gg,lineup};change(e);
 let now=crossBoundary?"2026-12-20T22:44:55Z":at;
 const map=new Map(),archive={read:async k=>map.get(k)??null,putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;}},store=async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");if(crossBoundary&&k.includes("/propline-lineups-v1/NBA/")&&k.endsWith("/receipt.json"))now=at;};
 const calls=[],client=async url=>{
  calls.push(String(url));const used=calls.length,headers={"x-daily-limit":"1000","x-daily-used":String(used),"x-daily-remaining":String(1000-used),"x-daily-reset":String(Date.parse("2026-12-21T00:00:00Z")/1000)};
  return new Response(JSON.stringify(url.endsWith("/sports")?[]:url.endsWith("/lineups")?e.lineup:[e.gg]),{headers});
 };
 const Q=require("../scripts/collect-propline-lineups.cjs"),opts={clock:()=>now,key:"fixture",identity:async()=>[e.ee],nfl:async()=>[],store,client,autoBootstrap:true,includeInjuries:false,includeOdds:true,includeShotZones:false};
 const r=await Q.collect(archive,opts);
 return {r,map,archive,calls,opts,e,Q};
}
t("NBA +10-minute provider odds use exact documented lineup event ID AND native official game ID, not a near-clock guess",async()=>{
 const f=await collectClockBridge();
 a.equal(f.r.odds.NBA.rows,3);a.equal(f.r.odds.NBA.diagnostics.counts.event_nba_lineup_id_clock_bridge,1);
 a.equal(f.r.requests,3);a.equal(f.r.paidRequests,0);
 const q=await R.read(f.archive,"NBA",at);a.equal(q.length,3);
 a.equal(q[0].startAt,game);a.equal(q[0].providerClockBridge.providerStartAt,f.e.gg.commence_time);
 a.equal(C.forOffer(q,{sport:"NBA",eventId:f.e.ee.eventId,playerId:"1620000",team:"AWY",market:"points",line:.5,startAt:game},at)?.bookCount,3);
 a.equal((await f.Q.collect(f.archive,f.opts)).requests,0);
 // Extra proof must remain verifiable when a later reader consumes the odds.
 const rawKey=[...f.map.keys()].find(k=>k.includes("propline-lineups-v1")&&k.includes("/raw-"));
 f.map.set(rawKey,Buffer.from("tampered"));
 a.equal((await R.read(f.archive,"NBA",at)).length,0);
});
t("NBA clock bridge rejects missing/conflicting event proof, non-exact 10-minute offset and earlier official cutoff",async()=>{
 for(const change of [
  x=>{x.lineup.games=[];},x=>{x.lineup.games[0].event_id=412346;},
  x=>{x.lineup.games[0].source_game_id="0022600124";},x=>{x.lineup.games.push(structuredClone(x.lineup.games[0]));},
  x=>{x.lineup.games[0].teams[0].team="Other Name";},
  x=>{x.gg.commence_time="2026-12-21T02:09:59Z";},
  x=>{x.ee.startAt="2026-12-20T22:55:00Z";x.gg.commence_time="2026-12-20T23:05:00Z";}
 ]){
  const f=await collectClockBridge(change);a.equal(f.r.odds?.NBA?.rows??0,0);a.equal((await R.read(f.archive,"NBA",at)).length,0);
 }
});

t("canonical NBA start, not the later provider clock, controls the cutoff even with an exact crosswalk",async()=>{
 const f=await collectClockBridge(),k=R.path("NBA",at),evidence=await R.readLineupEvidence(f.archive,k,at);
 a.ok(evidence);
 const live=structuredClone(f.e.gg);live.live=true;
 a.equal(C.normalize([live],"NBA",[f.e.ee],[],at,{lineup:evidence}).rows.length,0);
 const near="2026-12-21T01:50:00Z",obs="2026-12-21T01:49:00Z";
 evidence.receipt.retainedAt=obs;evidence.packet.observedAt=obs;
 for(const row of evidence.packet.rows){row.observedAt=obs;row.reportedAt=obs;}
 const q=f.e.gg;for(const b of q.bookmakers){for(const m of b.markets){m.last_update=obs;for(const v of m.outcomes)v.last_seen_at=obs;}}
 a.equal(C.normalize([q],"NBA",[f.e.ee],[],near,{lineup:evidence}).rows.length,0);
 const oldAt="2026-12-21T01:00:00Z",old={...evidence,receipt:{...evidence.receipt,retainedAt:oldAt},packet:{...evidence.packet,observedAt:oldAt,rows:evidence.packet.rows.map(r=>({...r,observedAt:oldAt,reportedAt:oldAt}))}};
 const before="2026-12-21T01:30:00Z",quoteAt="2026-12-21T01:29:00Z";
 for(const b of q.bookmakers){for(const m of b.markets){m.last_update=quoteAt;for(const v of m.outcomes)v.last_seen_at=quoteAt;}}
 a.equal(C.normalize([q],"NBA",[f.e.ee],[],before,{lineup:old}).rows.length,0);
});
t("mixed exact and offset rows do not allow a tampered offset proof to contaminate the direct path",async()=>{
 const f=await collectClockBridge(),k=R.path("NBA",at),evidence=await R.readLineupEvidence(f.archive,k,at);
 const e=f.e.ee,g=f.e.gg;
 a.equal(C.normalize([g,g],"NBA",[e],[],at,{lineup:evidence}).rows.length,0);
 const altered={...e,identityProofs:[h,"c".repeat(64)]};
 a.equal(C.normalize([g],"NBA",[altered],[],at,{lineup:evidence}).rows.length,0);
 const direct={...g,commence_time:game};
 a.equal(C.normalize([direct],"NBA",[e],[],at,{lineup:null}).rows.length,3);
 a.deepEqual(C.normalize([direct],"NBA",[e],[],at,{lineup:evidence}).rows,C.normalize([direct],"NBA",[e],[],at).rows);
});


t("NBA odds accept only exact league-registered alternate codes and official unique nicknames on a verified event",()=>{
 const {e,g}=fixture(),ee={...e,sport:"NBA",eventId:"22600123",teams:[
  {homeAway:"home",code:"NYK",aliases:["New York Knicks"]},
  {homeAway:"away",code:"GSW",aliases:["Golden State Warriors"]}],
  roster:[{playerId:"1620000",name:"Test Skater",team:"GSW",position:"SG"}]};
 const gg={...g,sport_key:"basketball_nba",home_team:"New York Knicks",away_team:"Golden State Warriors",bookmakers:g.bookmakers.map(b=>({...b,markets:b.markets.map(m=>({...m,key:"player_points",outcomes:m.outcomes.map(q=>({...q,player_id:"nba:1620000",player_team:"Golden State Warriors"}))}))}))};
 const set=label=>gg.bookmakers.forEach(b=>b.markets[0].outcomes.forEach(q=>q.player_team=label));
 const original=C.normalize([gg],"NBA",[ee],[],at).rows;
 a.equal(original.length,3);
 for(const [label,reason] of [["GS","player_team_nba_registry_alias_matched"],["Warriors","player_team_nba_nickname_matched"]]){
  set(label);const r=C.normalize([gg],"NBA",[ee],[],at);
  a.deepEqual(r.rows,original);a.equal(r.diagnostics.byMarket.points[reason],6);
 }
 for(const label of ["NY","Knicks","LAL","Lakers","Golden State","GS Warriors","LA",null]){
  set(label);a.equal(C.normalize([gg],"NBA",[ee],[],at).rows.length,0);
 }
 set("Warriors");gg.bookmakers.forEach(b=>b.markets[0].outcomes.forEach(q=>q.player_id="nba:9999999"));
 a.equal(C.normalize([gg],"NBA",[ee],[],at).rows.length,0);
});

t("NFL odds bind registered codes and exact unique league nicknames only with the exact independent weekly roster",()=>{
 const {e,g}=fixture(),id="00-0000001",eventId="2026_15_KC_DEN";
 const ee={...e,sport:"NFL",eventId,teams:[
  {homeAway:"home",code:"DEN",aliases:["Denver Broncos"]},
  {homeAway:"away",code:"KC",aliases:["Kansas City Chiefs"]}],
  roster:[{playerId:id,name:"Test Skater",team:"KC",position:"WR"}]};
 const gg={...g,sport_key:"football_nfl",home_team:"Denver Broncos",away_team:"Kansas City Chiefs",bookmakers:g.bookmakers.map(b=>({...b,markets:b.markets.map(m=>({...m,key:"player_reception_yds",outcomes:m.outcomes.map(q=>({...q,player_id:"espn:1234",player_team:"Kansas City Chiefs"}))}))}))};
 const docs=[{digest:h,doc:{observedAt:fresh,games:[{gameId:eventId,startAt:game,home:"DEN",away:"KC",week:15,completedScoreObserved:false}],rosters:[{espnId:"1234",gsisId:id,week:15,team:"KC",name:"Test Skater"}]}}];
 const set=label=>gg.bookmakers.forEach(b=>b.markets[0].outcomes.forEach(q=>q.player_team=label));
 const original=C.normalize([gg],"NFL",[ee],docs,at).rows;
 a.equal(original.length,3);
 for(const [label,reason] of [["KAN","player_team_nfl_registry_alias_matched"],["Chiefs","player_team_nfl_nickname_matched"]]){
  set(label);const r=C.normalize([gg],"NFL",[ee],docs,at);
  a.deepEqual(r.rows,original);a.equal(r.diagnostics.byMarket.receiving_yards[reason],6);
 }
 for(const label of ["Kansas City","KC Chiefs","Broncos","DEN","Eagles","NY","LA","Chief",null]){
  set(label);a.equal(C.normalize([gg],"NFL",[ee],docs,at).rows.length,0);
 }
 set("Chiefs");a.equal(C.normalize([gg],"NFL",[ee],[],at).rows.length,0);
 // A bare city abbreviation must not be guessed even when the exact player
 // crosswalk would otherwise match one of two Los Angeles teams.
 const laEvent={...ee,eventId:"2026_15_LAR_LAC",teams:[
  {homeAway:"home",code:"LAC",aliases:["Los Angeles Chargers"]},
  {homeAway:"away",code:"LAR",aliases:["Los Angeles Rams"]}],
  roster:[{...ee.roster[0],team:"LAR"}]};
 const laGame={...gg,home_team:"Los Angeles Chargers",away_team:"Los Angeles Rams"};
 const laDocs=structuredClone(docs);
 Object.assign(laDocs[0].doc.games[0],{gameId:laEvent.eventId,home:"LAC",away:"LAR"});
 laDocs[0].doc.rosters[0].team="LAR";
 set("Rams");a.equal(C.normalize([laGame],"NFL",[laEvent],laDocs,at).rows.length,3);
 set("LA");a.equal(C.normalize([laGame],"NFL",[laEvent],laDocs,at).rows.length,0);
 set("Chiefs");
 const bad=structuredClone(docs);bad[0].doc.rosters[0].team="DEN";
 a.equal(C.normalize([gg],"NFL",[ee],bad,at).rows.length,0);
 const ambiguous=structuredClone(ee);ambiguous.teams[0].aliases.push("Chiefs");ambiguous.teams[1].aliases.push("Chiefs");
 a.equal(C.normalize([gg],"NFL",[ambiguous],docs,at).rows.length,0);
 gg.bookmakers.forEach(b=>b.markets[0].outcomes.forEach(q=>q.player_id="espn:9999"));
 a.equal(C.normalize([gg],"NFL",[ee],docs,at).rows.length,0);
});

t("quote outcome details preserve exact identity holds and market breakdown",()=>{
 const {e,g}=fixture();for(const b of g.bookmakers)for(const o of b.markets[0].outcomes)o.player_id="nhl:999";
 const r=C.normalize([g],"NHL",[e],[],at);a.equal(r.rows.length,0);a.equal(r.diagnostics.byMarket.powerPlayPoints.exact_player_identity_unmatched,6);a.equal(r.diagnostics.byMarket.powerPlayPoints.player_identity_roster_id_missing,6);
 a.ok(!JSON.stringify(r.diagnostics).includes("Test Skater"));
});

t("NBA exact-ID odds clock bridge survives lineup/odds claim rollover without another provider request",async()=>{
 const f=await collectClockBridge(()=>{},{crossBoundary:true});
 a.equal(f.r.requests,3);a.equal(f.r.paidRequests,0);
 a.equal(f.r.odds.NBA.rows,3);
 a.equal(f.r.odds.NBA.diagnostics.counts.event_nba_lineup_id_clock_bridge,1);
 const k=R.path("NBA",at),prior=R.path("NBA","2026-12-20T22:44:55Z").replace("propline-sportsbook-odds-v1","propline-lineups-v1");
 const r=JSON.parse(f.map.get(prior+"/receipt.json"));
 a.equal((await R.readLineupEvidence(f.archive,k,at))?.receipt.digest,r.digest);
 const quotes=await R.read(f.archive,"NBA",at);
 a.equal(quotes.length,3);a.equal(quotes[0].providerClockBridge.lineupDigest,r.digest);
 a.equal(C.forOffer(quotes,{sport:"NBA",eventId:f.e.ee.eventId,playerId:"1620000",team:"AWY",market:"points",line:.5,startAt:game},at)?.bookCount,3);
 // A valid newer locator that was not retained by the original observation
 // cannot replace the evidence used at that observation.
 const newer=k.replace("propline-sportsbook-odds-v1","propline-lineups-v1");
 f.map.set(newer+"/receipt.json",Buffer.from(JSON.stringify({...r,retainedAt:"2026-12-20T22:45:01Z"})));
 a.equal((await R.read(f.archive,"NBA",at)).length,3);
 // A malformed receipt is not an absence and cannot authorize older fallback.
 // Date.parse coerces arrays to timestamps; these malformed headers must not
 // be treated as valid later evidence that authorizes an older lineup proof.
 for(const bad of [{...r,retainedAt:["2026-12-20T22:45:01Z"]},{...r,digest:[r.digest],retainedAt:"2026-12-20T22:45:01Z"}]){
  f.map.set(newer+"/receipt.json",Buffer.from(JSON.stringify(bad)));
  a.equal(await R.readLineupEvidence(f.archive,k,at),null);
  a.equal((await R.read(f.archive,"NBA",at)).length,0);
 }
 f.map.set(newer+"/receipt.json",Buffer.from("invalid"));
 a.equal((await R.read(f.archive,"NBA",at)).length,0);
 f.map.delete(newer+"/receipt.json");
 const rawKey=[...f.map.keys()].find(key=>key.startsWith(prior+"/raw-"));
 f.map.set(rawKey,Buffer.from("tampered"));
 a.equal((await R.read(f.archive,"NBA",at)).length,0);
});

t("NBA bridge rollover preserves 15-minute evidence limit and newer empty snapshot",async()=>{
 const f=await collectClockBridge(()=>{},{crossBoundary:true}),k=R.path("NBA",at);
 const prior=R.path("NBA","2026-12-20T22:44:55Z").replace("propline-sportsbook-odds-v1","propline-lineups-v1"),newer=k.replace("propline-sportsbook-odds-v1","propline-lineups-v1");
 const b=f.map.get(prior+"/receipt.json"),r=JSON.parse(b),packet=JSON.parse(f.map.get(prior+"/"+r.digest+".json"));
 const sha=x=>createHash("sha256").update(x).digest("hex"),enc=x=>Buffer.from(JSON.stringify(x));
 const old=enc({...packet,observedAt:"2026-12-20T22:29:59Z"}),oldDigest=sha(old);
 f.map.set(prior+"/"+oldDigest+".json",old);f.map.set(prior+"/receipt.json",enc({...r,digest:oldDigest}));
 a.equal(await R.readLineupEvidence(f.archive,k,at),null);
 f.map.set(prior+"/receipt.json",b);
 // Exact same-slot verified empty report is authoritative, even while the
 // preceding locator is fresh. It cannot be replaced by older lineup rows.
 const empty=enc({...packet,rows:[],observedAt:at}),emptyDigest=sha(empty);
 f.map.set(newer+"/receipt.json",enc({...r,digest:emptyDigest,retainedAt:at}));f.map.set(newer+"/"+emptyDigest+".json",empty);
 f.map.set(newer+"/raw-"+packet.sourceDigest+".json",f.map.get(prior+"/raw-"+packet.sourceDigest+".json"));
 a.equal((await R.readLineupEvidence(f.archive,k,at)).packet.rows.length,0);
 a.equal((await R.read(f.archive,"NBA",at)).length,0);
});

t("malformed newer odds receipt cannot revive an older still-fresh quote packet",async()=>{
 const {e,g,o}=fixture(),rows=C.normalize([g],"NHL",[e],[],at).rows,m=new Map(),sha=b=>createHash("sha256").update(b).digest("hex"),enc=x=>Buffer.from(JSON.stringify(x));
 const olderAt="2026-12-20T22:43:00Z",old=R.path("NHL",olderAt),newer=R.path("NHL",at),raw=enc([g]),sourceDigest=sha(raw),doc=enc({kind:"restricted_propline_sportsbook_odds_v1",sport:"NHL",sourceUrl:C.endpoint("NHL"),sourceDigest,sourceRights:"internal_modeling_only",observedAt:olderAt,rows}),digest=sha(doc);
 const receipt={kind:"restricted_propline_sportsbook_odds_receipt_v1",digest,retainedAt:olderAt};
 m.set(old+"/receipt.json",enc(receipt));m.set(old+"/"+digest+".json",doc);m.set(old+"/raw-"+sourceDigest+".json",raw);
 const archive={read:async k=>m.get(k)??null};
 // Absent or genuinely later receipts cannot supersede a historical cutoff.
 a.equal(C.forOffer(await R.read(archive,"NHL",at),o,at)?.bookCount,3);
 m.set(newer+"/receipt.json",enc({...receipt,retainedAt:"2026-12-20T22:46:00Z"}));
 a.equal(C.forOffer(await R.read(archive,"NHL",at),o,at)?.bookCount,3);
 for(const [bad,reason] of [
  [{...receipt,kind:"unknown"},"contract"],[null,"contract"],[{...receipt,digest:"not-a-digest"},"contract"],
  [{...receipt,digest:[digest]},"contract"],[{...receipt,retainedAt:"invalid"},"clock"],[{...receipt,retainedAt:null},"clock"]
 ]){
  m.set(newer+"/receipt.json",enc(bad));const counts=[];
  await a.rejects(R.read(archive,"NHL",at,{count:x=>counts.push(x)}),new RegExp("consensus_receipt_"+reason));
  a.ok(counts.includes("receipt_"+reason+"_invalid"));a.ok(!counts.includes("packet_verified"));
 }
});
