"use strict";
const fs=require("node:fs");
const lanes=["claude-models","claude-esports","chatgpt","claude-infrastructure"];
function protectedWindow(now){const p=new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now));const m=Number(p.find(x=>x.type==="hour").value)*60+Number(p.find(x=>x.type==="minute").value);return (m>=350&&m<=460)||(m>=530&&m<=640);}
function audit(states,prs=[],runs=[],now=Date.now(),frozen=[]){
 const findings=[],claims=[],handoffs=[],ack=new Map();
 const add=(kind,detail)=>findings.push({kind,detail});
 for(const lane of lanes){const s=states[lane];if(!s||s.agent!==lane||s.version!==1||!Array.isArray(s.claims)||!Array.isArray(s.handoffs)||!Array.isArray(s.acknowledged)){add("invalid_registry",lane);continue;}
 const t=Date.parse(s.updatedAt);if(!Number.isFinite(t)||t>now)add("unconfirmed_registry",lane);else if(now-t>12*3600000)add("stale_registry",lane);
 ack.set(lane,new Set(s.acknowledged));
 for(const c of s.claims){if(!c||typeof c.task!=="string"||!Array.isArray(c.paths)||!c.paths.every(x=>typeof x==="string"&&x.length)||!["active","blocked","done"].includes(c.status)){add("invalid_claim",lane);continue;}if(c.status!=="done")claims.push({...c,lane});if(c.status==="blocked")add("blocked_task",lane+" "+c.task);}
 for(const h of s.handoffs){if(!h||typeof h.id!=="string"||!lanes.includes(h.to)||typeof h.task!=="string"||typeof h.request!=="string"||!["open","closed"].includes(h.status)){add("invalid_handoff",lane);continue;}if(h.status==="open")handoffs.push({...h,lane});}
 }
 for(const h of handoffs)if(!ack.get(h.to)?.has(h.id))add("pending_handoff",h.lane+" -> "+h.to+" "+h.id);
 for(let i=0;i<claims.length;i++)for(let j=i+1;j<claims.length;j++){const a=claims[i],b=claims[j];if(a.lane===b.lane)continue;if(a.task===b.task)add("duplicate_task",a.task+" "+a.lane+" / "+b.lane);for(const p of a.paths.filter(p=>b.paths.includes(p)))add("claimed_path_overlap",p+" "+a.lane+" / "+b.lane);}
 for(let i=0;i<prs.length;i++){const a=prs[i];if(!Array.isArray(a.paths)){add("incomplete_pr_metadata","#"+a.number);continue;}for(const p of a.paths.filter(x=>frozen.includes(x)))add("frozen_path_review","#"+a.number+" "+p);for(let j=i+1;j<prs.length;j++){const b=prs[j];for(const p of a.paths.filter(x=>b.paths?.includes(x)))add("pr_path_overlap","#"+a.number+" / #"+b.number+" "+p);}}
 for(const r of runs){if(r.conclusion==="failure")add("failed_workflow","#"+r.id+" "+r.name);}
 return {generatedAt:new Date(now).toISOString(),protectedWindow:protectedWindow(now),claims:claims.length,openPRs:prs.length,findings};
}
async function live(){const states=Object.fromEntries(lanes.map(l=>[l,JSON.parse(fs.readFileSync("coordination/"+l+".json","utf8"))]));const now=Date.now();if(protectedWindow(now)){console.log("Protected window: audit skipped");return;}
 const repo=process.env.GITHUB_REPOSITORY,token=process.env.GITHUB_TOKEN;if(repo!=="Thedarkwillow/nhl-betting-platform1"||!token)throw Error("Missing authorized public repo metadata configuration");
 async function get(path){const r=await fetch("https://api.github.com/repos/"+repo+path,{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json"},signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error("GitHub metadata HTTP "+r.status);return r.json();}
 async function pages(path){let out=[];for(let i=1;i<=30;i++){const rows=await get(path+(path.includes("?")?"&":"?")+"per_page=100&page="+i);if(!Array.isArray(rows))throw Error("Invalid metadata page");out.push(...rows);if(rows.length<100)return out;}throw Error("Metadata pagination bound reached");}
 const open=await pages("/pulls?state=open"),prs=[];for(const p of open){if(protectedWindow(Date.now()))throw Error("Capture window reached; stop");const rows=await pages("/pulls/"+p.number+"/files");if(rows.length>=3000)throw Error("GitHub PR file limit reached");prs.push({number:p.number,paths:[...new Set(rows.flatMap(x=>[x.filename,x.previous_filename].filter(Boolean)))]});}
 const runs=await get("/actions/runs?status=failure&per_page=50");
 const frozen=JSON.parse(fs.readFileSync("coordination/frozen-paths.json","utf8"));
 const result=audit(states,prs,runs.workflow_runs,now,frozen);
 const output=JSON.stringify(result,null,2);console.log(output);if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,"# Agent coordination audit\n\n"+result.findings.length+" findings; "+result.openPRs+" open PRs. See run log for details. Advisory only.\n");
}
module.exports={audit,protectedWindow};
if(require.main===module)live().catch(e=>{console.error(e.message);process.exitCode=1;});
