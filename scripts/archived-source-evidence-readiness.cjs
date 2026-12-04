"use strict";
// Restricted archive-only coverage audit: never maps BDL IDs into official IDs or authorizes reuse.
const bdl=require("./bdl-history-archive.cjs"),multi=require("../src/bdl-multisport-history.cjs");
const dt=Date.parse;
function nbaCrosswalk(rows,events,at){
 const accepted=rows.filter(r=>r?.game?.season===2026&&Number.isSafeInteger(r.game.id)&&r.game.id>0&&Number.isFinite(dt(r.game.datetime))&&dt(r.game.datetime)>dt(at)&&dt(r.knownAt)<=dt(at)&&r.game.postponed===false&&r.game.status_state!=="final");
 const native=events.filter(e=>e.sport==="NBA"&&dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)&&e.teams?.length===2);
 const out={futureProviderGames:accepted.length,withinIdentityWindow:0,outsideIdentityWindow:0,exactScheduleMatches:0,unmatched:0,ambiguous:0};
 for(const {game:g} of accepted){
  if(dt(g.datetime)>dt(at)+36*3600000){out.outsideIdentityWindow++;continue;}out.withinIdentityWindow++;
  const matches=native.filter(e=>dt(e.startAt)===dt(g.datetime)&&e.teams.some(t=>t.homeAway==="home"&&t.code===g.home_team?.abbreviation)&&e.teams.some(t=>t.homeAway==="away"&&t.code===g.visitor_team?.abbreviation));
  if(new Set(matches.map(e=>e.eventId)).size!==1){out[matches.length?"ambiguous":"unmatched"]++;continue;}
  out.exactScheduleMatches++;
 }
 return out;
}
async function audit(a,events,at,{scan=bdl.scan}={}){
 const out={kind:"archive_source_evidence_readiness_v1",nba:null,esports:{},paidRequests:0,providerRequests:0,rawRowsPublished:0,officialPlayerCrosswalkVerified:false,bindingsProduced:0,prospectiveFreeze:false};
 try{
  const rows=[];const p=bdl.partition("games",2026);
  const s=await scan(a,p,{visit:(d,e)=>{for(const game of d.data)rows.push({game,knownAt:e.observedAt});}});
  out.nba={status:s.complete?"complete_partition":"partial_partition",verifiedRows:s.rows,...nbaCrosswalk(rows,events,at)};
 }catch{out.nba={status:"archive_unverified"};}
 for(const title of multi.esports){
  const report={status:"archive_unverified",fixtureRows:0,finalMatches:0,completeMapPartitions:0,finalMaps:0,completeStatPartitions:0,statRows:0,independentReviewVerified:false};
  out.esports[title]=report;
  try{
   const matches=[],days=multi.dateGroups(2026)[0],p=multi.scope(title,"matches",2026,days);
   const s=await scan(a,p,{visit:(d,e)=>{if(dt(e.observedAt)<=dt(at))for(const m of d.data)if(multi.finalMatch(m))matches.push(m);}});
   report.status=s.complete?"complete_sample_fixture_partition":"partial_sample_fixture_partition";report.fixtureRows=s.rows;report.finalMatches=matches.length;
   for(const m of matches.slice(0,3)){
    const maps=[];const p=multi.scope(title,"maps",2026,[m.id]);
    const x=await scan(a,p,{visit:(d,e)=>{if(dt(e.observedAt)<=dt(at))for(const q of d.data)if(multi.finalMap(title,q))maps.push(q);}});
    if(!x.complete)continue;report.completeMapPartitions++;report.finalMaps+=maps.length;
    for(const q of maps.slice(0,3)){
     let n=0;const y=await scan(a,multi.scope(title,"map_stats",2026,[q.id]),{visit:(d,e)=>{if(dt(e.observedAt)<=dt(at))n+=d.data.length;}});
     if(y.complete){report.completeStatPartitions++;report.statRows+=n;}
    }
   }
  }catch{report.status="archive_unverified";}
 }
 out.esports.COD={status:"not_in_bdl_archive_contract",independentReviewVerified:false};
 return out;
}
module.exports={audit,nbaCrosswalk};
