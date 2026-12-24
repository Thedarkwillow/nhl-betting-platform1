"use strict";
const fs=require("node:fs"),path=require("node:path");
const {NFL_STATS}=require("../assets/current-prop-research.js");
const {readDocs,project,ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
function compact(result){
 const {history,defense,...shared}=result;
 return {...shared,encoding:"market_tuples_v1",
  history:history.map(x=>[x.playerId,x.season,x.eventId,x.opponent,x.eventAt,x.value,x.workload.value]),
  defense:defense.map(x=>[x.defense,x.season,x.eventId,x.eventAt,x.allowed,x.opportunities])};
}
function build(root,dest){
 const years=[2023,2024,2025,2026], docs=readDocs(root,years), coverage={};
 for(const market of Object.keys(NFL_STATS)){
  const result=project(docs,years,market,true);
  fs.writeFileSync(path.join(dest,"current-prop-nfl-"+market+".json"),JSON.stringify(compact(result))+"\n",{flag:"wx"});
  coverage[market]={historyRows:result.history.length,opponentGames:result.defense.length};
 }
 return coverage;
}
if(require.main===module){
 // Separate from the historical matchup projection and its source clocks.
 // Missing current receipt must not block the remaining site or silently
 // substitute the legacy frozen screenshot export.
 try{
  const summary=require("./build-public-nfl-passing-research.cjs").stageCurrent(ROOT,process.argv[2],new Date().toISOString());
  console.log(JSON.stringify({currentNflHistory:"staged_verified",paidRequests:0,markets:summary}));
 }catch(e){
  console.warn(JSON.stringify({currentNflHistory:"unavailable",reason:/^native_[a-z_]+$/.test(e.message)?e.message:"receipt_or_projection_unverified",paidRequests:0}));
 }
 console.log(JSON.stringify({paidRequests:0,markets:build(ROOT,process.argv[2])}));
}
module.exports={build,compact};
