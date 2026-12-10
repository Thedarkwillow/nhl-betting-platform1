"use strict";
// Goblin / Demon / Underdog alternate-line research for frozen V1-V4 on identical graded offers (aggregates only).
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const {buildNbaContext}=require("../src/nba-context-v4.cjs");
const X=require("../src/tier-challenger-evaluation.cjs");
const ESPN="morning/nba-espn-history-v1";
async function pool(items,n,fn){let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length)await fn(items[i++]);}));}
async function run(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 if(require("./evaluate-challenger-v4.cjs").revision(root)!=="62d35e5e7dc4b7cc")throw Error("v4_revision_changed");
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();
 const {grades,docs}=await readGrades(a,t,lookbackDays);if(!docs)throw Error("no_settlement_archive");
 const finals=finalsAsOfEachFreeze(root,grades,at,history);await attachSpecialTeams(a,finals,at);
 const ids=[...new Set(finals.filter(v=>v.sport==="NBA").map(v=>String(v.eventId)))],espn=[];
 await pool(ids,16,async id=>{const mk=await a.read(ESPN+"/done/"+id+".json",{missingOk:true});if(!mk)return;try{const k=JSON.parse(mk.toString()).key;const b=k&&await a.read(k,{missingOk:true});if(b)espn.push(JSON.parse(b.toString()));}catch{}});
 let nfl=null;
 try{const {csv}=require("./resolve-pending-participation.cjs"),seasons=[...new Set(finals.filter(v=>v.sport==="NFL").map(v=>/^(\d{4})_/.exec(String(v.eventId))?.[1]).filter(Boolean))].sort().slice(-4),snaps=[],ros=[];
  for(const y of seasons)for(const [f,into] of [["snap_counts/snap_counts_"+y+".csv",snaps],["weekly_rosters/roster_weekly_"+y+".csv",ros]]){const r=await fetch("https://github.com/nflverse/nflverse-data/releases/download/"+f,{signal:AbortSignal.timeout(60000)});if(r.status===200)into.push(...csv(Buffer.from(await r.arrayBuffer()).toString()));}
  nfl=require("../src/nfl-context-v4.cjs").buildNflContext(snaps,ros);}catch{}
 const tiers=grades.reduce((m,g)=>(m[g.platform+"|"+g.tier]=(m[g.platform+"|"+g.tier]??0)+1,m),{});
 let v5Weights={};try{v5Weights=JSON.parse(fs.readFileSync(path.join(root,"data/challenger-v5-evaluation.json"),"utf8")).development?.weights??{};}catch{}
 const out=X.evaluateTiers(grades,finals,{generatedAt:at,nba:buildNbaContext(espn),nfl,v5Weights});
 out.sources={settlementDocuments:docs,lookbackDays,officialFinals:finals.length,gradedRowsByPlatformTier:tiers,tierDenominators:require("./pregame-context-inputs.cjs").audit(grades,X.TIERS)};X.validatePublic(out);return out;
}
if(require.main===module)(async()=>{
 const target=process.argv[2];if(target!=="data/tier-challenger-research.json")throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));fs.writeFileSync(target,JSON.stringify(out)+"\n");
 const brief=Object.fromEntries(Object.entries(out.tiers).map(([k,v])=>[k,{funnel:v.funnel,rows:v.rows,slates:v.slates,alwaysHigher:v.alwaysHigher,dev:v.development&&Object.fromEntries(Object.entries(v.development.models).map(([m,s])=>[m,s&&{n:s.n,brier:s.brier,hit:s.hitRate}])),
  nhl:v.development?.bySport?.NHL&&{rows:v.development.bySport.NHL.rows,alwaysHigher:v.development.bySport.NHL.alwaysHigherRate,ci:v.development.bySport.NHL.ci95},prospective:v.prospective&&Object.fromEntries(Object.entries(v.prospective).map(([m,p])=>[m,{rows:p.rows,slates:p.slates}]))}]));
 console.log(JSON.stringify({sources:out.sources,tiers:brief}));
})().catch(e=>{const frame=String(e?.stack??"").split("\n").map(l=>/\/(src|scripts)\/([a-z0-9-]+\.cjs):(\d+)/.exec(l)).find(Boolean);
 console.error(JSON.stringify({status:"tier_research_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null,message:String(e?.message??"").replace(/[^A-Za-z0-9 _.:()'-]/g,"").slice(0,160),at:frame?frame[1]+"/"+frame[2]+":"+frame[3]:null}));process.exitCode=1;});
module.exports={run};
