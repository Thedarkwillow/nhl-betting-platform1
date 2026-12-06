"use strict";
// Atomic, immutable slot lock and completion receipt for esports prospective freezing on restricted R2.
// First writer wins (putIfAbsent + readback). A second run for the same slot is refused unless the first never completed within the recovery window.
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const SLOT=/^\d{4}-\d{2}-\d{2}\/(06|09|12|16|manual-\d{1,12})$/,base="morning/esports-prospective-lock-v1/";
const RECOVERY_MS=25*60000;
const bytes=d=>Buffer.from(JSON.stringify(d)+"\n");
async function acquire(a,scope,{runId,attempt="1",revision,clock=()=>new Date().toISOString()}={}){
 if(!SLOT.test(scope)||!/^\d{1,20}$/.test(String(runId))||!/^[a-f0-9]{40}$/.test(revision??""))throw Error("lock_input");
 const at=clock();
 for(let n=1;n<=3;n++){
  const key=base+scope+"/lock-"+n+".json",doc=bytes({kind:"esports_prospective_lock_v1",scope,attempt:n,runId:String(runId),runAttempt:String(attempt),revision,lockedAt:at});
  if(await a.putIfAbsent(key,doc)){
   const back=await a.read(key);if(!Buffer.from(back).equals(doc))throw Error("lock_readback");
   return {status:n===1?"lock_acquired":"lock_recovered",key,attempt:n,lockedAt:at,lockSha256:sha(doc)};
  }
  // Someone holds this attempt: honour it unless it is stale and incomplete.
  const held=JSON.parse((await a.read(key)).toString());
  const done=await a.read(base+scope+"/complete-"+n+".json",{missingOk:true});
  if(done)return {status:"duplicate_prevented_already_completed",key,attempt:n};
  if(Date.parse(at)-Date.parse(held.lockedAt)<RECOVERY_MS)return {status:"duplicate_prevented_in_progress",key,attempt:n};
 }
 throw Error("lock_exhausted");
}
async function complete(a,lock,summary,{clock=()=>new Date().toISOString()}={}){
 if(!lock?.key||!lock.lockSha256)throw Error("lock_input");
 const completedAt=clock(),key=lock.key.replace("/lock-","/complete-");
 if(!(Date.parse(completedAt)>=Date.parse(lock.lockedAt)))throw Error("lock_clock");
 await immutable(a,key,bytes({kind:"esports_prospective_complete_v1",lockSha256:lock.lockSha256,completedAt,summary}));
 return {status:"lock_completed",key,completedAt};
}
if(require.main===module)(async()=>{
 const [cmd,scope]=process.argv.slice(2),a=archiveFrom(process.env);
 const rev=process.env.GITHUB_SHA,run=process.env.GITHUB_RUN_ID,att=process.env.GITHUB_RUN_ATTEMPT||"1";
 if(cmd==="acquire"){const r=await acquire(a,scope,{runId:run,attempt:att,revision:rev});console.log(JSON.stringify(r));if(!/^lock_/.test(r.status))process.exitCode=3;}
 else if(cmd==="complete"){const lock=JSON.parse(process.env.ESPORTS_LOCK);console.log(JSON.stringify(await complete(a,lock,{runId:run})));}
 else throw Error("usage");
})().catch(e=>{console.log(JSON.stringify({status:"esports_lock_stopped_safely",reason:/^lock_[a-z_]+$/.test(e?.message??"")?e.message:"unclassified"}));process.exitCode=1;});
module.exports={acquire,complete,RECOVERY_MS};
