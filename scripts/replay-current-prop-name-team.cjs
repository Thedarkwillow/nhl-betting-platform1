"use strict";
const {verify,receipt}=require("./replay-nfl-partner-history.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {prepareIdentities}=require("../assets/current-prop-research.js");
const {makeArchive}=require("../src/morning-r2-archive.cjs");
const {offeredSides}=require("../src/partner-prizepicks-board.cjs");
const nhl=Object.freeze({
 sport:"NHL",runId:receipt.runId,count:499,observedAt:"2026-11-29T14:28:25.230Z",
 key:"morning/2026-11-29/06/partner-prizepicks/NHL.json",
 digest:"79461f11733f3f59c358b60b375cf6fc99b2cb4459fd762c979ec25ae89f6159"
});
const when=x=>typeof x==="string"?Date.parse(x):NaN;
function summarize(sport,rows,at,identityEvents){
 const counts={}, inc=k=>counts[k]=(counts[k]??0)+1;
 const candidates=rows.filter(row=>{
  if(row.combo===true||row.eventType==="combo"){inc("combo_excluded");return false;}
  if(row.status!=="pre_game"||row.inGame===true||row.isLive===true||!(when(row.eventStartsAt)>when(at))){
   inc("not_pregame");return false;
  }
  if(typeof row.providerPlayerId!=="string"||!row.providerPlayerId||!Number.isFinite(row.line)||!offeredSides(row.tier,row.offeredWagerTypes).length){
   inc("source_offer_details_missing");return false;
  }
  return true;
 });
 const toISO=x=>Number.isFinite(when(x))?new Date(when(x)).toISOString():null;
 const matches=prepareIdentities({identityEvents,offers:candidates.map(r=>({
  sport,player:r.player,team:r.team,opponent:r.opponent,position:r.position??undefined,
  startAt:toISO(r.eventStartsAt),observedAt:at
 }))},at);
 const source=new Map(),canon=new Map(),usedPlayers=new Set(),usedEvents=new Set();
 const add=(m,k,v)=>{if(!m.has(k))m.set(k,new Set());m.get(k).add(v);};
 matches.forEach((m,i)=>{
  if(!m.evidence)return;
  const p=candidates[i].providerPlayerId,id=m.offer.playerId;
  add(source,p,id);add(canon,JSON.stringify([m.offer.eventId,id]),p);
 });
 matches.forEach((m,i)=>{
  if(!m.evidence){inc(m.status);return;}
  const p=candidates[i].providerPlayerId,id=m.offer.playerId,event=m.offer.eventId;
  if(source.get(p).size!==1||canon.get(JSON.stringify([event,id])).size!==1){
   inc("conflicting_source_player_identity");return;
  }
  inc("research_roster_match");usedPlayers.add(id);usedEvents.add(event);
 });
 return {sport,sourceRows:rows.length,counts,matchedPlayers:usedPlayers.size,matchedEvents:usedEvents.size,
  operatorPlayerIdentityVerified:false,researchOnly:true};
}
async function main(env){
 const archive=makeArchive({account:env.MORNING_R2_ACCOUNT_ID,bucket:env.MORNING_R2_BUCKET,
  access:env.MORNING_R2_ACCESS_KEY_ID,secret:env.MORNING_R2_SECRET_ACCESS_KEY});
 const outcomes=await Promise.all([nhl,receipt].map(async p=>{
  const rows=verify(await archive.read(p.key),p);
  return summarize(p.sport??"NFL",rows,p.observedAt,build(ROOT,p.observedAt).events);
 }));
 console.log(JSON.stringify({kind:"current_prop_name_team_replay_v1",sourceRunId:receipt.runId,outcomes,
  rawRowsPublished:0,boardRequests:0,paidRequests:0,verifiedLiveOffers:0}));
}
if(require.main===module)main(process.env).catch(()=>{console.error("Name/team archive replay failed closed.");process.exitCode=1;});
module.exports={summarize};
