"use strict";
// Runs challenger V5 (development) on identical graded forecasts: frozen V4 base plus validated layers.
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {evaluateV5,validatePublic,V5_FILES,V4_REVISION}=require("../src/challenger-v5-evaluation.cjs");
const {buildNbaContext}=require("../src/nba-context-v4.cjs");
const ESPN="morning/nba-espn-history-v1",dt=Date.parse;
const revision=(root=path.join(__dirname,".."))=>require("node:crypto").createHash("sha256").update(Buffer.concat(V5_FILES.map(f=>fs.readFileSync(path.join(root,f))))).digest("hex").slice(0,16);
async function pool(items,n,fn){let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length)await fn(items[i++]);}));}
async function run(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 if(require("./evaluate-challenger-v4.cjs").revision(root)!==V4_REVISION)throw Error("v4_revision_changed");
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();
 const {grades,docs}=await readGrades(a,t,lookbackDays);if(!docs)throw Error("no_settlement_archive");
 const finals=finalsAsOfEachFreeze(root,grades,at,history);await attachSpecialTeams(a,finals,at);
 const ids=[...new Set(finals.filter(v=>v.sport==="NBA").map(v=>String(v.eventId)))],espn=[];
 await pool(ids,16,async id=>{const mk=await a.read(ESPN+"/done/"+id+".json",{missingOk:true});if(!mk)return;try{const k=JSON.parse(mk.toString()).key;const b=k&&await a.read(k,{missingOk:true});if(b)espn.push(JSON.parse(b.toString()));}catch{}});
 const nba=buildNbaContext(espn);
 let nfl=null;
 try{const {csv}=require("./resolve-pending-participation.cjs"),seasons=[...new Set(finals.filter(v=>v.sport==="NFL").map(v=>/^(\d{4})_/.exec(String(v.eventId))?.[1]).filter(Boolean))].sort().slice(-4),snaps=[],ros=[];
  for(const y of seasons)for(const [f,into] of [["snap_counts/snap_counts_"+y+".csv",snaps],["weekly_rosters/roster_weekly_"+y+".csv",ros]]){const r=await fetch("https://github.com/nflverse/nflverse-data/releases/download/"+f,{signal:AbortSignal.timeout(60000)});if(r.status===200)into.push(...csv(Buffer.from(await r.arrayBuffer()).toString()));}
  nfl=require("../src/nfl-context-v4.cjs").buildNflContext(snaps,ros);}catch{}
 // Prospective layers: sportsbook quotes (from Dec 10) and pregame decisions (from Dec 9), all observed before games.
 // These archives start on Dec 9-10; reading only those days keeps storage requests small.
 const days=[...Array(lookbackDays+1).keys()].map(i=>dayClock(t-i*86400000).date).filter(d=>d>="2026-12-09");
 const sbDocs=[];for(const d of days)sbDocs.push(...await require("./sportsbook-precapture-prices.cjs").readDate(a,d).catch(()=>[]));
 let quotes=null;
 if(sbDocs.length){const {build}=require("./build-current-prop-identity-context.cjs"),{ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
  const ident=async(x,sport)=>(await require("./current-independent-identity.cjs").asOfIdentity(a,x,{local:()=>build(ROOT,x,{sport}).events})).events;
  const {quotes:q}=await require("./report-sportsbook-discrepancy.cjs").resolve(a,sbDocs,ident),X=require("../src/sportsbook-discrepancy-research.cjs"),by=new Map();
  for(const x of q){const k=JSON.stringify([x.sport,x.market,String(x.eventId),String(x.playerId)]);(by.get(k)??by.set(k,[]).get(k)).push(x);}
  quotes=g=>{const xs=(by.get(JSON.stringify([g.sport,g.market,String(g.eventId),String(g.playerId)]))??[]).filter(x=>dt(x.observedAt)<=dt(g.asOf));return X.consensus(xs,g.line)?.p??null;};}
 const hold=new Map();for(const d of days)for(const doc of await require("./context-holds.cjs").readHolds(a,d).catch(()=>[]))for(const x of doc.decisions){
  const k=JSON.stringify([x.platform,x.offerId,x.asOf]),o=hold.get(k);if(dt(doc.readbackAt)<dt(x.startAt)-15*60000&&(!o||dt(doc.readbackAt)>dt(o.at)))hold.set(k,{...x,at:doc.readbackAt});}
 const decisions=g=>hold.get(JSON.stringify([g.platform,g.offerId,g.asOf]))??null;
 const reg=JSON.parse(fs.readFileSync(path.join(root,"config/challenger-v5-reserve.json"),"utf8"));
 const out=evaluateV5(grades,finals,{generatedAt:at,nba,nfl,quotes,decisions,reserve:{...reg,currentRevision:revision(root)}});
 out.challenger.revision=revision(root);out.sources={settlementDocuments:docs,lookbackDays,officialFinals:finals.length,sportsbookDocs:sbDocs.length,pregameDecisions:hold.size};
 validatePublic(out);return out;
}
if(require.main===module)(async()=>{
 const target=process.argv[2];if(target!=="data/challenger-v5-evaluation.json")throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));fs.writeFileSync(target,JSON.stringify(out)+"\n");
 const d=out.development;console.log(JSON.stringify({sources:out.sources,revision:out.challenger.revision,development:d&&{cut:d.cut,fitCut:d.fitCut,rows:d.rows,weights:d.weights,models:Object.fromEntries(Object.entries(d.models).map(([k,v])=>[k,v&&{n:v.n,brier:v.brier,logLoss:v.logLoss,hit:v.hitRate}])),v5VsV4:d.v5VsV4,underdog:d.rowsWithUnderdogPrice&&{rows:d.rowsWithUnderdogPrice.rows,v5VsV4:d.rowsWithUnderdogPrice.v5VsV4}}}));
})().catch(e=>{console.error(JSON.stringify({status:"challenger_v5_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
module.exports={run,revision};
