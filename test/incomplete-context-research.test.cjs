"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const I=require("../src/incomplete-context-research.cjs"),F=require("../src/discord-full-context-gate.cjs"),routes=require("../src/goblin-discord-routing.cjs");
const {fixture}=require("./helpers/discord-full-context-fixture.cjs");
const D="a".repeat(64),P="b".repeat(64),M="c".repeat(64);
const at="2026-12-21T19:00:00.000Z",now=Date.parse(at)+60000,start="2026-12-21T22:00:00.000Z",source="partner-api.prizepicks.com";
const setup=(sport="NBA",tier="standard",side="Higher")=>{
 const q=fixture(sport,tier,side,{at,start,offerId:"native",playerId:"official-player",eventId:"official-game"});
 Object.assign(q,{platform:"PrizePicks",providerPlayerId:"native-player",providerEventId:"native-game",period:"full_game",researchAsOf:at,model:"archived-tier-threshold-distribution-v1",modelCalibrated:false,sides:[side]});
 const c=q.archivedContextShadow;Object.assign(c,{approved:false,availability:{status:"unknown",positiveParticipationVerified:false}});
 q.fullContextSportsbook.fit=null;
 const o={offerId:q.offerId,providerPlayerId:q.providerPlayerId,providerEventId:q.providerEventId,period:"full_game",market:q.market,line:q.line,tier:tier==="goblin"&&side==="Lower"?"demon":tier,sides:[side],identity:{player:"Verified Player",team:q.team,opponent:q.opponent,startAt:start}};
 if(o.tier==="demon")Object.assign(o,{sides:["Higher","Lower"],sideTiers:{Higher:"demon",Lower:"goblin"}});
 const r={platform:"PrizePicks",source,sport,tier,side,market:q.market,line:q.line,player:o.identity.player,team:q.team,opponent:q.opponent,gameStartAt:start,observedAt:at,sourceDigest:D,model:q.model,calibrated:false,researchOnly:true,notRecommendation:true,contextResearch:{score:c.probability[side.toLowerCase()],status:"paper_challenger",availability:"unknown"}};
 const snap={platform:"PrizePicks",sport,source,status:"evaluated",sourceDigest:D,observedAt:at,packetDigest:P,identityDiagnostics:{localStatus:"verified",archiveStatus:"verified"}};
 const input={platform:"PrizePicks",sport,lane:"early_line_watchlist",d:{source,rows:[o]},r:{sha256:D,observedAt:at,readbackAt:at}};
 const fresh={status:"fresh_evaluated",manifestDigest:M,inputs:[input],report:{kind:"public_multisport_board_model_research_v1",generatedAt:at,ownerApprovedDerivedPartnerPublication:true,researchOnly:true,modelApproved:false,calibrated:false,rawRowsPublished:0,rows:[r],results:[snap]}};
 const key=JSON.stringify([o.offerId,tier,side,r.market,r.line,Date.parse(start)]);
 const proofs=new Map([["PrizePicks|"+sport,{sourceDigest:D,observedAt:at,packetDigest:P,rows:new Map([[key,q]])}]]);
 return {q,r,o,fresh,proofs,key,input};
};
const convert=(s,rows)=>rows,collect=(z,t=now)=>I.collect(z.fresh,z.proofs,t,convert);
function archive(){const m=new Map();return {m,putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,v);return true},read:async k=>m.get(k)??null};}
const options=z=>({clock:()=>now,protectedWindow:()=>false,load:async()=>({status:"manifest_verified",manifestDigest:M,inputs:z.fresh.inputs})});
for(const sport of ["NBA","NHL","NFL"])for(const tier of ["goblin","standard"])test("strict pending "+sport+" "+tier,()=>{
 const z=setup(sport,tier);const {rows}=collect(z);assert.equal(rows.length,1);assert.equal(rows[0].status,"pending");assert.ok(rows[0].missing.includes("sportsbook_consensus"));assert.ok(rows[0].missing.includes("positive_participation"));assert.equal(rows[0].participation,"unconfirmed");
});
test("native lower Goblin requires explicit opposite-tier mapping",()=>{
 let z=setup("NHL","goblin","Lower");assert.equal(collect(z).rows.length,1);
 delete z.o.sideTiers;assert.equal(collect(z).rows.length,0);
});
for(const [name,mutate] of [
 ["rights",z=>z.fresh.report.ownerApprovedDerivedPartnerPublication=false],
 ["wrong lane",z=>z.input.lane="scheduled"],
 ["bad packet digest",z=>z.proofs.get("PrizePicks|NBA").packetDigest="bad"],
 ["bad source identity",z=>z.q.providerEventId="other"],
 ["ambiguous original",z=>z.input.d.rows.push({...z.o})],
 ["wrong threshold scope",z=>z.q.period="first_half"],
 ["wrong source team",z=>z.o.identity.team="ZZZ"],
 ["late readback",z=>z.input.r.readbackAt=start],
 ["score tampering",z=>z.r.contextResearch.score=0.999],
 ["bad historical digest",z=>z.q.archivedContextShadow.history.historyDigest="bad"],
 ["out",z=>z.q.archivedContextShadow.availability.status="out"],
 ["doubtful",z=>z.q.archivedContextShadow.availability.status="doubtful"],
 ["questionable",z=>z.q.archivedContextShadow.availability.status="questionable"],
 ["lineup conflict/withheld",z=>z.q.lineupConditionedShadow.status="withheld_player_availability"],
 ["Demon",z=>{z.r.tier="demon";z.o.tier="demon";z.q.tier="demon"}],
])test("hard hold "+name,()=>{const z=setup();mutate(z);assert.equal(collect(z).rows.length,0);});
test("exact strict 15 minute gate and board expiry",()=>{
 const z=setup();assert.equal(collect(z,Date.parse(at)+30*60000).rows.length,0);
 const cut=setup();const s=new Date(now+15*60000).toISOString();cut.r.gameStartAt=cut.o.identity.startAt=cut.q.startAt=s;const p=cut.proofs.get("PrizePicks|NBA");p.rows=new Map([[JSON.stringify([cut.o.offerId,cut.r.tier,cut.r.side,cut.r.market,cut.r.line,Date.parse(s)]),cut.q]]);assert.equal(collect(cut).rows.length,0);
});
test("immutable pending ledger, attestation, routes, duplicate suppression, protected recheck",async()=>{
 const z=setup("NHL","goblin"),a=archive(),b=I.boundary(),ops=options(z);
 const out=await b.prepare(a,z.fresh,z.proofs,now,convert,[],ops);assert.equal(out.stats.status,"pending_context_ledger_readback_verified");assert.equal(a.m.size,2);assert.equal(out.items.length,1);
 const it=out.items[0];assert.equal(it.deliveryType,"incompleteContextResearch");assert.ok(it.content.includes(I.LABEL));assert.ok(it.content.includes("Participation: unconfirmed"));assert.ok(!it.content.includes("%"));
 assert.equal(await b.allowed(a,it,now,ops),true);assert.equal(await b.allowed(a,{...it,content:"altered"},now,ops),false);
 assert.equal(await b.allowed(a,{...it,dest:"recommendations"},now,ops),false);
 assert.equal(F.deliveryBoundary().allowed(it,now),false);
 assert.equal(await b.allowed(a,it,now,{...ops,protectedWindow:()=>true}),false);
 assert.equal(await b.allowed(a,it,it.expiresAt,ops),false);
 assert.equal(await b.allowed(a,it,now,{...ops,load:async()=>({status:"manifest_verified",manifestDigest:"d".repeat(64),inputs:z.fresh.inputs})}),false);
 assert.equal(routes.selectRoute(it,{status:"legacy"}).status,"blocked");
 assert.equal(routes.selectRoute(it,{status:"verified",routes:{NHL:"channel"}}).key,"NHL");
 assert.equal(routes.selectRoute(it,{status:"verified",routes:{NHL:"channel"}},"standard").status,"unrelated");
 assert.equal((await b.prepare(a,z.fresh,z.proofs,now,convert,it.members,ops)).items.length,0);assert.equal(a.m.size,2);
 assert.equal((await b.prepare(a,z.fresh,z.proofs,now,convert,[],{...ops,protectedWindow:()=>true})).items.length,0);
});
test("changed evidence revisions and complete status never enter incomplete route",async()=>{
 const z=setup(),a=archive(),b=I.boundary(),ops=options(z),first=await b.prepare(a,z.fresh,z.proofs,now,convert,[],ops);
 // Independently verified availability arrives, but the fit remains missing.
 z.q.archivedContextShadow.availability={status:"available",positiveParticipationVerified:true,reportedAt:at,digest:D};
 z.q.lineupConditionedShadow.playerParticipationVerified=true;
 const second=await b.prepare(a,z.fresh,z.proofs,now,convert,first.items[0].members,ops);
 assert.equal(second.items.length,1);assert.notEqual(second.items[0].id,first.items[0].id);assert.equal(second.items[0].members[0].candidateId,first.items[0].members[0].candidateId);
 z.q.fullContextSportsbook=fixture("NBA","standard","Higher",{at,start,offerId:"native",playerId:"official-player",eventId:"official-game"}).fullContextSportsbook;
 const third=collect(z);assert.equal(third.rows[0]?.status,"complete");assert.equal(I.select(third.rows,[]).length,0);
});
test("ledger readback failure exposes no admitted item",async()=>{
 const z=setup(),a=archive(),b=I.boundary();a.read=async()=>Buffer.from("corrupted");
 await assert.rejects(b.prepare(a,z.fresh,z.proofs,now,convert,[],options(z)),/readback/);
});

test("exact incomplete sender routes and receipts, never a qualified or legacy route",async()=>{
 const D=require("../scripts/discord-bot-destinations.cjs"),B=require("../scripts/fresh-watchlist-board.cjs"),C=require("../src/partner-prizepicks-board.cjs").COLUMNS;
 const L=require("../src/early-line-ledger.cjs"),crypto=require("node:crypto"),z=setup("NHL","goblin"),a=archive();
 const native={projectionId:z.o.offerId,providerPlayerId:z.o.providerPlayerId,providerGameId:z.o.providerEventId,player:z.o.identity.player,team:z.o.identity.team,opponent:z.o.identity.opponent,market:z.o.market,line:z.o.line,tier:z.o.tier,offeredWagerTypes:"over",eventStartsAt:start,lineUpdatedAt:at,status:"pre_game",inGame:false,isLive:false,combo:false,period:"full_game"};
 const observation={...L.fromPartnerTuple("NHL",C.map(k=>native[k]??null),C,at),observedAt:at};
 await B.capture(a,{startedAt:at,observations:[observation],scopes:[{scope:"PrizePicks|NHL",status:"ok",at,sourceRows:1,pregame:1}],now:()=>now});
 const actual=await B.load(a,new Date(now).toISOString()),x=actual.inputs[0];
 z.fresh.inputs=actual.inputs;z.fresh.report.generatedAt=new Date(now).toISOString();z.fresh.manifestDigest=actual.manifestDigest;z.r.sourceDigest=x.r.sha256;z.fresh.report.results[0].sourceDigest=x.r.sha256;
 const packet={kind:"restricted_multisport_board_model_v1",platform:"PrizePicks",sport:"NHL",sourceDigest:x.r.sha256,observedAt:at,evaluatedAt:at,retrospectiveOnly:true,prospectiveFreeze:false,calibrated:false,rows:[z.q]};
 const bytes=Buffer.from(JSON.stringify(packet)+"\n"),packetDigest=crypto.createHash("sha256").update(bytes).digest("hex");
 z.fresh.report.results[0].packetDigest=packetDigest;
 a.m.set("morning/multisport-board-model-v1/2026-12-21/PrizePicks/NHL/"+packetDigest+".json",bytes);
 const guild="111111111111111111",botId="211111111111111111",watch="311111111111111111",sportRoutes={NBA:"411111111111111111",NHL:"411111111111111112",NFL:"411111111111111113",results:"411111111111111114"};
 const env={ELITE_STRIKERS_DISCORD_ROUTES:JSON.stringify({guildId:guild,ownerConfirmed:true,channels:{"new-props":"511111111111111111","line-changes":"511111111111111112",recommendations:"511111111111111113"}}),
  PROJECT_DISCORD_GUILD_ID:"611111111111111111",DISCORD_BOT_TOKEN:"fixture",ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:watch,ELITE_STRIKERS_GOBLIN_ROUTES:JSON.stringify(sportRoutes)};
 const cfg=D.config(env);let posts=0,recorded=[];
 const client=async(url,o)=>{if(url.endsWith("/users/@me"))return {status:200,json:async()=>({bot:true,id:botId})};const channel=url.split("/channels/")[1].split("/")[0];
  if(o.method==="GET")return {status:200,json:async()=>({id:channel,guild_id:guild,type:0})};
  posts++;assert.equal(channel,sportRoutes.NHL);return {status:200,json:async()=>({id:"711111111111111111",channel_id:channel,author:{id:botId},content:JSON.parse(o.body).content,timestamp:new Date(now).toISOString()})};};
 const verified=await D.verify(env,cfg,client);assert.equal(verified.status,"all_destinations_verified");
 const out=await D.productionIncompleteResearch(a,z.fresh,now,()=>[z.o],[],verified.destinations,{clock:()=>now});assert.equal(out.items.length,1);
 const it=out.items[0],opts={now:()=>now,botId,production:true,record:async m=>recorded.push(...m)};
 assert.equal((await D.deliver(a,env,cfg,[{...it,dest:"recommendations"}],client,opts)).sent,0);
 assert.equal((await D.deliver(a,env,cfg,[{...it,deliveryType:"watchlistBatch"}],client,opts)).sent,0);
 const result=await D.deliver(a,env,cfg,[it],client,opts);assert.equal(result.byRoute["goblin.NHL.incompleteContextResearch"],1);assert.equal(result.sent,1);assert.equal(recorded.length,1);
 assert.equal((await D.deliver(a,env,cfg,[it],client,opts)).alreadyClaimed,1);assert.equal(posts,1);
});
test("new incomplete record requires exact archived identity, and upgrades do not duplicate original results",async()=>{
 const R=require("../scripts/goblin-watchlist-record.cjs"),z=setup(),a=archive(),b=I.boundary();
 const o=await b.prepare(a,z.fresh,z.proofs,now,convert,[],options(z)),m=o.items[0].members[0];
 await R.recordPosts(a,"2026-12-21",[m],now);await R.recordPosts(a,"2026-12-21",[{...m,researchContext:"complete",score:.8}],now+60000);
 const p=await R.readPosts(a,"2026-12-21");assert.equal(p.length,1);assert.equal(p[0].researchContext,"incomplete");
 const exact={...z.q,sideTiers:null};
 const deps={discover:async()=>z.fresh.inputs,convert,asOfIdentity:async()=>({events:[]}),exactOffers:()=>[exact]};
 const ids=await R.resolveIdentities(a,p,deps,"2026-12-21",Date.parse(start)+6*3600000);
 const finals=[{sport:"NBA",market:m.market,playerId:m.playerId,eventId:m.eventId,startAt:start,availableAt:new Date(Date.parse(start)+3*3600000).toISOString(),officialFinal:true,value:Math.floor(m.line)+1}];
 const graded=R.gradePicks(p,ids,finals,Date.parse(start)+6*3600000);assert.equal(graded[0].outcome,"hit");
 const items=R.recordItems("2026-12-21",graded,"standard");assert.match(items[0].content,/Incomplete-context research: 1 posted/);assert.match(items[1].content,/\[incomplete context\]/);
 const mismatch=await R.resolveIdentities(a,p,{...deps,exactOffers:()=>[{...exact,providerPlayerId:"wrong"}]},"2026-12-21",Date.parse(start)+6*3600000);
 assert.equal(R.gradePicks(p,mismatch,finals,Date.parse(start)+6*3600000)[0].reason,"identity_unresolved");
});

test("approaching cutoff gets priority within cohort; opposing sides and unchanged lines do not duplicate",()=>{
 const z=setup(),v=collect(z).rows[0],urgent={...v,playerId:"near",eventId:"nearEvent",candidateId:"e".repeat(64),score:.4,gameStartAt:new Date(now+25*60000).toISOString()},high={...v,score:.9};
 const secondSide={...urgent,candidateId:"f".repeat(64),side:"Lower",score:.3};
 const chosen=I.select([high,urgent,secondSide],[],6,now);assert.equal(chosen.length,2);assert.equal(chosen[0].candidateId,urgent.candidateId);
 const moved=setup();moved.r.line=moved.o.line=moved.q.line=11.5;const p=moved.proofs.get("PrizePicks|NBA");p.rows=new Map([[JSON.stringify([moved.o.offerId,moved.r.tier,moved.r.side,moved.r.market,11.5,Date.parse(start)]),moved.q]]);
 assert.notEqual(collect(moved).rows[0].candidateId,v.candidateId);
});



// Owner correction: no numeric Discord cap; immutable post history still deduplicates.
test("all eligible research survives separate executions and permits existing revisions",async()=>{
 const a=archive(),used=[],first=setup();
 for(let i=0;i<7;i++){
  const z=setup(i%2?"NFL":"NBA",i%2?"goblin":"standard");
  const p=z.proofs.get("PrizePicks|"+z.q.sport);p.rows.delete(z.key);
  z.q.offerId=z.o.offerId="native-"+i;z.q.playerId="official-"+i;z.q.providerPlayerId=z.o.providerPlayerId="player-"+i;
  z.q.eventId="event-"+i;z.q.providerEventId=z.o.providerEventId="provider-event-"+i;z.r.player=z.o.identity.player="Verified "+i;
  p.rows.set(JSON.stringify([z.o.offerId,z.r.tier,z.r.side,z.r.market,z.r.line,Date.parse(start)]),z.q);
  const result=await I.boundary().prepare(a,z.fresh,z.proofs,now,convert,[],options(z));
  assert.equal(result.items.length,1);
  assert.equal(result.stats.dailyCapApplied,false);
  used.push({z,item:result.items[0]});
 }
 const {z,item}=used[0];
 z.q.archivedContextShadow.availability={status:"available",positiveParticipationVerified:true,reportedAt:at,digest:D};
 z.q.lineupConditionedShadow.playerParticipationVerified=true;
 const update=await I.boundary().prepare(a,z.fresh,z.proofs,now,convert,item.members,options(z));
 assert.equal(update.items.length,1);assert.equal(update.stats.dailyCapApplied,false);
 assert.equal(update.items[0].members[0].candidateId,item.members[0].candidateId);
});
test("six earlier daily candidates do not suppress additional eligible offers",async()=>{
 const z=setup(),a=archive(),rows=collect(z).rows,history=Array.from({length:6},(_,i)=>({researchContext:"incomplete",candidateId:i.toString(16).repeat(64),gameStartAt:start}));
 assert.equal(I.select(rows,history,Infinity,now).length,1);
 const r=await I.boundary().prepare(a,z.fresh,z.proofs,now,convert,history,options(z));
 assert.equal(r.items.length,1);assert.equal(r.stats.dailyCapApplied,false);
 assert.equal(a.m.size,2);
});
test("legacy cap slots are untouched; no protected reservation",async()=>{
 const z=setup(),a=archive();
 const key="morning/early-line-v1/pending-context-v1/2026-12-21/daily-admission/0.json";
 a.m.set(key,Buffer.from("{}"));
 assert.equal((await I.boundary().prepare(a,z.fresh,z.proofs,now,convert,[],options(z))).items.length,1);assert.equal(a.m.get(key).toString(),"{}");
 const fresh=archive();
 assert.equal((await I.boundary().prepare(fresh,z.fresh,z.proofs,now,convert,[],{...options(z),protectedWindow:()=>true})).items.length,0);
 assert.equal(fresh.m.size,0);
});

test("direct Goblin reader remains independent of Discord delivery and exposes only sanitized derived fields",async()=>{
 const z=setup("NHL","goblin","Lower"),a=archive(),b=I.boundary(),ops=options(z);
 const out=await b.prepare(a,z.fresh,z.proofs,now,convert,[],ops);
 assert.equal(out.stats.directLocator,"locator_readback_verified");
 const before=a.m.size,read=await I.readDirectGoblins(a,ops);
 assert.equal(a.m.size,before);assert.equal(read.status,"current_research_available");assert.equal(read.entries.length,1);
 const v=read.entries[0];assert.equal(v.player,"Verified Player");assert.equal(v.side,"Lower");assert.equal(v.context,"incomplete_research");assert.equal(v.tier,"goblin");
 assert.ok(v.missing.includes("sportsbook_consensus"));assert.equal(read.calibrated,false);assert.equal(read.qualified,false);
 for(const key of ["score","offerId","eventId","playerId","candidateId","providerPlayerId","manifestDigest","packetDigest","historyDigest","sourceDigest"])assert.ok(!(key in v),key);
 await b.prepare(a,z.fresh,z.proofs,now,convert,out.items[0].members,ops);
 assert.deepEqual((await I.readDirectGoblins(a,ops)).entries,[v]);
});
test("direct lookup rejects missing locator, changed board, corrupt ledger, expired rows and standards",async()=>{
 const z=setup("NBA","goblin"),a=archive(),ops=options(z);
 assert.equal((await I.readDirectGoblins(a,ops)).status,"current_board_not_scored_or_locator_unverified");
 await I.boundary().prepare(a,z.fresh,z.proofs,now,convert,[],ops);
 let n=0;const superseded=await I.readDirectGoblins(a,{...ops,load:async()=>({status:"manifest_verified",manifestDigest:n++?D:M,inputs:z.fresh.inputs})});
 assert.equal(superseded.status,"current_board_superseded");assert.equal(superseded.entries.length,0);
 assert.equal((await I.readDirectGoblins(a,{...ops,clock:()=>Date.parse(at)+30*60000})).entries.length,0);
 const locator=[...a.m.keys()].find(k=>k.includes("/read-index/")),l=JSON.parse(a.m.get(locator));
 const ledger=[...a.m.keys()].find(k=>k.endsWith(l.ledgerDigest+".json"));a.m.set(ledger,Buffer.from("{}"));
 assert.equal((await I.readDirectGoblins(a,ops)).status,"candidate_readback_unverified");
 const standard=setup("NBA","standard"),a2=archive();await I.boundary().prepare(a2,standard.fresh,standard.proofs,now,convert,[],options(standard));
 assert.equal((await I.readDirectGoblins(a2,options(standard))).entries.length,0);
});

test("direct lookup limits to six distinct games with six previous Discord posts",async()=>{
 const z=setup("NHL","goblin"),a=archive(),ops=options(z),history=Array.from({length:6},(_,i)=>({researchContext:"incomplete",candidateId:i.toString(16).repeat(64),gameStartAt:start}));
 const first=await I.boundary().prepare(a,z.fresh,z.proofs,now,convert,history,ops);
 assert.equal(first.items.length,1);
 const crypto=require("node:crypto"),H=x=>crypto.createHash("sha256").update(x).digest("hex");
 // Synthetic independently collected candidates in a single manifest. No live facts.
 const rows=Array.from({length:9},(_,i)=>{
  const q=setup("NHL","goblin"),p=q.proofs.get("PrizePicks|NHL");p.rows.delete(q.key);
  q.q.offerId=q.o.offerId="native-"+i;q.q.playerId="official-"+i;q.q.providerPlayerId=q.o.providerPlayerId="player-"+i;
  q.q.eventId="event-"+Math.min(i,6);q.q.providerEventId=q.o.providerEventId="provider-event-"+Math.min(i,6);q.r.player=q.o.identity.player="Fixture "+i;
  p.rows.set(JSON.stringify([q.o.offerId,q.r.tier,q.r.side,q.r.market,q.r.line,Date.parse(start)]),q.q);
  return collect(q).rows[0];
 });
 const key=[...a.m.keys()].find(k=>k.includes("/read-index/")),loc=JSON.parse(a.m.get(key));
 const old=[...a.m.keys()].find(k=>k.endsWith(loc.ledgerDigest+".json")),ledger=JSON.parse(a.m.get(old));ledger.rows=rows;
 const bytes=Buffer.from(JSON.stringify(ledger)+"\n");loc.ledgerDigest=H(bytes);a.m.set(old.replace(/[^/]+$/,loc.ledgerDigest+".json"),bytes);a.m.set(key,Buffer.from(JSON.stringify(loc)+"\n"));
 const before=a.m.size,r=await I.readDirectGoblins(a,ops);assert.equal(a.m.size,before);
 assert.equal(r.entries.length,6);assert.equal(r.eligibleBySport.NHL,9);
 const events=new Set(r.entries.map(x=>rows.find(v=>v.player===x.player).eventId));assert.equal(events.size,6);
});

test("explicit same-game Goblin read returns six distinct player markets without changing default or admission",async()=>{
 const z=setup("NFL","goblin"),a=archive(),ops=options(z),H=x=>require("node:crypto").createHash("sha256").update(x).digest("hex");
 await I.boundary().prepare(a,z.fresh,z.proofs,now,convert,[],ops);
 const key=[...a.m.keys()].find(k=>k.includes("/read-index/")),loc=JSON.parse(a.m.get(key)),old=[...a.m.keys()].find(k=>k.endsWith(loc.ledgerDigest+".json")),ledger=JSON.parse(a.m.get(old));
 const orig=ledger.rows[0],row=(i,{player=i,eventId=orig.eventId,team=orig.team,opponent=orig.opponent,score=.95-i*.03,complete=false}={})=>{
  const candidateId=H("synthetic-same-game-fixture-"+i),status=complete?"complete":"pending",missing=complete?[]:orig.missing,participation=complete?"verified":"unconfirmed";
  return {...orig,candidateId,revision:H(JSON.stringify([candidateId,status,missing,participation])),status,missing,participation,score,
   player:"Fixture "+player,playerId:"fixture-player-"+player,offerId:"fixture-offer-"+i,eventId,team,opponent,line:orig.line+i};
 };
 const write=rows=>{ledger.rows=rows;const bytes=Buffer.from(JSON.stringify(ledger)+"\n");loc.ledgerDigest=H(bytes);a.m.set(old.replace(/[^/]+$/,loc.ledgerDigest+".json"),bytes);a.m.set(key,Buffer.from(JSON.stringify(loc)+"\n"));};
 const rows=[row(0),row(1),row(2),row(3),row(4),row(5),row(6,{complete:true,score:.51}),row(7,{player:0,score:.65}),row(8,{eventId:"other-game",team:"CCC",opponent:"DDD",score:.99})];
 write(rows);const before=a.m.size,matchup="NFL:"+orig.opponent+":"+orig.team;
 const same=await I.readDirectGoblins(a,{...ops,matchup});
 assert.equal(a.m.size,before);assert.equal(same.status,"current_research_available");assert.equal(same.matchup.eligible,8);assert.equal(same.entries.length,6);
 assert.deepEqual(same.entries.map(v=>v.player),["Fixture 6","Fixture 0","Fixture 1","Fixture 2","Fixture 3","Fixture 4"]);
 assert.equal(same.entries[0].context,"complete_research");assert.equal(same.qualified,false);assert.equal(same.calibrated,false);assert.equal(same.researchOnly,true);assert.equal(same.correlatedLineupValidated,false);
 assert.equal(new Set(same.entries.map(v=>v.player+"|"+v.market)).size,6);assert.ok(same.entries.every(v=>v.team===orig.team&&v.opponent===orig.opponent));
 for(const v of same.entries)for(const k of ["score","offerId","eventId","playerId","candidateId","sourceDigest"])assert.ok(!(k in v),k);
 const distinct=await I.readDirectGoblins(a,ops);assert.equal(distinct.entries.length,2);assert.equal(distinct.sameGameResearch,undefined);
 const empty=await I.readDirectGoblins(a,{...ops,matchup:"NFL:EEE:FFF"});assert.equal(empty.status,"no_current_eligible_goblins_for_matchup");assert.equal(empty.entries.length,0);
 assert.equal((await I.readDirectGoblins(a,{...ops,matchup:"NFL:AAA:AAA",load:async()=>assert.fail("invalid scope must not read")})).status,"current_matchup_invalid");
 assert.equal((await I.readDirectGoblins(a,{...ops,matchup,clock:()=>Date.parse(at)+30*60000})).entries.length,0);
 write([...rows,row(9,{eventId:"conflicting-same-matchup-game",score:.8})]);
 const ambiguous=await I.readDirectGoblins(a,{...ops,matchup});assert.equal(ambiguous.status,"current_matchup_ambiguous");assert.equal(ambiguous.entries.length,0);
});

test("same-manifest evidence revisions replace direct view; zero eligible clears prior candidates",async()=>{
 const z=setup("NBA","goblin"),a=archive(),b=I.boundary(),ops=options(z);
 const first=await b.prepare(a,z.fresh,z.proofs,now,convert,[],ops);
 assert.equal((await I.readDirectGoblins(a,ops)).entries[0].participation,"unconfirmed");
 z.q.archivedContextShadow.availability={status:"available",positiveParticipationVerified:true,reportedAt:at,digest:D};
 z.q.lineupConditionedShadow.playerParticipationVerified=true;
 await b.prepare(a,z.fresh,z.proofs,now,convert,first.items[0].members,ops);
 assert.equal((await I.readDirectGoblins(a,ops)).entries[0].participation,"verified");
 z.q.archivedContextShadow.availability.status="out";
 const held=await b.prepare(a,z.fresh,z.proofs,now,convert,first.items[0].members,ops);
 assert.equal(held.items.length,0);assert.equal(held.stats.directLocator,"locator_readback_verified");
 const zero=await I.readDirectGoblins(a,ops);assert.equal(zero.status,"no_current_eligible_goblins");assert.equal(zero.entries.length,0);
 const newest=[...a.m.keys()].filter(k=>k.includes("/read-index/")).at(-1);a.m.set(newest,Buffer.from("{}"));
 assert.equal((await I.readDirectGoblins(a,ops)).status,"current_board_not_scored_or_locator_unverified");
});
test("direct read abstains if same-manifest revision changes while reading",async()=>{
 const z=setup("NBA","goblin"),a=archive(),b=I.boundary(),ops=options(z);
 const first=await b.prepare(a,z.fresh,z.proofs,now,convert,[],ops);
 let n=0;
 const read=await I.readDirectGoblins(a,{...ops,load:async()=>{
  if(n++===1){z.q.archivedContextShadow.availability.status="out";await b.prepare(a,z.fresh,z.proofs,now,convert,first.items[0].members,ops);}
  return ops.load();
 }});
 assert.equal(read.status,"candidate_revision_superseded");assert.equal(read.entries.length,0);
});

// Exercise the actual workflow predicate for automated keeper dispatches.
test("direct read runs after ordinary deliver dispatch, not test/verify or protected/PR runs",()=>{
 const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
 const workflow=fs.readFileSync(path.resolve(__dirname,"../.github/workflows/discord-bot-destinations.yml"),"utf8");
 const condition=workflow.match(/- name: Direct current Goblin research lookup \(read-only\)\n\s+if: ([^\n]+)/)?.[1];
 assert.ok(condition);
 const check=(event,mode,skip="0",ref="refs/heads/main")=>vm.runInNewContext(condition,{github:{ref,event_name:event},inputs:{mode},steps:{window:{outputs:{skip}}}});
 for(const e of ["schedule","workflow_run","push"])assert.equal(check(e,""),true,e);
 for(const m of ["deliver","read-goblins"])assert.equal(check("workflow_dispatch",m),true,m);
 for(const m of ["verify","test","test-watchlist","test-standard-watchlist",""])assert.equal(check("workflow_dispatch",m),false,m);
 assert.equal(check("workflow_dispatch","deliver","1"),false);
 assert.equal(check("workflow_dispatch","read-goblins","1"),false);
 assert.equal(check("workflow_dispatch","deliver","0","refs/heads/other"),false);
 assert.equal(check("pull_request","deliver"),false);
 const env=workflow.match(/GOBLIN_LOOKUP_MATCHUP: \$\{\{ (.*?) \}\}/)?.[1];assert.ok(env);
 const scope=(event,mode,goblin_matchup)=>vm.runInNewContext(env,{github:{event_name:event},inputs:{mode,goblin_matchup}});
 assert.equal(scope("workflow_dispatch","read-goblins","NFL:HOU:PHI"),"NFL:HOU:PHI");
 for(const event of ["schedule","push","workflow_run"])assert.equal(scope(event,"read-goblins","NFL:HOU:PHI"),"");
 assert.equal(scope("workflow_dispatch","deliver","NFL:HOU:PHI"),"");
});

test("one poll selects every distinct exact threshold, not only six",()=>{
 const v=collect(setup()).rows[0],H=require("node:crypto").createHash;
 const rows=Array.from({length:12},(_,i)=>({...v,line:v.line+i,candidateId:H("sha256").update("fixture"+i).digest("hex")}));
 assert.equal(I.select(rows,[],Infinity,now).length,12);
});
test("manifest append uses verified cursor and exact recovery without a 1000-post cap",async()=>{
 const a=archive(),R=require("../scripts/goblin-watchlist-record.cjs"),date="2026-12-21",v=collect(setup()).rows[0];
 const m={researchContext:"incomplete",candidateId:v.candidateId};
 const bytes=Buffer.from(JSON.stringify({kind:"goblin_watchlist_posts_v1",date,postedAt:at,members:[m]})+"\n");
 for(let i=0;i<1000;i++)a.m.set("morning/goblin-watchlist-posts/"+date+"/"+i+".json",bytes);
 assert.equal((await R.readManifests(a,date)).length,1000);
 const next={...m,candidateId:"e".repeat(64)};
 assert.equal(await R.recordPosts(a,date,[next],now),1000);
 assert.equal(await R.recordPosts(a,date,[next],now),1000);
 assert.equal((await R.readManifests(a,date)).length,1001);
});

test("large mixed cohort selection preserves exact prior ordering, deduplication and uncapped admission without per-row formatter allocation",()=>{
 const now=Date.parse("2026-12-23T09:39:19Z"),h=x=>require("node:crypto").createHash("sha256").update(String(x)).digest("hex");
 const rows=Array.from({length:4276},(_,i)=>{
  const q=i%3400,sport=["NBA","NHL","NFL"][q%3],tier=["goblin","standard"][Math.floor(q/3)%2],eventId="e"+q%23,playerId="p"+q%321,market=["points","assists","sog","rebounds"][q%4],line=q%73+.5;
  return {status:"pending",sport,tier,model:"revision",player:"player "+playerId,team:"AAA",opponent:"BBB",playerId,eventId,offerId:"o"+q,market,line,side:i<3400?"Higher":"Lower",gameStartAt:new Date(now+((q%9)+1)*3600000).toISOString(),observedAt:new Date(now-60000).toISOString(),candidateId:h(i),revision:h("r"+i),validUntil:now+1800000,score:(q%97)/100,missing:["sportsbook_consensus"],participation:"unconfirmed"};
 });
 const posted=Array.from({length:1596},(_,i)=>({...rows[i],researchContext:"incomplete",contextRevision:i%3===0?rows[i].revision:h("old"+i)}));
 // Pinned digest of original exact selection sequence, including repeated
 // opposite-side markets, changed revisions, mixed cohorts and skipped prefixes.
 const expected=[[6,6,"e9f372a306353fcdafaf580e9b0bd5c11a1d27997a1d538a979418caa35f60fa"],[100,100,"d19af3c6c8d097f0234c5ac793c7d49835bd0171382e640ceb8df54a4c511816"],[Infinity,3160,"be0153eac92bf2a6a4d5a4b41cf21dd83354fdbb18300b2993de5df9d116653e"]];
 const original=Intl.DateTimeFormat;let constructors=0;
 Intl.DateTimeFormat=new Proxy(original,{construct(target,args){constructors++;return Reflect.construct(target,args);}});
 try{
  for(const [limit,count,digest] of expected){const selected=I.select(rows,posted,limit,now);assert.equal(selected.length,count);assert.equal(h(selected.map(x=>x.candidateId).join(",")),digest);}
  assert.throws(()=>I.select(rows,[{...posted[0],gameStartAt:"bad"}],Infinity,now),/pending_context_daily_history_invalid/);
 }finally{Intl.DateTimeFormat=original;}
 assert.equal(constructors,0);
});
test("incomplete research messages distinguish Pacific game date from receipt expiry",async()=>{
 const z=setup(),a=archive(),b=I.boundary();
 const {items}=await b.prepare(a,z.fresh,z.proofs,now,convert,[],options(z));
 assert.equal(items.length,1);
 assert.match(items[0].content,/2026-12-21 at 2:00 PM PT/);
 assert.match(items[0].content,/Receipt expires 2026-12-21 at 11:30 AM PT/);
 assert.equal(items[0].expiresAt,Date.parse(at)+30*60000);
});


test("exact admission reports counts-only failure stages while retaining the original hold and cutoff",()=>{
 const shift=(z,s)=>{z.r.gameStartAt=z.o.identity.startAt=z.q.startAt=s;
  const p=z.proofs.get("PrizePicks|NBA");p.rows=new Map([[JSON.stringify([z.o.offerId,z.r.tier,z.r.side,z.r.market,z.r.line,Date.parse(s)]),z.q]]);};
 const cases=[
  ["proof_row_missing",z=>z.proofs.get("PrizePicks|NBA").rows.clear(),now],
  ["exact_scope_or_model_mismatch",z=>z.q.period="first_half",now],
  ["exact_native_identity_mismatch",z=>z.q.providerEventId="other",now],
  ["exact_team_opponent_mismatch",z=>z.q.team="XXX",now],
  ["offered_side_unverified",z=>z.q.sides=["Lower"],now],
  ["observation_expired",()=>{},Date.parse(at)+30*60000],
  ["pregame_cutoff_or_invalid",z=>shift(z,new Date(now+15*60000).toISOString()),now],
  ["different_pacific_game_date",z=>shift(z,"2026-12-22T22:00:00.000Z"),now]
 ];
 for(const [reason,mutate,t] of cases){
  const z=setup();mutate(z);const out=collect(z,t);
  assert.equal(out.rows.length,0,reason);
  assert.equal(out.stats.excluded.exact_identity_scope_or_clock_unverified,1,reason);
  assert.deepEqual(out.stats.identityScopeClockDetails,{"NBA.standard":{[reason]:1}},reason);
 }
 const good=collect(setup());assert.equal(good.rows.length,1);assert.deepEqual(good.stats.identityScopeClockDetails,{});
});


test("verified roster team-code aliases use the identity resolver's sport-specific mapping",()=>{
 for(const [sport,native,canonical,opNative,opCanonical] of [
  ["NHL","TB","TBL","LA","LAK"],["NHL","NJ","NJD","SJ","SJS"],["NHL","WAS","WSH","VEG","VGK"],["NBA","GS","GSW","NO","NOP"],["NFL","JAC","JAX","LA","LAR"]
 ]){
  const z=setup(sport);Object.assign(z.q,{team:canonical,opponent:opCanonical});
  Object.assign(z.r,{team:native,opponent:opNative});Object.assign(z.o.identity,{team:native,opponent:opNative});
  assert.equal(collect(z).rows.length,1,sport+":"+native);
  z.q.team=opCanonical;assert.equal(collect(z).rows.length,0);
 }
 // Require a distinct pair and reject an identity from the wrong sport's alias mapping.
 for(const [sport,team,opp,proofTeam] of [["NHL","LA","ANA","LAR"],["NFL","LA","SEA","LAK"],["NHL","LA","LAK","LAK"]]){
  const z=setup(sport);Object.assign(z.q,{team:proofTeam,opponent:opp});Object.assign(z.r,{team,opponent:opp});Object.assign(z.o.identity,{team,opponent:opp});
  assert.equal(collect(z).rows.length,0);
 }
});

test("direct matchup uses the exact same sport-specific aliases without combining games",async()=>{
 const z=setup("NHL","goblin"),a=archive(),b=I.boundary(),ops=options(z);
 Object.assign(z.q,{team:"TBL",opponent:"LAK"});
 Object.assign(z.r,{team:"TB",opponent:"LA"});Object.assign(z.o.identity,{team:"TB",opponent:"LA"});
 await b.prepare(a,z.fresh,z.proofs,now,convert,[],ops);
 const v=await I.readDirectGoblins(a,{...ops,matchup:"NHL:TBL:LAK"});
 assert.equal(v.entries.length,1);assert.equal(v.qualified,false);
 assert.equal((await I.readDirectGoblins(a,{...ops,matchup:"NHL:TB:LAR"})).entries.length,0);
 assert.equal((await I.readDirectGoblins(a,{...ops,matchup:"NHL:LA:LAK",load:async()=>assert.fail("same club must not read")})).status,"current_matchup_invalid");
});
