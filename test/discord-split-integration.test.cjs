"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const D=require("../scripts/discord-bot-destinations.cjs"),{batch}=require("./helpers/admitted-routing-batch.cjs");
const time1=Date.parse("2026-12-15T01:00:00Z"),time2=Date.parse("2026-12-16T23:00:00Z");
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
 const item=await batch("NHL","a",time1);
 const send=(it,e=env)=>D.deliver(a,e,cfg,[it],client,{now:()=>Date.parse("2026-12-15T01:00:00Z"),botId:id(12),production:true});
 await send(item,{});
 assert.equal((await D.verify({...env,REQUIRE_GOBLIN_ROUTES:"1",ELITE_STRIKERS_GOBLIN_ROUTES:""},cfg,client)).status,"missing_goblin_routes");
 assert.equal((await D.verify(env,cfg,client)).status,"all_destinations_verified");
 assert.equal((await send(item)).alreadyClaimed,1);
 const next=await batch("NHL","b",time1);
 await send(next);assert.equal((await send(next)).alreadyClaimed,1);
 await send({...item,id:"c".repeat(64),deliveryType:"watchlistRecord"});
 // Standard batches restored (owner, Dec 15): own verified channel, never a Goblin route, own ledger path.
 const stdItem=await batch("NHL","a",time1,"standardWatchlist");
 const std=await send(stdItem);
 assert.equal(std.byRoute["legacy.standardWatchlist.watchlistBatch"],1);
 assert.equal((await send(stdItem)).alreadyClaimed,1);
 const pending=await batch("NHL","d",time1);
 map.set("morning/discord-bot-ledger/"+cfg.guildId+"/"+routes.NHL+"/goblinWatchlist/"+pending.id+"-reserved.json",Buffer.from("{}"));
 assert.equal((await send(pending)).unconfirmedClaims,1);
 for(const [sport,key] of [["NFL","e"],["NBA","f"]]){
  const result=await send(await batch(sport,key,time1));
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
test("verified Goblin sport routes deliver every eligible batch without numeric caps",async()=>{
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
 const items=await Promise.all([...Array.from({length:6},(_,i)=>batch("NHL",String(i),time1)),...Array.from({length:2},(_,i)=>batch("NFL",String(i),time1)),...Array.from({length:5},(_,i)=>batch("NHL",String(i),time1,"standardWatchlist"))]);
 const r=await D.deliver(a,env,cfg,items,client,{now:()=>Date.parse("2026-12-15T01:00:00Z"),botId:id(12),production:true});
assert.equal(r.failed,0);assert.equal(r.unconfirmedClaims,0);
 assert.equal(r.byRoute["goblin.NHL.watchlistBatch"],6);
 assert.equal(r.byRoute["goblin.NFL.watchlistBatch"],2);
 assert.equal(r.byDest.standardWatchlist,5);
 assert.equal(posted.filter(c=>c===routes.NHL).length,6);assert.equal(posted.filter(c=>c===routes.NFL).length,2);
 // Next run resends nothing.
 const r2=await D.deliver(a,env,cfg,items,client,{now:()=>Date.parse("2026-12-15T01:15:00Z"),botId:id(12),production:true});
 assert.equal(r2.sent,0);assert.equal(r2.alreadyClaimed,13);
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
 const make=(sport,n,dest="standardWatchlist")=>batch(sport,String(n),time2,dest);
 const send=(items,e=env)=>D.deliver(a,e,cfg,items,client,{now:()=>Date.parse("2026-12-16T23:00:00Z"),botId:id(12),production:true});
 const legacy=await make("NBA",0);
 assert.equal((await send([legacy],{})).sent,1);
 const checked=await D.verify(env,cfg,client);
 assert.equal(checked.status,"all_destinations_verified");
 for(const key of ["NBA","NFL","NHL","results"])assert.equal(checked.destinations["standard."+key],"verified");
 assert.equal((await send([legacy])).alreadyClaimed,1);
 const picks=await Promise.all([...Array.from({length:5},(_,i)=>make("NHL",i)),make("NBA",1),make("NFL",1),make("NFL",1,"goblinWatchlist")]);
 const first=await send(picks);
 assert.equal(first.byRoute["standard.NHL.watchlistBatch"],5);
 assert.equal(first.byRoute["standard.NBA.watchlistBatch"],1);
 assert.equal(first.byRoute["standard.NFL.watchlistBatch"],1);
 assert.equal(first.byRoute["goblin.NFL.watchlistBatch"],1);
 const second=await send(picks);
 assert.equal(second.sent,0);assert.equal(second.alreadyClaimed,8);
 const record={...await make("NHL",8),members:undefined,deliveryType:"watchlistRecord"};
 assert.equal((await send([record])).byRoute["standard.results.watchlistRecord"],1);
 assert.equal((await send([record])).alreadyClaimed,1);
 const probe={...record,id:"a".repeat(64),deliveryType:"watchlistTest"};
 assert.equal((await send([probe])).byRoute["standard.results.watchlistTest"],1);
 const probeNBA={...probe,id:"b".repeat(64),testSport:"NBA"};
 assert.equal((await send([probeNBA])).byRoute["standard.NBA.watchlistTest"],1);
 assert.equal((await send([{...await make("NFL",4),members:[{sport:"NFL",tier:"goblin"}]}])).fullContextHeld,1);
 const pending=await make("NHL",9);
 map.set("morning/discord-bot-ledger/"+cfg.guildId+"/"+standard.NHL+"/standardWatchlist/"+pending.id+"-reserved.json",Buffer.from("{}"));
 assert.equal((await send([pending])).unconfirmedClaims,1);
 const duplicate={...env,ELITE_STRIKERS_STANDARD_ROUTES:JSON.stringify({...standard,NBA:goblin.NBA})};
 assert.equal((await D.verify(duplicate,cfg,client)).destinations.standardWatchlist,"invalid_standard_routes");
 await assert.rejects(send([await make("NBA",9)],duplicate),/standard_routes_unverified/);
 wrong=true;
 assert.equal((await D.verify(env,cfg,client)).destinations.standardWatchlist,"standard_routes_unverified");
 await assert.rejects(send([await make("NBA",9)]),/standard_routes_unverified/);
 assert.equal((await send([await make("NBA",9,"goblinWatchlist")])).byRoute["goblin.NBA.watchlistBatch"],1);
 wrong=false;
 const missing={...env,ELITE_STRIKERS_STANDARD_ROUTES:""};
 assert.equal((await D.verify(missing,cfg,client)).destinations.standardWatchlist,"missing_standard_routes");
 await assert.rejects(send([await make("NBA",10)],missing),/standard_routes_unverified/);
 assert.equal(posted.filter(c=>c===cfg.standardWatchlist).length,1);
});

test("PR-only and ineligible parent validation cannot displace the unchanged live delivery lock",()=>{
 const fs=require("node:fs"),path=require("node:path");
 for(const name of ["discord-bot-destinations","goblin-watchlist-record"]){
  const wf=fs.readFileSync(path.join(__dirname,"..",".github","workflows",name+".yml"),"utf8");
  const concurrency=wf.slice(wf.indexOf("concurrency:"),wf.indexOf("\njobs:"));
  const valid=wf.match(/    if: github\.event_name != 'workflow_run' \|\| \((.*)\)/)?.[1];
  assert.ok(valid,"production job must keep the main, successful parent gate");
  const expression="github.event_name == 'pull_request' && format('"+name+"-pr-{0}', github.event.pull_request.number) || (github.event_name == 'workflow_run' && !("+valid+")) && format('"+name+"-ignored-{0}', github.run_id) || '"+name+"'";
  assert.ok(concurrency.includes("group: ${{ "+expression+" }}"));
  // Check grouping for the exact same event predicate, including failed,
  // cancelled, test-only, wrong-branch and wrong-repository parents.
  const group=new Function("github","format","contains","fromJSON","return "+expression);
  const format=(s,x)=>s.replace("{0}",x),contains=(xs,x)=>xs.includes(x);
  const base={repository:"owner/repo",run_id:123,event:{pull_request:{number:7},workflow_run:{conclusion:"success",head_branch:"main",head_repository:{full_name:"owner/repo"},event:"schedule"}}};
  const key=(event_name,overrides={})=>group({...base,event_name,event:{...base.event,workflow_run:{...base.event.workflow_run,...overrides}}},format,contains,JSON.parse);
  assert.equal(key("pull_request"),name+"-pr-7");
  for(const event of ["schedule","push","workflow_dispatch"])assert.equal(key(event),name);
  for(const event of ["schedule","push","workflow_dispatch","workflow_run"])assert.equal(key("workflow_run",{event}),name);
  for(const bad of [{conclusion:"cancelled"},{conclusion:"failure"},{conclusion:"skipped"},{head_branch:"feature"},{head_repository:{full_name:"other/repo"}},{event:"pull_request"}])assert.equal(key("workflow_run",bad),name+"-ignored-123");
  assert.ok(concurrency.includes("cancel-in-progress: false"));
  // Keep the original production job itself behind the main-only condition.
  assert.ok(wf.includes("github.ref == 'refs/heads/main' &&"));
 }
});
