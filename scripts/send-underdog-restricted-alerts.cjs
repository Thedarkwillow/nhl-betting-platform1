"use strict";
// Private Discord delivery of Underdog model-board rows (#underdog-props only). Reads the restricted rows the
// intake wrote to the runner's temporary directory; nothing is committed, published or uploaded. Same research-only
// text, ledger deduplication and throttles as the PrizePicks path. Suggestions are never sent from here.
const fs=require("node:fs"),path=require("node:path");
const {modelBoard}=require("./project-discord-line-alerts.cjs");
const {dispatch,gitLedger}=require("./send-project-discord-alerts.cjs");

function events(file,now){
 const resolved=path.resolve(file);
 if(resolved.startsWith(path.resolve(".")+path.sep))throw Error("restricted rows must stay outside the repository");
 const d=JSON.parse(fs.readFileSync(resolved,"utf8"));
 const rows=(d.rows??[]).filter(r=>r&&r.platform==="Underdog"&&r.restricted===true);
 const doc={kind:"public_multisport_board_model_research_v1",researchOnly:true,modelApproved:false,generatedAt:d.generatedAt,rows};
 return modelBoard(doc,now).filter(e=>e.books?.length===1&&e.books[0]==="underdog"&&["new_prop","alternate_tier","line_change","price_change","removed_prop","reposted_prop"].includes(e.kind));
}
async function main(){
 const file=process.env.UNDERDOG_RESTRICTED_ROWS,now=Date.now();
 if(!file||!fs.existsSync(file)){console.log(JSON.stringify({status:"no_restricted_rows"}));return;}
 const ev=events(file,now);
 const out=await dispatch(ev,{env:process.env,mode:process.env.PROJECT_DISCORD_ALERTS_ENABLED==="1"?"deliver":"preview",runKey:process.env.GITHUB_RUN_ID,now,ledger:gitLedger(fs.realpathSync("."))});
 console.log(JSON.stringify({...out,candidates:ev.length,restricted:true,published:false}));
 if(["routes_unconfigured","route_verification_failed"].includes(out.status))process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(JSON.stringify({status:"underdog_restricted_alerts_failed",reason:String(e?.message||"error").slice(0,80)}));process.exitCode=1;});
module.exports={events};
