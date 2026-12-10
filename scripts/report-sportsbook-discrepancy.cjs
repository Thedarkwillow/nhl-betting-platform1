"use strict";
const fs=require("node:fs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {load}=require("./publish-paper-grade-performance.cjs");
const {readDate}=require("./sportsbook-precapture-prices.cjs");
const {matchEvent,mapMarket}=require("./odds-dfs-model-input.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const X=require("../src/sportsbook-discrepancy-research.cjs");
const norm=x=>String(x??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
// Identity: the same independent event match and exact roster-name rule as the Odds API DFS bridge (no fuzzy names).
async function resolve(a,docs,identities){
 const quotes=[],counts={docs:docs.length,eventMatched:0,rows:0,resolved:0,unmappedMarket:0,playerNotMatched:0};
 const cache=new Map();
 for(const d of docs){
  const k=d.observedAt+"|"+d.sport;if(!cache.has(k))cache.set(k,await identities(d.observedAt,d.sport).catch(()=>[]));
  const ev=matchEvent(d,d.sport,cache.get(k));if(!ev)continue;counts.eventMatched++;
  for(const r of d.rows){counts.rows++;
   const market=mapMarket(d.sport,r.market,r.book);if(!market){counts.unmappedMarket++;continue;}
   const c=ev.roster.filter(p=>norm(p.name)===norm(r.player)),ids=new Set(c.map(p=>String(p.playerId)));
   if(ids.size!==1){counts.playerNotMatched++;continue;}
   counts.resolved++;quotes.push({sport:d.sport,market,eventId:ev.eventId,playerId:c[0].playerId,book:r.book,line:r.line,overPrice:r.overPrice,underPrice:r.underPrice,observedAt:d.observedAt});
  }
 }
 return {quotes,counts};
}
async function run(a,{lookbackDays=21,identities}={}){
 const {rows,t,sources}=await load(a,{lookbackDays});
 const docs=[];for(let i=0;i<=lookbackDays;i++)docs.push(...await readDate(a,dayClock(t-i*86400000).date));
 identities??=async(at,sport)=>{const {build}=require("./build-current-prop-identity-context.cjs"),{ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
  return (await require("./current-independent-identity.cjs").asOfIdentity(a,at,{local:()=>build(ROOT,at,{sport}).events})).events;};
 const {quotes,counts}=await resolve(a,docs,identities);
 return {...X.report(rows,quotes,{generatedAt:new Date(t).toISOString(),quoteSources:counts}),sources};
}
module.exports={run,resolve};
if(require.main===module)(async()=>{const out=process.argv[2];if(out!=="data/sportsbook-discrepancy-research.json")throw Error("invalid_output");
 const r=await run(archiveFrom(process.env));X.validatePublic(r);fs.writeFileSync(out,JSON.stringify(r)+"\n");
 console.log(JSON.stringify({quoteSources:r.quoteSources,standardRows:r.standardRows,rowsWithExactLineQuote:r.rowsWithExactLineQuote,comparison:r.identicalRowComparison.all,followTheBooks:r.followTheBooks,underdog:r.underdogVariantImplied,underdogOnPrizePicks:r.underdogVariantOnPrizePicksStandard}));
})().catch(e=>{console.error(JSON.stringify({status:"sportsbook_discrepancy_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
