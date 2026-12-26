"use strict";
// GitHub may run cron schedules hours late. If an evening finals-ingestion slot passed more than GRACE minutes ago with no
// run created since the slot, dispatch that workflow once. Never dispatches twice for one slot, never while a run is queued
// or running, never inside the morning capture windows. Ingestion scripts are idempotent and append-only.
const REPO="Thedarkwillow/nhl-betting-platform1",GRACE=20;
// Interval targets: dispatch when no main-branch run was created within the interval.
const INTERVAL_TARGETS=[{file:"partner-esports-collection.yml",everyMinutes:180}];
const TARGETS=[{file:"public-nfl-native-history.yml",slots:["16:42","22:42"]},{file:"independent-traditional-history-validation.yml",slots:["16:42","20:42","23:42"]}];
function pacificParts(t){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(t).map(x=>[x.type,x.value]));
 return {date:p.year+"-"+p.month+"-"+p.day,minutes:Number(p.hour)*60+Number(p.minute)};
}
// UTC instant of a Pacific wall-clock time on a Pacific date (handles PST/PDT by probing both offsets).
function pacificInstant(date,hhmm){
 for(const off of [8,7]){const t=new Date(date+"T"+hhmm+":00Z");t.setUTCHours(t.getUTCHours()+off);const p=pacificParts(t);
  if(p.date===date&&p.minutes===Number(hhmm.slice(0,2))*60+Number(hhmm.slice(3)))return t;}
 return null;
}
const protectedWindow=t=>{const m=pacificParts(t).minutes;return (m>=350&&m<=460)||(m>=530&&m<=640);};
const activeMain=r=>r.head_branch==="main"&&r.event!=="pull_request"&&["queued","in_progress","waiting","pending","requested"].includes(r.status);
function latestDueSlot(target,now){
 const today=pacificParts(now).date,y=pacificParts(new Date(now.getTime()-86400000)).date,cands=[];
 for(const d of [y,today])for(const s of target.slots){const t=pacificInstant(d,s);if(t&&t.getTime()<=now.getTime()-GRACE*60000)cands.push(t);}
 return cands.sort((a,b)=>b-a)[0]??null;
}
function decideInterval(target,runs,now){
 if(protectedWindow(now))return {action:"skip",reason:"protected_morning_window"};
 const main=runs.filter(r=>r.head_branch==="main"&&r.event!=="pull_request");
 if(main.some(activeMain))return {action:"skip",reason:"run_in_progress"};
 const last=Math.max(0,...main.map(r=>Date.parse(r.created_at)).filter(Number.isFinite));
 if(now.getTime()-last<target.everyMinutes*60000)return {action:"skip",reason:"within_interval"};
 return {action:"dispatch",lastRunAt:last?new Date(last).toISOString():null};
}
function decide(target,runs,now){
 if(protectedWindow(now))return {action:"skip",reason:"protected_morning_window"};
 const slot=latestDueSlot(target,now);if(!slot)return {action:"skip",reason:"no_due_slot"};
 const since=runs.filter(r=>r.head_branch==="main"&&Date.parse(r.created_at)>=slot.getTime());
 // A queued previous-slot run can still be collecting when this slot is due.
 if(runs.some(activeMain))return {action:"skip",reason:"run_in_progress",slot:slot.toISOString()};
 if(since.some(r=>r.event==="schedule"||r.event==="workflow_dispatch"||r.event==="push"))return {action:"skip",reason:"slot_already_served",slot:slot.toISOString()};
 if(now.getTime()-slot.getTime()>6*3600000)return {action:"skip",reason:"slot_older_than_6h",slot:slot.toISOString()};
 return {action:"dispatch",slot:slot.toISOString()};
}
const GRADER="morning-paper-calibration.yml",PUBLISHER="paper-grade-performance.yml";
function gradeDecision(ingestions,grading,now){
 if(protectedWindow(now))return {action:"skip",reason:"protected_morning_window"};
 if(grading===null)return {action:"skip",reason:"run_listing_unavailable"};
 const done=ingestions.filter(r=>r.head_branch==="main"&&r.conclusion==="success"&&now.getTime()-Date.parse(r.updated_at)<6*3600000).map(r=>Date.parse(r.updated_at));
 if(!done.length)return {action:"skip",reason:"no_recent_ingestion"};
 const last=Math.max(...done);
 // An older active grading/publication run is not safe to overlap just
 // because newer ingestion completed after it started. Re-evaluate later.
 if(grading.some(activeMain))return {action:"skip",reason:"run_in_progress"};
 if(grading.some(r=>r.head_branch==="main"&&Date.parse(r.created_at)>=last&&["workflow_dispatch","workflow_run","schedule"].includes(r.event)))return {action:"skip",reason:"grading_already_followed"};
 return {action:"dispatch",after:new Date(last).toISOString()};
}
async function run({token=process.env.GITHUB_TOKEN,client=fetch,now=()=>new Date()}={}){
 if(!token)throw Error("token_required");
 const h={Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"finals-ingestion-watchdog/1.0"};
 const out=[];
 for(const t of TARGETS){
  const r=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+t.file+"/runs?per_page=20&branch=main",{headers:h});
  if(!r.ok){out.push({file:t.file,action:"skip",reason:"run_listing_unavailable"});continue;}
  const d=decide(t,(await r.json()).workflow_runs??[],now());
  if(d.action==="dispatch"){
   const x=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+t.file+"/dispatches",{method:"POST",headers:{...h,"Content-Type":"application/json"},body:JSON.stringify({ref:"main"})});
   d.dispatched=x.status===204;
  }
  out.push({file:t.file,...d});
 }
 for(const t of INTERVAL_TARGETS){
  const r=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+t.file+"/runs?per_page=10&branch=main",{headers:h});
  if(!r.ok){out.push({file:t.file,action:"skip",reason:"run_listing_unavailable"});continue;}
  const d=decideInterval(t,(await r.json()).workflow_runs??[],now());
  if(d.action==="dispatch"){const x=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+t.file+"/dispatches",{method:"POST",headers:{...h,"Content-Type":"application/json"},body:JSON.stringify({ref:"main"})});d.dispatched=x.status===204;}
  out.push({file:t.file,...d});
 }
 // Runs started by the job token do not fire workflow_run, so wake read-only intraday grading after any successful
 // ingestion that no calibration run has followed yet.
 const ing=[];
 for(const t of TARGETS){const r=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+t.file+"/runs?per_page=5&branch=main&status=success",{headers:h});if(r.ok)ing.push(...((await r.json()).workflow_runs??[]));}
 const cal=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+GRADER+"/runs?per_page=20&branch=main",{headers:h});
 const g=gradeDecision(ing,cal.ok?(await cal.json()).workflow_runs??[]:null,now());
 if(g.action==="dispatch"){const x=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+GRADER+"/dispatches",{method:"POST",headers:{...h,"Content-Type":"application/json"},body:JSON.stringify({ref:"main",inputs:{mode:"grade-intraday"}})});g.dispatched=x.status===204;}
 out.push({file:GRADER,...g});
 // Likewise publish graded results after a successful grading run that no publication has followed.
 const gr=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+GRADER+"/runs?per_page=5&branch=main&status=success",{headers:h});
 const pub=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+PUBLISHER+"/runs?per_page=20&branch=main",{headers:h});
 const p=gradeDecision(gr.ok?((await gr.json()).workflow_runs??[]).filter(r=>r.event!=="pull_request"&&r.event!=="push"):[],pub.ok?(await pub.json()).workflow_runs??[]:null,now());
 if(p.action==="dispatch"){const x=await client("https://api.github.com/repos/"+REPO+"/actions/workflows/"+PUBLISHER+"/dispatches",{method:"POST",headers:{...h,"Content-Type":"application/json"},body:JSON.stringify({ref:"main"})});p.dispatched=x.status===204;}
 out.push({file:PUBLISHER,...p});
 return {kind:"finals_ingestion_watchdog_v1",checkedAt:now().toISOString(),results:out};
}
if(require.main===module)run().then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error("Watchdog stopped safely:",/^[a-z_]+$/.test(e?.message)?e.message:"unclassified");process.exitCode=1;});
module.exports={decideInterval,INTERVAL_TARGETS,gradeDecision,decide,latestDueSlot,pacificInstant,TARGETS,run};

