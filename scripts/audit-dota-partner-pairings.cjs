"use strict";
// Read-only: why a bound PrizePicks Dota 2 game has no archived meeting between its two resolved teams. Counts only, no names.
// Runs the replay in esports-dota-partner-forecasts.cjs and adds notMet (one reason per bound game that laterSeries leaves out).
// It checks the lineup rule only and is not grading evidence. It lives in its own file because the estimate's model revision is
// a digest of the forecast script, so a change to a report there would look like a new model.
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const P=require("./esports-dota-partner-forecasts.cjs");
const dt=Date.parse,HOUR=3600000,MIN_LINEUP=3;
const near=(d,start,from,to)=>dt(d?.startTime)>=start+from&&dt(d.startTime)<=start+to;
function meeting(bound,history){
 const {row,teamId,opponentTeamId}=bound[0],start=dt(row.eventStartsAt),teams=d=>[d.radiantTeamId,d.direTeamId];
 const day=history.filter(d=>near(d,start,-24*HOUR,24*HOUR)),slot=day.filter(d=>near(d,start,-HOUR/2,4*HOUR));// slot: the same window as laterSeries
 const pair=d=>teams(d).includes(teamId)&&teams(d).includes(opponentTeamId);
 if(slot.some(pair))return "met";
 // Later: the series moved or was still to come at the offered start. Earlier: another series, which says nothing about this
 // one until the archive reaches past the window.
 const closed=history.some(d=>dt(d?.startTime)>start+4*HOUR);
 if(day.some(d=>pair(d)&&dt(d.startTime)>start+4*HOUR))return "met_later_within_24h";
 if(closed&&day.some(pair))return "met_earlier_within_24h";
 // The same offered players on opposite sides, but archived under a different team id.
 const side=t=>new Set(bound.filter(b=>b.teamId===t).map(b=>b.accountId)),own=side(teamId),opp=side(opponentTeamId);
 const count=(d,ids,t)=>(d.players??[]).filter(p=>ids.has(p.accountId)&&p.teamId===t).length;
 if(slot.some(d=>[teams(d),teams(d).reverse()].some(([x,y])=>count(d,own,x)>=MIN_LINEUP&&count(d,opp,y)>=MIN_LINEUP)))return "same_lineups_under_other_team_ids";
 if(slot.some(d=>teams(d).some(t=>t===teamId||t===opponentTeamId)))return "one_team_met_someone_else";
 return closed?"no_archived_map_for_either_team":"archive_ends_before_window_closes";
}
async function audit(a,keys,pros,{readHistory=()=>require("./collect-opendota-pro-history.cjs").readAll(a)}={}){
 const history=await readHistory(),r=await P.audit(a,keys,pros,{readHistory:async()=>history});
 for(const [i,c] of r.captures.entries()){if(!c.capturedAt)continue;
  const t=dt(c.capturedAt),rows=JSON.parse((await a.read(keys[i])).toString()).rows,b=P.bindGames(P.supported(rows,t).offers,pros,P.cleanHistory(history,t).docs,t);
  const games=new Map();for(const x of b.bound)(games.get(x.row.providerGameId)??games.set(x.row.providerGameId,[]).get(x.row.providerGameId)).push(x);
  c.notMet={};for(const g of games.values()){const m=meeting(g,history);if(m!=="met")c.notMet[m]=(c.notMet[m]??0)+1;}
 }
 return r;
}
if(require.main===module)(async()=>{
 const keys=String(process.argv[2]??"").split(",").map(x=>x.trim()).filter(Boolean);
 if(!keys.length||keys.length>10)throw Error("invalid_arguments");
 const r=await fetch("https://api.opendota.com/api/proPlayers",{headers:{Accept:"application/json","User-Agent":"independent-esports-research/1.0"},signal:AbortSignal.timeout(30000)});
 const pros=r.ok?await r.json():null;if(!Array.isArray(pros))throw Error("pro_players_unavailable");
 console.log(JSON.stringify(await audit(archiveFrom(process.env),keys,pros)));
})().catch(e=>{console.error(JSON.stringify({status:"dota_partner_audit_failed",reason:/^[a-z_]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={meeting,audit};
