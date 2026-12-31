"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const D=require("../scripts/discord-bot-destinations.cjs");
const cfg={guildId:"111111111111111111",channels:{newProps:"211111111111111111",lineChanges:"311111111111111111",recommendations:"411111111111111111"},ownerConfirmed:true,confirmedAt:"2026-12-10"};
test("inactive until exact IDs, owner confirmation and the enable flag",()=>{
 a.equal(D.config({}).status,"not_configured");a.equal(D.config({ELITE_STRIKERS_DISCORD:JSON.stringify({...cfg,ownerConfirmed:false})}).status,"owner_confirmation_missing");
 a.equal(D.config({ELITE_STRIKERS_DISCORD:JSON.stringify(cfg)}).status,"configured_disabled");a.equal(D.config({ELITE_STRIKERS_DISCORD:JSON.stringify(cfg),ELITE_STRIKERS_ENABLED:"1"}).status,"enabled");
 a.equal(D.config({ELITE_STRIKERS_DISCORD:JSON.stringify({...cfg,channels:{...cfg.channels,lineChanges:cfg.channels.newProps}})}).status,"invalid_config");
});
test("routing and counts-only digests; recommendations only for qualified kinds",()=>{
 a.equal(D.route({kind:"new_prop"}),"newProps");a.equal(D.route({kind:"line_change"}),"lineChanges");a.equal(D.route({kind:"suggestion"}),null);a.equal(D.route({kind:"qualification_lost"}),"recommendations");
 const d=D.digests([{kind:"new_prop",books:["underdog"],text:"Player X"},{kind:"line_change",books:["prizepicks"]}],Date.parse("2026-12-10T20:00:00Z"));
 a.equal(d.length,2);a.ok(d.every(x=>/not a recommendation/.test(x.content)&&!/Player X/.test(x.content)));
});
test("delivery reserves before sending, verifies the receipt channel, never resends a claim",async()=>{
 const store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};let posts=0;
 const client=async(u,o)=>{posts++;return {status:200,ok:true,json:async()=>({id:"999999999999999999",channel_id:u.split("/channels/")[1].split("/")[0],content:JSON.parse(o.body).content})};};
 const c=D.config({ELITE_STRIKERS_DISCORD:JSON.stringify(cfg),ELITE_STRIKERS_ENABLED:"1"});
 const items=[{id:"a".repeat(64),dest:"newProps",content:"t"}];const opts={now:()=>Date.parse("2026-12-10T20:00:00Z")};
 a.equal((await D.deliver(arch,{DISCORD_BOT_TOKEN:"t"},c,items,client,opts)).sent,1);a.equal((await D.deliver(arch,{DISCORD_BOT_TOKEN:"t"},c,items,client,opts)).alreadyClaimed,1);a.equal(posts,1);
});

const now=Date.parse("2026-12-10T20:00:00Z"),at=new Date(now-60000).toISOString();
const validRoutes={guildId:cfg.guildId,ownerConfirmed:true,channels:{"new-props":cfg.channels.newProps,"line-changes":cfg.channels.lineChanges,recommendations:cfg.channels.recommendations}};
const env={ELITE_STRIKERS_DISCORD_ROUTES:JSON.stringify(validRoutes),PROJECT_DISCORD_GUILD_ID:"511111111111111111",DISCORD_BOT_TOKEN:"fixture"};
test("verified existing secret enables production without a second secret; explicit stop and personal guild rejection",()=>{
 a.equal(D.config(env).status,"enabled");a.equal(D.config(env).verifiedSchema,true);a.equal(D.config({...env,ELITE_STRIKERS_ENABLED:"0"}).status,"configured_disabled");a.equal(D.config({...env,PROJECT_DISCORD_GUILD_ID:cfg.guildId}).status,"invalid_routes");
});
const movement={platform:"Underdog",sport:"NHL",earlierObservedAt:new Date(now-3600000).toISOString(),laterObservedAt:at,earlierDigest:"a".repeat(64),laterDigest:"b".repeat(64),comparison:"first_and_last_observed_same_day",counts:{earlierRows:10,laterRows:12,comparable:10,laterOnlyObserved:2,lineChanged:1,sideChanged:0,tierChanged:0,multiplierChanged:0,scopeConflicts:0},player:"restricted name"};
const report={kind:"public_multisport_board_model_research_v1",researchOnly:true,rawRowsPublished:0,generatedAt:at,movement:[movement]};
test("production uses safe actual comparison counts; stable across schedule; empty and stale abstain",()=>{
 const result=D.productionItems(report,null,now);a.equal(result.length,2);a.ok(result.every(x=>!x.content.includes("restricted name")&&x.content.includes("not a recommendation")));a.match(result[0].content,/2 newly observed/);a.match(result[1].content,/1 line/);
 a.deepEqual(D.productionItems({...report,generatedAt:new Date(now).toISOString()},null,now+60000),result);
 a.equal(D.productionItems({...report,movement:[]},null,now).length,0);a.equal(D.productionItems(report,null,now+86400000).length,0);
 a.equal(D.productionItems({...report,movement:[{...movement,counts:{...movement.counts,scopeConflicts:1}}]},null,now).length,0);
});
test("unapproved, stale, restricted and other tier or platform candidates never publish",()=>{
 const row={offer:{book:"prizepicks",tier:"goblin",source:"partner-api.prizepicks.com",derivedPublicationAuthorized:true},model:{modelApproved:false}};
 const approval={kind:"approved_individual_prop_research_v1",researchOnly:true,generatedAt:at,rows:[row]};a.equal(D.productionItems(null,approval,now).length,0);
 const offer={...row.offer,sport:"nhl",providerOfferId:"o1",playerId:"p1",eventId:"e1",marketId:"shots",scope:"full",player:"Fixture Player",opponent:"Fixture Team",market:"Shots",side:"Higher",line:1.5,originalPlatformVerified:true,exactCurrentOfferVerified:true,active:true,playerIdentityVerified:true,eventIdentityVerified:true,gameStartVerified:true,evidenceSha256:"c".repeat(64),verifiedAt:at,gameStartAt:new Date(now+3600000).toISOString()};
 const model={calibrated:true,modelApproved:true,calibrationEvidenceSha256:"d".repeat(64),modelRevision:"e".repeat(40),offerEvidenceSha256:offer.evidenceSha256,projection:3,probability:.75,confidence:"high",evidenceSummary:"private summary",dataObservedAt:at};
 const qualification={individualResearchEligible:true,existingGatesPassed:true,offerEvidenceSha256:offer.evidenceSha256,calibrationEvidenceSha256:model.calibrationEvidenceSha256,modelRevision:model.modelRevision,reviewEvidenceSha256:"f".repeat(64),reviewedAt:at};
 const good={offer,model,qualification},doc={...approval,rows:[good]};
 const items=D.productionItems(null,doc,now);a.equal(items.length,1);a.equal(items[0].dest,"recommendations");a.ok(!items[0].content.includes("private summary"));
 for(const change of [{book:"underdog"},{tier:"demon"},{restricted:true},{derivedPublicationAuthorized:false},{source:"unknown"}])a.equal(D.productionItems(null,{...doc,rows:[{...good,offer:{...offer,...change}}]},now).length,0);
 for(const tier of ["standard","goblin"])for(const side of ["Higher","Lower"]){const result=D.productionItems(null,{...doc,rows:[{...good,offer:{...offer,tier,side}}]},now);a.equal(result.length,1);a.match(result[0].content,new RegExp("Qualified "+(tier==="standard"?"Standard":"Goblin")));a.match(result[0].content,new RegExp(side));}
 a.equal(D.productionItems(null,doc,now+16*60000).length,0);
});
test("unconfirmed claims do not resend; receipt content and author validated",async()=>{
 const c=D.config(env),store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};let posts=0;
 const item={id:"f".repeat(64),dest:"newProps",content:"Research"};const opts={now:()=>now,botId:"611111111111111111",production:true};
 const client=async()=>{posts++;return {status:200,json:async()=>({id:"711111111111111111",channel_id:c.channels.newProps,author:{id:"811111111111111111"},content:"Research"})};};
 a.equal((await D.deliver(arch,env,c,[item],client,opts)).failed,1);a.equal((await D.deliver(arch,env,c,[item],client,opts)).unconfirmedClaims,1);a.equal(posts,1);
});

test("Goblin daily aggregate is deduped by Pacific day and never becomes a recommendation",()=>{
 const g={kind:"public_tier_challenger_research_v1",researchOnly:true,modelApproved:false,promotionEligible:false,generatedAt:at,tiers:{goblin:{rows:307,slates:2,alwaysHigher:{hits:187},player:"restricted fixture"}}};
 const q={kind:"public_model_qualification_v1",generatedAt:at,slices:[]};
 const items=D.productionItems(null,null,now,g,q);a.equal(items.length,1);a.equal(items[0].dest,"newProps");a.match(items[0].content,/60.9%/);a.match(items[0].content,/not a recommendation/);a.ok(!items[0].content.includes("restricted fixture"));
 a.equal(D.productionItems(null,null,now+60000,g,q)[0].id,items[0].id);
 a.equal(D.productionItems(null,null,now+86400000,g,q).length,0);a.equal(D.productionItems(null,null,now,g,null).length,0);
 a.equal(D.productionItems(null,null,now,{...g,modelApproved:true},q).length,0);
});

test("named archive observations route individual authorized Standard and Goblin with exact prior line",()=>{
 const oldAt=new Date(now-3600000).toISOString(),newAt=at,start=new Date(now+3600000).toISOString();
 const o=(id,line,tier="standard",sides=["Higher","Lower"])=>({offerId:id,providerPlayerId:id,providerEventId:"event",identity:{player:"Fixture "+id,startAt:start},market:"points",period:"full_game",line,tier,sides});
 const before=o("a",10),after=o("a",11),added=o("b",2,"goblin",["Lower"]),demon=o("c",20,"demon"),u=o("d",3);
 const m={...movement,platform:"PrizePicks",sport:"NBA",earlierObservedAt:oldAt,laterObservedAt:newAt};
 const input=(obs,digest,rows)=>({platform:"PrizePicks",sport:"NBA",r:{sha256:digest,observedAt:obs},d:{source:"partner-api.prizepicks.com",rows}});
 const rows=[after,added,demon,u].map(x=>({platform:"PrizePicks",source:"partner-api.prizepicks.com",sport:"NBA",sourceDigest:m.laterDigest,observedAt:newAt,player:x.identity.player,market:x.market,tier:x.tier,line:x.line,gameStartAt:start,researchOnly:true,notRecommendation:true}));
 rows[3].source="unknown";
 const doc={...report,ownerApprovedDerivedPartnerPublication:true,rows,movement:[m]};
 const inputs=[input(oldAt,m.earlierDigest,[before]),input(newAt,m.laterDigest,[after,added,demon,u])],convert=(_s,r)=>r;
 const items=D.namedObservations(doc,inputs,now,convert);
 a.equal(items.length,2);a.match(items.find(x=>x.dest==="lineChanges").content,/10 → 11/);a.match(items.find(x=>x.dest==="newProps").content,/Fixture b.*2.*Lower/);
 a.ok(items.every(x=>x.content.includes("Not a recommendation")&&!x.content.includes("Fixture c")));
 a.equal(D.namedObservations({...doc,ownerApprovedDerivedPartnerPublication:false},inputs,now,convert).length,0);
 a.equal(D.namedObservations(doc,inputs.slice(1),now,convert).length,0);
 a.equal(D.namedObservations(doc,inputs,now+7200000,convert).length,0);
 a.ok(items.every(x=>x.dest!=="goblinWatchlist"));
});

test("six separate platform channels are opt-in and fail closed on duplicate IDs",()=>{
 const split={PrizePicks:cfg.channels,Underdog:{newProps:"711111111111111111",lineChanges:"811111111111111111",recommendations:"911111111111111111"}};
 a.deepEqual(D.config({...env,ELITE_STRIKERS_PLATFORM_ROUTES:JSON.stringify(split)}).split,split);
 a.equal(D.config({...env,ELITE_STRIKERS_PLATFORM_ROUTES:JSON.stringify({...split,Underdog:cfg.channels})}).status,"invalid_split_routes");
});

test("named Underdog observations require exactly the owner-authorized split and matching archive receipts",()=>{
 const split={PrizePicks:cfg.channels,Underdog:{newProps:"1581098248381272074",lineChanges:"1581099068061647048",recommendations:"1581099219127632045"}};
 const c=D.config({...env,ELITE_STRIKERS_PLATFORM_ROUTES:JSON.stringify(split)});
 const start=new Date(now+3600000).toISOString();
 const o=(id,line)=>({offerId:id,providerPlayerId:id,providerEventId:"event",identity:{player:"Fixture "+id,startAt:start},market:"shots",period:"full_game",line,tier:"native_variant",sides:["Higher"],nativeOffer:{expiresAt:null}});
 const old=[o("a",10)],latest=[o("a",11),o("b",2)];
 const input=(obs,sha256,rows)=>({platform:"Underdog",sport:movement.sport,r:{sha256,observedAt:obs},d:{source:"https://api.underdogfantasy.com/v1/over_under_lines",rows}});
 const inputs=[input(movement.earlierObservedAt,movement.earlierDigest,old),input(movement.laterObservedAt,movement.laterDigest,latest)];
 const doc={kind:"public_multisport_board_model_research_v1",researchOnly:true,rawRowsPublished:0,movement:[movement]};
 const convert=d=>d.rows;
 const items=D.namedUnderdogObservations(doc,inputs,now,convert,c);
 a.equal(items.length,2);a.match(items.find(x=>x.dest==="lineChanges").content,/10 → 11/);a.match(items.find(x=>x.dest==="newProps").content,/Fixture b/);
 a.ok(items.every(x=>x.platform==="Underdog"&&x.content.includes("Not a recommendation")));
 a.equal(D.namedUnderdogObservations(doc,inputs,now,convert,D.config(env)).length,0);
 a.equal(D.namedUnderdogObservations(doc,inputs.slice(1),now,convert,c).length,0);
 a.equal(D.namedUnderdogObservations(doc,inputs,now+7200000,convert,c).length,0);
});


test("counts-only delivery proof distinguishes confirmed named alerts by actual platform route and type",async()=>{
 const split={PrizePicks:cfg.channels,Underdog:{newProps:"711111111111111111",lineChanges:"811111111111111111",recommendations:"911111111111111111"}};
 const c=D.config({...env,ELITE_STRIKERS_PLATFORM_ROUTES:JSON.stringify(split)}),store=new Map();
 const arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};
 const botId="611111111111111111",opts={now:()=>now,botId,production:true};
 const client=async(u,o)=>({status:200,json:async()=>({id:"999999999999999999",channel_id:u.split("/channels/")[1].split("/")[0],author:{id:botId},content:JSON.parse(o.body).content})});
 const items=[{id:"1".repeat(64),platform:"PrizePicks",dest:"newProps",deliveryType:"namedObservation",content:"fixture player 1"},{id:"2".repeat(64),platform:"Underdog",dest:"lineChanges",deliveryType:"namedObservation",content:"fixture player 2"},{id:"3".repeat(64),platform:"Underdog",dest:"newProps",deliveryType:"aggregate",content:"counts"},{id:"4".repeat(64),platform:"PrizePicks",dest:"recommendations",deliveryType:"qualified",content:"fixture approved"}];
 const out=await D.deliver(arch,env,c,items,client,opts);
 a.equal(out.routingMode,"split");a.equal(out.sent,3);a.equal(out.fullContextHeld,1);
 a.deepEqual(out.byRoute,{"PrizePicks.newProps.namedObservation":1,"Underdog.lineChanges.namedObservation":1,"Underdog.newProps.aggregate":1});
 a.ok(!JSON.stringify(out).includes("fixture player"));a.ok(!JSON.stringify(out).includes(split.Underdog.lineChanges));
 const again=await D.deliver(arch,env,c,items,client,opts);a.equal(again.alreadyClaimed,3);a.equal(again.fullContextHeld,1);a.deepEqual(again.byRoute,{});
 const bad=await D.deliver(arch,env,c,[{...items[0],id:"5".repeat(64)}],async()=>({status:200,json:async()=>({id:"999999999999999999",channel_id:split.Underdog.newProps,author:{id:botId},content:items[0].content})}),opts);
 a.equal(bad.failed,1);a.deepEqual(bad.byRoute,{});
});

// Goblin watchlist: latest verified offers, independent of movement and model qualification.
const wlStart=new Date(now+3*3600000).toISOString(),wlAt=new Date(now-5*3600000).toISOString(),wlDigest="9".repeat(64);
const wlOffer=(id,player,line,{tier="goblin",sides=["Higher"],start=wlStart}={})=>({offerId:id,providerPlayerId:"p"+id,providerEventId:"g1",identity:{player,startAt:start},market:"receiving_yards",period:"full_game",line,tier,sides});
const wlRow=(o,extra={})=>({sport:"NFL",platform:"PrizePicks",source:"partner-api.prizepicks.com",player:o.identity.player,team:"WAS",opponent:"HOU",market:o.market,line:o.line,tier:o.tier,side:"Higher",observedAt:wlAt,gameStartAt:o.identity.startAt,sourceDigest:wlDigest,contextResearch:{status:"paper_challenger",score:0.5+o.line/100,rank:1,features:0,components:7,missing:0,availability:"unknown"},
 historyProfile:{windows:[5,10,15,20].map(limit=>({limit,n:limit,higher:limit-1,lower:1,tie:0,mean:12})),headToHead:{n:2,higher:2,lower:0,tie:0,mean:15},seasons:[],streak:null,workload:{unit:"targets",n:10,mean:4.2}},researchOnly:true,notRecommendation:true,...extra});
const wlResult={platform:"PrizePicks",sport:"NFL",source:"partner-api.prizepicks.com",sourceDigest:wlDigest,observedAt:wlAt,status:"evaluated",identityDiagnostics:{localStatus:"verified",archiveStatus:"verified"}};
function wlFixture(){
 const offers=[wlOffer("1","Fixture One",1.5),wlOffer("2","Fixture Two",2.5),wlOffer("3","Fixture Three",3.5),wlOffer("4","Fixture Four",4.5),wlOffer("5","Fixture Five",5.5,{tier:"demon"}),wlOffer("6","Fixture Six",6.5,{sides:["Lower"]}),wlOffer("7","Fixture Seven",7.5),wlOffer("7b","Fixture Seven",7.5),wlOffer("8","Fixture Eight",8.5,{start:new Date(now-60000).toISOString()})];
 const rows=[wlRow(offers[0]),wlRow(offers[1]),wlRow(offers[2],{contextResearch:{status:"paper_challenger",score:0.9,rank:1,features:0,components:3,missing:0,availability:"questionable"}}),wlRow(offers[3],{team:undefined}),wlRow(offers[4]),wlRow(offers[5]),wlRow(offers[6]),wlRow(offers[8]),
  wlRow(wlOffer("x","Fixture Invented",9.5))];
 const report={kind:"public_multisport_board_model_research_v1",researchOnly:true,rawRowsPublished:0,ownerApprovedDerivedPartnerPublication:true,generatedAt:new Date(now-4*3600000).toISOString(),movement:[],results:[wlResult],rows};
 const inputs=[{platform:"PrizePicks",sport:"NFL",r:{sha256:wlDigest,observedAt:wlAt},d:{source:"partner-api.prizepicks.com",rows:offers}}];
 return {report,inputs,convert:(_s,r)=>r,offers};
}
// Build a true digest-verified synthetic packet for transport-only regressions.
async function admittedWatchlist(tier,id,clock=now,sport="NFL",returnFixture=false){
 const {fixture}=require("./helpers/discord-full-context-fixture.cjs"),crypto=require("node:crypto");
 const obs=new Date(clock-60000).toISOString(),start=new Date(clock+3*3600000).toISOString(),line=10.5;
 const o=wlOffer(String(id),"Fixture "+id,line,{tier,sides:tier==="standard"?["Higher","Lower"]:["Higher"],start});
 const r=wlRow(o,{sport,observedAt:obs,contextResearch:{...wlRow(o).contextResearch,availability:"available"}});
 const q=fixture(sport,tier,"Higher",{at:obs,start,offerId:o.offerId,market:o.market,team:r.team,opponent:r.opponent,line});
 const packet={kind:"restricted_multisport_board_model_v1",platform:"PrizePicks",sport,sourceDigest:wlDigest,observedAt:obs,evaluatedAt:obs,retrospectiveOnly:true,prospectiveFreeze:false,calibrated:false,rows:[q]};
 const bytes=Buffer.from(JSON.stringify(packet)),packetDigest=crypto.createHash("sha256").update(bytes).digest("hex");
 const doc={...wlFixture().report,generatedAt:obs,results:[{...wlResult,sport,observedAt:obs,packetDigest}],rows:[r]};
 const input=[{...wlFixture().inputs[0],sport,r:{sha256:wlDigest,observedAt:obs},d:{source:"partner-api.prizepicks.com",rows:[o]}}];
 const out=await D.productionWatchlists({read:async()=>bytes},doc,input,clock,(_s,rows)=>rows,[],{goblinWatchlist:"verified",standardWatchlist:"verified"});
 const item=out[tier].items[0];a.ok(item,JSON.stringify(out[tier].stats));return returnFixture?{doc,input,bytes,item}:item;
}
test("Goblin watchlist ranks latest verified offers without movement, freshness window or model qualification",()=>{
 const {report,inputs,convert}=wlFixture();
 const {items,stats}=D.goblinWatchlist(report,inputs,now,convert);
 a.equal(items.length,1);a.equal(stats.offers,2);a.equal(stats.batches,1);a.equal(stats.selected,2);
 a.deepEqual(stats.excluded,{adverse_availability:1,team_pair_unverified:1,original_offer_not_found:1,original_side_unverified:1,original_offer_ambiguous:1,started:1});
 const it=items[0];a.equal(it.dest,"goblinWatchlist");a.equal(it.platform,"PrizePicks");a.equal(it.deliveryType,"watchlistBatch");a.equal(it.expiresAt,Date.parse(wlStart));
 a.match(it.content,/Goblin Watchlist — PrizePicks NFL/);a.match(it.content,/uncalibrated/);a.match(it.content,/not probabilities or qualified picks/);a.ok(!/Opp /.test(it.content.split("Research only")[0]));a.match(it.content,/HOU vs WAS/);
 a.match(it.content,/Fixture One \(WAS\) — Higher 1\.5 receiving yards/);a.match(it.content,/Hit L5 80% · L10 90% · L20 95% · L20 avg 12 · H2H 2\/2 \(avg 15\) · workload 4\.2 targets \(L10\) · inj: unknown/);
 a.match(it.content,/Score 52\.5\/100 \(uncalibrated\) · inputs: incumbent, history, matchup/);
 const withOpp={...report,rows:report.rows.map(r=>({...r,opponentProfile:{window:10,games:10,perGame:256.1,rank:6,teams:32}}))};
 a.match(D.goblinWatchlist(withOpp,inputs,now,convert).items[0].content,/Opp HOU allows 256\.1 receiving yards\/g \(L10, 6th most of 32\)/);
 // Higher research score is listed first.
 a.ok(it.content.indexOf("Fixture Two")<it.content.indexOf("Fixture One"));
 for(const name of ["Three","Four","Five","Six","Seven","Eight","Invented"])a.ok(!it.content.includes("Fixture "+name),name);
 a.ok(it.content.length<=1900);a.equal(it.members.length,2);a.equal(it.members[0].offerId,"2");
 a.deepEqual(D.goblinWatchlist(report,inputs,now+3600000,convert).items.map(x=>x.id),[it.id]);
 a.equal(D.goblinWatchlist(report,inputs,Date.parse(wlStart),convert).items.length,0);
 const moved=wlFixture();moved.offers[0].line=2;moved.report.rows[0].line=2;
 a.notEqual(D.goblinWatchlist(moved.report,moved.inputs,now,convert).items[0].id,it.id);
 a.equal(D.goblinWatchlist({...report,ownerApprovedDerivedPartnerPublication:false},inputs,now,convert).items.length,0);
 a.equal(D.goblinWatchlist(report,[],now,convert).items.length,0);
 a.equal(D.goblinWatchlist(report,[{...inputs[0],r:{...inputs[0].r,sha256:"8".repeat(64)}}],now,convert).items.length,0);
 a.equal(D.goblinWatchlist({...report,results:[{...wlResult,identityDiagnostics:{localStatus:"unverified"}}]},inputs,now,convert).items.length,0);
 const newer={...wlResult,sourceDigest:"7".repeat(64),observedAt:new Date(now-60000).toISOString()};
 a.equal(D.goblinWatchlist({...report,results:[wlResult,newer]},inputs,now,convert).items.length,0);
 // Rows without a research score are not ranked or posted.
 const unscored={...report,rows:report.rows.map(r=>({...r,contextResearch:{...r.contextResearch,status:"withheld_official_status",score:null,rank:null}}))};
 a.equal(D.goblinWatchlist(unscored,inputs,now,convert).items.length,0);
 a.ok(D.productionItems(report,null,now).every(x=>x.dest!=="recommendations"));
});
test("Goblin watchlist keeps one threshold per player and market and only the top five per game",()=>{
 const {report,inputs,convert}=wlFixture();
 const offers=[];
 for(let p=0;p<8;p++)for(let k=0;k<3;k++)offers.push(wlOffer("p"+p+"l"+k,"Batch Player "+p,0.5+k+p*3));
 const doc={...report,rows:offers.map(o=>wlRow(o))},inp=[{...inputs[0],d:{...inputs[0].d,rows:offers}}];
 const {items,stats}=D.goblinWatchlist(doc,inp,now,convert);
 a.equal(items.length,1);a.equal(stats.offers,24);a.equal(stats.excluded.alternate_threshold,16);a.equal(stats.selected,5);
 const c=items[0].content;a.match(c,/Top 5 of 8 verified Goblin offers/);a.ok(c.length<=1900);
 for(let p=0;p<8;p++)a.equal((c.match(new RegExp("Batch Player "+p+" "))??[]).length,p>=3?1:0);
 // The best-scored (here the highest) threshold is the one kept.
 a.match(c,/Batch Player 7 \(WAS\) — Higher 23\.5/);
});
test("all watchlist batches deliver, deduplicate on rerun and leave other destinations' cap intact",async()=>{
 const split={PrizePicks:cfg.channels,Underdog:{newProps:"711111111111111111",lineChanges:"811111111111111111",recommendations:"911111111111111111"}};
 const c=D.config({...env,ELITE_STRIKERS_PLATFORM_ROUTES:JSON.stringify(split),ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:"1011111111111111111"});
 a.equal(c.watchlist,"1011111111111111111");
 const store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};let posts=0;
 const client=async(u,o)=>{posts++;return {status:200,json:async()=>({id:String(100000000000000000+posts),channel_id:u.split("/channels/")[1].split("/")[0],author:{id:"611111111111111111"},content:JSON.parse(o.body).content})};};
 const wl=await Promise.all(Array.from({length:6},(_,i)=>admittedWatchlist("goblin","cap"+i)));
 const other=Array.from({length:5},(_,i)=>({id:require("node:crypto").createHash("sha256").update("np"+i).digest("hex"),dest:"newProps",platform:"PrizePicks",deliveryType:"namedObservation",content:"Named "+i}));
 const opts={now:()=>now,botId:"611111111111111111",production:true};
 const first=await D.deliver(arch,env,c,[...wl,...other],client,opts);
 a.equal(first.byDest.goblinWatchlist,6);a.equal(first.byDest.newProps,4);a.equal(first.failed,0);
 const second=await D.deliver(arch,env,c,[...wl,...other],client,opts);
 a.equal(second.byDest.goblinWatchlist,undefined);a.equal(second.byDest.newProps,1);a.equal(second.alreadyClaimed,10);
 const third=await D.deliver(arch,env,c,[...wl,...other],client,opts);
 a.equal(third.sent,0);a.equal(third.alreadyClaimed,11);a.equal(posts,11);
});
test("read-only watchlist replay deduplicates fresh admitted captures and holds stale ones",async()=>{
 const {replay}=require("../scripts/goblin-watchlist-replay.cjs");
 const {doc,input,bytes}=await admittedWatchlist("goblin","replay",now,"NFL",true);
 const revs=[{sha:"a".repeat(40),at:now-5*60000},{sha:"b".repeat(40),at:now},{sha:"c".repeat(40),at:now+3600000}];
 const out=await replay({archive:{read:async()=>bytes},revs,load:async()=>doc,discover:async()=>input,convert:(_s,rows)=>rows});
 a.equal(out.length,3);a.equal(out[0].offers,1);a.equal(out[0].simulated.sent,1);a.equal(out[1].simulated.sent,0);a.equal(out[1].simulated.alreadyClaimed,1);
 a.equal(out[2].offers,0);a.equal(out[2].simulated.sent,0);a.equal(out[2].excluded.all_model_full_context_hold,1);a.ok(!JSON.stringify(out).includes("Fixture"));
});
test("one-time watchlist window exception is scoped to the watchlist, the approved date and 09:30-09:59 PT",async()=>{
 const c=D.config({...env,ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:"1011111111111111111"});
 const store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};let posts=0;
 const client=async(u,o)=>{posts++;return {status:200,json:async()=>({id:String(100000000000000000+posts),channel_id:u.split("/channels/")[1].split("/")[0],author:{id:"611111111111111111"},content:JSON.parse(o.body).content})};};
 const inside=Date.parse("2026-12-13T17:35:00Z"),wl=await admittedWatchlist("goblin","1",inside),opts=t=>({now:()=>t,botId:"611111111111111111",production:true});
 a.equal((await D.deliver(arch,env,c,[wl],client,opts(inside))).protectedWindow,true);
 a.equal((await D.deliver(arch,env,c,[wl],client,{...opts(Date.parse("2026-12-14T17:35:00Z")),windowException:"goblin_watchlist_20261213"})).protectedWindow,true);
 a.equal((await D.deliver(arch,env,c,[wl],client,{...opts(Date.parse("2026-12-13T17:05:00Z")),windowException:"goblin_watchlist_20261213"})).protectedWindow,true);
 await a.rejects(D.deliver(arch,env,c,[{...wl,dest:"newProps"}],client,{...opts(inside),windowException:"goblin_watchlist_20261213"}),/window_exception_scope/);
 const r=await D.deliver(arch,env,c,[wl],client,{...opts(inside),windowException:"goblin_watchlist_20261213"});
 a.equal(r.sent,1);a.equal(posts,1);a.deepEqual(r.sentMembers,wl.members);a.ok(!JSON.stringify(r).includes("sentMembers"));
});
test("daily watchlist record grades posted picks from official finals only and waits for completion",async()=>{
 const R=require("../scripts/goblin-watchlist-record.cjs");
 const store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async(k)=>store.get(k)??null};
 const start="2026-12-13T18:00:00.000Z",m=(id,player,line,extra={})=>({offerId:id,sport:"NFL",sourceDigest:"a".repeat(64),observedAt:"2026-12-13T14:06:23.013Z",player,team:"WAS",opponent:"HOU",market:"receiving_yards",line,side:"Higher",gameStartAt:start,score:0.9,...extra});
 a.equal(await R.recordPosts(arch,"2026-12-13",[m("1","Fixture One",1.5),m("2","Fixture Two",2.5)],Date.parse(start)-3600000),0);
 a.equal(await R.recordPosts(arch,"2026-12-13",[m("2","Fixture Two",2.5),m("3","Fixture Three",3.5,{score:0.5}),m("4","Fixture Four",4)],Date.parse(start)-1800000),1);
 const picks=await R.readPosts(arch,"2026-12-13");a.equal(picks.length,4);
 const ids=new Map([["1",{playerId:"p1",eventId:"e1",startAt:start}],["2",{playerId:"p2",eventId:"e1",startAt:start}],["3",{playerId:"p3",eventId:"e1",startAt:start}],["4",{playerId:"p4",eventId:"e1",startAt:start}]]);
 const fin=(p,value,extra={})=>({sport:"NFL",market:"receiving_yards",playerId:p,eventId:"e1",startAt:start,availableAt:"2026-12-13T23:00:00.000Z",value,officialFinal:true,...extra});
 const finals=[fin("p1",5),fin("p2",2),fin("p3",3),fin("p3",9),fin("p4",7,{officialFinal:false})];
 const now=Date.parse("2026-12-14T08:00:00Z");
 const g=R.gradePicks(picks,ids,finals,now);
 a.deepEqual(g.map(x=>x.outcome),["hit","miss","pending","pending"]);a.equal(g[2].reason,"conflicting_finals");a.equal(g[3].reason,"final_missing");
 a.equal(R.ready("2026-12-13",g,now),false);
 a.equal(R.ready("2026-12-13",g,Date.parse("2026-12-14T20:30:00Z")),true);
 const done=R.gradePicks(picks,ids,[fin("p1",5),fin("p2",2),fin("p3",4),fin("p4",4)],now);
 a.deepEqual(done.map(x=>x.outcome),["hit","miss","hit","push"]);a.equal(R.ready("2026-12-13",done,now),true);
 const items=R.recordItems("2026-12-13",done);
 a.ok(items.length>=2&&items.every(x=>x.dest==="goblinWatchlist"&&x.deliveryType==="watchlistRecord"&&x.content.length<=1900));
 a.match(items[0].content,/Posted picks: 4 · ✅ 2 hits · ❌ 1 misses · ➖ 1 pushes/);a.match(items[0].content,/Hit rate \(pushes excluded\): 66\.7%/);a.match(items[0].content,/official finals, not platform settlement/);
 a.match(items[1].content,/✅ Fixture One Higher 1\.5 receiving yards — 5/);
 a.deepEqual(R.recordItems("2026-12-13",done).map(x=>x.id),items.map(x=>x.id));
 a.equal(R.gradePicks([{...picks[0],gameStartAt:"2026-12-13T21:00:00.000Z"}],ids,finals,now)[0].outcome,"pending");
});

test("opponent-allowed profile is as-of, team-level, ranked and validated",()=>{
 const O=require("../src/opponent-allowed-profile.cjs");
 const at="2026-12-13T14:00:00.000Z",rows=[];
 const teams=["AAA","BBB","CCC","LA"];
 for(let g=0;g<12;g++)teams.forEach((opp,i)=>{const startAt=new Date(Date.parse(at)-(g+1)*7*86400000).toISOString();
  for(const p of [1,2])rows.push({sport:"NFL",market:"receiving_yards",playerId:opp+p+"x",eventId:"e"+g+opp,startAt,availableAt:new Date(Date.parse(startAt)+86400000).toISOString(),value:10*(i+1)+p,officialFinal:true,opponent:opp,team:"ZZZ"});});
 // A final not yet available at the offer clock and a duplicate row are ignored.
 rows.push({...rows[0],availableAt:"2026-12-14T00:00:00.000Z",eventId:"late",value:999},{...rows[0]});
 const idx=O.opponentIndex(rows,"NFL",at);
 const p=idx.lookup("receiving_yards","LAR");
 a.deepEqual(p,{window:10,games:10,perGame:83,rank:1,teams:4});a.ok(O.validOpponentProfile(p));
 a.deepEqual(idx.lookup("receiving_yards","AAA"),{window:10,games:10,perGame:23,rank:4,teams:4});
 a.equal(idx.lookup("rushing_yards","AAA"),undefined);
 // Too few games or stale seasons give no profile rather than a guess.
 a.equal(O.opponentIndex(rows.filter(r=>!r.eventId.match(/^e([4-9]|1[01])/)),"NFL",at).lookup("receiving_yards","AAA"),undefined);
 a.equal(O.opponentIndex(rows,"NFL","2027-12-13T14:00:00.000Z").lookup("receiving_yards","AAA"),undefined);
 a.equal(O.validOpponentProfile({...p,rank:5}),false);a.equal(O.validOpponentProfile({...p,extra:1}),false);
});
test("Standard watchlist picks the best-scored side and sends all eligible batches to its own channel",async()=>{
 const {report,inputs,convert}=wlFixture();
 const both=(id,player,line)=>wlOffer(id,player,line,{tier:"standard",sides:["Higher","Lower"]});
 const offers=[both("s1","Std One",10.5),both("s2","Std Two",20.5),wlOffer("g1","Gob One",1.5)];
 const row=(o,side,score)=>{const r=wlRow(o);return {...r,side,contextResearch:{...r.contextResearch,score}};};
 const rows=[row(offers[0],"Higher",0.6),row(offers[0],"Lower",0.8),row(offers[1],"Higher",0.7),row(offers[1],"Lower",0.65),wlRow(offers[2])];
 const doc={...report,rows},inp=[{...inputs[0],d:{...inputs[0].d,rows:offers}}];
 const {items,stats}=D.goblinWatchlist(doc,inp,now,convert,{tier:"standard"});
 a.equal(items.length,1);a.equal(stats.offers,4);a.equal(stats.selected,2);a.equal(items[0].dest,"standardWatchlist");
 const c=items[0].content;a.match(c,/Standard Watchlist — PrizePicks NFL/);a.match(c,/Std One \(WAS\) — Lower 10\.5/);a.match(c,/Std Two \(WAS\) — Higher 20\.5/);a.ok(!c.includes("Gob One"));
 a.match(c,/best side per player and market/);a.equal(items[0].members[0].tier,"standard");
 a.ok(D.goblinWatchlist(doc,inp,now,convert).items[0].content.includes("Gob One"));
 a.notEqual(D.goblinWatchlist(doc,inp,now,convert).items[0].id,items[0].id);
 const cfgS=D.config({...env,ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:"1011111111111111111",ELITE_STRIKERS_STANDARD_WATCHLIST_CHANNEL_ID:"1211111111111111111"});
 a.equal(cfgS.standardWatchlist,"1211111111111111111");
 a.equal(D.config({...env,ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:"1011111111111111111",ELITE_STRIKERS_STANDARD_WATCHLIST_CHANNEL_ID:"1011111111111111111"}).standardWatchlist,null);
 const store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};let posts=[];
 const client=async(u,o)=>{posts.push(u);return {status:200,json:async()=>({id:String(100000000000000000+posts.length),channel_id:u.split("/channels/")[1].split("/")[0],author:{id:"611111111111111111"},content:JSON.parse(o.body).content})};};
 const batch=await Promise.all(["goblin","standard"].flatMap(tier=>[0,1,2,3,4].map(i=>admittedWatchlist(tier,"tier"+i))));
 const r=await D.deliver(arch,env,cfgS,batch,client,{now:()=>now,botId:"611111111111111111",production:true});
 a.equal(r.byDest.goblinWatchlist,5);a.equal(r.byDest.standardWatchlist,5);a.equal(posts.filter(u=>u.includes("1211111111111111111")).length,5);
 const R=require("../scripts/goblin-watchlist-record.cjs");
 a.equal(R.recordItems("2026-12-13",[{...items[0].members[0],outcome:"hit",actual:9}],"standard")[0].dest,"standardWatchlist");
 a.match(R.recordItems("2026-12-13",[{...items[0].members[0],outcome:"hit",actual:9}],"standard")[0].content,/Standard Watchlist record/);
});
test("daily record reads archived captures with a clock on the capture's Pacific date when built the next day",async()=>{
 const {resolveIdentities}=require("../scripts/goblin-watchlist-record.cjs");
 const seen=[];
 const deps={discover:async(a,date,at)=>{seen.push([date,at]);return [];},convert:()=>[],exactOffers:()=>[],asOfIdentity:async()=>({events:[]})};
 const picks=[{offerId:"o1",sport:"NFL",sourceDigest:"a".repeat(64),observedAt:"2026-12-13T17:20:00.000Z"}];
 await resolveIdentities({},picks,deps,"2026-12-13",Date.parse("2026-12-15T01:05:00Z"));
 a.equal(seen.length,1);a.equal(seen[0][0],"2026-12-13");
 const at=Date.parse(seen[0][1]),pd=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles"}).format(new Date(at));
 a.equal(pd,"2026-12-13");a.ok(at>=Date.parse(picks[0].observedAt));
 seen.length=0;await resolveIdentities({},picks,deps,"2026-12-13",Date.parse("2026-12-13T20:00:00Z"));
 a.equal(seen[0][1],"2026-12-13T20:00:00.000Z");
});

for(const tier of ["standard","goblin"])test(tier+" watchlist filters confirmed picks after ranking and before rendering",async()=>{
 const {report,inputs,convert}=wlFixture();
 const offers=Array.from({length:7},(_,i)=>wlOffer("p"+i,"Player "+i,i+.5,{tier,sides:tier==="standard"?["Higher","Lower"]:["Higher"]}));
 inputs[0].d.rows=offers;
 const run=posted=>{
  const rows=offers.map(o=>wlRow(o));
  if(offers[3].score)rows[3].contextResearch.score=offers[3].score;
  return D.goblinWatchlist({...report,rows},inputs,now,convert,{tier,posted});
 };
 const first=run().items[0];a.equal(first.members.length,5);
 const store=new Map(),archive={read:async k=>store.get(k),putIfAbsent:async(k,v)=>!store.has(k)&&!!store.set(k,v)};
 const R=require("../scripts/goblin-watchlist-record.cjs");
 await R.recordPosts(archive,"2026-12-09",first.members,now-86400000);
 const posted=await D.watchlistHistory(archive,now);
 offers[6].offerId="replacement";
 offers[3].score=.95;
 const again=run(posted);
 a.equal(again.items.length,0);a.equal(again.stats.excluded.already_posted,5);
 offers[6].line=4.75;
 const change=run(posted).items[0];
 a.deepEqual(change.members.map(m=>m.line),[4.75]);
 a.match(change.content,/Player 6 .*4\.75/);a.doesNotMatch(change.content,/Player [0-5]/);
 a.match(change.content,/Update/);
 await R.recordPosts(archive,"2026-12-10",change.members,now);
 a.equal(run(await D.watchlistHistory(archive,now)).items.length,0);
 await a.rejects(D.watchlistHistory({read:async()=>Buffer.from("invalid")},now));
});
test("Standard side flips stay distinct, even with the same two-sided offer ID",()=>{
 const {report,inputs,convert}=wlFixture();
 const o=wlOffer("s","One",5.5,{tier:"standard",sides:["Higher","Lower"]});
 inputs[0].d.rows=[o];
 const build=(side,posted)=>D.goblinWatchlist({...report,rows:[wlRow(o,{side})]},inputs,now,convert,{tier:"standard",posted}).items[0];
 const first=build("Higher"),second=build("Lower",first.members);
 a.notEqual(first.id,second.id);a.match(second.content,/Lower 5\.5/);
 a.equal(build("Higher",[...first.members,...second.members]),undefined);
 a.ok(build("Higher",[{...first.members[0],tier:"goblin"}]));
 a.ok(build("Higher",[{...first.members[0],gameStartAt:new Date(now+86400000).toISOString()}]));
});

// Dec 17 PT duplicate audit: label drift on the same offer, and a confirmed send followed by a later failure.
test("watchlist suppresses the same confirmed pick across offer reissues and label drift, never across clock, line or side",()=>{
 const {report,inputs,convert}=wlFixture();
 const o=wlOffer("s","D.J. Moore",5.5,{tier:"standard",sides:["Higher","Lower"]});
 inputs[0].d.rows=[o];
 const build=(posted,extra={})=>D.goblinWatchlist({...report,rows:[wlRow(o,extra)]},inputs,now,convert,{tier:"standard",posted}).items[0];
 const first=build([]);const m=first.members[0];
 a.equal(build([{...m,player:"DJ Moore"}]),undefined);// punctuation-only label drift, same clock
 a.equal(build([{...m,player:"Moore, DJ",offerId:"s"}]),undefined);// different label, same exact offer, clock, line and side
 a.equal(build([{...m,offerId:"reissued",player:"dj moore"}]),undefined);// reissued offer ID with label drift
 a.equal(build([{...m,line:"5.5"}]),undefined);// string line in a legacy manifest
 a.ok(build([{...m,offerId:"reissued",player:"DJ Moore",gameStartAt:new Date(Date.parse(m.gameStartAt)+3600000).toISOString()}]));// different clock
 a.ok(build([{...m,offerId:"reissued",player:"DJ Moore Jr"}]));// a different name is not guessed to be the same player
 a.ok(build([{...m,line:6.5}]));a.ok(build([{...m,side:"Lower"}]));
});
test("each confirmed watchlist batch is recorded before the next send, so a later failure cannot cause a resend",async()=>{
 const c=D.config({...env,ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:"1011111111111111111"});
 const store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};let posts=0;
 const client=async(u,o)=>{posts++;return {status:200,json:async()=>({id:String(100000000000000000+posts),channel_id:u.split("/channels/")[1].split("/")[0],author:{id:"611111111111111111"},content:JSON.parse(o.body).content})};};
 const clock=Date.parse("2026-12-13T21:00:00Z"),opts={now:()=>clock,botId:"611111111111111111",production:true};
 const wl=await Promise.all([1,2,3,4,5,6].map(id=>admittedWatchlist("goblin",String(id),clock))),recorded=[];
 // Confirmed send followed by a malformed raw observation still records the first batch.
 await a.rejects(D.deliver(arch,env,c,[wl[0],{id:"b".repeat(64),dest:"newProps",content:""}],client,{...opts,record:async m=>{recorded.push(m);}}),/invalid_delivery_item/);
 a.equal(posts,1);a.deepEqual(recorded,[wl[0].members]);
 const r=await D.deliver(arch,env,c,[wl[2],wl[3]],client,{...opts,record:async()=>{throw Error("r2");}});
 a.equal(posts,2);a.equal(r.sent,1);a.equal(r.failed,1);a.equal(r.manifestFailed,true);
 const ok=await D.deliver(arch,env,c,[wl[4],wl[5]],client,{...opts,record:async m=>{recorded.push(m);}});
 a.equal(ok.sent,2);a.equal(ok.manifests,2);a.deepEqual(recorded.slice(1),[wl[4].members,wl[5].members]);
});

test("production reconciles an ambiguous delivery only from a unique matching bot message, without a second POST",async()=>{
 const c=D.config(env),store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};
 const item={id:"c".repeat(64),dest:"newProps",content:"Recovered research"},botId="611111111111111111";
 let clock=now,posts=0,reads=0,mode="wrong";
 const message={id:"711111111111111111",channel_id:c.channels.newProps,author:{id:botId},content:item.content,timestamp:new Date(now+1000).toISOString()};
 const client=async(url,opts)=>{
  if(opts.method==="POST"){posts++;return {status:500};}
  reads++;a.match(url,/\/messages\?after=\d+&limit=100$/);
  const rows=mode==="wrong"?[{...message,author:{id:"811111111111111111"}}]:mode==="ambiguous"?[message,{...message,id:"711111111111111112"}]:[message];
  return {status:200,json:async()=>rows};
 };
 const opts={now:()=>clock,botId,production:true};
 a.equal((await D.deliver(arch,env,c,[item],client,opts)).failed,1);
 clock+=121000;
 a.equal((await D.deliver(arch,env,c,[item],client,opts)).unconfirmedClaims,1);
 mode="ambiguous";a.equal((await D.deliver(arch,env,c,[item],client,opts)).unconfirmedClaims,1);
 mode="match";const r=await D.deliver(arch,env,c,[item],client,opts);
 a.equal(r.recoveredClaims,1);a.equal(r.alreadyClaimed,1);a.equal(r.unconfirmedClaims,0);
 a.equal((await D.deliver(arch,env,c,[item],client,opts)).alreadyClaimed,1);
 a.equal(posts,1);a.equal(reads,3);
});

test("production watchlists require full context for both tiers across NBA NHL NFL",async()=>{
 for(const sport of ["NBA","NHL","NFL"]){
  const {report,inputs,convert}=wlFixture();
  const g=wlOffer("g","Gob One",1.5),s=wlOffer("s","Std One",5.5,{tier:"standard",sides:["Higher","Lower"]});
  const doc={...report,rows:[wlRow(g,{sport}),wlRow(s,{sport})],results:report.results.map(x=>({...x,sport}))},inp=[{...inputs[0],sport,d:{...inputs[0].d,rows:[g,s]}}];
  const dest={goblinWatchlist:"verified",standardWatchlist:"verified"},archive={read:async()=>null};
  const result=await D.productionWatchlists(archive,doc,inp,now,convert,[],dest);
  a.equal(result.goblin.items.length,0);a.equal(result.standard.items.length,0);
  a.equal(result.goblin.stats.excluded.all_model_full_context_hold,1);
  a.equal(result.standard.stats.excluded.context_packet_missing,1);
  for(const tier of ["goblin","standard"]){
   const item=await admittedWatchlist(tier,"all"+sport,now,sport);a.match(item.content,/full-context score verified/);a.ok(Math.abs(item.members[0].score-.66)<1e-8);
  }
 }
});

test("research deadline defers without reserving; next poll can send",async()=>{
 const c=D.config({...env,ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:"1011111111111111111"}),store=new Map();
 const arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};
 const items=[await admittedWatchlist("goblin","deadline")];let posts=0;
 const client=async(u,o)=>{posts++;return {status:200,json:async()=>({id:"100000000000000001",channel_id:u.split("/channels/")[1].split("/")[0],author:{id:"611111111111111111"},content:JSON.parse(o.body).content})};};
 const opts={now:()=>now,botId:"611111111111111111",production:true};
 const held=await D.deliver(arch,env,c,items,client,{...opts,researchDeadline:now});a.equal(held.deferredResearch,1);a.equal(store.size,0);a.equal(posts,0);
 a.equal((await D.deliver(arch,env,c,items,client,opts)).sent,1);a.equal(posts,1);
});

test("counts-only research dispositions preserve per-sport/tier deferral, actual receipts and dedup",async()=>{
 const c=D.config({...env,ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:"1011111111111111111",ELITE_STRIKERS_STANDARD_WATCHLIST_CHANNEL_ID:"1211111111111111111"}),store=new Map();
 const arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};
 const items=await Promise.all(["NBA","NHL","NFL"].flatMap(sport=>["goblin","standard"].map(tier=>admittedWatchlist(tier,"diagnostic"+sport+tier,now,sport))));
 let posts=0;
 const client=async(u,o)=>{posts++;return {status:200,json:async()=>({id:String(100000000000000000+posts),channel_id:u.split("/channels/")[1].split("/")[0],author:{id:"611111111111111111"},content:JSON.parse(o.body).content})};};
 const opts={now:()=>now,botId:"611111111111111111",production:true};
 const deferred=await D.deliver(arch,env,c,items,client,{...opts,researchDeadline:now});
 a.equal(deferred.deferredResearch,6);a.equal(store.size,0);
 const confirmed=await D.deliver(arch,env,c,items,client,opts),dedup=await D.deliver(arch,env,c,items,client,opts);
 a.equal(confirmed.sent,6);a.equal(posts,6);a.equal(dedup.alreadyClaimed,6);
 for(const sport of ["NBA","NHL","NFL"])for(const tier of ["goblin","standard"]){
  const key=tier+"."+sport+".watchlistBatch";
  a.deepEqual(deferred.researchDispositionByRoute[key],{deferred:1});
  a.deepEqual(confirmed.researchDispositionByRoute[key],{confirmed:1});
  a.deepEqual(dedup.researchDispositionByRoute[key],{alreadyClaimed:1});
 }
 a.ok(!JSON.stringify(confirmed.researchDispositionByRoute).includes("Fixture"));
});

test("immutable no-post disposition binds original incomplete reservation and cannot override confirmation",async()=>{
 const h=require("node:crypto"),digest=b=>h.createHash("sha256").update(b).digest("hex"),m=new Map();
 const arch={putIfAbsent:async(k,v)=>m.has(k)?false:(m.set(k,v),true),read:async k=>m.get(k)||null};
 const base="claim",item={id:"f".repeat(64),deliveryType:"incompleteContextResearch",dest:"goblinWatchlist",platform:"PrizePicks"},bytes=Buffer.from(JSON.stringify({at:new Date(now-120000).toISOString(),item,itemDigest:digest(JSON.stringify(item))})+"\n");
 m.set(base+"-reserved.json",bytes);
 a.equal(await D.noPostRead(arch,base),false);
 await D.retainNoPost(arch,base,bytes,"admission_stopped_before_request",now);a.equal(await D.noPostRead(arch,base),true);
 a.equal(m.has(base+"-confirmed.json"),false);
 m.set(base+"-confirmed.json",Buffer.from("conflict"));await a.rejects(D.noPostRead(arch,base),/no_post_reservation/);m.delete(base+"-confirmed.json");
 m.set(base+"-reserved.json",Buffer.from("modified"));await a.rejects(D.noPostRead(arch,base));await a.rejects(D.retainNoPost(arch,base,bytes,"admission_stopped_before_request",now),/no_post_reservation/);
});
test("bounded recovery separates full-page, absent and ambiguous exact messages from positive receipt",async()=>{
 const base="claim",channel="711111111111111111",bot="611111111111111111",item={id:"f".repeat(64),content:"Recovery fixture"},atMs=now-120000;
 const row={id:"811111111111111111",channel_id:channel,author:{id:bot},content:item.content,timestamp:new Date(atMs+1000).toISOString()};
 for(const [rows,reason] of [[Array(100).fill(row),"history_page_full"],[[],"matching_message_missing"],[[row,{...row,id:"911111111111111111"}],"matching_message_ambiguous"],[[{...row,author:{id:"911111111111111111"}}],"matching_message_missing"]]){
  const m=new Map([[base+"-reserved.json",Buffer.from(JSON.stringify({at:new Date(atMs).toISOString()}))]]),arch={read:async k=>m.get(k)||null,putIfAbsent:async(k,v)=>m.has(k)?false:(m.set(k,v),true)},counts=[],calls=[];
  const ok=await D.recoverDelivery(arch,"fixture",channel,base,item,async(url,opts)=>{calls.push(opts.method);return {status:200,json:async()=>rows};},bot,()=>now,null,x=>counts.push(x));
  a.equal(ok,false);a.deepEqual(counts,[reason]);a.deepEqual(calls,["GET"]);a.equal(m.has(base+"-confirmed.json"),false);
 }
 const m=new Map([[base+"-reserved.json",Buffer.from(JSON.stringify({at:new Date(atMs).toISOString()}))]]),arch={read:async k=>m.get(k)||null,putIfAbsent:async(k,v)=>m.has(k)?false:(m.set(k,v),true)},counts=[];
 a.equal(await D.recoverDelivery(arch,"fixture",channel,base,item,async()=>({status:200,json:async()=>[row]}),bot,()=>now,null,x=>counts.push(x)),true);
 a.deepEqual(counts,[]);a.equal(JSON.parse(m.get(base+"-confirmed.json")).kind,"discord_delivery_receipt_v2");
});

test("admission stop distinguishes no HTTP attempt from a stopped retry",async()=>{
 let requests=0;
 const c=async()=>{requests++;return {status:429,json:async()=>({retry_after:.001})};};
 let v=await D.api(c,"fixture","POST","/fixture",{},async()=>false);a.equal(v.stopped,true);a.equal(v.attempted,0);a.equal(requests,0);
 let check=0;v=await D.api(c,"fixture","POST","/fixture",{},async()=>check++===0);a.equal(v.stopped,true);a.equal(v.attempted,1);a.equal(requests,1);
});

test("every POST attempt rechecks protection, expiry and admission after a 429 (ordinary items)",async()=>{
 const base=Date.parse("2026-12-10T20:00:00Z"),c=D.config({ELITE_STRIKERS_DISCORD:JSON.stringify(cfg),ELITE_STRIKERS_ENABLED:"1"});
 const run=async(after429)=>{
  const store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};
  let clock=base,posts=0;
  const client=async(u,o)=>{posts++;if(posts===1){clock=after429;return {status:429,json:async()=>({retry_after:.001})};}
   return {status:200,ok:true,json:async()=>({id:"999999999999999999",channel_id:u.split("/channels/")[1].split("/")[0],content:JSON.parse(o.body).content})};};
  const items=[{id:"e".repeat(64),dest:"newProps",content:"retry fixture",expiresAt:base+60000}];
  const r=await D.deliver(arch,{DISCORD_BOT_TOKEN:"t"},c,items,client,{now:()=>clock});
  return {r,posts,store,again:await D.deliver(arch,{DISCORD_BOT_TOKEN:"t"},c,items,client,{now:()=>base})};
 };
 // First attempt allowed, 429, then the item expires: the retry is not sent and no receipt is written.
 let v=await run(base+60000);
 a.equal(v.posts,1);a.equal(v.r.sent,0);a.equal(v.r.expired,1);a.deepEqual(v.r.retryStopped,{expired:1});
 a.ok(![...v.store.keys()].some(k=>k.endsWith("-confirmed.json")));
 a.equal(v.again.sent,0);a.equal(v.posts,1); // the open reservation is never replayed blindly
 // 429, then the protected window (06:00 PT) opens: stop and report the window.
 v=await run(Date.parse("2026-12-10T14:00:00Z"));
 a.equal(v.posts,1);a.equal(v.r.sent,0);a.equal(v.r.protectedWindow,true);a.deepEqual(v.r.retryStopped,{protected_window:1});
 // 429, then still admissible: the existing retry delivers exactly once.
 v=await run(base+1000);
 a.equal(v.posts,2);a.equal(v.r.sent,1);a.equal(v.r.retryStopped,undefined);a.equal(v.again.alreadyClaimed,1);
});

test("every POST attempt rechecks protection and full-context admission after a 429 (research watchlist)",async()=>{
 const start=Date.parse("2026-12-13T16:30:00Z"),c=D.config({...env,ELITE_STRIKERS_GOBLIN_WATCHLIST_CHANNEL_ID:"1011111111111111111"});
 const wl=await admittedWatchlist("goblin","retry",start);
 const run=async(after429)=>{
  const store=new Map(),arch={putIfAbsent:async(k,v)=>store.has(k)?false:(store.set(k,v),true),read:async k=>store.get(k)||null};
  let clock=start,posts=0;
  const client=async(u,o)=>{posts++;if(posts===1){clock=after429;return {status:429,json:async()=>({retry_after:.001})};}
   return {status:200,json:async()=>({id:String(100000000000000000+posts),channel_id:u.split("/channels/")[1].split("/")[0],author:{id:"611111111111111111"},content:JSON.parse(o.body).content})};};
  const r=await D.deliver(arch,env,c,[wl],client,{now:()=>clock,botId:"611111111111111111",production:true});
  return {r,posts};
 };
 let v=await run(Date.parse("2026-12-13T16:55:00Z")); // 08:55 PT, protected
 a.equal(v.posts,1);a.equal(v.r.sent,0);a.equal(v.r.protectedWindow,true);a.deepEqual(v.r.retryStopped,{protected_window:1});
 v=await run(wl.expiresAt-60000); // before the game, after the full-context packet's validity
 a.equal(v.posts,1);a.equal(v.r.sent,0);a.equal(v.r.fullContextHeld,1);a.deepEqual(v.r.retryStopped,{full_context:1});
 v=await run(start+1000);
 a.equal(v.posts,2);a.equal(v.r.sent,1);a.equal(v.r.retryStopped,undefined);
});
