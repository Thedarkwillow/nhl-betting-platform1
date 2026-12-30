"use strict";
// Restricted research lane: current-season NFL snap counts from the archived BDL snaps endpoint (owner-authorized
// subscription data; internal research only, never published per player). Bindings are exact: games by season, week and
// canonical home/away teams; players by normalized full name, canonical team, season and week against nflverse weekly
// rosters, unique or refused. A page's archive capture clock (observedAt) is its availability clock.
const path=require("node:path");
const {scan}=require("./bdl-history-archive.cjs"),multi=require("../src/bdl-multisport-history.cjs");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {evaluate}=require("../src/model-challenger-evaluation.cjs");
const {finalsAsOfEachFreeze}=require("./evaluate-model-challengers.cjs");
const {nflGrades,nflHistory}=require("./evaluate-nfl-participation-challengers.cjs");
const {canonicalTeam}=require("../src/team-identity-registry.cjs");
const {list,readVerified}=require("./evaluate-playing-time.cjs");
const norm=s=>String(s??"").normalize("NFKD").replace(/[̀-ͯ]/g,"").toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b/g,"").replace(/[^a-z]/g,"");
function nflverseIndex(root){
 // The shared loader verifies repository-relative paths.
 const rel=path.relative(process.cwd(),path.join(root,"research/pickfinder-public-nfl-v1/season"))||".";
 const games=new Map(),roster=new Map();
 // One file at a time: the season archive is over 1.5 GB, too much to hold parsed at once.
 for(const f of list(rel))for(const {doc:d} of readVerified([f]).docs){if(d.kind!=="nflverse_public_native_history_v1")continue;
  for(const g of d.games??[]){const k=[d.season,g.week,canonicalTeam("NFL",g.home),canonicalTeam("NFL",g.away)].join("|");games.set(k,g.gameId);}
  for(const r of d.rosters??[]){if(!r.gsisId||!r.name)continue;const k=[r.season,r.week,canonicalTeam("NFL",r.team),norm(r.name)].join("|");
   const s=roster.get(k)??new Set();s.add(r.gsisId);roster.set(k,s);}}
 if(!games.size||!roster.size)throw Error("nflverse_index_empty");
 return {games,roster};
}
async function collectSnaps(a){
 const rows=[];
 await multi.planSport("NFL",async(p,o)=>scan(a,p,{...o,visit:async(doc,e,b)=>{if(o?.visit)await o.visit(doc,e,b);
  if(p.kind!=="snaps")return;for(const x of doc.data??[])rows.push({observedAt:e.observedAt,season:x.game?.season,week:x.game?.week,
   home:x.game?.home_team?.abbreviation,away:x.game?.visitor_team?.abbreviation,team:x.team?.abbreviation,name:[x.player?.first_name,x.player?.last_name].join(" "),
   snaps:x.offense_snaps,pct:x.offense_snap_pct});}}));
 return rows;
}
function bindSnaps(rows,ix){
 const out=new Map(),reasons={},unboundGames={};const bump=k=>reasons[k]=(reasons[k]??0)+1;
 for(const r of rows){
  if(!Number.isInteger(r.snaps)||r.snaps<=0||!(r.pct>0)){bump("no_offensive_snaps");continue;}
  const gid=ix.games.get([r.season,r.week,canonicalTeam("NFL",r.home),canonicalTeam("NFL",r.away)].join("|"));if(!gid){bump("game_unbound");const k=[r.season,r.week,r.home,r.away].join("|");if(Object.keys(unboundGames).length<12||unboundGames[k])unboundGames[k]=(unboundGames[k]??0)+1;continue;}
  const c=ix.roster.get([r.season,r.week,canonicalTeam("NFL",r.team),norm(r.name)].join("|"));
  if(!c||c.size!==1){bump(c?"player_ambiguous":"player_unbound");continue;}
  const pct=r.pct>1?r.pct/100:r.pct,teamPlays=Math.round(r.snaps/pct);
  if(!(teamPlays>=r.snaps&&teamPlays<=110)){bump("inconsistent_percentage");continue;}
  out.set(gid+"|"+[...c][0],{player:r.snaps,teamPlays,season:r.season,availableAt:r.observedAt});bump("bound");
 }
 return {map:out,reasons,unboundGames};
}
async function run(a,{now=()=>new Date(),root=path.join(__dirname,"..")}={}){
 const at=now().toISOString(),snaps=await collectSnaps(a),ix=nflverseIndex(root),{map,reasons,unboundGames}=bindSnaps(snaps,ix);
 const sampleIndexKeys=[...ix.games.keys()].filter(k=>k.startsWith("2026|13|")).slice(0,6);
 const {grades,clocks,docs}=await nflGrades(a,at);if(!docs)throw Error("no_settlement_archive");
 const finals=finalsAsOfEachFreeze(root,clocks,at,nflHistory);let attached=0;
 for(const v of finals){if(v.sport!=="NFL")continue;const s=map.get(v.eventId+"|"+v.playerId);if(s){v.snaps=s;attached++;}}
 const e=evaluate(grades,finals,{generatedAt:at});
 const doc={kind:"restricted_nfl_bdl_snap_research_v1",generatedAt:at,source:"BDL NFL snaps endpoint (archived, owner-authorized subscription)",publication:"restricted; aggregate metrics only",
  bindingRule:"games: season, week, canonical home and away; players: normalized name, canonical team, season, week against nflverse rosters, unique",archivedSnapRows:snaps.length,bindings:reasons,finalsWithSnaps:attached,evaluation:e};
 const digest=await immutable(a,"morning/nfl-bdl-snap-research-v1/"+at.slice(0,16).replace(/:/g,"")+".json",Buffer.from(JSON.stringify(doc)+"\n"));
 const pick=m=>({n:m?.n,hit:m?.hitRate,brier:m?.brier});
 return {kind:"nfl_bdl_snap_research_run_v1",archivedSnapRows:snaps.length,bindings:reasons,unboundGames,sampleIndexKeys,finalsWithSnaps:attached,rows:e.rows,holdoutSlates:e.holdoutSlates,
  withSnapShare:e.coverage.withSnapShareFTN,snapShareAblation:e.ablation?.NFL?.snapShareFTNShrunk??null,
  holdout:Object.fromEntries([["champion","champion"],["coinFlip","coinFlip"],["distributionShrunk","distributionShrunk"],["snapShareBDL","snapShareFTN"],["snapShareBDLShrunk","snapShareFTNShrunk"]].map(([l,k])=>[l,pick(e.holdout[k])])),
  note:"snapShare columns reuse the source-agnostic snap challenger; here every snap is BDL current-season data",objectSha256:digest,promotionEligible:false};
}
if(require.main===module)run(archiveFrom(process.env)).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error("BDL snap research stopped safely:",/^[a-z_]+$/.test(e?.message)?e.message:"unclassified");process.exitCode=1;});
module.exports={norm,bindSnaps,nflverseIndex,run};
