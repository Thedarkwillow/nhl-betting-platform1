"use strict";
const test=require("node:test"),a=require("node:assert/strict");
const {run,config,protectedWindow}=require("../scripts/elite-strikers-discord-outbound.cjs");
const guild="100000000000000001",personal="100000000000000002",bot="100000000000000003",channels={"new-props":"100000000000000004","line-changes":"100000000000000005","recommendations":"100000000000000006"};
const env={PROJECT_DISCORD_GUILD_ID:personal,ELITE_STRIKERS_DISCORD_ROUTES:JSON.stringify({guildId:guild,ownerConfirmed:true,channels}),DISCORD_BOT_TOKEN:"fixture-not-real",GITHUB_RUN_ID:"123456",GITHUB_RUN_ATTEMPT:"1"};
const now=()=>Date.parse("2026-12-10T07:45:00Z");
function mock({wrong=false,fail=false}={}){
 const calls=[];
 const client=async(url,opt)=>{a.equal(new URL(url).origin,"https://discord.com");a.equal(opt.headers.Authorization,"Bot fixture-not-real");a.equal(opt.redirect,"error");calls.push({url,opt});const reply=(body,status=200)=>({ok:status<300,status,json:async()=>body});
 if(url.endsWith("/users/@me"))return reply({id:bot,bot:true});
 const id=url.split("/channels/")[1].split("/")[0];a.ok(Object.values(channels).includes(id));
 if(opt.method==="POST"){if(fail)return reply({},403);const b=JSON.parse(opt.body);a.deepEqual(b.allowed_mentions,{parse:[]});a.equal(b.enforce_nonce,true);a.match(b.content,/setup test/);return reply({id:"100000000000000099",channel_id:id,author:{id:bot},content:b.content});}
 return reply({id,guild_id:wrong&&id===channels.recommendations?personal:guild,type:0});};
 return {client,calls};
}
test("probe verifies three channels without posting",async()=>{const m=mock(),r=await run(env,{client:m.client,now});a.equal(r.status,"all_three_destinations_verified");a.equal(r.messagesSent,0);a.equal(m.calls.length,4);});
test("test routes confirms each receipt; preflights all channels first",async()=>{const m=mock(),r=await run(env,{mode:"test_routes",client:m.client,now});a.equal(r.status,"all_three_test_messages_confirmed");a.equal(r.messagesSent,3);a.deepEqual(m.calls.map(c=>c.opt.method),["GET","GET","GET","GET","POST","POST","POST"]);a.ok(Object.values(r.routes).every(x=>x.deliveryConfirmed));a.ok(!JSON.stringify(r).includes(guild));});
test("wrong guild prevents all posts",async()=>{const m=mock({wrong:true}),r=await run(env,{mode:"test_routes",client:m.client,now});a.equal(r.status,"destination_verification_failed");a.equal(m.calls.filter(c=>c.opt.method==="POST").length,0);});
test("ambiguous or refused sends stop, no retry",async()=>{const m=mock({fail:true}),r=await run(env,{mode:"test_routes",client:m.client,now});a.equal(r.status,"test_delivery_unconfirmed_stop");a.equal(m.calls.filter(c=>c.opt.method==="POST").length,1);});
test("requires confirmation, separate guild, distinct destinations, first attempt",async()=>{const m=mock();for(const cfg of [{guildId:personal,ownerConfirmed:true,channels},{guildId:guild,ownerConfirmed:false,channels},{guildId:guild,ownerConfirmed:true,channels:{...channels,recommendations:channels["new-props"]}}])a.equal(config({...env,ELITE_STRIKERS_DISCORD_ROUTES:JSON.stringify(cfg)}).status,"invalid_routes");a.equal((await run({...env,GITHUB_RUN_ATTEMPT:"2"},{mode:"test_routes",client:m.client,now})).status,"manual_first_attempt_required");a.equal(m.calls.length,0);});
test("protected capture window and unsupported mode are fail-closed",async()=>{const m=mock();a.equal(protectedWindow(Date.parse("2026-12-10T14:00:00Z")),true);a.equal((await run(env,{mode:"test_routes",client:m.client,now:()=>Date.parse("2026-12-10T14:00:00Z")})).status,"protected_window_skip");a.equal((await run(env,{mode:"deliver",client:m.client,now})).status,"unsupported_mode");a.equal(m.calls.length,0);});
