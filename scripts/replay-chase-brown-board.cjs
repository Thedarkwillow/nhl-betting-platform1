"use strict";
const {archiveFrom,immutable,rosterJoin,sha}=require("./morning-board-identity-join.cjs");
const {verify,receipt}=require("./replay-nfl-partner-history.cjs");
const {fromPartner}=require("./morning-paper-research.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {build:identity}=require("./build-current-prop-identity-context.cjs");
const {ROOT,readDocs,project}=require("./build-current-prop-nfl-rush-context.cjs");
const {build:cards,nflScope}=require("../assets/current-prop-research.js");
const yrs=[2023,2024,2025,2026], playerId="00-0038597", eventId="2026_12_NO_CIN";
const market="rushing_yards",eventStart="2026-11-29T18:00:00.000Z";
const nine={runId:"46289293999",count:7285,observedAt:"2026-11-29T17:23:43.921Z",
 key:"morning/2026-11-29/09/partner-prizepicks/NFL.json",
 digest:"98342cf4377562a56ac57c48559691d0898aae4a29acaa2bf74df3d019897800"};
function link(raw,p,root=ROOT){
 const rows=verify(raw,p),at=p.observedAt;
 const source=rows.filter(x=>x.player==="Chase Brown"&&x.team==="CIN"&&x.opponent==="NO"&&
   typeof x.position==="string"&&/^(?:RB|HB)$/i.test(x.position)&&x.combo!==true);
 const offers=fromPartner("NFL",source.map(x=>COLUMNS.map(k=>x[k])),at)
  .filter(x=>x.market===market&&Number.isFinite(x.line)&&x.sides.length&&
   Date.parse(x.identity.startAt)===Date.parse(eventStart));
 const {resolved}=rosterJoin("NFL",offers,identity(root,at).events,at);
 if(!offers.length)return {status:"no_exact_pregame_standard_offer",sourcePlayerRows:source.length,linkedOffers:0};
 if(resolved.length!==offers.length||resolved.some(x=>x.playerId!==playerId||x.eventId!==eventId||x.identityEvidence.positionMatched!==true)||
    new Set(resolved.map(x=>x.providerPlayerId)).size!==1||new Set(resolved.map(x=>x.providerEventId)).size!==1)
  return {status:"source_or_roster_binding_unresolved",sourcePlayerRows:source.length,linkedOffers:0};
 const sourcePlayer=resolved[0].providerPlayerId,sourceEvent=resolved[0].providerEventId;
 if(rows.some(r=>r.providerPlayerId===sourcePlayer&&r.providerGameId===sourceEvent&&r.combo!==true&&
  (r.player!=="Chase Brown"||r.team!=="CIN"||r.opponent!=="NO")))
  return {status:"source_identity_conflicts",sourcePlayerRows:source.length,linkedOffers:0};
 const history=project(readDocs(root,yrs,{notAfter:at,allowMissing:true}),yrs);
 const byId=new Map(offers.map(x=>[x.offerId,x]));
 const input=resolved.map(x=>{
  const o=byId.get(x.offerId);
  return {...nflScope({sport:"NFL",market,period:"full_game"}),platform:"PrizePicks",player:"Chase Brown",playerId,
   offerId:o.offerId,eventId,team:"CIN",opponent:"NO",startAt:o.identity.startAt,observedAt:at,line:o.line,tier:o.tier,
   side:o.sides[0].toLowerCase(),source:"PrizePicks partner feed",sourceClass:"operator_partner",available:true};
 });
 const build=cards({kind:"current_prop_research_inputs_v1",offers:input,seasons:{NFL:history.seasons},
  history:history.history.filter(x=>x.playerId===playerId),defense:history.defense.filter(x=>x.defense==="NO")},at);
 if(build.rows.some(x=>x.status!=="historical_context_only"))return {status:"prior_history_missing",linkedOffers:0};
 return {status:"roster_and_event_linked_at_capture_clock",sourcePlayerRows:source.length,linkedOffers:resolved.length,
  historyRecords:build.rows[0].profile.records,historyBySeason:build.rows[0].profile.bySeason.map(x=>[x.season,x.played]),
  missingHistorySeasons:yrs.filter(y=>!history.sources.some(s=>s.season===y)),detail:{kind:"restricted_nfl_offer_history_link_v1",
   captureRun:p.runId,captureSha256:p.digest,at,researchOnly:true,appAvailabilityVerified:false,
   operatorSharedIdVerified:false,results:build.rows.map((x,i)=>({...x,identityLink:resolved[i],sides:byId.get(x.offerId).sides})),
   historySources:history.sources}};
}
async function run(a,proofs=[receipt,nine]){
 const results=await Promise.all(proofs.map(async p=>{
  const raw=await a.read(p.key);
  const {detail,...counts}=link(raw,p);
  if(!detail)return {captureRun:p.runId,at:p.observedAt,...counts};
  const b=Buffer.from(JSON.stringify(detail)+"\n");
  const derivative=await immutable(a,p.key.replace(/\.json$/,"-chase-brown-rush-context-"+sha(b)+".json"),b);
  return {captureRun:p.runId,at:p.observedAt,...counts,restrictedLinkReadbackVerified:true,derivativeSha256:derivative};
 }));
 return {kind:"nfl_single_player_capture_clock_join_v1",results,rawRowsPublished:0,boardRequests:0,paidRequests:0,
  appAvailabilityVerified:false,scheduledCaptureVerified:false,officialSettlementVerified:false};
}
if(require.main===module)(async()=>console.log(JSON.stringify(await run(archiveFrom(process.env)))))().catch(()=>{
 console.error("Archived Chase Brown link could not be verified.");process.exitCode=1;
});
module.exports={link,run};
