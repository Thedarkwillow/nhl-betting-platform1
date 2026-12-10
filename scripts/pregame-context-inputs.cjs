"use strict";
// Shared pregame context intake. Only existing restricted reconciled NBA archive and
// permitted free nflverse releases; no board refresh or metered provider request.
const dt=Date.parse;
async function load(a,finals,open,{client=fetch,csv,at}={}){
 const counts={nba:{gamesRequested:0,games:0,zoneGames:0,unreadable:0},nfl:{seasons:0,requests:0,players:0,unavailable:0}};
 let nba=null,nfl=null;
 if(open.some(r=>r.sport==="NBA")){
  const ids=[...new Set(finals.filter(v=>v.sport==="NBA"&&dt(v.availableAt)<=at).map(v=>String(v.eventId)))],docs=[];
  counts.nba.gamesRequested=ids.length;
  let i=0;await Promise.all(Array.from({length:Math.min(16,ids.length)},async()=>{while(i<ids.length){const id=ids[i++];try{
   const marker=await a.read("morning/nba-espn-history-v1/done/"+id+".json",{missingOk:true});if(!marker)continue;
   const k=JSON.parse(marker.toString()).key;if(typeof k!=="string"||!k.startsWith("morning/nba-espn-history-v1/"))continue;
   const b=await a.read(k,{missingOk:true});if(!b)continue;
   const d=JSON.parse(b);if(d.kind==="nba_espn_reconciled_game_v1"&&String(d.gameId)===id&&dt(d.observedAt)<=at&&dt(d.startAt)<dt(d.observedAt))docs.push(d);
  }catch{counts.nba.unreadable++;}}}));
  nba=require("../src/nba-context-v4.cjs").buildNbaContext(docs);
  counts.nba.games=nba.games;counts.nba.zoneGames=nba.zoneGames;
 }
 if(open.some(r=>r.sport==="NFL")){
  const years=[...new Set(finals.filter(v=>v.sport==="NFL"&&dt(v.availableAt)<=at).map(v=>/^(\d{4})_/.exec(String(v.eventId))?.[1]).filter(Boolean))].sort().slice(-4);
  const snaps=[],ros=[];counts.nfl.seasons=years.length;
  csv=csv??require("./resolve-pending-participation.cjs").csv;
  for(const y of years)for(const [f,into] of [["snap_counts/snap_counts_"+y+".csv",snaps],["weekly_rosters/roster_weekly_"+y+".csv",ros]]){
   counts.nfl.requests++;try{const res=await client("https://github.com/nflverse/nflverse-data/releases/download/"+f,{signal:AbortSignal.timeout(60000)});if(res.status!==200){counts.nfl.unavailable++;continue;}into.push(...csv(Buffer.from(await res.arrayBuffer()).toString()));}catch{counts.nfl.unavailable++;}
  }
  // Frozen V4 enforces the prior-game and 36-hour snap publication lag.
  // This is an observed-at-decision download, not proof of an older release clock.
  nfl=require("../src/nfl-context-v4.cjs").buildNflContext(snaps,ros);counts.nfl.players=nfl.players;
 }
 return {nba,nfl,counts};
}
const finite=Number.isFinite;
function eligible(r,at){return finite(r.line)&&r.eventId!=null&&r.playerId!=null&&typeof r.market==="string"&&finite(dt(r.asOf))&&dt(r.asOf)<=at&&dt(r.startAt)>at+45*60000;}
function coverage(open,rows,keys,out){
 const totals={};const get=r=>totals[[r.platform,r.sport,r.tier,r.market].join("|")]??= {open:0,eligible:0,incumbent:0,priorSeven:0,opponent:0,workload:0,scoredAny:0,scoredAll:0,models:{}};
 for(const r of open)get(r).open++;
 for(const r of rows){const t=get(r);t.eligible++;if(finite(r.c.champion))t.incumbent++;if(r.c.priorGames>=7)t.priorSeven++;if(r.c.opponentJoin?.canonical==="matched")t.opponent++;if(r.c.workloadRows>=5)t.workload++;}
 for(const r of out){const t=get(r);t.scoredAny++;if(Object.keys(keys).every(k=>finite(r.pHigher[k])))t.scoredAll++;for(const k of Object.keys(keys))if(finite(r.pHigher[k]))t.models[k]=(t.models[k]??0)+1;}
 return totals;
}
function audit(grades,tiers){
 const out={};for(const [name,accept] of Object.entries(tiers)){const rows=grades.filter(accept),decisive=rows.filter(r=>["higher","lower"].includes(r.outcome)),valid=decisive.filter(r=>dt(r.asOf)<dt(r.startAt)&&finite(r.line)),unique=new Map();
 for(const r of valid){const k=JSON.stringify([r.platform,r.sport,r.market,r.period,r.eventId,r.playerId,r.line,r.tier]),old=unique.get(k);if(!old||dt(r.asOf)<dt(old.asOf))unique.set(k,r);}
 const has=r=>finite(r.probability?.higher)&&finite(r.probability?.lower)&&r.probability.higher+r.probability.lower>0;
 out[name]={rawSettlementRecords:rows.length,pending:rows.filter(r=>r.outcome==="pending").length,ties:rows.filter(r=>r.outcome==="tie").length,voids:rows.filter(r=>r.outcome==="void").length,decisiveRecords:decisive.length,validPregameRecords:valid.length,uniqueDecisiveOffers:unique.size,uniqueWithIncumbentProbability:[...unique.values()].filter(has).length};
 }return out;
}
module.exports={load,eligible,coverage,audit};
