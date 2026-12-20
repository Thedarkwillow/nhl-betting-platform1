"use strict";
const {fixture}=require("./discord-full-context-fixture.cjs"),D=require("../../scripts/discord-bot-destinations.cjs"),assert=require("node:assert/strict"),crypto=require("node:crypto");
async function batch(sport,id,clock,dest="goblinWatchlist"){
 const tier=dest==="standardWatchlist"?"standard":"goblin",obs=new Date(clock-60000).toISOString(),start=new Date(clock+3*3600000).toISOString(),line=10.5,market="receiving_yards",source="partner-api.prizepicks.com",sourceDigest="9".repeat(64),player="Fixture "+id;
 const o={offerId:String(id),providerPlayerId:"p"+id,providerEventId:"g1",identity:{player,startAt:start},market,period:"full_game",line,tier,sides:tier==="standard"?["Higher","Lower"]:["Higher"]};
 const r={sport,platform:"PrizePicks",source,player,team:"WAS",opponent:"HOU",market,line,tier,side:"Higher",observedAt:obs,gameStartAt:start,sourceDigest,contextResearch:{status:"paper_challenger",score:.6,rank:1,features:0,components:7,missing:0,availability:"available"},historyProfile:{windows:[5,10,15,20].map(limit=>({limit,n:limit,higher:limit-1,lower:1,tie:0,mean:12})),headToHead:{n:2,higher:2,lower:0,tie:0,mean:15},seasons:[],streak:null,workload:{unit:"targets",n:10,mean:4.2}},researchOnly:true,notRecommendation:true};
 const q=fixture(sport,tier,"Higher",{at:obs,start,offerId:o.offerId,market,team:r.team,opponent:r.opponent,line});
 const p={kind:"restricted_multisport_board_model_v1",platform:"PrizePicks",sport,sourceDigest,observedAt:obs,evaluatedAt:obs,retrospectiveOnly:true,prospectiveFreeze:false,calibrated:false,rows:[q]},bytes=Buffer.from(JSON.stringify(p)),packetDigest=crypto.createHash("sha256").update(bytes).digest("hex");
 const report={kind:"public_multisport_board_model_research_v1",researchOnly:true,rawRowsPublished:0,ownerApprovedDerivedPartnerPublication:true,generatedAt:obs,movement:[],results:[{platform:"PrizePicks",sport,source,sourceDigest,observedAt:obs,status:"evaluated",identityDiagnostics:{localStatus:"verified",archiveStatus:"verified"},packetDigest}],rows:[r]};
 const inputs=[{platform:"PrizePicks",sport,r:{sha256:sourceDigest,observedAt:obs},d:{source,rows:[o]}}];
 const x=await D.productionWatchlists({read:async()=>bytes},report,inputs,clock,(_s,rows)=>rows,[],{goblinWatchlist:"verified",standardWatchlist:"verified"});assert.equal(x[tier].items.length,1,JSON.stringify(x[tier].stats));return x[tier].items[0];
}
module.exports={batch};
