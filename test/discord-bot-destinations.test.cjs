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
 const watchlist=D.namedObservations(doc,inputs,now,convert,{watchlist:true});
 a.equal(watchlist.length,1);
 a.equal(watchlist[0].dest,"goblinWatchlist");
 a.match(watchlist[0].content,/research only/);
 a.match(watchlist[0].content,/Fixture b.*2.*Lower/);
 a.equal(watchlist[0].expiresAt,Date.parse(newAt)+15*60000);
 a.equal(D.namedObservations(doc,inputs,Date.parse(newAt)+15*60000,convert,{watchlist:true}).length,0);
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
 a.equal(out.routingMode,"split");a.equal(out.sent,4);
 a.deepEqual(out.byRoute,{"PrizePicks.newProps.namedObservation":1,"Underdog.lineChanges.namedObservation":1,"Underdog.newProps.aggregate":1,"PrizePicks.recommendations.qualified":1});
 a.ok(!JSON.stringify(out).includes("fixture player"));a.ok(!JSON.stringify(out).includes(split.Underdog.lineChanges));
 const again=await D.deliver(arch,env,c,items,client,opts);a.equal(again.alreadyClaimed,4);a.deepEqual(again.byRoute,{});
 const bad=await D.deliver(arch,env,c,[{...items[0],id:"5".repeat(64)}],async()=>({status:200,json:async()=>({id:"999999999999999999",channel_id:split.Underdog.newProps,author:{id:botId},content:items[0].content})}),opts);
 a.equal(bad.failed,1);a.deepEqual(bad.byRoute,{});
});
