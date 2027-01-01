"use strict";
// Reads immutable restricted settlements and committed official finals; writes counts-only challenger metrics. No network beyond R2 reads, no paid calls.
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {history}=require("./morning-paper-research.cjs");
const {evaluate}=require("../src/model-challenger-evaluation.cjs");
const base="morning/paper-cal-v1/assessments/";
const {readSettlement}=require("../src/settlement-archive.cjs");
const {isPostseasonRow}=require("../src/nfl-postseason.cjs");
// Every daily settlement document repeats all earlier grades word for word, so 59 documents held about 2 million rows for a
// fraction of that many forecasts, and every scorer kept all of them in memory. An exact copy of a row already read is
// dropped here; the first copy keeps its place. Any difference at all (a pending row that later settled, another freeze
// clock) keeps the row. Consumers keep the earliest freeze per offer and the first row on a tie, so a later exact copy could
// never be selected. Raw row counts taken from the result therefore count distinct rows, not repeats.
const rowDigest=g=>require("node:crypto").createHash("sha256").update(JSON.stringify(g)??"").digest("base64");
//
// Each daily grade starts from the previous daily document (up to 14 days back) and never drops or replaces a resolved row,
// so the newest one already holds every earlier forecast in its latest state. Older documents add only outdated pending
// versions, which no consumer scores, so reading stops there. Today and yesterday are always read in full, because an
// intraday grade may be newer than the daily one. everyDocument reads the whole lookback again, for checks.
// NFL playoff forecasts are evaluated apart from the regular season (master instructions), so they never enter the
// development or reserve splits, the layer fits or the tier report; postseason is how many distinct rows were left out.
async function readGrades(a,t,lookbackDays,{dropCopies=true,everyDocument=false}={}){
 const out=[],seen=new Set();let docs=0,copies=0,daily=false,postseason=0;
 for(let i=0;i<=lookbackDays;i++){
  const d=dayClock(t-i*86400000).date;
  const intraday=i<=1?Array.from({length:48},(_,h)=>base+d+"-intraday-"+String(Math.floor(h/2)).padStart(2,"0")+(h%2?"30":"00")+".json"):[];
  for(const key of [base+d+".json",base+d+"-recovery.json",...intraday]){
   const got=await readSettlement(a,key);if(!got)continue;
   const doc=got.doc;
   if(doc?.kind!=="restricted_morning_paper_settlement_v1"||!Array.isArray(doc.grades))throw Error("invalid_settlement_archive");
   docs++;if(!key.includes("-intraday-"))daily=true;
   for(const g of doc.grades){
    if(dropCopies){const k=rowDigest(g);if(seen.has(k)){copies++;continue;}seen.add(k);}
    if(isPostseasonRow(g)){postseason++;continue;}
    out.push(g);
   }
  }
  if(daily&&i>=1&&!everyDocument)break;
 }
 return {grades:out,docs,copies,postseason};
}
// Archives restamp every row with the snapshot clock of the latest season file, so one read "as of now" would hide
// finals that were in fact available before an older freeze. Read history as of every distinct freeze clock (and now)
// and keep each final's earliest observed availability; a value that changes between snapshots is dropped.
function finalsAsOfEachFreeze(root,grades,now,load){
 // One snapshot per Pacific freeze day at that day's earliest freeze clock: conservative (never later than any row's own clock).
 const byDay=new Map();
 for(const g of grades){const x=g?.asOf;if(typeof x!=="string"||!Number.isFinite(Date.parse(x))||Date.parse(x)>Date.parse(now))continue;
  const d=new Date(Date.parse(x)-8*3600000).toISOString().slice(0,10),o=byDay.get(d);if(!o||Date.parse(x)<Date.parse(o))byDay.set(d,x);}
 const clocks=[...byDay.values()].sort();
 clocks.push(now);
 const best=new Map(),bad=new Set();
 for(const c of clocks)for(const v of load(root,c,{context:true})){
  const k=JSON.stringify([v.sport,v.market,v.eventId,v.playerId]),old=best.get(k);
  if(!old){best.set(k,v);continue;}
  if(old.value!==v.value||old.startAt!==v.startAt){bad.add(k);continue;}
  if(Date.parse(v.availableAt)<Date.parse(old.availableAt))best.set(k,v);
 }
 for(const k of bad)best.delete(k);
 const out=[...best.values()];out.snapshots=clocks.length;out.conflictsDropped=bad.size;return out;
}
// Attach archived NHL strength splits (seconds at even strength, power play, penalty kill) to NHL finals. A split is only
// usable after its own archive clock, which the challenger enforces against each forecast's freeze clock.
async function attachSpecialTeams(a,finals,now,{days=150}={}){
 const from=Date.parse(now)-days*86400000,ids=[...new Set(finals.filter(v=>v.sport==="NHL"&&Date.parse(v.startAt)>=from).map(v=>v.eventId))];
 const byGame=new Map();let read=0,found=0;
 for(const id of ids){if(!/^\d{10}$/.test(String(id)))continue;read++;
  const raw=await a.read("morning/nhl-special-teams/v1/"+id+".json",{missingOk:true});if(!raw)continue;
  const d=JSON.parse(raw.toString());if(d?.kind!=="nhl_special_teams_game_v1"||!Array.isArray(d.players))continue;found++;
  byGame.set(String(id),{at:d.observedAt,players:new Map(d.players.map(p=>[String(p.playerId),p]))});}
 let attached=0;
 for(const v of finals){if(v.sport!=="NHL")continue;const g=byGame.get(String(v.eventId));const p=g?.players.get(String(v.playerId));
  if(p&&[p.ev,p.pp,p.pk].every(Number.isFinite)){v.special={ev:p.ev,pp:p.pp,pk:p.pk,availableAt:g.at};attached++;}}
 return {gamesChecked:read,gamesWithSplits:found,finalsWithSplits:attached};
}
async function run(a,{now=()=>new Date(),lookbackDays=45,root=path.join(__dirname,"..")}={}){
 const t=Date.parse(now().toISOString()),at=new Date(t).toISOString();
 const {grades,docs}=await readGrades(a,t,lookbackDays);
 if(!docs)throw Error("no_settlement_archive");
 const finals=finalsAsOfEachFreeze(root,grades,at,history);
 const special=await attachSpecialTeams(a,finals,at);
 // Revision stamp: content hash of the model source files, so every published result is tied to exact code.
 const files=["src/model-challenger-evaluation.cjs","src/full-context-model.cjs","src/full-context-distribution.cjs"];
 const modelRevision={sha256:require("node:crypto").createHash("sha256").update(files.map(f=>fs.readFileSync(path.join(root,f))).reduce((a,b)=>Buffer.concat([a,b]),Buffer.alloc(0))).digest("hex").slice(0,16),files};
 const reg=JSON.parse(fs.readFileSync(path.join(root,"config/model-prospective-reserve.json"),"utf8"));
 const reserve={opensFrom:reg.opensFrom,frozenModelRevision:reg.frozenModelRevision,currentModelRevision:modelRevision.sha256};
 return {...evaluate(grades,finals,{generatedAt:at,reserve}),modelRevision,sources:{specialTeams:special,settlementDocuments:docs,lookbackDays,officialFinals:finals.length,historySnapshots:finals.snapshots}};
}
if(require.main===module)(async()=>{
 const out=process.argv[2];
 if(out!=="data/model-challenger-evaluation.json")throw Error("invalid_output");
 const s=await run(archiveFrom(process.env));
 fs.writeFileSync(out,JSON.stringify(s)+"\n");
 const brief=m=>Object.fromEntries(Object.entries(m).map(([k,v])=>[k,{n:v.n,hit:v.hitRate,brier:v.brier,logLoss:v.logLoss,ece:v.ece,vs:v.vsChampion??undefined}]));
 console.log(JSON.stringify({rows:s.rows,selection:s.selection,ablation:s.ablation,coverage:s.coverage,holdout:brief(s.holdout),
  holdoutBySport:Object.fromEntries(Object.entries(s.holdoutBySport).map(([k,v])=>[k,{rows:v.rows,supported:v.supportedOverChampion,models:brief(v.models)}]))}));
})().catch(e=>{console.error("Challenger evaluation stopped safely:",/^[a-z_]+$/.test(e?.message)?e.message:"unclassified");process.exitCode=1;});
module.exports={attachSpecialTeams,run,finalsAsOfEachFreeze,readGrades};
