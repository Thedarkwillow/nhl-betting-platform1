/**
 * Independent Cloudflare Cron dispatch for the PUBLIC free GitHub runner.
 * Replaces the old private-minutes-exhausted NHL-only dispatcher when deployed
 * under the EXISTING Cloudflare Worker name "nhl-board-dispatcher".
 * Never fetches props; only checks public GitHub Actions and dispatches.
 */
export const REPO="Thedarkwillow/nhl-betting-platform1";
export const WORKFLOW="public-private-nhl-nfl-0900.yml";
export const ACTIVE_WORKFLOWS=Object.freeze({"scheduled-direct-prizepicks-morning.yml":[3,13,33],"native-underdog-morning-identity.yml":[7,27],"odds-dfs-board-recovery.yml":[0,12,27]});
export const TIMEZONE="America/Los_Angeles";
export const API="https://api.github.com";
export const API_VERSION="2022-11-28";
export const MAX_EXTERNAL_ATTEMPTS=4;
export const COOLDOWN_MS=10*60*1000;
export const SLOTS=Object.freeze({"6":"06:00","9":"09:00"});
export function pacificClock(at){
 const date=at instanceof Date?at:new Date(at);
 if(!Number.isFinite(date.getTime()))throw Error("Invalid UTC dispatch clock");
 const parts=new Intl.DateTimeFormat("en-US",{
  timeZone:TIMEZONE,year:"numeric",month:"2-digit",day:"2-digit",
  hour:"2-digit",minute:"2-digit",hourCycle:"h23"
 }).formatToParts(date);
 const val=x=>parts.find(p=>p.type===x)?.value;
 const hour=Number(val("hour")),minute=Number(val("minute"));
 return {day:val("year")+"-"+val("month")+"-"+val("day"),
  hour,minute,slot:SLOTS[String(hour)]||null};
}
export function chooseDispatch(runs,{at,slot,day}={}){
 if(!Array.isArray(runs)||!["06:00","09:00"].includes(slot)||!day)
  throw Error("Cannot audit bounded public GitHub Actions runs");
 const now=new Date(at).getTime();
 if(!Number.isFinite(now))throw Error("Invalid independent dispatch timestamp");
 const recent=runs.filter(x=>{
  const start=Date.parse(x?.created_at);
  return Number.isFinite(start)&&start<=now&&
   pacificClock(start).day===day&&pacificClock(start).slot===slot&&
   (x.event==="schedule"||x.event==="workflow_dispatch");
 });
 const external=recent.filter(x=>x.event==="workflow_dispatch");
 if(external.length>=MAX_EXTERNAL_ATTEMPTS)
  return {decision:"bounded_attempt_limit",externalAttempts:external.length};
 if(recent.some(x=>x.status==="in_progress"))
  return {decision:"already_capturing",externalAttempts:external.length};
 // Do not allow a native 'schedule' that has been queued for 40 minutes
 // to suppress the independent dispatcher for the entire capture hour.
 const active=recent.filter(x=>["queued","pending","requested","waiting"].includes(x.status));
 if(active.some(x=>x.event==="workflow_dispatch"||
    now-Date.parse(x.created_at)<4*60*1000))
  return {decision:"active_recent_dispatch",externalAttempts:external.length};
 const latest=external.reduce((a,x)=>Math.max(a,Date.parse(x.created_at)||0),0);
 if(latest&&now-latest<COOLDOWN_MS)
  return {decision:"retry_cooldown",externalAttempts:external.length};
 // A GitHub workflow conclusion 'success' is NOT verified source archival.
 // Dispatch a bounded next check until private duplicate guard sees a source.
 return {decision:"dispatch",externalAttempts:external.length};
}
export async function dispatchTick({env,now=new Date(),client=fetch,workflow=WORKFLOW}={}){
 if(workflow!==WORKFLOW&&!Object.hasOwn(ACTIVE_WORKFLOWS,workflow))throw Error("Unsupported workflow");
 const clock=pacificClock(now),slot=clock.slot;
 if(!slot||clock.minute>54)
  return {decision:"outside_original_morning_hour",day:clock.day,
   providerRequests:0,originalBoardClaim:false};
 const token=env?.GITHUB_DISPATCH_TOKEN;
 if(typeof token!=="string"||!token.trim())
  throw Error("Cloudflare GITHUB_DISPATCH_TOKEN is not configured");
 const headers={Authorization:"Bearer "+token,Accept:"application/vnd.github+json",
  "X-GitHub-Api-Version":API_VERSION,
  "User-Agent":"public-nhl-nfl-independent-morning-cron/1.0"};
 const base=API+"/repos/"+REPO+"/actions/workflows/"+workflow;
 const utcDay=(now instanceof Date?now:new Date(now)).toISOString().slice(0,10);
 const list=await client(base+"/runs?per_page=100&created="+utcDay,{headers});
 if(!list?.ok)throw Error("GitHub runs audit failed HTTP "+Number(list?.status||0));
 const d=await list.json();
 if(!Array.isArray(d?.workflow_runs)||!Number.isInteger(d.total_count)||
    d.total_count>d.workflow_runs.length)
  throw Error("GitHub run listing truncated; refusing duplicate dispatch");
 const result=chooseDispatch(d.workflow_runs,{at:now,slot,day:clock.day});
 if(result.decision!=="dispatch")
  return {...result,day:clock.day,slot,providerRequests:0};
 const response=await client(base+"/dispatches",{
  method:"POST",headers:{...headers,"Content-Type":"application/json"},
  body:JSON.stringify({ref:"main",inputs:workflow===WORKFLOW?{mode:slot==="06:00"?"capture_0600":"capture_0900"}:{external_date:clock.day,external_slot:slot.slice(0,2),external_attempt:String(ACTIVE_WORKFLOWS[workflow].filter(x=>x<=clock.minute).at(-1)??ACTIVE_WORKFLOWS[workflow][0])}})
 });
 if(response?.status!==204&&response?.status!==200)
  throw Error("Public Github NHL/NFL capture dispatch failed HTTP "+Number(response?.status||0));
 return {decision:"dispatched",day:clock.day,slot,
  previousExternalAttempts:result.externalAttempts,
  providerRequests:0,noPlayerDataInWorker:true,originalCaptureVerified:false};
}
export const LATE_WORKFLOW="late-morning-board-recovery.yml";
export async function lateTick({env,now=new Date(),client=fetch}={}){
 const clock=pacificClock(now),slot=clock.hour===7?"06":clock.hour===10?"09":null;
 if(!slot||clock.minute>44)return {decision:"outside_late_recovery_hour",providerRequests:0};
 const token=env?.GITHUB_DISPATCH_TOKEN;if(typeof token!=="string"||!token.trim())throw Error("dispatch credential unavailable");
 const headers={Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":API_VERSION,"User-Agent":"independent-late-recovery/1.0"};
 const base=API+"/repos/"+REPO+"/actions/workflows/"+LATE_WORKFLOW;
 const list=await client(base+"/runs?per_page=100&created="+new Date(now).toISOString().slice(0,10),{headers});
 if(!list.ok)throw Error("late audit unavailable");const d=await list.json();
 if(!Array.isArray(d.workflow_runs)||!Number.isInteger(d.total_count)||d.total_count>d.workflow_runs.length)throw Error("late audit truncated");
 if(d.workflow_runs.some(r=>{const t=Date.parse(r.created_at);return Number.isFinite(t)&&t<=new Date(now).getTime()&&r.event==="workflow_dispatch"&&pacificClock(t).day===clock.day&&pacificClock(t).hour===clock.hour;}))return {decision:"late_dispatch_already_exists",providerRequests:0};
 const x=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main",inputs:{recovery_date:clock.day,recovery_slot:slot}})});
 if(![200,204].includes(x.status))throw Error("late dispatch failed HTTP "+x.status);
 return {decision:"late_dispatch_accepted",day:clock.day,slot,providerRequests:0,originalCaptureVerified:false};
}

// Pre-capture context refreshes (free public sources only) and a post-capture freeze audit. These never fetch props.
// Pacific hours at which each workflow is dispatched once (duplicate-guarded). GitHub cron drops or delays many slots in
// this repository, so these run from this worker. Capture hours 5, 6, 8 and 9 are reserved for the board captures and
// hours 7 and 10 for the late-capture and freeze-audit ticks; no entry may use them (tested).
export const CONTEXT_WORKFLOWS=Object.freeze({
 "morning-nfl-weather-evidence.yml":[3],
 "independent-current-context-readiness.yml":[4,11,15],
 "morning-nfl-upcoming-context.yml":[4],
 "nhl-special-teams-collection.yml":[11,15],
 "public-nfl-native-history.yml":[14,17,20,23],
 "independent-traditional-history-validation.yml":[2,12,16,20,23],
 "morning-paper-calibration.yml":[1],
 "paper-grade-performance.yml":[2,12,17],
 "model-challenger-evaluation.yml":[2],
 "partner-esports-collection.yml":[0,3,12,15,18,21],
 "breakingpoint-cod-collection.yml":[1,4,13,16,19,22],
 "golgg-lol-collection.yml":[2,14,20,23],
 "nba-espn-history.yml":[0,3,13,18,21],
 "opendota-pro-history.yml":[1,14,19,22],
 "esports-binding-manifest.yml":[11,16],
 "esports-dota-grading.yml":[0,12,17,22],
 // Backup for the V5 evaluation crons (03:30/20:00 UTC, #1143): the 4-hop workflow_run chain exceeds GitHub's limit.
 "challenger-v5-evaluation.yml":[12,19]
});
// Dispatch inputs and which run events count as "already done this hour" (grading must not be satisfied by other modes).
export const CONTEXT_INPUTS=Object.freeze({"morning-paper-calibration.yml":{mode:"grade"}});
export const CONTEXT_COUNTED_EVENTS=Object.freeze({"morning-paper-calibration.yml":["workflow_dispatch","schedule"]});
export const RESERVED_HOURS=Object.freeze([5,6,7,8,9,10]);
export const AUDIT_WORKFLOW="workflow-failure-supervisor.yml";
export const MAX_CONTEXT_ATTEMPTS=3;
export const STALE_QUEUE_MS=30*60*1000;
async function runsToday(base,now,headers,client){
 const list=await client(base+"/runs?per_page=100&created="+new Date(now).toISOString().slice(0,10),{headers});
 if(!list?.ok)throw Error("context audit unavailable HTTP "+Number(list?.status||0));
 const d=await list.json();
 if(!Array.isArray(d?.workflow_runs)||!Number.isInteger(d.total_count)||d.total_count>d.workflow_runs.length)throw Error("context audit truncated");
 return d.workflow_runs;
}
const dispatchHeaders=(env,agent)=>{
 const token=env?.GITHUB_DISPATCH_TOKEN;
 if(typeof token!=="string"||!token.trim())throw Error("dispatch credential unavailable");
 return {Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":API_VERSION,"User-Agent":agent};
};
export function chooseContextDispatch(runs,{at,day,hour,events=null}){
 const now=new Date(at).getTime();
 const same=runs.filter(x=>{const t=Date.parse(x?.created_at);return Number.isFinite(t)&&t<=now&&pacificClock(t).day===day&&pacificClock(t).hour===hour&&(!events||events.includes(x?.event));});
 // GitHub occasionally accepts a dispatch and never starts it (no jobs, stays queued; seen 2026-12-07 11:20 PT beside a
 // startup_failure). A run still waiting to start after STALE_QUEUE_MS no longer blocks a retry; it still counts as an attempt.
 const live=x=>x.status==="in_progress"||(["queued","waiting","pending","requested"].includes(x.status)&&now-Date.parse(x.created_at)<STALE_QUEUE_MS);
 if(same.some(live))return {decision:"context_already_running"};
 if(same.some(x=>x.conclusion==="success"))return {decision:"context_already_current"};
 if(same.filter(x=>x.event==="workflow_dispatch").length>=MAX_CONTEXT_ATTEMPTS)return {decision:"context_attempt_limit"};
 return {decision:"dispatch"};
}
export async function contextTick({env,now=new Date(),client=fetch,workflow}={}){
 if(!Object.hasOwn(CONTEXT_WORKFLOWS,workflow))throw Error("Unsupported context workflow");
 const clock=pacificClock(now);
 if(!CONTEXT_WORKFLOWS[workflow].includes(clock.hour)||clock.minute>54)return {decision:"outside_context_hour",providerRequests:0};
 const headers=dispatchHeaders(env,"public-context-refresh-cron/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+workflow;
 const choice=chooseContextDispatch(await runsToday(base,now,headers,client),{at:now,day:clock.day,hour:clock.hour,events:CONTEXT_COUNTED_EVENTS[workflow]??null});
 if(choice.decision!=="dispatch")return {...choice,day:clock.day,providerRequests:0};
 const body=CONTEXT_INPUTS[workflow]?{ref:"main",inputs:CONTEXT_INPUTS[workflow]}:{ref:"main"};
 const r=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify(body)});
 if(![200,204].includes(r?.status))throw Error("context dispatch failed HTTP "+Number(r?.status||0));
 return {decision:"context_dispatched",day:clock.day,hour:clock.hour,providerRequests:0,noPlayerDataInWorker:true};
}
export async function auditTick({env,now=new Date(),client=fetch}={}){
 const clock=pacificClock(now),slot=clock.hour===7?"06":clock.hour===10?"09":null;
 if(!slot||clock.minute<20||clock.minute>54)return {decision:"outside_freeze_audit_hour",providerRequests:0};
 const headers=dispatchHeaders(env,"public-freeze-audit-cron/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+AUDIT_WORKFLOW;
 const runs=await runsToday(base,now,headers,client);
 if(runs.some(r=>{const t=Date.parse(r.created_at);return Number.isFinite(t)&&t<=new Date(now).getTime()&&r.event==="workflow_dispatch"&&pacificClock(t).day===clock.day&&pacificClock(t).hour===clock.hour;}))
  return {decision:"freeze_audit_already_exists",providerRequests:0};
 const r=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main",inputs:{mode:"audit",audit_date:clock.day,audit_slot:slot}})});
 if(![200,204].includes(r?.status))throw Error("freeze audit dispatch failed HTTP "+Number(r?.status||0));
 return {decision:"freeze_audit_dispatched",day:clock.day,slot,providerRequests:0};
}
// Pre-capture readiness at 05:25-05:35 and 08:25-08:35 Pacific, once per hour, before the protected windows.
export const READINESS_WORKFLOW="independent-current-context-readiness.yml";
export async function readinessTick({env,now=new Date(),client=fetch}={}){
 const clock=pacificClock(now);
 if(![5,8].includes(clock.hour)||clock.minute<25||clock.minute>35)return {decision:"outside_readiness_slot",providerRequests:0};
 const headers=dispatchHeaders(env,"public-capture-readiness-cron/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+READINESS_WORKFLOW;
 const runs=await runsToday(base,now,headers,client);
 if(runs.some(r=>r.event==="workflow_dispatch"&&pacificClock(Date.parse(r.created_at)).day===clock.day&&pacificClock(Date.parse(r.created_at)).hour===clock.hour))return {decision:"readiness_already_dispatched",providerRequests:0};
 const r=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main",inputs:{mode:"capture"}})});
 if(![200,204].includes(r?.status))throw Error("readiness dispatch failed HTTP "+Number(r?.status||0));
 return {decision:"readiness_dispatched",day:clock.day,hour:clock.hour,providerRequests:0};
}
export const SPORTSBOOK_WORKFLOW="sportsbook-precapture-prices.yml";
// Sportsbook prices just before each capture (05:35-05:45 and 08:35-08:45 PT); the script itself enforces the slot.
export async function sportsbookTick({env,now=new Date(),client=fetch}={}){
 const clock=pacificClock(now);
 if(![5,8].includes(clock.hour)||clock.minute<33||clock.minute>46)return {decision:"outside_sportsbook_slot",providerRequests:0};
 const headers=dispatchHeaders(env,"public-sportsbook-precapture-cron/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+SPORTSBOOK_WORKFLOW;
 const runs=await runsToday(base,now,headers,client);
 if(runs.some(r=>r.event==="workflow_dispatch"&&pacificClock(Date.parse(r.created_at)).day===clock.day&&pacificClock(Date.parse(r.created_at)).hour===clock.hour))return {decision:"sportsbook_already_dispatched",providerRequests:0};
 const r=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main"})});
 if(![200,204].includes(r?.status))throw Error("sportsbook dispatch failed HTTP "+Number(r?.status||0));
 return {decision:"sportsbook_dispatched",day:clock.day,hour:clock.hour,providerRequests:0};
}
export const SUNDAY_CONTEXT_WORKFLOW="nfl-sunday-context-refresh.yml";
// Sunday NFL context refresh at 08:30-08:34 PT (inactives for 10 AM PT kickoffs), before the 08:50 window.
export async function sundayContextTick({env,now=new Date(),client=fetch}={}){
 const clock=pacificClock(now),weekday=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",weekday:"short"}).format(now);
 if(weekday!=="Sun"||clock.hour!==8||clock.minute<28||clock.minute>36)return {decision:"outside_sunday_context_slot",providerRequests:0};
 const headers=dispatchHeaders(env,"public-sunday-context-cron/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+SUNDAY_CONTEXT_WORKFLOW;
 const runs=await runsToday(base,now,headers,client);
 if(runs.some(r=>r.event==="workflow_dispatch"&&pacificClock(Date.parse(r.created_at)).day===clock.day))return {decision:"sunday_context_already_dispatched",providerRequests:0};
 const r=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main"})});
 if(![200,204].includes(r?.status))throw Error("sunday context dispatch failed HTTP "+Number(r?.status||0));
 return {decision:"sunday_context_dispatched",day:clock.day,providerRequests:0};
}
// Backup only: a native schedule, a waiting run or an attempt in this slot suppresses a duplicate; never enter protected
// windows. A run still in progress from an earlier slot (the 07:45 PT snapshot now runs 3-5 h) no longer suppresses the
// 10:45 PT slot: the dispatch waits in the workflow's concurrency group and its clock job sets the actual freeze time.
// Never dispatch while another run is already waiting: GitHub keeps one pending run per group and cancels the older one.
export const SNAPSHOT_WORKFLOW="challenger-pregame-snapshot.yml";
export async function snapshotTick({env,now=new Date(),client=fetch}={}){
 const clock=pacificClock(now);
 if(![7,10].includes(clock.hour)||clock.minute<45||clock.minute>54)return {decision:"outside_snapshot_slot",providerRequests:0};
 const headers=dispatchHeaders(env,"public-snapshot-backup/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+SNAPSHOT_WORKFLOW;
 const list=await client(base+"/runs?per_page=100&created=>="+new Date(new Date(now).getTime()-24*3600000).toISOString(),{headers});
 if(!list?.ok)throw Error("snapshot audit unavailable");
 const d=await list.json();
 if(!Array.isArray(d.workflow_runs)||!Number.isInteger(d.total_count)||d.total_count>d.workflow_runs.length)throw Error("snapshot audit truncated");
 const runs=d.workflow_runs.filter(r=>r.head_branch==="main"&&["schedule","workflow_dispatch"].includes(r.event));
 if(runs.some(r=>["queued","waiting","pending","requested"].includes(r.status)))return {decision:"snapshot_waiting",providerRequests:0};
 const same=runs.filter(r=>{const at=Date.parse(r.created_at);return Number.isFinite(at)&&at<=new Date(now).getTime()&&pacificClock(at).day===clock.day&&pacificClock(at).hour===clock.hour;});
 if(same.some(r=>r.status==="in_progress"))return {decision:"snapshot_active",providerRequests:0};
 if(same.some(r=>r.conclusion==="success")||same.filter(r=>r.event==="workflow_dispatch").length>=1)return {decision:"snapshot_existing_attempt",providerRequests:0};
 const behind=runs.some(r=>r.status==="in_progress");
 const r=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main"})});
 if(![200,204].includes(r?.status))throw Error("snapshot dispatch failed");
 return {decision:behind?"snapshot_backup_queued_behind_active":"snapshot_backup_dispatched",providerRequests:0};
}
// Dedicated backup ticks are one minute after native quarter-hour slots; never run capture logic on these ticks.
export const HOLDS_WORKFLOW="context-holds.yml";
export const HOLDS_CRONS=Object.freeze(["6,21,36,51 0,1,2,17,18,19,20,21,22,23 * * *","41 14,15,17,18 * * *"]);
export function holdsSlot(at){
 const c=pacificClock(at),m=c.hour*60+c.minute;
 // Strictly after the 05:50–07:40 and 08:50–10:40 protected capture windows. 07:41 gives the 07:45 snapshot
 // same-morning holds (the snapshot clock waits for a fresh holds run, #1139).
 if(m===461)return "07:41";
 if(m===641)return "10:41";
 if(m<650||m>1131)return null;
 const q=[5,20,35,50].find(x=>c.minute===x||c.minute===x+1);
 return q===undefined?null:String(c.hour).padStart(2,"0")+":"+String(q).padStart(2,"0");
}
export async function holdsTick({env,now=new Date(),client=fetch}={}){
 const slot=holdsSlot(now),clock=pacificClock(now);
 if(!slot)return {decision:"outside_holds_slot",providerRequests:0};
 const headers=dispatchHeaders(env,"public-context-holds-backup/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+HOLDS_WORKFLOW;
 const list=await client(base+"/runs?per_page=100&created=>="+new Date(new Date(now).getTime()-24*3600000).toISOString(),{headers});
 if(!list?.ok)throw Error("holds audit unavailable");
 const d=await list.json();
 if(!Array.isArray(d.workflow_runs)||!Number.isInteger(d.total_count)||d.total_count>d.workflow_runs.length)throw Error("holds audit truncated");
 const runs=d.workflow_runs.filter(r=>r.head_branch==="main"&&["schedule","workflow_dispatch"].includes(r.event));
 if(runs.some(r=>["in_progress","queued","waiting","pending","requested"].includes(r.status)))return {decision:"holds_active",providerRequests:0};
 const same=runs.filter(r=>{const t=Date.parse(r.created_at);if(!Number.isFinite(t)||t>new Date(now).getTime())return false;const c=pacificClock(t);return c.day===clock.day&&holdsSlot(t)===slot;});
 if(same.some(r=>r.conclusion==="success"||r.event==="workflow_dispatch"))return {decision:"holds_existing_attempt",providerRequests:0};
 const r=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main"})});
 if(![200,204].includes(r?.status))throw Error("holds dispatch failed");
 return {decision:"holds_backup_dispatched",day:clock.day,slot,providerRequests:0};
}
// Owner decision 2026-12-11 23:41 PT: exactly one Pregame context holds run inside the 08:50-10:40 window,
// at 09:15 PT on Sundays (NFL 10 AM PT kickoffs), after the 09:00 capture dispatches. Nothing else enters the window.
export const NFL_WINDOW_HOLDS_INPUT="nfl_sunday_0915";
export async function nflWindowHoldsTick({env,now=new Date(),client=fetch}={}){
 const clock=pacificClock(now),weekday=new Intl.DateTimeFormat("en-US",{timeZone:TIMEZONE,weekday:"short"}).format(new Date(now));
 if(weekday!=="Sun"||clock.hour!==9||clock.minute<13||clock.minute>19)return {decision:"outside_nfl_window_holds_slot",providerRequests:0};
 const headers=dispatchHeaders(env,"public-nfl-window-holds/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+HOLDS_WORKFLOW;
 const list=await client(base+"/runs?per_page=100&created=>="+new Date(new Date(now).getTime()-3*3600000).toISOString(),{headers});
 if(!list?.ok)throw Error("nfl window holds audit unavailable");
 const d=await list.json();
 if(!Array.isArray(d.workflow_runs)||!Number.isInteger(d.total_count)||d.total_count>d.workflow_runs.length)throw Error("nfl window holds audit truncated");
 const at=new Date(now).getTime();
 if(d.workflow_runs.some(r=>{const t=Date.parse(r.created_at);if(!Number.isFinite(t)||t>at)return false;const c=pacificClock(t);return r.event==="workflow_dispatch"&&c.day===clock.day&&c.hour===9;}))return {decision:"nfl_window_holds_already_dispatched",providerRequests:0};
 const r=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main",inputs:{window_exception:NFL_WINDOW_HOLDS_INPUT}})});
 if(![200,204].includes(r?.status))throw Error("nfl window holds dispatch failed HTTP "+Number(r?.status||0));
 return {decision:"nfl_window_holds_dispatched",day:clock.day,providerRequests:0};
}
// Independent backup for Elite Strikers only. Existing Worker ticks, no additional cron or provider requests.
export const DISCORD_WORKFLOW="discord-bot-destinations.yml";
export async function discordTick({env,now=new Date(),client=fetch}={}){
 const clock=pacificClock(now),minute=clock.hour*60+clock.minute;
 if((minute>=350&&minute<=460)||(minute>=530&&minute<=640))return {decision:"discord_protected_window",providerRequests:0};
 const headers=dispatchHeaders(env,"elite-strikers-alert-backup/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+DISCORD_WORKFLOW;
 const at=new Date(now).getTime();
 const list=await client(base+"/runs?per_page=100&created=>="+new Date(at-90*60000).toISOString(),{headers});
 if(!list?.ok)throw Error("discord audit unavailable");
 const d=await list.json();
 if(!Array.isArray(d.workflow_runs)||!Number.isInteger(d.total_count)||d.total_count>d.workflow_runs.length)throw Error("discord audit truncated");
 const recent=d.workflow_runs.filter(r=>r.head_branch==="main"&&["schedule","workflow_dispatch","workflow_run","push"].includes(r.event)&&Number.isFinite(Date.parse(r.created_at))&&Date.parse(r.created_at)<=at);
 if(recent.some(r=>["in_progress","queued","waiting","pending","requested"].includes(r.status)))return {decision:"discord_active",providerRequests:0};
 if(recent.some(r=>r.conclusion==="success"&&at-Date.parse(r.created_at)<30*60000))return {decision:"discord_recent_success",providerRequests:0};
 if(recent.some(r=>r.event==="workflow_dispatch"&&at-Date.parse(r.created_at)<15*60000))return {decision:"discord_recent_attempt",providerRequests:0};
 const res=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main",inputs:{mode:"deliver"}})});
 if(![200,204].includes(res?.status))throw Error("discord dispatch failed");
 return {decision:"discord_backup_dispatched",providerRequests:0};
}
// Backup for the 06:19/09:19 PT calibration freeze cron, which GitHub skips or delays (Dec 17: no 06:19 run, the
// 09:19 run started at 13:15). One in-hour dispatch at :25 and one retry at :35 with the external date/slot/attempt
// inputs, which the freeze script accepts only for that exact Pacific date and slot. A successful native schedule
// run or an earlier successful or active dispatch in the same hour suppresses it.
export const CALIBRATION_WORKFLOW="morning-paper-calibration.yml";
export function calibrationAttempt(clock){
 if(![6,9].includes(clock.hour))return null;
 return clock.minute>=25&&clock.minute<=34?"25":clock.minute>=35&&clock.minute<=44?"35":null;
}
// Only freeze runs for this Pacific date and slot count. A native freeze is a schedule run named "(freeze)" created
// in this hour; a backup attempt is a dispatch named "external <date> <slot> <attempt> (freeze)". Grade, diagnose
// and manual dispatches never suppress or use up an attempt. Native proof and backup success stay separate.
export async function calibrationTick({env,now=new Date(),client=fetch}={}){
 const clock=pacificClock(now),attempt=calibrationAttempt(clock);
 if(!attempt)return {decision:"outside_calibration_slot",providerRequests:0};
 const headers=dispatchHeaders(env,"calibration-freeze-backup/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+CALIBRATION_WORKFLOW;
 const at=new Date(now).getTime(),slot=String(clock.hour).padStart(2,"0");
 const inHour=(await runsToday(base,now,headers,client)).filter(r=>{const t=Date.parse(r.created_at);if(!Number.isFinite(t)||t>at||(r.head_branch!==undefined&&r.head_branch!=="main"))return false;
  const c=pacificClock(t);return c.day===clock.day&&c.hour===clock.hour;});
 const title=r=>typeof r.display_title==="string"?r.display_title:"";
 const active=r=>r.status==="in_progress"||(["queued","waiting","pending","requested"].includes(r.status)&&at-Date.parse(r.created_at)<STALE_QUEUE_MS);
 const native=inHour.filter(r=>r.event==="schedule"&&/\(freeze\)$/.test(title(r)));
 if(native.some(r=>r.conclusion==="success"))return {decision:"calibration_native_freeze_ran",providerRequests:0};
 if(native.some(active))return {decision:"calibration_native_freeze_active",providerRequests:0};
 const tag=" external "+clock.day+" "+slot+" ";
 const backups=inHour.filter(r=>r.event==="workflow_dispatch"&&title(r).includes(tag)&&/\(freeze\)$/.test(title(r)));
 if(backups.some(r=>r.conclusion==="success"||active(r)))return {decision:"calibration_dispatch_current",providerRequests:0};
 if(backups.some(r=>title(r).includes(tag+attempt+" ")))return {decision:"calibration_attempt_used",providerRequests:0};
 const r=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main",inputs:{mode:"freeze",external_date:clock.day,external_slot:slot,external_attempt:attempt}})});
 if(![200,204].includes(r?.status))throw Error("calibration dispatch failed HTTP "+Number(r?.status||0));
 return {decision:"calibration_freeze_dispatched",day:clock.day,slot,attempt,providerRequests:0};
}
// Esports new-prop watch every 30 minutes at :07/:37 (GitHub's own schedule rarely fires). Own cron, nothing else runs
// on it; never inside the protected capture windows; a run active or started in the last 20 minutes suppresses it.
export const ESPORTS_WATCH_WORKFLOW="esports-new-prop-watch.yml";
export const ESPORTS_WATCH_CRON="7,37 * * * *";
export async function esportsWatchTick({env,now=new Date(),client=fetch}={}){
 const clock=pacificClock(now),minute=clock.hour*60+clock.minute;
 if((minute>=350&&minute<=460)||(minute>=530&&minute<=640))return {decision:"esports_watch_protected_window",providerRequests:0};
 const headers=dispatchHeaders(env,"esports-new-prop-watch-cron/1.0"),base=API+"/repos/"+REPO+"/actions/workflows/"+ESPORTS_WATCH_WORKFLOW;
 const at=new Date(now).getTime();
 const list=await client(base+"/runs?per_page=100&created=>="+new Date(at-60*60000).toISOString(),{headers});
 if(!list?.ok)throw Error("esports watch audit unavailable");
 const d=await list.json();
 if(!Array.isArray(d.workflow_runs)||!Number.isInteger(d.total_count)||d.total_count>d.workflow_runs.length)throw Error("esports watch audit truncated");
 const recent=d.workflow_runs.filter(r=>r.head_branch==="main"&&["schedule","workflow_dispatch"].includes(r.event)&&Number.isFinite(Date.parse(r.created_at))&&Date.parse(r.created_at)<=at);
 if(recent.some(r=>r.status==="in_progress"||(["queued","waiting","pending","requested"].includes(r.status)&&at-Date.parse(r.created_at)<STALE_QUEUE_MS)))return {decision:"esports_watch_active",providerRequests:0};
 if(recent.some(r=>at-Date.parse(r.created_at)<20*60000))return {decision:"esports_watch_recent",providerRequests:0};
 const res=await client(base+"/dispatches",{method:"POST",headers:{...headers,"Content-Type":"application/json"},body:JSON.stringify({ref:"main"})});
 if(![200,204].includes(res?.status))throw Error("esports watch dispatch failed HTTP "+Number(res?.status||0));
 return {decision:"esports_watch_dispatched",day:clock.day,providerRequests:0};
}
export default {
 async scheduled(_controller,env,ctx){
  ctx.waitUntil((async()=>{
   const now=new Date();
   const clock=pacificClock(now);
   if(_controller?.cron===ESPORTS_WATCH_CRON){
    console.log(JSON.stringify({workflow:ESPORTS_WATCH_WORKFLOW,...await esportsWatchTick({env,now})}));
    return;
   }
   try{console.log(JSON.stringify({workflow:DISCORD_WORKFLOW,...await discordTick({env,now})}));}catch{console.error(JSON.stringify({workflow:DISCORD_WORKFLOW,decision:"discord_dispatch_failed"}));}
   if(HOLDS_CRONS.includes(_controller?.cron)){
    console.log(JSON.stringify({workflow:HOLDS_WORKFLOW,...await holdsTick({env,now})}));
    return;
   }
   if(clock.hour===9){try{console.log(JSON.stringify({workflow:HOLDS_WORKFLOW,...await nflWindowHoldsTick({env,now})}));}catch{console.error(JSON.stringify({workflow:HOLDS_WORKFLOW,decision:"nfl_window_holds_dispatch_failed"}));}}
   if([6,9].includes(clock.hour)){try{console.log(JSON.stringify({workflow:CALIBRATION_WORKFLOW,...await calibrationTick({env,now})}));}catch{console.error(JSON.stringify({workflow:CALIBRATION_WORKFLOW,decision:"calibration_dispatch_failed"}));}}
   if([5,8].includes(clock.hour)){try{console.log(JSON.stringify({workflow:READINESS_WORKFLOW,...await readinessTick({env,now})}));}catch{console.error(JSON.stringify({workflow:READINESS_WORKFLOW,decision:"readiness_dispatch_failed"}));}}
   if(clock.hour===8){try{console.log(JSON.stringify({workflow:SUNDAY_CONTEXT_WORKFLOW,...await sundayContextTick({env,now})}));}catch{console.error(JSON.stringify({workflow:SUNDAY_CONTEXT_WORKFLOW,decision:"sunday_context_dispatch_failed"}));}}
   if([5,8].includes(clock.hour)){try{console.log(JSON.stringify({workflow:SPORTSBOOK_WORKFLOW,...await sportsbookTick({env,now})}));}catch{console.error(JSON.stringify({workflow:SPORTSBOOK_WORKFLOW,decision:"sportsbook_dispatch_failed"}));}}
   if([7,10].includes(clock.hour)){
    const late=await Promise.allSettled([lateTick({env,now}),auditTick({env,now}),snapshotTick({env,now})]);
    late.forEach((r,i)=>r.status==="fulfilled"?console.log(JSON.stringify({workflow:[LATE_WORKFLOW,AUDIT_WORKFLOW,SNAPSHOT_WORKFLOW][i],...r.value})):console.error(JSON.stringify({workflow:[LATE_WORKFLOW,AUDIT_WORKFLOW,SNAPSHOT_WORKFLOW][i],decision:"dispatch_failed"})));
    if(late.some(r=>r.status==="rejected"))throw Error("Independent late dispatch failed");
    return;
   }
   const due=Object.keys(CONTEXT_WORKFLOWS).filter(w=>CONTEXT_WORKFLOWS[w].includes(clock.hour));
   if(due.length){
    const names=due,ctx=await Promise.allSettled(names.map(workflow=>contextTick({env,now,workflow})));
    ctx.forEach((r,i)=>r.status==="fulfilled"?console.log(JSON.stringify({workflow:names[i],...r.value})):console.error(JSON.stringify({workflow:names[i],decision:"context_dispatch_failed"})));
    if(ctx.some(r=>r.status==="rejected"))throw Error("Independent context dispatch failed");
    return;
   }
   const workflows=Object.keys(ACTIVE_WORKFLOWS);
   const results=await Promise.allSettled(workflows.map(workflow=>dispatchTick({env,now,workflow})));
   results.forEach((r,i)=>{
    const workflow=workflows[i];
    if(r.status==="fulfilled")console.log(JSON.stringify({workflow,...r.value}));
    else console.error(JSON.stringify({workflow,decision:"dispatch_failed"}));
   });
   if(results.some(r=>r.status==="rejected"))throw Error("Independent public workflow dispatch failed");
  })());
 }
};
