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
 const store=new Set(),arch={putIfAbsent:async k=>store.has(k)?false:(store.add(k),true)};let posts=0;
 const client=async(u,o)=>{posts++;return {status:200,ok:true,json:async()=>({id:"999999999999999999",channel_id:u.split("/channels/")[1].split("/")[0]})};};
 const c=D.config({ELITE_STRIKERS_DISCORD:JSON.stringify(cfg),ELITE_STRIKERS_ENABLED:"1"});
 const items=[{id:"x",dest:"newProps",content:"t"}];
 a.equal((await D.deliver(arch,{DISCORD_BOT_TOKEN:"t"},c,items,client)).sent,1);a.equal((await D.deliver(arch,{DISCORD_BOT_TOKEN:"t"},c,items,client)).alreadyClaimed,1);a.equal(posts,1);
});
