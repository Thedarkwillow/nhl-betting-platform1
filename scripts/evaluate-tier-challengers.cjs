"use strict";
// Goblin / Demon / Underdog alternate-line research for frozen V1-V4 on identical graded offers (aggregates only).
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const {buildNbaContext}=require("../src/nba-context-v4.cjs");
const X=require("../src/tier-challenger-evaluation.cjs");
const {phaseTracker}=require("./evaluator-phase-diagnostics.cjs");
const ESPN="morning/nba-espn-history-v1";
async function pool(items,n,fn){let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length)await fn(items[i++]);}));}
// The V5 evaluator already projects unique NFL archive clocks, preserving
// exact date discovery. Do the same for tier prepare; the pinned grade rows
// and contents of the resulting PBP packet list remain unchanged.
async function loadPbpArchive(a,grades){
 const clocks=require("./evaluate-challenger-v5.cjs").distinctNflArchiveClocks(grades);
 return {pbp:await require("./v5-nfl-pbp-archive.cjs").load(a,clocks),distinctOfferClocks:clocks.length};
}
// Loads every input once (the only provider and archive reads of a report). Returned values are plain data, so the
// parallel jobs can pin them in one restricted snapshot.
async function loadInputs(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 if(require("./evaluate-challenger-v4.cjs").revision(root)!=="62d35e5e7dc4b7cc")throw Error("v4_revision_changed");
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();
 const phase=phaseTracker("tier_prepare");let done=phase("read_grades");
 const {grades,docs,copies}=await readGrades(a,t,lookbackDays);if(!docs)throw Error("no_settlement_archive");done({grades:grades.length,documents:docs,copiesDropped:copies});
 done=phase("historical_finals");const finals=finalsAsOfEachFreeze(root,grades,at,history);done({finals:finals.length});
 done=phase("special_teams");await attachSpecialTeams(a,finals,at);done({finals:finals.length});
 done=phase("nba_archives");const ids=[...new Set(finals.filter(v=>v.sport==="NBA").map(v=>String(v.eventId)))],espn=[];
 await pool(ids,16,async id=>{const mk=await a.read(ESPN+"/done/"+id+".json",{missingOk:true});if(!mk)return;try{const k=JSON.parse(mk.toString()).key;const b=k&&await a.read(k,{missingOk:true});if(b)espn.push(JSON.parse(b.toString()));}catch{}});
 done({events:ids.length,documents:espn.length});done=phase("nfl_context");let nflSnaps=null,nflRosters=null;
 try{const {csv}=require("./resolve-pending-participation.cjs"),seasons=[...new Set(finals.filter(v=>v.sport==="NFL").map(v=>/^(\d{4})_/.exec(String(v.eventId))?.[1]).filter(Boolean))].sort().slice(-4),snaps=[],ros=[];
  for(const y of seasons)for(const [f,into] of [["snap_counts/snap_counts_"+y+".csv",snaps],["weekly_rosters/roster_weekly_"+y+".csv",ros]]){const r=await fetch("https://github.com/nflverse/nflverse-data/releases/download/"+f,{signal:AbortSignal.timeout(60000)});if(r.status===200)into.push(...csv(Buffer.from(await r.arrayBuffer()).toString()));}
  nflSnaps=snaps;nflRosters=ros;}catch{}
 done();done=phase("tier_denominators");const tiers=grades.reduce((m,g)=>(m[g.platform+"|"+g.tier]=(m[g.platform+"|"+g.tier]??0)+1,m),{});
 let v5Weights={};try{v5Weights=JSON.parse(fs.readFileSync(path.join(root,"data/challenger-v5-evaluation.json"),"utf8")).development?.weights??{};}catch{}
 const sources={settlementDocuments:docs,lookbackDays,officialFinals:finals.length,gradedRowsByPlatformTier:tiers,tierDenominators:require("./pregame-context-inputs.cjs").audit(grades,X.TIERS)};
 done();done=phase("nfl_play_by_play");const {pbp,distinctOfferClocks}=await loadPbpArchive(a,grades);sources.nflPbp=pbp.diagnostics;
 done({distinctOfferClocks,targetDates:pbp.diagnostics.targetDates,packets:pbp.diagnostics.packets,unreadable:pbp.diagnostics.unreadable,bytes:pbp.diagnostics.bytes});done=phase("nba_tracking");const tracking=await require("./v5-nba-tracking-archive.cjs").load(a,grades,at);sources.nbaTracking=tracking.diagnostics;
 done();return {header:{generatedAt:at,lookbackDays,v5Weights,sources,nflPbp:pbp.packets,nbaTracking:tracking.packets},grades,finals,espn,nflSnaps,nflRosters};
}
// Evaluation options from loaded inputs (contexts are rebuilt deterministically from the pinned data in every job).
function evalOptions(input){
 let nfl=null;if(input.nflSnaps&&input.nflRosters){try{nfl=require("../src/nfl-context-v4.cjs").buildNflContext(input.nflSnaps,input.nflRosters);}catch{}}
 return {generatedAt:input.header.generatedAt,nba:buildNbaContext(input.espn),nfl,nflPbp:require("../src/v5-nfl-pbp-context.cjs").lookup(input.header.nflPbp??[]),nbaTracking:require("../src/v5-nba-tracking-context.cjs").lookup(input.header.nbaTracking??[]),v5Weights:input.header.v5Weights};
}
function finish(out,input){out.sources=input.header.sources;X.validatePublic(out);return out;}
// Serial report (local use and the parity check); the workflow runs the parallel parts.
async function run(a,opts={}){
 const input=await loadInputs(a,opts);
 return finish(X.evaluateTiers(input.grades,input.finals,evalOptions(input)),input);
}
// ---- Parallel workflow modes (tier-challenger-research.yml) ----
const S=require("../src/tier-input-snapshot.cjs"),P=require("../src/tier-challenger-parts.cjs");
const SNAP_PREFIX="morning/tier-challenger-inputs-v1";
const log=x=>console.error(JSON.stringify(x));
// Every job must run the same code revision and as-of cutoff as the job that pinned the inputs.
async function loadPinned(a,manifestKey,digest,{generatedAt=null,codeRevision=null}={}){
 let t=Date.now();const {bytes}=await S.readSnapshot(a,manifestKey,digest);
 log({stage:"snapshot_digest_verified",seconds:Math.round((Date.now()-t)/1000),bytes:bytes.length});
 t=Date.now();const input=await S.decodeSnapshot(bytes,{onStats:stats=>log({stage:"snapshot_decode",seconds:Math.round((Date.now()-t)/1000),...stats})});
 if(generatedAt!==null&&input.header.generatedAt!==generatedAt)throw Error("tier_snapshot_cutoff_mismatch");
 if(codeRevision!==null&&(input.header.codeRevision??null)!==codeRevision)throw Error("tier_snapshot_code_revision_mismatch");
 log({stage:"snapshot_read",seconds:Math.round((Date.now()-t)/1000),bytes:bytes.length,counts:Object.fromEntries(S.SECTIONS.map(k=>[k,input[k]?.length??null]))});
 return input;
}
async function prepare(a,{runKey,now,codeRevision=null}={}){
 if(!/^[0-9]+-[0-9]+$/.test(String(runKey)))throw Error("invalid_run_key");
 let t=Date.now();const input=await loadInputs(a,{now});input.header.codeRevision=codeRevision;log({stage:"load_inputs",seconds:Math.round((Date.now()-t)/1000)});
 t=Date.now();const gz=await S.encodeSnapshot(input);log({stage:"encode",seconds:Math.round((Date.now()-t)/1000),bytes:gz.length});
 const date=input.header.generatedAt.slice(0,10);
 t=Date.now();const w=await S.writeSnapshot(a,SNAP_PREFIX+"/"+date+"/"+runKey,gz,{immutable});log({stage:"write",seconds:Math.round((Date.now()-t)/1000),chunks:w.chunks});
 // The workers recompute the digest from the archived bytes; this readback checks the write itself.
 t=Date.now();await S.readSnapshot(a,w.manifestKey,w.digest);log({stage:"readback",seconds:Math.round((Date.now()-t)/1000)});
 return {manifestKey:w.manifestKey,digest:w.digest,bytes:w.bytes,chunks:w.chunks,generatedAt:input.header.generatedAt,codeRevision,sources:input.header.sources};
}
function runPart(input,tier,phase,digest){
 const stages=[],o=evalOptions(input);
 const p=P.part(tier,phase,input.grades,input.finals,o,digest,{onStage:x=>{stages.push(x);log({stage:"score",...x});}});
 return {...p,stages};
}
// Parity on a real historical sample: one sport's grades and finals from the pinned snapshot, serial report vs the
// merged parallel parts, deep equality required and at least one fitted (scored) model row. Smallest sport first.
function paritySample(input){
 const tierSports=new Map();
 for(const g of input.grades)for(const tier of P.TIERS)if(g&&X.TIERS[tier](g)&&["higher","lower"].includes(g.outcome))(tierSports.get(g.sport)??tierSports.set(g.sport,new Set()).get(g.sport)).add(tier);
 const finalsBy=input.finals.reduce((m,v)=>(m[v.sport]=(m[v.sport]??0)+1,m),{});
 return [...tierSports].filter(([,t])=>t.size>=2).map(([s])=>s).sort((x,y)=>(finalsBy[x]??0)-(finalsBy[y]??0)||x.localeCompare(y));
}
function parity(input,digest,{sports=paritySample(input),maxSports=2}={}){
 const o=evalOptions(input),tried=[];
 for(const sport of sports.slice(0,maxSports)){
  const grades=input.grades.filter(g=>g?.sport===sport),finals=input.finals.filter(v=>v?.sport===sport),t=Date.now();
  const serial=X.evaluateTiers(grades,finals,o);
  const merged=P.merge(P.UNITS.map(u=>P.part(u.tier,u.phase,grades,finals,o,digest)),digest);
  const identical=JSON.stringify(serial)===JSON.stringify(merged);
  const scored=Object.values(serial.tiers).reduce((n,t)=>n+["v1","v2","v3","v4"].reduce((k,m)=>k+(t.development?.models?.[m]?.n??0)+(t.prospective?.[m]?.metrics?.n??0),0),0);
  const r={sport,identical,scoredModelRows:scored,tierRows:Object.fromEntries(Object.entries(serial.tiers).map(([k,v])=>[k,v.rows])),seconds:Math.round((Date.now()-t)/1000)};
  tried.push(r);log({stage:"parity",...r});
  if(!identical)return {status:"parity_mismatch",inputDigest:digest,tried};
  if(scored>0)return {status:"identical",inputDigest:digest,tried};
 }
 return {status:"parity_sample_unscored",inputDigest:digest,tried};
}
const pin=meta=>({generatedAt:meta.generatedAt,codeRevision:process.env.GITHUB_SHA??null});
function readJson(f){return JSON.parse(fs.readFileSync(f,"utf8"));}
function mergeFiles(meta,partFiles,parityFile,{codeRevision=null}={}){
 if(codeRevision!==null&&meta.codeRevision!==codeRevision)throw Error("tier_parts_code_revision_mismatch");
 const pv=readJson(parityFile);
 if(pv?.status!=="identical"||pv.inputDigest!==meta.digest)throw Error("parity_not_verified");
 const parts=partFiles.map(readJson).map(({stages,...p})=>p);
 const out=P.merge(parts,meta.digest);
 if(out.generatedAt!==meta.generatedAt)throw Error("tier_parts_cutoff_mismatch");
 // The original full sources block from the single load.
 out.sources=meta.sources;X.validatePublic(out);
 return out;
}
function brief(out){
 return Object.fromEntries(Object.entries(out.tiers).map(([k,v])=>[k,{funnel:v.funnel,rows:v.rows,slates:v.slates,alwaysHigher:v.alwaysHigher,dev:v.development&&Object.fromEntries(Object.entries(v.development.models).map(([m,s])=>[m,s&&{n:s.n,brier:s.brier,hit:s.hitRate}])),
  nhl:v.development?.bySport?.NHL&&{rows:v.development.bySport.NHL.rows,alwaysHigher:v.development.bySport.NHL.alwaysHigherRate,ci:v.development.bySport.NHL.ci95},prospective:v.prospective&&Object.fromEntries(Object.entries(v.prospective).map(([m,p])=>[m,{rows:p.rows,slates:p.slates}]))}]));
}
const REPORT="data/tier-challenger-research.json";
if(require.main===module)(async()=>{
 const [mode,...args]=process.argv.slice(2);
 if(mode===REPORT){const out=await run(archiveFrom(process.env));fs.writeFileSync(REPORT,JSON.stringify(out)+"\n");console.log(JSON.stringify({sources:out.sources,tiers:brief(out)}));return;}
 if(mode==="prepare"){const [file]=args;if(!/^[a-z0-9-]+\.json$/.test(file??""))throw Error("invalid_output");
  const meta=await prepare(archiveFrom(process.env),{runKey:process.env.GITHUB_RUN_ID+"-"+process.env.GITHUB_RUN_ATTEMPT,codeRevision:process.env.GITHUB_SHA??null});
  fs.writeFileSync(file,JSON.stringify(meta)+"\n");console.log(JSON.stringify({digest:meta.digest,bytes:meta.bytes,chunks:meta.chunks,generatedAt:meta.generatedAt}));return;}
 if(mode==="part"){const [metaFile,tier,phase,file]=args;if(!/^[a-z0-9-]+\.json$/.test(file??""))throw Error("invalid_output");
  const meta=readJson(metaFile),input=await loadPinned(archiveFrom(process.env),meta.manifestKey,meta.digest,pin(meta));
  const p=runPart(input,tier,phase,meta.digest);fs.writeFileSync(file,JSON.stringify(p)+"\n");
  console.log(JSON.stringify({tier,phase,rows:p.result.rows,stages:p.stages}));return;}
 if(mode==="parity"){const [metaFile,file]=args;if(!/^[a-z0-9-]+\.json$/.test(file??""))throw Error("invalid_output");
  const meta=readJson(metaFile),input=await loadPinned(archiveFrom(process.env),meta.manifestKey,meta.digest,pin(meta));
  const v=parity(input,meta.digest);fs.writeFileSync(file,JSON.stringify(v)+"\n");console.log(JSON.stringify(v));
  if(v.status!=="identical")throw Error(v.status);return;}
 if(mode==="merge"){const [metaFile,parityFile,...rest]=args,target=rest.pop();if(target!==REPORT)throw Error("invalid_output");
  const out=mergeFiles(readJson(metaFile),rest,parityFile,{codeRevision:process.env.GITHUB_SHA??null});fs.writeFileSync(REPORT,JSON.stringify(out)+"\n");
  console.log(JSON.stringify({sources:out.sources,tiers:brief(out)}));return;}
 throw Error("invalid_mode");
})().catch(e=>{const frame=String(e?.stack??"").split("\n").map(l=>/\/(src|scripts)\/([a-z0-9-]+\.cjs):(\d+)/.exec(l)).find(Boolean);
 console.error(JSON.stringify({status:"tier_research_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null,message:String(e?.message??"").replace(/[^A-Za-z0-9 _.:()'-]/g,"").slice(0,160),at:frame?frame[1]+"/"+frame[2]+":"+frame[3]:null}));process.exitCode=1;});
module.exports={run,loadInputs,loadPbpArchive,evalOptions,finish,prepare,loadPinned,runPart,paritySample,parity,mergeFiles,SNAP_PREFIX};

