"use strict";
// Read only the existing genuine scheduled partner receipts. A workflow result,
// an out-of-slot capture, or a fresh-looking row alone is not evidence.
const fs=require("node:fs");
const {archiveFrom,sha}=require("./morning-board-identity-join.cjs");
const {dayClock,actualMorningTrigger,externalEvidence}=require("./public-morning-readiness.cjs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
const {asOfIdentity}=require("./current-independent-identity.cjs");
const {run,readPinned}=require("./independent-nhl-ranking-recovery-dec03.cjs");
const dt=Date.parse,hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
async function readScheduled(a,date,slot,at,sport='NHL'){
 const minimum={NHL:200,NFL:1000,NBA:1}[sport];if(!minimum)throw Error('unsupported_partner_scope');
 if(!Number.isFinite(dt(at))||!["06","09"].includes(slot)||dayClock(dt(at)).date!==date)throw Error("scheduled_nhl_scope");
 const base="morning/"+date+"/"+slot+"/partner-prizepicks",rawReceipt=await a.read(base+"/"+sport+"-scheduled-receipt.json",{missingOk:true});
 if(!rawReceipt)return null;
 const r=JSON.parse(rawReceipt),external=externalEvidence(r);
 if(r.kind!=="scheduled_direct_partner_scope_receipt_v1"||r.date!==date||r.slot!==slot||r.sport!==sport||
 !/^\d+$/.test(r.runId??"")||!hash(r.sha256)||!Number.isSafeInteger(r.count)||r.count<minimum||r.count>25000||
 !sameSlot(r.observedAt,date,slot)||!sameSlot(r.readbackAt,date,slot)||
 !(dt(r.observedAt)<=dt(r.readbackAt)&&dt(r.readbackAt)<=dt(at))||
 !(external?r.cron===null&&["3","13","33"].includes(r.attempt):/^(3|13|33) (6|9|13|14|16|17) \* \* \*$/.test(r.cron??"")))throw Error("scheduled_nhl_receipt");
 const c=JSON.parse(await a.read(base+"/"+sport+"-"+(external?r.attempt:r.cron.split(" ")[0])+"-claim.json"));
 const timing=external?{slot,mode:"external_in_hour_dispatch"}:actualMorningTrigger(r.cron,dt(c.at),[3,13,33],{recover:true});
 if(c.runId!==r.runId||!sameSlot(c.at,date,slot)||dt(c.at)>dt(r.observedAt)||timing.slot!==slot||timing.mode!==r.triggerIdentification||external&&(!externalEvidence(c)||c.attempt!==r.attempt))throw Error("scheduled_nhl_claim");
 const raw=await a.read(base+"/"+sport+".json");
 if(!Buffer.isBuffer(raw)||sha(raw)!==r.sha256)throw Error("scheduled_nhl_digest");
 const d=JSON.parse(raw);
 if(d.kind!=="original_partner_projection_snapshot_v1"||d.source!=="partner-api.prizepicks.com"||
 d.sport!==sport||d.observedAt!==r.observedAt||d.nativeAppEntitlementVerified!==false||
 d.schedule?.runId!==r.runId||d.schedule?.cron!==r.cron||d.schedule?.triggerIdentification!==r.triggerIdentification||external&&(!externalEvidence(d.schedule)||d.schedule.attempt!==r.attempt)||
 JSON.stringify(d.columns)!==JSON.stringify(COLUMNS)||!Array.isArray(d.rows)||d.rows.length!==r.count||
 !d.rows.every(x=>Array.isArray(x)&&x.length===COLUMNS.length))throw Error("scheduled_nhl_board");
 const id=COLUMNS.indexOf("projectionId"),ids=d.rows.map(x=>x[id]);
 if(ids.some(x=>typeof x!=="string"||!x)||new Set(ids).size!==ids.length)throw Error("scheduled_nhl_duplicate");
 return {r,d,sourceRun:r.runId,sourceLane:"scheduled_partner",sourceDate:date,sourceSlot:slot,
 archiveBase:"morning/"+date+"/"+slot+"/nhl-independent-ranking-v1"};
}
async function latest(a,at){
 const {date}=dayClock(dt(at));
 // The 09 receipt wins only if actually present and fully verified.
 for(const slot of ["09","06"]){
  const x=await readScheduled(a,date,slot,at);if(x)return x;
 }
 if(date==="2026-12-03")return readPinned(a);
 return null;
}
async function main(a,{clock=()=>new Date().toISOString(),revision=process.env.GITHUB_SHA,select=latest,model=run}={}){
 const at=clock(),input=await select(a,at);
 if(!input)return null;
 return model(a,{clock,revision,read:async()=>input,identities:t=>asOfIdentity(a,t)});
}
if(require.main===module)main(archiveFrom(process.env)).then(x=>{
 if(!x){console.log("No verified NHL capture for current Pacific date; no external predictions.");return;}
 fs.writeFileSync(process.argv[2],JSON.stringify(x,null,2)+"\n");console.log(JSON.stringify(x));
}).catch(()=>{console.error("NHL scheduled archive or model evidence unavailable; no replacement predictions.");process.exitCode=1;});
module.exports={readScheduled,latest,main};
