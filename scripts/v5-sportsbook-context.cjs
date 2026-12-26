"use strict";
// Margin-removed sportsbook consensus at the exact line, from the two-sided quotes archived before the 6 and 9 AM
// captures. Evaluation and live scoring share this lookup. Archive reads only; a quote observed after the offer is not used.
const dt=Date.parse;
async function lookup(a,dates){
 const docs=[];for(const d of dates)docs.push(...await require("./sportsbook-precapture-prices.cjs").readDate(a,d).catch(()=>[]));
 if(!docs.length)return {documents:0,quotes:0,forOffer:null};
 const {quotes}=await require("./report-sportsbook-discrepancy.cjs").resolve(a,docs),X=require("../src/sportsbook-discrepancy-research.cjs"),by=new Map();
 const key=x=>JSON.stringify([x.sport,x.market,String(x.eventId),String(x.playerId)]);
 for(const x of quotes)(by.get(key(x))??by.set(key(x),[]).get(key(x))).push(x);
 return {documents:docs.length,quotes:quotes.length,forOffer:g=>X.consensus((by.get(key(g))??[]).filter(x=>dt(x.observedAt)<=dt(g.asOf)),g.line)?.p??null};
}
module.exports={lookup};
