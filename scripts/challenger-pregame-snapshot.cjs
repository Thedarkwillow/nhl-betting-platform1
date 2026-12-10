"use strict";
// Immutable pregame predictions from every frozen challenger (V1-V4; V5 = V4 plus validated layers, currently none)
// for today's frozen offers whose games have not started. Runs after each protected capture window (07:45 and
// 10:45 PT). Each model is the frozen code, trained only on games before today's slate. Records are archived with
// readback clocks; a record counts only if read back 15+ minutes before its game. Nothing is backdated: offers
// whose games start before the snapshot are skipped.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {dayClock}=require("./public-morning-readiness.cjs");
const {readGrades,finalsAsOfEachFreeze,attachSpecialTeams}=require("./evaluate-model-challengers.cjs");
const {history}=require("./morning-paper-research.cjs");
const frozen=require("../src/model-challenger-evaluation.cjs");
const X=require("../src/tier-challenger-evaluation.cjs");
const C=require("./pregame-context-inputs.cjs");
const PREFIX="morning/challenger-pregame-v1",FREEZES="morning/paper-cal-v1",dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex");
const LANES=["scheduled","underdog-scheduled","deployment","alltier-scheduled","alltier-underdog-scheduled","alltier-deployment"];
const REVISIONS={v1:"bfc753a139e7ba6e",v2:"137b7706d58d6b6d",v3:"15388355475c7ef7",v4:"62d35e5e7dc4b7cc"};
const minutePT=t=>Number(dayClock(t).hour)*60+Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",minute:"2-digit"}).format(new Date(t)));
const protectedWindow=t=>{const m=minutePT(t);return (m>=350&&m<=460)||(m>=530&&m<=640);};
async function todaysRows(a,date){
 const {verifyRead}=require("./morning-paper-research.cjs"),rows=[];
 for(const slot of ["06","09"])for(const sport of ["NBA","NHL","NFL"])for(const lane of LANES){
  const base=[FREEZES,date,slot,sport,lane].join("/"),rb=await a.read(base+"/receipt.json",{missingOk:true});if(!rb)continue;
  const r=JSON.parse(rb),fb=await a.read(base+"/frames/"+r.digest+".json",{missingOk:true});if(!fb||sha(fb)!==r.digest)continue;
  const f=JSON.parse(fb);if(!verifyRead(f,r))continue;rows.push(...f.rows);
 }
 return rows;
}
async function run(a,{now=()=>Date.now(),root=path.join(__dirname,"..")}={}){
 const t0=now();if(protectedWindow(t0))return {status:"protected_window_skip"};
 if(require("./evaluate-challenger-v4.cjs").revision(root)!==REVISIONS.v4)throw Error("v4_revision_changed");
 const {date,hour}=dayClock(t0),at=new Date(t0).toISOString();
 const open=(await todaysRows(a,date)).filter(r=>dt(r.startAt)>t0+45*60000);
 if(!open.length)return {status:"no_open_frozen_rows",date};
 const {grades}=await readGrades(a,t0,45);
 const finals=finalsAsOfEachFreeze(root,[...grades,...open],at,history);await attachSpecialTeams(a,finals,at);
 const idx=frozen.indexHistory(finals),cut=frozen.slateOf(at);
 const std=require("../src/challenger-v2-evaluation.cjs").buildRows(grades.filter(g=>dt(g.officialFinalAt)<dt(cut+"T08:00:00Z")),finals).rows;
 const rows=open.filter(r=>C.eligible(r,t0)).map(r=>({sport:r.sport,market:r.market,platform:r.platform,tier:r.tier,slate:cut,t:dt(r.asOf),y:NaN,g:r,c:{...frozen.challengers(r,idx)}}));
 const loaded=await C.load(a,finals,open,{at:t0});
 const ctx={nba:loaded.nba,nhl:require("../src/nhl-context-v4.cjs").buildNhlContext(finals),nfl:loaded.nfl};
 const status={};
 for(const name of ["v1","v2","v3","v4"]){try{X.scoreModel(name,rows,std,finals,idx,cut,ctx);status[name]=rows.some(r=>Number.isFinite(r.c[X.KEYS[name]]))?"scored":"no_predictions";}catch(e){status[name]="failed:"+String(e?.name??"error");}}
 const completedAt=now();
 const out=rows.filter(r=>dt(r.g.startAt)>completedAt+15*60000).map(r=>{const p={};for(const [n,k] of Object.entries(X.KEYS))if(Number.isFinite(r.c[k]))p[n]=Math.round(r.c[k]*1e5)/1e5;
  return {platform:r.platform,sport:r.sport,market:r.market,tier:r.tier,offerId:r.g.offerId,asOf:r.g.asOf,startAt:r.g.startAt,line:r.g.line,frozenModel:Number.isFinite(r.c.champion)?Math.round(r.c.champion*1e5)/1e5:null,pHigher:p};})
  .filter(x=>Object.keys(x.pHigher).length);
 const coverage=C.coverage(open,rows,X.KEYS,out);
 const doc=Buffer.from(JSON.stringify({kind:"restricted_challenger_pregame_v1",date,startedAt:at,completedAt:new Date(completedAt).toISOString(),revisions:REVISIONS,
  v5:"equals v4 until a v5 layer earns weight on earlier slates",trainingCut:cut,modelStatus:status,contextSourceCoverage:loaded.counts,coverage,rows:out})+"\n");
 const key=PREFIX+"/"+date+"/"+hour+"-"+sha(doc).slice(0,16)+".json";await immutable(a,key,doc);
 const readbackAt=new Date(now()).toISOString();
 for(let i=0;i<200;i++)if(await a.putIfAbsent(PREFIX+"/"+date+"/index/"+i+".json",Buffer.from(JSON.stringify({key,digest:sha(doc),readbackAt})+"\n")))break;
 const byTier={};for(const x of out){const k=x.platform+"|"+x.tier;byTier[k]=(byTier[k]??0)+1;}
 return {status:"challenger_pregame_frozen",date,open:open.length,scoredRows:out.length,byTier,modelStatus:status,contextSourceCoverage:loaded.counts,coverage,readbackAt};
}
async function readSnapshots(a,date){const out=[];for(let i=0;i<200;i++){const b=await a.read(PREFIX+"/"+date+"/index/"+i+".json",{missingOk:true});if(!b)break;const x=JSON.parse(b),d=await a.read(x.key,{missingOk:true});if(d&&sha(d)===x.digest)out.push({...JSON.parse(d),readbackAt:x.readbackAt});}return out;}
module.exports={run,readSnapshots,protectedWindow};
if(require.main===module)run(archiveFrom(process.env)).then(o=>console.log(JSON.stringify(o))).catch(e=>{const frame=String(e?.stack??"").split("\n").map(l=>/\/(src|scripts)\/([a-z0-9-]+\.cjs):(\d+)/.exec(l)).find(Boolean);
 console.error(JSON.stringify({status:"challenger_pregame_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified",errorClass:e?.name??null,message:String(e?.message??"").replace(/[^A-Za-z0-9 _.:()'-]/g,"").slice(0,160),at:frame?frame[1]+"/"+frame[2]+":"+frame[3]:null}));process.exitCode=1;});
