"use strict";
// Runs challenger V5 (development) on identical graded forecasts: frozen V4 base plus validated layers.
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {evaluateV5,validatePublic,V5_FILES,V4_REVISION}=require("../src/challenger-v5-evaluation.cjs");
const {buildNbaContext}=require("../src/nba-context-v4.cjs");
const {phaseTracker,memoizeMappedRows}=require("./evaluator-phase-diagnostics.cjs");
const {withoutAblation}=require("../src/ablation-skip.cjs");
const ESPN="morning/nba-espn-history-v1",dt=Date.parse;
const revision=(root=path.join(__dirname,".."))=>require("node:crypto").createHash("sha256").update(Buffer.concat(V5_FILES.map(f=>fs.readFileSync(path.join(root,f))))).digest("hex").slice(0,16);
// PBP archive date discovery uses only sport and parsed asOf. Keep
// the complete grade rows for scoring, and do not change the shared reader.
function distinctNflArchiveClocks(rows){
 const clocks=new Map();
 for(const r of rows)if(r.sport==="NFL"){const t=dt(r.asOf);if(Number.isFinite(t)&&!clocks.has(t))clocks.set(t,{sport:"NFL",asOf:r.asOf});}
 return [...clocks.values()];
}
async function pool(items,n,fn){let i=0;await Promise.all(Array.from({length:n},async()=>{while(i<items.length)await fn(items[i++]);}));}
const ALIAS={GS:"GSW",NY:"NYK",NO:"NOP",SA:"SAS",UTAH:"UTA",WSH:"WAS",PHO:"PHX",BRK:"BKN",NOR:"NOP"};
const tcode=x=>ALIAS[String(x??"").toUpperCase()]??String(x??"").toUpperCase();
async function nbaPregameAvailability(a,grades,finals){
 const N=require("../src/nba-official-injury-report.cjs"),L=require("../src/v5-injury-layers.cjs"),TA=require("../src/teammate-absence.cjs");
 const {execFileSync}=require("node:child_process"),os=require("node:os");
 const nba=grades.filter(g=>g.sport==="NBA"&&g.tier==="standard"&&["higher","lower"].includes(g.outcome));
 const starts=[...new Set(nba.map(g=>g.startAt))].sort().slice(-80),byStart=new Map(),cache=new Map();let requests=0,found=0;
 for(const st of starts){for(const url of N.candidates(dt(st)-30*60000,8)){
   if(cache.has(url)){if(cache.get(url)){byStart.set(st,cache.get(url));break;}continue;}
   if(requests>=300)break;requests++;
   const r=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(20000)}).catch(()=>null);
   if(!r||!r.ok){cache.set(url,null);continue;}
   const b=Buffer.from(await r.arrayBuffer());if(b.subarray(0,4).toString()!=="%PDF"){cache.set(url,null);continue;}
   const f=path.join(os.tmpdir(),"v5-nba-"+requests+".pdf");fs.writeFileSync(f,b);
   try{const p=N.parse(execFileSync("pdftotext",["-layout",f,"-"],{encoding:"utf8",timeout:30000,maxBuffer:16e6}));cache.set(url,p);byStart.set(st,p);found++;}catch{cache.set(url,null);}
   break;}}
 // Names -> IDs from the independent identity rosters of each game date.
 const {build}=require("./build-current-prop-identity-context.cjs"),{ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
 const idx=new Map();
 for(const st of byStart.keys()){const at=new Date(dt(st)-3*3600000).toISOString();let evs=[];try{evs=build(ROOT,at,{sport:"NBA"}).events??[];}catch{}
  const m=new Map();for(const e of evs)for(const p of e.roster??[]){const k=tcode(p.team)+"|"+L.norm(p.name);const s=m.get(k)??m.set(k,new Set()).get(k);s.add(String(p.playerId));}idx.set(st,m);}
 // Fallback identity only (never availability): verified official NBA final-history rows captured before the game.
 const fb=new Map();
 try{const dir=path.join(ROOT,"research/pickfinder-public-validation-v1/nba-final-history");
  for(const f of fs.readdirSync(dir)){if(!/^[a-f0-9]{64}\.json$/.test(f))continue;let d;try{d=JSON.parse(fs.readFileSync(path.join(dir,f)));}catch{continue;}
   if(d?.kind!=="nba_official_web_final_history_v1")continue;const t=dt(d.capturedAt);if(!Number.isFinite(t))continue;
   for(const p of d.rows??[]){if(p.identityVerified!==true||!Number.isSafeInteger(p.playerId)||!p.player||!p.team)continue;
    const k=tcode(p.team)+"|"+L.norm(p.player),m=fb.get(k)??fb.set(k,new Map()).get(k),id=String(p.playerId);if(!m.has(id)||m.get(id)>t)m.set(id,t);}}}catch{}
 const flip=n=>{const m=/^([^,]+),\s*(.+)$/.exec(String(n??""));return m?m[2]+" "+m[1]:n;};
 const mapSrc={roster:0,finalHistory:0};
 const idOf=(st,team,name,count=false)=>{for(const n of [name,flip(name)]){const s=idx.get(st)?.get(tcode(team)+"|"+L.norm(n));if(s?.size===1){if(count)mapSrc.roster++;return [...s][0];}}
  for(const n of [name,flip(name)]){const m=fb.get(tcode(team)+"|"+L.norm(n));if(!m)continue;const ids=[...m].filter(([,t])=>t<dt(st)).map(([id])=>id);if(ids.length===1){if(count)mapSrc.finalHistory++;return ids[0];}}
  return null;};
 const mappedRows=memoizeMappedRows((st,rep)=>rep.rows.map(x=>({...x,team:tcode(x.team),id:idOf(st,x.team,x.name)})).filter(x=>x.id));
 const injuryFor=g=>{if(g.sport!=="NBA")return null;const rep=byStart.get(g.startAt);if(!rep)return null;
  const T=tcode(g.team),O=tcode(g.opponent);if(rep.notSubmitted.includes(T))return null;
  const rows=mappedRows(g.startAt,rep);
  const self=rows.find(x=>x.id===String(g.playerId)&&x.team===T);
  return {selfOut:!!self&&/^out$/i.test(self.status),teammatesOut:rows.filter(x=>x.team===T&&x.id!==String(g.playerId)&&/^out$/i.test(x.status)).map(x=>x.id),
   teammatesQuestionable:rows.filter(x=>x.team===T&&x.id!==String(g.playerId)&&/^(questionable|doubtful)$/i.test(x.status)).map(x=>({id:x.id,status:x.status})),
   opponentOut:rows.filter(x=>x.team===O&&/^out$/i.test(x.status)).map(x=>x.id)};};
 // Empirical status -> missed-game pairs: listed players vs the official box of their team's game.
 const ix=TA.index(finals.filter(v=>v.sport==="NBA")),statusPairs=[];
 for(const [st,rep] of byStart)for(const x of rep.rows){const id=idOf(st,x.team,x.name);if(!id)continue;const tg=ix.teamGames.get(tcode(x.team));if(!tg)continue;
  const ev=[...tg].find(([,s])=>Math.abs(dt(s)-dt(st))<=12*3600000);if(!ev)continue;statusPairs.push({status:x.status,appeared:!!ix.appear.get(id+"|"+tcode(x.team))?.has(ev[0]),startAt:ev[1]});}
 let listed=0,mapped=0;for(const [st,rep] of byStart)for(const x of rep.rows){listed++;if(idOf(st,x.team,x.name,true))mapped++;}
 const rosterSizes=[...idx.values()].map(m=>m.size);
 return {injuryFor,statusPairs,officialReports:{gameTimes:starts.length,reportsFound:found,requests,listedPlayers:listed,mappedToIds:mapped,mappedBy:mapSrc,rosterKeysPerDate:rosterSizes,statusPairs:statusPairs.length}};
}
// evaluateV5 discards V4's ablation table, so the refits that only fill it are skipped. Probabilities are unchanged.
const evaluateReport=(grades,finals,options,{skipDiscarded=true}={})=>withoutAblation(skipDiscarded?["v4"]:[],()=>evaluateV5(grades,finals,options));
async function run(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 if(require("./evaluate-challenger-v4.cjs").revision(root)!==V4_REVISION)throw Error("v4_revision_changed");
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();
 const phase=phaseTracker("v5");
 let done=phase("read_grades");
 const {grades,docs,copies}=await readGrades(a,t,lookbackDays);if(!docs)throw Error("no_settlement_archive");done({grades:grades.length,documents:docs,copiesDropped:copies});
 done=phase("historical_finals");const finals=finalsAsOfEachFreeze(root,grades,at,history);done({finals:finals.length});
 done=phase("special_teams");await attachSpecialTeams(a,finals,at);done({finals:finals.length});
 done=phase("nba_archives");
 const ids=[...new Set(finals.filter(v=>v.sport==="NBA").map(v=>String(v.eventId)))],espn=[];
 await pool(ids,16,async id=>{const mk=await a.read(ESPN+"/done/"+id+".json",{missingOk:true});if(!mk)return;try{const k=JSON.parse(mk.toString()).key;const b=k&&await a.read(k,{missingOk:true});if(b)espn.push(JSON.parse(b.toString()));}catch{}});
 const nba=buildNbaContext(espn);done({events:ids.length,documents:espn.length});
 done=phase("nfl_context");let nfl=null;
 try{const {csv}=require("./resolve-pending-participation.cjs"),seasons=[...new Set(finals.filter(v=>v.sport==="NFL").map(v=>/^(\d{4})_/.exec(String(v.eventId))?.[1]).filter(Boolean))].sort().slice(-4),snaps=[],ros=[];
  for(const y of seasons)for(const [f,into] of [["snap_counts/snap_counts_"+y+".csv",snaps],["weekly_rosters/roster_weekly_"+y+".csv",ros]]){const r=await fetch("https://github.com/nflverse/nflverse-data/releases/download/"+f,{signal:AbortSignal.timeout(60000)});if(r.status===200)into.push(...csv(Buffer.from(await r.arrayBuffer()).toString()));}
  nfl=require("../src/nfl-context-v4.cjs").buildNflContext(snaps,ros);}catch{}
 done();
 done=phase("sportsbook_archive");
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
 done({documents:sbDocs.length});done=phase("pregame_holds");
 const hold=new Map();for(const d of days)for(const doc of await require("./context-holds.cjs").readHolds(a,d).catch(()=>[]))for(const x of doc.decisions){
  const k=JSON.stringify([x.platform,x.offerId,x.asOf]),o=hold.get(k);if(dt(doc.readbackAt)<dt(x.startAt)-15*60000&&(!o||dt(doc.readbackAt)>dt(o.at)))hold.set(k,{...x,at:doc.readbackAt});}
 done({decisions:hold.size});
 const decisions=g=>hold.get(JSON.stringify([g.platform,g.offerId,g.asOf]))??null;
 // Official NBA injury reports read before tip-off (strictly pregame), mapped to player IDs through the independent
 // identity rosters of that date. Box scores are not used to decide target-game availability.
 done=phase("nba_pregame_availability");const {injuryFor,statusPairs,officialReports}=await nbaPregameAvailability(a,grades,finals);done({statusPairs:statusPairs.length,reports:officialReports.reportsFound});
 const reg=JSON.parse(fs.readFileSync(path.join(root,"config/challenger-v5-reserve.json"),"utf8"));
 done=phase("propline_context");const propLine=await require("./v5-propline-context.cjs").lookup(a,grades);
 done();done=phase("nfl_play_by_play");const pbpClocks=distinctNflArchiveClocks(grades);
 const pbp=await require("./v5-nfl-pbp-archive.cjs").load(a,pbpClocks);
 done({distinctOfferClocks:pbpClocks.length,targetDates:pbp.diagnostics.targetDates,packets:pbp.diagnostics.packets,unreadable:pbp.diagnostics.unreadable,bytes:pbp.diagnostics.bytes});done=phase("nba_tracking");const nbaTracking=await require("./v5-nba-tracking-archive.cjs").load(a,grades,at);
 done();done=phase("fit_and_evaluate");const out=evaluateReport(grades,finals,{propLineQuotes:propLine.forOffer,generatedAt:at,nba,nfl,nflPbp:pbp.forOffer,nbaTracking:nbaTracking.forOffer,quotes,decisions,injuryFor,statusPairs,reserve:{...reg,currentRevision:revision(root)}});
 out.challenger.revision=revision(root);out.sources={settlementDocuments:docs,lookbackDays,officialFinals:finals.length,sportsbookDocs:sbDocs.length,pregameDecisions:hold.size,officialNbaReports:officialReports,propLineConsensus:propLine.diagnostics,nflPbp:pbp.diagnostics,nbaTracking:nbaTracking.diagnostics};
 validatePublic(out);done();return out;
}
if(require.main===module)(async()=>{
 const target=process.argv[2];if(target!=="data/challenger-v5-evaluation.json")throw Error("invalid_output");
 const out=await run(archiveFrom(process.env));fs.writeFileSync(target,JSON.stringify(out)+"\n");
 const d=out.development;console.log(JSON.stringify({sources:out.sources,revision:out.challenger.revision,development:d&&{cut:d.cut,fitCut:d.fitCut,rows:d.rows,weights:d.weights,models:Object.fromEntries(Object.entries(d.models).map(([k,v])=>[k,v&&{n:v.n,brier:v.brier,logLoss:v.logLoss,hit:v.hitRate}])),v5VsV4:d.v5VsV4,injuryLayers:d.injuryLayers,underdog:d.rowsWithUnderdogPrice&&{rows:d.rowsWithUnderdogPrice.rows,v5VsV4:d.rowsWithUnderdogPrice.v5VsV4}}}));
})().catch(e=>{const fr=String(e?.stack??"").split("\n").map(l=>/\/(src|scripts)\/([a-z0-9-]+\.cjs):(\d+)/.exec(l)).filter(Boolean).slice(0,3).map(f=>f[1]+"/"+f[2]+":"+f[3]);
 console.error(JSON.stringify({status:"challenger_v5_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null,at:fr}));process.exitCode=1;});
module.exports={run,revision,evaluateReport,distinctNflArchiveClocks};

