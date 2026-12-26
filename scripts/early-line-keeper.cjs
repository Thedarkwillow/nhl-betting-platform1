"use strict";
// Keeps the early-line watch running on time. GitHub cron fired only 2 of ~88 planned early-line polls between
// 2026-12-14 02:12 and 2026-12-15 01:00 UTC, so one long-running job now polls itself at UTC :12/:27/:42/:57
// (offset from the esports new-prop watch at :07/:37), dispatches the forecast workflow when a poll finds new offers
// (and on the :57 hourly sweep), and before its job limit dispatches its own successor. The cron stays as a backup:
// a run that finds another live keeper exits at once. Protected windows are honoured per poll by the watcher itself.
const W=require("./early-line-watch.cjs");
const SLOTS=[12,27,42,57],REPO="Thedarkwillow/nhl-betting-platform1";
const LIFETIME_MS=330*60000;
// Early-line picks are graded after the 03:50 PT daily grade, around midday and in the evening (:57 poll of these PT hours).
const GRADE_HOURS=[4,12,20],hourPT=t=>Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",hourCycle:"h23"}).format(new Date(t)));

// Next slot strictly after t (UTC minutes 12/27/42/57).
function nextSlot(t){const d=new Date(t);d.setUTCSeconds(0,0);
 for(let i=1;i<=61;i++){const x=new Date(d.getTime()+i*60000);if(SLOTS.includes(x.getUTCMinutes())&&x.getTime()>t)return x.getTime();}
 throw Error("slot");}

// Another keeper is live if a different in-progress or queued run of this workflow exists that is not our predecessor.
function otherKeeper(runs,{self,predecessor}){
 return runs.some(r=>String(r.id)!==String(self)&&String(r.id)!==String(predecessor)&&["in_progress","queued"].includes(r.status)&&r.event!=="pull_request");
}

function github(token,client=fetch){
 const h={Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"};
 return {
  async runs(file="early-line-watch.yml"){if(!["early-line-watch.yml","discord-bot-destinations.yml"].includes(file))throw Error("unsupported_workflow");const r=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+file+"/runs?per_page=20",{headers:h});
   if(!r.ok)throw Error("runs_unreadable");return (await r.json()).workflow_runs??[];},
  async dispatch(file,inputs){const r=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+file+"/dispatches",
   {method:"POST",headers:{...h,"Content-Type":"application/json"},body:JSON.stringify({ref:"main",...(inputs?{inputs}:{})})});return r.status===204;}
 };
}

async function keep(a,{gh,self,predecessor=null,now=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms)),watch=W.run,lifetime=LIFETIME_MS,log=x=>console.log(JSON.stringify(x))}){
 if(otherKeeper(await gh.runs(),{self,predecessor}))return {status:"keeper_already_running"};
 const start=now(),deadline=start+lifetime;let polls=0,scoreDispatches=0,watchlistDispatches=0,failures=0;
 // First poll right away (a fresh keeper should not wait up to 15 minutes), then on the slots.
 for(let at=start;;){
  const slotMinute=new Date(at).getUTCMinutes();
  try{const r=await watch(a,{now});polls++;
   log({poll:polls,status:r.status,newOffers:r.newOffers??0,newFamilies:r.newFamilies??0,summary:r.summary??null,watchlistBoard:r.watchlistBoard??null,scopes:r.scopes?.map(s=>s.scope+":"+s.status)});
   if(r.status!=="protected_window_skip"&&((r.newOffers??0)>0||slotMinute===57)){if(await gh.dispatch("early-line-score.yml"))scoreDispatches++;}
   if(r.status!=="protected_window_skip"&&slotMinute===57&&GRADE_HOURS.includes(hourPT(at)))await gh.dispatch("early-line-picks.yml");
   // Existing Discord workflow, dispatched only after a verified current
   // pregame board and only if no production delivery is queued/running.
   if(r.watchlistBoard?.status==="fresh_watchlist_board_readback_verified"&&r.watchlistBoard.entries?.some(q=>q.status==="archive_readback_verified"&&q.count>0)&&!W.protectedWindow(now())){
    const runs=await gh.runs("discord-bot-destinations.yml");
    if(!runs.some(x=>x.event!=="pull_request"&&["in_progress","queued","pending","waiting","requested"].includes(x.status))){
     if(await gh.dispatch("discord-bot-destinations.yml",{mode:"deliver"}))watchlistDispatches++;
    }
   }}
  catch(e){failures++;log({poll:polls+1,status:"poll_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"});}
  const next=nextSlot(now());if(next>deadline)break;
  await sleep(Math.max(0,next-now()));at=next;
 }
 const handedOff=await gh.dispatch("early-line-watch.yml",{predecessor:String(self)});
 return {status:handedOff?"handed_off":"handoff_failed",polls,scoreDispatches,watchlistDispatches,failures};
}
module.exports={keep,nextSlot,otherKeeper,github,SLOTS};
if(require.main===module){
 const env=process.env;
 if(env.GITHUB_REF!=="refs/heads/main"||!["schedule","workflow_dispatch"].includes(env.GITHUB_EVENT_NAME)){console.log(JSON.stringify({status:"unauthorized_trigger"}));}
 else keep(require("./morning-board-identity-join.cjs").archiveFrom(env),{gh:github(env.GITHUB_TOKEN),self:env.GITHUB_RUN_ID,predecessor:env.KEEPER_PREDECESSOR||null})
  .then(x=>{console.log(JSON.stringify(x));if(x.status==="handoff_failed")process.exitCode=1;})
  .catch(e=>{console.error(JSON.stringify({status:"early_line_keeper_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
}
