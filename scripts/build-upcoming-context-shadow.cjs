"use strict";
// Offline slate context: upcoming games from the nflverse season archive plus DvP factors from completed archived games.
// Optional --weather <file> supplies verified kickoff-weather rows (restricted packets stay out of the repository).
const fs=require("node:fs"),path=require("node:path");
const {load}=require("./evaluate-position-defense.cjs"),{list,readVerified}=require("./evaluate-playing-time.cjs");
const {buildContext}=require("../src/upcoming-context-shadow.cjs");
function games(){const v=readVerified(list("research/pickfinder-public-nfl-v1/season")),by=new Map();
 for(const {doc:d} of v.docs){if(d.kind!=="nflverse_public_native_history_v1"||d.season!==2026)continue;const seen=Date.parse(d.observedAt);
  for(const g of d.games||[]){const o=by.get(g.gameId);if(!o||seen>o.seen)by.set(g.gameId,{...g,seen});}}
 return [...by.values()];}
if(require.main===module){
 const asOf=process.argv.includes("--as-of")?process.argv[process.argv.indexOf("--as-of")+1]:new Date().toISOString();
 const wf=process.argv.includes("--weather")?process.argv[process.argv.indexOf("--weather")+1]:null;
 const weather=wf?Object.fromEntries(JSON.parse(fs.readFileSync(wf,"utf8")).rows.map(w=>[w.gameId,w])):{};
 const validation=JSON.parse(fs.readFileSync(path.join(__dirname,"../research/position-defense-evaluation-v1/report.json"),"utf8"));
 const ctx=buildContext({games:games(),history:load().rows,weatherByGameId:weather,validation,asOf});
 const out=process.argv.includes("--out")?process.argv[process.argv.indexOf("--out")+1]:null;
 if(out)fs.writeFileSync(out,JSON.stringify(ctx,null,1)+"\n");
 console.log(JSON.stringify({asOf,upcomingGames:ctx.games.length,marketValidation:ctx.marketValidation,weatherVerified:ctx.games.filter(g=>g.weather.status==="verified_forecast").length}));
 const g=ctx.games[0];if(g)console.log(g.gameId,JSON.stringify(g.defenseVersusPosition[g.home].byMarket.receiving_yards));
}
module.exports={games};
