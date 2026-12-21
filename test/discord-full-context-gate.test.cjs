"use strict";
const test=require("node:test"),a=require("node:assert/strict"),crypto=require("node:crypto"),G=require("../src/discord-full-context-gate.cjs");
const at="2026-12-20T17:00:00.000Z",now=Date.parse(at)+5*60000,start="2026-12-20T20:00:00.000Z";
const d="a".repeat(64),e="b".repeat(64),base={higher:.6,lower:.4,tie:0},conditioned={higher:.7,lower:.3,tie:0};
const {fixture}=require("./helpers/discord-full-context-fixture.cjs");
for(const sport of ["NBA","NHL","NFL"])for(const tier of ["standard","goblin"])for(const side of ["Higher","Lower"]){
 test(sport+" "+tier+" "+side+" ranks actual combined score, not baseline",()=>{
  const q=fixture(sport,tier,side),r=G.assess(q,at);
  a.equal(r.status,"complete");a.ok(Math.abs(r.score-(side==="Higher"?.66:.34))<1e-8);a.equal(r.calibrated,false);
  q.lineupConditionedShadow.probability={higher:.5,lower:.5,tie:0};
  a.notEqual(G.assess(q,at).score,r.score);
 });
}
test("existing partial lineup scorer cannot produce a complete result",()=>{
 const q=fixture();q.lineupConditionedShadow.completeInjuryContextVerified=false;q.lineupConditionedShadow.playerParticipationVerified=false;delete q.lineupConditionedShadow.currentLineupVerified;delete q.fullContextSportsbook;
 const r=G.assess(q,at);a.equal(r.status,"hold");a.equal(r.score,null);
 for(const k of ["current_lineup","positive_participation","injury_status","injury_redistribution","sportsbook_consensus","current_context_score"])a.ok(r.missing.includes(k),k);
});
test("each material factor fails closed on absence",()=>{
 for(const [key,remove] of Object.entries({history:q=>delete q.archivedContextShadow.history.last20,head_to_head:q=>delete q.archivedContextShadow.history.headToHead,team_defense:q=>q.archivedContextShadow.verifiedSpecialists.shift(),position_defense:q=>q.archivedContextShadow.verifiedSpecialists.splice(1,1),historical_workload:q=>delete q.archivedContextShadow.workload,shot_zone:q=>q.archivedContextShadow.verifiedSpecialists.pop(),positive_participation:q=>q.archivedContextShadow.availability.status="questionable",projected_workload:q=>delete q.lineupConditionedShadow.expectedWorkload,injury_redistribution:q=>delete q.lineupConditionedShadow.opponentInjury,sportsbook_consensus:q=>q.fullContextSportsbook.quotes[1].book=q.fullContextSportsbook.quotes[0].book})){
  const q=fixture();remove(q);const r=G.assess(q,at);a.equal(r.status,"hold",key);a.ok(r.missing.includes(key),key);
 }
});
test("NFL preserves existing official QB and offensive-line evidence and weather",()=>{
 const q=fixture("NFL");delete q.nflWatchlistContext.checks.current_lineup;q.archivedContextShadow.verifiedSpecialists.pop();
 const r=G.assess(q,at);a.ok(r.missing.includes("nfl_official_lineup"));a.ok(r.missing.includes("weather"));
});
test("sportsbook evidence must be exact, fresh, two-sided and fitted on earlier games",()=>{
 for(const edit of [s=>s.line++,s=>s.quotes[0].observedAt="2026-12-19T12:00:00.000Z",s=>s.quotes[0].higherDecimal=1,s=>s.fit.weight=0,s=>s.fit.lastFinalAt=start,s=>s.fit.rows=99,s=>s.fit.tier="goblin"]){
  const q=fixture();edit(q.fullContextSportsbook);a.ok(G.assess(q,at).missing.includes("sportsbook_consensus"));
 }
});
function packet(q,platform="PrizePicks"){
 const p={kind:"restricted_multisport_board_model_v1",platform,sport:q.sport,sourceDigest:d,observedAt:at,evaluatedAt:at,retrospectiveOnly:true,prospectiveFreeze:false,calibrated:false,rows:[q]};
 const bytes=Buffer.from(JSON.stringify(p)),r={...p,source:platform==="PrizePicks"?"partner-api.prizepicks.com":"https://api.underdogfantasy.com/v1/over_under_lines",packetDigest:crypto.createHash("sha256").update(bytes).digest("hex")};
 return {bytes,r};
}
test("reject wrong digest, stale snapshot, wrong exact offer and cross-sport packet",()=>{
 const q=fixture(),{bytes,r}=packet(q),p=G.decode(bytes,r,now),ps=new Map([["PrizePicks|NBA",p]]);
 const row={...q,platform:"PrizePicks",sourceDigest:d,observedAt:at,gameStartAt:start};
 a.equal(G.match(ps,row,{offerId:"offer"},now).status,"complete");
 for(const [dr,o,t] of [[{}, {offerId:"other"},now],[{line:12.5},{offerId:"offer"},now],[{sport:"NFL"},{offerId:"offer"},now],[{}, {offerId:"offer"},now+30*60000],[{sourceDigest:e},{offerId:"offer"},now]])a.equal(G.match(ps,{...row,...dr},o,t).status,"hold");
 a.throws(()=>G.decode(Buffer.concat([bytes,Buffer.from(" ")]),r,now));
 a.throws(()=>G.decode(bytes,r,now+30*60000));
});
test("both platforms require exact archive packet; latest conflicting packet never falls back",async()=>{
 const q=fixture("NHL","standard"),{bytes,r}=packet(q,"Underdog"),archive={read:async()=>bytes};
 const report={results:[{...r,status:"evaluated"}]},day=()=>"2026-12-20";
 a.equal((await G.readProofs(archive,report,now,day)).size,1);
 report.results.push({...report.results[0],packetDigest:e});
 a.equal((await G.readProofs(archive,report,now,day)).size,0);
});
test("all model recommendations denied absent approved exact contextual proof; observations/results unaffected; modified or expired batch denied",()=>{
 const gate=G.deliveryBoundary(),it={id:d,dest:"standardWatchlist",platform:"PrizePicks",deliveryType:"watchlistBatch",content:"fixture",members:[{score:.66}],expiresAt:Date.parse(start)};
 a.equal(gate.allowed(it,now),false);
 for(const model of ["V1","V2","V3","V4","V5"])for(const platform of ["PrizePicks","Underdog"])a.equal(gate.allowed({id:model,dest:"recommendations",deliveryType:"qualified",platform},now),false);
 a.equal(gate.allowed({...it,deliveryType:"watchlistRecord"},now),true);
 a.equal(gate.allowed({...it,dest:"lineChanges",deliveryType:"namedObservation"},now),true);
 a.equal(gate.admit(it,[{status:"hold",packetDigest:d,validUntil:now+1000}]),false);
 a.equal(gate.admit(it,[{status:"complete",packetDigest:d,validUntil:now+1000}]),true);
 a.equal(gate.allowed(it,now),true);a.equal(gate.allowed({...it,content:"altered"},now),false);a.equal(gate.allowed(it,now+1000),false);
});


test("NHL power-play markets require explicit power-play unit and historical PP-specific workload",()=>{
 const q=fixture("NHL","goblin","Lower");
 q.market="powerPlayPoints";q.fullContextSportsbook.market=q.market;q.fullContextSportsbook.fit.market=q.market;
 const r=G.assess(q,at);a.equal(r.status,"hold");a.equal(r.score,null);
 a.ok(r.missing.includes("current_power_play_unit"));a.ok(r.missing.includes("power_play_workload"));
});
