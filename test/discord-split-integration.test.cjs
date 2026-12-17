"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const D=require("../scripts/discord-bot-destinations.cjs");
test("split destinations respect legacy claims and block partial verification",async()=>{
 const id=n=>String(n).padStart(18,"1"),routes={NFL:id(1),NHL:id(2),NBA:id(3),results:id(4)};
 const cfg={guildId:id(5),watchlist:id(6),standardWatchlist:id(7),channels:{newProps:id(8),recommendations:id(9),lineChanges:id(10)},verifiedSchema:true,status:"enabled"};
 const env={DISCORD_BOT_TOKEN:"fixture",ELITE_STRIKERS_GOBLIN_ROUTES:JSON.stringify(routes)};
 const map=new Map(),posted=[],a={read:async k=>map.get(k),putIfAbsent:async(k,v)=>!map.has(k)&&!!map.set(k,v)};
 let wrong=false;
 const client=async(url,opt)=>{
  const channel=url.split("/channels/")[1]?.split("/")[0];
  if(opt.method==="POST"){
   posted.push(channel);
   return {status:200,json:async()=>({id:id(11),author:{id:id(12)},channel_id:channel,content:JSON.parse(opt.body).content})};
  }
  return {status:200,json:async()=>channel?{id:channel,guild_id:wrong&&channel===routes.NBA?id(13):cfg.guildId,type:0}:{id:id(12),bot:true}};
 };
 const item={dest:"goblinWatchlist",platform:"PrizePicks",members:[{sport:"NHL"}],deliveryType:"watchlistBatch",content:"fixture",id:"a".repeat(64)};
 const send=(it,e=env)=>D.deliver(a,e,cfg,[it],client,{now:()=>Date.parse("2026-12-15T01:00:00Z"),botId:id(12),production:true});
 await send(item,{});
 assert.equal((await D.verify({...env,REQUIRE_GOBLIN_ROUTES:"1",ELITE_STRIKERS_GOBLIN_ROUTES:""},cfg,client)).status,"missing_goblin_routes");
 assert.equal((await D.verify(env,cfg,client)).status,"all_destinations_verified");
 assert.equal((await send(item)).alreadyClaimed,1);
 const next={...item,id:"b".repeat(64)};
 await send(next);assert.equal((await send(next)).alreadyClaimed,1);
 await send({...item,id:"c".repeat(64),deliveryType:"watchlistRecord"});
 // Standard batches restored (owner, Dec 15): own verified channel, never a Goblin route, own ledger path.
 const std=await send({...item,dest:"standardWatchlist"});
 assert.equal(std.byRoute["legacy.standardWatchlist.watchlistBatch"],1);
 assert.equal((await send({...item,dest:"standardWatchlist"})).alreadyClaimed,1);
 const pending={...item,id:"d".repeat(64)};
 map.set("morning/discord-bot-ledger/"+cfg.guildId+"/"+routes.NHL+"/goblinWatchlist/"+pending.id+"-reserved.json",Buffer.from("{}"));
 assert.equal((await send(pending)).unconfirmedClaims,1);
 for(const [sport,key] of [["NFL","e"],["NBA","f"]]){
  const result=await send({...item,members:[{sport}],id:key.repeat(64)});
  assert.equal(result.byRoute["goblin."+sport+".watchlistBatch"],1);
 }
 await send({...item,dest:"standardWatchlist",deliveryType:"watchlistRecord",id:"0".repeat(64)});
 const probe={...item,id:"9".repeat(64),deliveryType:"watchlistTest",members:undefined};
 const result=await send(probe);
 assert.equal(result.byRoute["goblin.results.watchlistTest"],1);
 assert.equal(result.sentMembers.length,0);
 assert.equal((await send(probe)).alreadyClaimed,1);
 const before=posted.length;
 for(const [sport,key] of [["NBA","1"],["NHL","2"],["NFL","3"]]){
  const testItem={...probe,id:key.repeat(64),testSport:sport};
  const receipt=await send(testItem);
  assert.equal(receipt.byRoute["goblin."+sport+".watchlistTest"],1);
  assert.equal(receipt.sentMembers.length,0);
  assert.equal((await send(testItem)).alreadyClaimed,1);
 }
 await assert.rejects(send({...probe,testSport:"results"}),/test_route_unverified/);
 assert.deepEqual(posted.slice(before),[routes.NBA,routes.NHL,routes.NFL]);
 wrong=true;assert.equal((await D.verify(env,cfg,client)).status,"destination_unverified");
 await assert.rejects(send(pending),/routes_unverified/);
 assert.deepEqual(posted.slice(0,before),[cfg.watchlist,routes.NHL,routes.results,cfg.standardWatchlist,routes.NFL,routes.NBA,cfg.standardWatchlist,routes.results]);
});
test("verified Goblin sport routes each get their own 4-send cap, so one sport cannot starve another",async()=>{
 const id=n=>String(n).padStart(18,"1"),routes={NFL:id(1),NHL:id(2),NBA:id(3),results:id(4)};
 const cfg={guildId:id(5),watchlist:id(6),standardWatchlist:id(7),channels:{newProps:id(8),recommendations:id(9),lineChanges:id(10)},verifiedSchema:true,status:"enabled"};
 const env={DISCORD_BOT_TOKEN:"fixture",ELITE_STRIKERS_GOBLIN_ROUTES:JSON.stringify(routes)};
 const map=new Map(),posted=[],a={read:async k=>map.get(k),putIfAbsent:async(k,v)=>!map.has(k)&&!!map.set(k,v)};
 const client=async(url,opt)=>{
  const channel=url.split("/channels/")[1]?.split("/")[0];
  if(opt.method==="POST"){posted.push(channel);return {status:200,json:async()=>({id:id(11),author:{id:id(12)},channel_id:channel,content:JSON.parse(opt.body).content})};}
  return {status:200,json:async()=>channel?{id:channel,guild_id:cfg.guildId,type:0}:{id:id(12),bot:true}};
 };
 assert.equal((await D.verify(env,cfg,client)).status,"all_destinations_verified");
 const batch=(sport,i,dest="goblinWatchlist")=>({dest,platform:"PrizePicks",members:[{sport}],deliveryType:"watchlistBatch",content:"fixture "+sport+i,id:require("node:crypto").createHash("sha256").update(sport+dest+i).digest("hex")});
 const items=[...[0,1,2,3,4,5].map(i=>batch("NHL",i)),...[0,1].map(i=>batch("NFL",i)),...[0,1,2,3,4].map(i=>batch("NHL",i,"standardWatchlist"))];
 const r=await D.deliver(a,env,cfg,items,client,{now:()=>Date.parse("2026-12-15T01:00:00Z"),botId:id(12),production:true});
assert.equal(r.failed,0);assert.equal(r.unconfirmedClaims,0);
 assert.equal(r.byRoute["goblin.NHL.watchlistBatch"],4);
 assert.equal(r.byRoute["goblin.NFL.watchlistBatch"],2);
 assert.equal(r.byDest.standardWatchlist,4);
 assert.equal(posted.filter(c=>c===routes.NHL).length,4);assert.equal(posted.filter(c=>c===routes.NFL).length,2);
 // Next run sends the remaining NHL and Standard batch and resends nothing.
 const r2=await D.deliver(a,env,cfg,items,client,{now:()=>Date.parse("2026-12-15T01:15:00Z"),botId:id(12),production:true});
 assert.equal(r2.sent,3);assert.equal(r2.alreadyClaimed,10);
});

test("Standard sport routes and results are isolated, verified, and preserve legacy dedup",async()=>{
 const id=n=>String(n).padStart(18,"2"),goblin={NFL:id(1),NHL:id(2),NBA:id(3),results:id(4)},standard={NFL:id(14),NHL:id(15),NBA:id(16),results:id(17)};
 const cfg={guildId:id(5),watchlist:id(6),standardWatchlist:id(7),channels:{newProps:id(8),recommendations:id(9),lineChanges:id(10)},verifiedSchema:true,status:"enabled"};
 const env={DISCORD_BOT_TOKEN:"fixture",ELITE_STRIKERS_GOBLIN_ROUTES:JSON.stringify(goblin),ELITE_STRIKERS_STANDARD_ROUTES:JSON.stringify(standard),REQUIRE_STANDARD_ROUTES:"1"};
 const map=new Map(),posted=[],a={read:async k=>map.get(k),putIfAbsent:async(k,v)=>!map.has(k)&&!!map.set(k,v)};
 let wrong=false;
 const client=async(url,opt)=>{
  const channel=url.split("/channels/")[1]?.split("/")[0];
  if(opt.method==="POST"){posted.push(channel);return {status:200,json:async()=>({id:id(11),author:{id:id(12)},channel_id:channel,content:JSON.parse(opt.body).content})};}
  return {status:200,json:async()=>channel?{id:channel,guild_id:wrong&&channel===standard.NBA?id(13):cfg.guildId,type:0}:{id:id(12),bot:true}};
 };
 const make=(sport,n,dest="standardWatchlist")=>({dest,platform:"PrizePicks",members:[{sport,tier:dest==="standardWatchlist"?"standard":"goblin"}],deliveryType:"watchlistBatch",content:"fixture "+sport+n,id:require("node:crypto").createHash("sha256").update(sport+dest+n).digest("hex")});
 const send=(items,e=env)=>D.deliver(a,e,cfg,items,client,{now:()=>Date.parse("2026-12-16T23:00:00Z"),botId:id(12),production:true});
 const legacy=make("NBA",0);
 assert.equal((await send([legacy],{})).sent,1);
 const checked=await D.verify(env,cfg,client);
 assert.equal(checked.status,"all_destinations_verified");
 for(const key of ["NBA","NFL","NHL","results"])assert.equal(checked.destinations["standard."+key],"verified");
 assert.equal((await send([legacy])).alreadyClaimed,1);
 const picks=[...Array.from({length:5},(_,i)=>make("NHL",i)),make("NBA",1),make("NFL",1),make("NFL",1,"goblinWatchlist")];
 const first=await send(picks);
 assert.equal(first.byRoute["standard.NHL.watchlistBatch"],4);
 assert.equal(first.byRoute["standard.NBA.watchlistBatch"],1);
 assert.equal(first.byRoute["standard.NFL.watchlistBatch"],1);
 assert.equal(first.byRoute["goblin.NFL.watchlistBatch"],1);
 const second=await send(picks);
 assert.equal(second.sent,1);assert.equal(second.alreadyClaimed,7);
 const record={...make("NHL",8),members:undefined,deliveryType:"watchlistRecord"};
 assert.equal((await send([record])).byRoute["standard.results.watchlistRecord"],1);
 assert.equal((await send([record])).alreadyClaimed,1);
 const probe={...record,id:"a".repeat(64),deliveryType:"watchlistTest"};
 assert.equal((await send([probe])).byRoute["standard.results.watchlistTest"],1);
 const probeNBA={...probe,id:"b".repeat(64),testSport:"NBA"};
 assert.equal((await send([probeNBA])).byRoute["standard.NBA.watchlistTest"],1);
 await assert.rejects(send([{...make("NFL",4),members:[{sport:"NFL",tier:"goblin"}]}]),/invalid_standard_route/);
 const pending=make("NHL",9);
 map.set("morning/discord-bot-ledger/"+cfg.guildId+"/"+standard.NHL+"/standardWatchlist/"+pending.id+"-reserved.json",Buffer.from("{}"));
 assert.equal((await send([pending])).unconfirmedClaims,1);
 const duplicate={...env,ELITE_STRIKERS_STANDARD_ROUTES:JSON.stringify({...standard,NBA:goblin.NBA})};
 assert.equal((await D.verify(duplicate,cfg,client)).destinations.standardWatchlist,"invalid_standard_routes");
 await assert.rejects(send([make("NBA",9)],duplicate),/standard_routes_unverified/);
 wrong=true;
 assert.equal((await D.verify(env,cfg,client)).destinations.standardWatchlist,"standard_routes_unverified");
 await assert.rejects(send([make("NBA",9)]),/standard_routes_unverified/);
 assert.equal((await send([make("NBA",9,"goblinWatchlist")])).byRoute["goblin.NBA.watchlistBatch"],1);
 wrong=false;
 const missing={...env,ELITE_STRIKERS_STANDARD_ROUTES:""};
 assert.equal((await D.verify(missing,cfg,client)).destinations.standardWatchlist,"missing_standard_routes");
 await assert.rejects(send([make("NBA",10)],missing),/standard_routes_unverified/);
 assert.equal(posted.filter(c=>c===cfg.standardWatchlist).length,1);
});
