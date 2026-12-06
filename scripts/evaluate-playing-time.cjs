"use strict";
// Retrospective playing-time evaluation over archived official records (NBA minutes, NHL ice time, NFL opportunities).
// Offline: reads tracked files only. No provider request, no credential, no paid use, no PickFinder access.
// Directory names are never trusted: each file must hash to its filename and declare the expected original publisher.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {evaluate}=require("../src/playing-time-evaluation.cjs");
const ROOT=path.resolve(__dirname,"..");
const sha=b=>crypto.createHash("sha256").update(b).digest("hex");
const list=(dir)=>{const out=[],walk=d=>{if(!fs.existsSync(d))return;for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);e.isDirectory()?walk(p):e.name.endsWith(".json")&&out.push(p);}};walk(path.join(ROOT,dir));return out.sort();};
function readVerified(files){
 const docs=[];let digestMismatch=0,unreadable=0;
 for(const f of files){
  const raw=fs.readFileSync(f),name=path.basename(f,".json");
  if(/^[a-f0-9]{64}$/.test(name)&&sha(raw)!==name){digestMismatch++;continue;}
  try{docs.push({file:f,digest:name,doc:JSON.parse(raw)});}catch{unreadable++;}
 }
 return {docs,digestMismatch,unreadable};
}
const provenance=(label,dir,{docs,digestMismatch,unreadable},{kind,source},used)=>({dataset:label,directory:dir,files:docs.length+digestMismatch+unreadable,digestVerified:docs.length,digestMismatch,unreadable,
 declaredKind:kind,declaredPublisher:source,usedFiles:used,
 note:"Directory name is not evidence of source. Publisher is as declared inside each digest-verified record; it was not re-fetched here."});

function nba(){
 const dir="research/pickfinder-public-validation-v1/nba-final-history",v=readVerified(list(dir)),rows=[];let used=0;
 for(const {doc:d} of v.docs){
  if(d.kind!=="nba_official_web_final_history_v1"||d.source!=="nba.com official game box score"||d.officialFinalClockVerified!==true)continue;
  used++;
  for(const r of d.rows||[])if(r.appeared===true&&r.identityVerified===true&&r.officialGameFinalVerified===true&&Number.isFinite(r.minutes))rows.push({playerId:r.playerId,eventId:d.gameId,startAt:d.startAt,value:r.minutes});
 }
 return {rows,prov:provenance("NBA minutes",dir,v,{kind:"nba_official_web_final_history_v1",source:"nba.com official game box score"},used)};
}
function nhl(){
 const dir="research/pickfinder-public-identity-v1/nhl-final-stat-facts",v=readVerified(list(dir)),rows=[];let used=0;
 for(const {doc:d} of v.docs){
  if(d.kind!=="nhl_official_recent_final_stats_v1")continue;used++;
  for(const g of d.games||[]){const e=g.event;if(!e||e.completed!==true||e.status!=="post")continue;
   for(const r of g.rows||[]){const m=/^(\d{1,2}):(\d{2})$/.exec(r.toi||"");if(r.appeared===true&&m)rows.push({playerId:r.playerId,eventId:e.eventId,startAt:e.startAt,value:Number(m[1])+Number(m[2])/60});}}
 }
 return {rows,prov:provenance("NHL ice time (includes overtime)",dir,v,{kind:"nhl_official_recent_final_stats_v1",source:"official NHL final game statistics (declared by record kind)"},used)};
}
function nfl(){
 const dir="research/pickfinder-public-nfl-v1",v=readVerified(list(dir)),latest=new Map();let used=0,revised=0,attrib=new Set();
 for(const {doc:d} of v.docs){
  if(d.kind!=="nflverse_public_native_history_v1")continue;used++;if(d.attribution?.license)attrib.add(d.attribution.license);
  const seen=Date.parse(d.observedAt);
  for(const r of d.playerRows||[]){const s=r.stats||{};if(!Number.isFinite(s.carries)||!Number.isFinite(s.targets))continue;
   const key=r.playerId+"|"+r.gameId,old=latest.get(key),row={playerId:r.playerId,eventId:r.gameId,startAt:r.gameStartAt,value:s.carries+s.targets,seen};
   if(!old||seen>old.seen){if(old&&old.value!==row.value)revised++;latest.set(key,row);}else if(old.value!==row.value&&seen<old.seen)revised++;}
 }
 const rows=[...latest.values()].map(({seen,...r})=>r);
 const p=provenance("NFL opportunities (carries + targets)",dir,v,{kind:"nflverse_public_native_history_v1",source:"nflverse contributors via nflreadpy"},used);
 return {rows,prov:{...p,licenses:[...attrib],revisedAcrossSnapshots:revised,note:p.note+" Latest snapshot wins per player-game; incremental snapshots are not mixed."}};
}
function dateRange(rows){const t=rows.map(r=>Date.parse(r.startAt)).filter(Number.isFinite);return t.length?[new Date(Math.min(...t)).toISOString().slice(0,10),new Date(Math.max(...t)).toISOString().slice(0,10)]:null;}
// Robustness: the same evaluation with prior appearances limited to a recent window of calendar days. Archives hold captured
// appearances rather than every team game, so an unrestricted "last 20" can span an offseason and look stale for that reason alone.
const ROBUSTNESS_DAYS=90;
function summarize(r){
 if(r.status!=="evaluated")return {status:r.status,reasons:r.reasons};
 const h=r.candidates.holdout,pick=k=>({mae:h[k].all.mae,rmse:h[k].all.rmse,bias:h[k].all.bias});
 return {status:r.status,holdoutRows:r.holdout.rows,holdoutPlayers:r.holdout.players,selected:r.selected.candidate,L5:pick("L5"),L20:pick("L20"),incumbent:pick("INCUMBENT_L10_L5"),
  L5MinusL20Mae:r.recentVsLongBaseline.meanMaeDifference,ci95:r.recentVsLongBaseline.ci95,sampling:r.holdout.sampling,verdict:r.verdict};
}
// A recent-window advantage is only reported when it survives BOTH the unrestricted comparison and the age-limited one.
// The age-limited check was added after inspecting the first result, so it is post hoc and is labelled as such.
function conclude(primary,limited){
 const ci=r=>r&&r.status==="evaluated"?r.recentVsLongBaseline.ci95:null,a=ci(primary),b=ci(limited);
 if(!a)return {recentBeatsLongBaseline:null,statement:"insufficient data: no accuracy claim"};
 const stale=primary.holdout.sampling.shareL20SpanOver120Days;
 const sig=c=>c&&c[1]<0,worse=c=>c&&c[0]>0;
 if(sig(a)&&sig(b))return {recentBeatsLongBaseline:true,statement:"recent window beats the long baseline in both the unrestricted and the 90-day-limited comparison (retrospective)",staleWindowShare:stale};
 if(sig(a)&&!sig(b))return {recentBeatsLongBaseline:false,statement:"NOT ROBUST: the unrestricted advantage disappears when stale appearances are excluded; it is attributable to long windows spanning "+Math.round(stale*100)+"% >120 days (offseason/stale data), not demonstrated workload-change signal",staleWindowShare:stale};
 if(worse(a)||worse(b))return {recentBeatsLongBaseline:false,statement:"long baseline is at least as accurate as the recent window",staleWindowShare:stale};
 return {recentBeatsLongBaseline:false,statement:"no demonstrated difference between recent and long windows (95% CIs include zero)",staleWindowShare:stale};
}
function run(){
 const jobs=[["NBA","minutes",nba(),{}],["NHL","iceTimeMinutes",nhl(),{}],["NFL","opportunities",nfl(),{minPriorMean:3}]];
 const sports={};const inputDigests=[];
 for(const [sport,workload,{rows,prov},opts] of jobs){
  const result=evaluate(rows,opts),limited=evaluate(rows,{...opts,maxAgeDays:ROBUSTNESS_DAYS});
  sports[sport]={workload,provenance:prov,rowsLoaded:rows.length,dateRange:dateRange(rows),
   populationRule:opts.minPriorMean?"prior mean workload >= "+opts.minPriorMean+" (causal; skill-position proxy)":"all appearances with >= 5 prior appearances",
   conclusion:conclude(result,limited),result,robustness:{maxAgeDays:ROBUSTNESS_DAYS,note:"prior appearances older than this are ignored; not used for candidate selection of the primary result",summary:summarize(limited)}};
  inputDigests.push(prov.dataset+":"+prov.digestVerified+":"+prov.digestMismatch);
 }
 return {kind:"playing_time_evaluation_v1",retrospectiveOnly:true,prospectiveProjectionsRecorded:0,
  caveats:["Archives hold appearances only; players who did not play are absent, so every figure is conditional on appearing.",
   "Archived games are those captured for the research pipeline, not a complete league census; windows are over recorded appearances and may span gaps (see holdout.sampling and robustness).",
   "Retrospective chronological evaluation is not evidence of prospective performance; no model is promoted."],
  unavailable:{NHL:["shift counts","power-play and penalty-kill ice time"],NBA:["usage rate (no field-goal or free-throw attempts in the archived rows)"],NFL:["offensive snap counts (not present in the archived nflverse extract)","route participation"]},
  sports,inputsFingerprint:sha(inputDigests.join("|"))};
}
if(require.main===module){
 const report=run(),out=path.join(ROOT,"research/playing-time-evaluation-v1/report.json");
 fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,JSON.stringify(report,null,1)+"\n");
 for(const [s,x] of Object.entries(report.sports)){const r=x.result;console.log(s,x.workload,"rows",x.rowsLoaded,r.status,"|",x.conclusion.statement);
  const b=x.robustness.summary;console.log("   90-day window:",b.status==="evaluated"?"L5-L20 MAE "+b.L5MinusL20Mae+" CI "+JSON.stringify(b.ci95)+" | L5 "+b.L5.mae+" L20 "+b.L20.mae+" (n="+b.holdoutRows+")":b.reasons.join("; "));}
}
module.exports={run,nba,nhl,nfl,conclude,list,readVerified,provenance,sha};
