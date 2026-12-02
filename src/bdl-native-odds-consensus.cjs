"use strict";
const {removeVig}=require("./sportsbook-consensus.cjs");
const ts=x=>typeof x==="string"?Date.parse(x):NaN;
const ident=x=>Number.isSafeInteger(x)&&x>0;
const key=x=>JSON.stringify([x.game_id,x.player_id,x.prop_type,Number(x.line_value)]);
function study(rows,{observedAt,startsAt,gameId,approvedFullGameMarkets=["points","rebounds","assists","threes"]}={}){
 const seen=new Map(),excluded={};const skip=x=>excluded[x]=(excluded[x]??0)+1;
 const t=ts(observedAt),start=ts(startsAt);
 if(!ident(gameId)||!Number.isFinite(t)||!(t<start)||!Array.isArray(rows))return {status:"unverified_event_or_clock",groups:[],modelPromoted:false};
 for(const x of rows){
  const line=typeof x?.line_value==="string"&&/^\d+(?:\.\d+)?$/.test(x.line_value)?Number(x.line_value):NaN;
  if(x?.game_id!==gameId||!ident(x.player_id)||!ident(x.id)||!approvedFullGameMarkets.includes(x.prop_type)||!Number.isFinite(line)||typeof x.vendor!=="string"||!/^[a-z0-9_]{1,40}$/.test(x.vendor)||!(ts(x.updated_at)<=t&&t-ts(x.updated_at)<=1800000)||x.market?.type!=="over_under"){skip("scope_clock_or_market");continue;}
  const p=removeVig(x.market.over_odds,x.market.under_odds);if(!p){skip("invalid_two_sided_price");continue;}
  const k=key(x),g=seen.get(k)||{gameId,playerId:x.player_id,market:x.prop_type,period:"full_game",line,books:new Map(),conflicts:new Set()};seen.set(k,g);
  if(g.books.has(x.vendor)){g.books.delete(x.vendor);g.conflicts.add(x.vendor);}else if(!g.conflicts.has(x.vendor))g.books.set(x.vendor,p.higher);
 }
 const groups=[];for(const g of seen.values()){const probs=[...g.books.values()];if(probs.length<2){skip("insufficient_books");continue;}const higher=probs.reduce((a,b)=>a+b,0)/probs.length;groups.push({gameId:g.gameId,playerId:g.playerId,market:g.market,period:g.period,line:g.line,books:probs.length,higher,lower:1-higher,conditionalOnNoPush:true,nativeIdentityOnly:true,platformOfferVerified:false});}
 return {status:groups.length?"native_exact_scope_research_consensus":"no_qualified_groups",groups,excluded,modelPromoted:false};
}
module.exports={study};
