"use strict";
const fs=require("node:fs"),path=require("node:path");
const DEFAULT=path.join(__dirname,"..","docs","MASTER_BETTING_PLATFORM_ROADMAP.md");
function validate(content, evidence, policy, retired){
 const split=typeof evidence==="string";
 if(!split){evidence=content;policy=content;retired="";}
 const errors=[],tasks=[],ids=new Set(),lines=String(content||"").split(/\r?\n/);
 for(let i=0;i<lines.length;i++){
  const ln=lines[i],m=ln.match(/^- \[([ x])\] \*\*\[([A-Z][A-Z0-9-]{3,})\]\*\*\s+(.+)$/);
  if(!m){
   if(/^- \[[ x]\] /.test(ln))errors.push("Checklist missing task ID at line "+(i+1));
   continue;
  }
  if(ids.has(m[2]))errors.push("Duplicate task ID "+m[2]+" at line "+(i+1));
  ids.add(m[2]);tasks.push({id:m[2],checked:m[1]==="x"});
 }
 const match=evidence.match(/## Verified completion log\b([\s\S]*?)(?=\n## Roadmap change history\b)/);
 if(!split&&!match)errors.push("Missing Verified completion log section");
 const completionIds=new Set();
 for(const line of (split?evidence:(match?.[1]||"")).split(/\r?\n/)){
  const m=line.match(/^\|\s*([A-Z][A-Z0-9-]{3,})\s*\|\s*([^|]+)\|\s*([^|]+)\|/);
  if(!m)continue;
  if(completionIds.has(m[1]))errors.push("Duplicate completion log row "+m[1]);
  completionIds.add(m[1]);
  if(!m[3].includes("https://"))
   errors.push("Missing link to evidence in log for "+m[1]);
 }
 for(const task of tasks)if(task.checked&&!completionIds.has(task.id))
  errors.push("Checked task "+task.id+" requires completion log evidence");
 for(const id of completionIds)if(!ids.has(id))
  errors.push("Completion log has unknown task ID "+id);
 const phase10=policy.match(/## Phase 10\b([\s\S]*?)(?=\n## Phase 11\b)/)?.[1]||"";
 const order=["**NHL FIRST**","**NFL SECOND","**NBA THIRD**","**ESPORTS FOURTH**","**MLB LAST**"];
 const loc=order.map(x=>phase10.indexOf(x));
 if(loc.some(x=>x<0)||loc.some((x,i)=>i>0&&x<=loc[i-1]))
  errors.push("Sport rollout must remain NHL, NFL, NBA, Esports, MLB LAST");
 if(!policy.includes("## The product moat")||!policy.includes("## Phase 15"))
  errors.push("Commercial roadmap or differentiation missing");
 if(split){
  const historical=new Set([...policy.matchAll(/^\s*[-*] \[([ xX])\] \*\*\[([A-Z][A-Z0-9-]+)\]\*\*/gm)].map(m=>m[2]));
  const retiredIds=new Set([...retired.matchAll(/^- \*\*\[([A-Z][A-Z0-9-]+)\]\*\*/gm)].map(m=>m[1]));
  for(const id of historical)if(!ids.has(id)&&!retiredIds.has(id))errors.push("Historical task missing "+id);
  for(const id of retiredIds){if(ids.has(id))errors.push("Retired task still active "+id);if(!historical.has(id))errors.push("Unknown retired task "+id);}
 }
 return {valid:errors.length===0,errors,tasks:tasks.length,checked:tasks.filter(x=>x.checked).length,
 pending:tasks.filter(x=>!x.checked).length,completionLogEntries:completionIds.size};
}
if(require.main===module){
 const file=process.argv[2]||DEFAULT;
 const result=process.argv[2]?validate(fs.readFileSync(file,"utf8")):validate(fs.readFileSync(file,"utf8"),...["ROADMAP_COMPLETION_EVIDENCE.md","ROADMAP_HISTORY_2026-12-10.md","ROADMAP_RETIRED_TASKS.md"].map(n=>fs.readFileSync(path.join(path.dirname(file),n),"utf8")));
 console.log(JSON.stringify(result,null,2));
 if(!result.valid)process.exitCode=1;
}
module.exports={validate};
