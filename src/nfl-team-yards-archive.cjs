"use strict";
// Select a content-addressed published team history, not a current lineup or
// independent official outcome. Preserve the real source observation clock.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const BASE="research/pickfinder-public-nfl-v1",URL="https://github.com/nflverse/nflverse-data/releases/download/stats_team/stats_team_week_2026.csv";
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x),sha=x=>createHash("sha256").update(x).digest("hex"),dt=Date.parse;
const nonnegative=x=>Number.isSafeInteger(x)&&x>=0;
const club=t=>({LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"})[t]??t;
function verified(root,file,digest){
 const bytes=fs.readFileSync(path.join(root,file));
 if(!hash(digest)||sha(bytes)!==digest)throw Error("nfl_team_yards_digest");
 return JSON.parse(bytes);
}
function current(root,at){
 const results=path.join(root,BASE,"team-yards-results");
 if(!fs.existsSync(results))return null;
 for(const name of fs.readdirSync(results).filter(x=>/^\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort().reverse()){
  const r=JSON.parse(fs.readFileSync(path.join(results,name)));
  if(r.status!=="retained")continue;
  if(r.kind!=="nfl_team_yards_result_v1"||r.day!==name.slice(0,10)||!Number.isFinite(dt(r.observedAt))||
   ![r.claimDigest,r.archiveDigest,r.nativeDigest,r.sourceDigest].every(hash)||r.requests!==1||r.paidRequests!==0)throw Error("nfl_team_yards_receipt");
  if(dt(r.observedAt)>dt(at))continue;
  const claim=verified(root,BASE+"/team-yards-attempts/"+name,r.claimDigest),
   d=verified(root,BASE+"/team-yards/"+r.archiveDigest+".json",r.archiveDigest),
   n=verified(root,BASE+"/season/"+r.nativeDigest+".json",r.nativeDigest);
  if(claim.kind!=="nfl_team_yards_attempt_v1"||claim.day!==r.day||claim.sourceUrl!==URL||claim.nativeDigest!==r.nativeDigest||
   !/^\d+-\d+$/.test(claim.runId??"")||!(dt(claim.startedAt)<=dt(r.observedAt))||
   d.kind!=="nflverse_weekly_team_yards_v1"||d.season!==2026||d.observedAt!==r.observedAt||d.claimDigest!==r.claimDigest||
   d.nativeDigest!==r.nativeDigest||d.sourceDigest!==r.sourceDigest||d.sourceUrl!==URL||
   d.independentOfficialFinalVerified!==false||d.pregameRosterStatusVerified!==false||
   n.kind!=="nflverse_public_native_history_v1"||n.season!==2026||n.observedAt!==d.nativeObservedAt||n.observedAt!==claim.nativeObservedAt||
   !(dt(n.observedAt)<=dt(claim.startedAt))||!Array.isArray(n.games)||!Array.isArray(d.rows)||
   !Number.isSafeInteger(d.counts?.matchedFinals)||d.counts.matchedFinals<1||d.counts.matchedFinals!==r.counts?.matchedFinals||
   d.counts.eligibleFinals!==r.counts?.eligibleFinals||claim.eligibleFinals!==d.counts.eligibleFinals||
   d.rows.length!==2*d.counts.matchedFinals)throw Error("nfl_team_yards_scope");
  const games=new Map();
  for(const g of n.games){
   if(games.has(g.gameId))throw Error("nfl_team_yards_duplicate_native");
   games.set(g.gameId,g);
  }
  const pairs=new Map();
  for(const v of d.rows){
   if(!Array.isArray(v)||v.length!==5||!v.slice(3).every(nonnegative))throw Error("nfl_team_yards_stat");
   const [id,off,opp]=v,g=games.get(id);
   if(!g||g.season!==2026||g.completedScoreObserved!==true||!Number.isInteger(g.week)||g.week<1||g.week>18||
     !/^2026_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(id)||Number(id.split("_")[1])!==g.week||
     club(id.split("_")[2])!==club(g.away)||club(id.split("_")[3])!==club(g.home)||
     !(dt(g.startAt)<dt(n.observedAt))||off===opp||![club(g.away),club(g.home)].includes(off)||![club(g.away),club(g.home)].includes(opp))
     throw Error("nfl_team_yards_event");
   const a=pairs.get(id)??[];a.push(off);pairs.set(id,a);
  }
  if([...pairs.values()].some(a=>a.length!==2||new Set(a).size!==2)||pairs.size!==d.counts.matchedFinals)throw Error("nfl_team_yards_pair");
  return {native:{...n,native:true},yards:d,status:"current_receipt_verified",receipt:r.archiveDigest};
 }
 return null;
}
module.exports={current};
