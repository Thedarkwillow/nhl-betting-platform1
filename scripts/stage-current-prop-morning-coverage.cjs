"use strict";
const fs=require("node:fs"),path=require("node:path");
const {sanitize}=require("../src/current-prop-morning-coverage.cjs");
function stage(runs){
 const slots=new Map();
 for(const {runId,report} of runs){
  const row=sanitize(report,runId);
  if(!row)continue;
  const key=row.date+"-"+row.slot, prior=slots.get(key);
  const archived=x=>x.results.filter(y=>y.offers!==null).length;
  if(!prior||archived(row)>archived(prior))slots.set(key,row);
 }
 return {kind:"current_prop_morning_category_coverage_v1",rawRowsPublished:0,slots:[...slots.values()]
   .sort((a,b)=>b.date.localeCompare(a.date)||a.slot.localeCompare(b.slot))};
}
if(require.main===module){
 const [directory,target]=process.argv.slice(2), runs=[];
 for(const runId of fs.readdirSync(directory).filter(s=>/^\d{1,20}$/.test(s))){
  try{
   const file=path.join(directory,runId,"public-morning-readiness.json");
   if(!fs.lstatSync(file).isFile()||fs.statSync(file).size>4e6)continue;
   runs.push({runId,report:JSON.parse(fs.readFileSync(file,"utf8"))});
  }catch{} // No archived survey or artifact malformed. Do not fabricate slots.
 }
 fs.writeFileSync(target,JSON.stringify(stage(runs))+"\n",{flag:"wx"});
}
module.exports={stage};
