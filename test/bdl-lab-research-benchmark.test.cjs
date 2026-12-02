"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{modelSpec,run}=require("../src/bdl-lab-research-benchmark.cjs");
const factors=["pp_season_avg_vs_line","pp_last_n_avg","pp_vs_opponent","pp_minutes_trend"].map((slug,i)=>({sport:"nba",slug,id:i+1}));
const jobId="616aacdb-1501-47d9-b09c-ac3164f6885b",clock=()=>Date.parse("2026-12-02T04:00:00Z");
function fixtures(){const m=new Map(),calls=[],archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};
 const immutable=async(a,k,b)=>{await a.putIfAbsent(k,b);if(!(await a.read(k)).equals(b))throw Error("mismatch");};
 const scan=async(a,p,{visit})=>{visit({data:factors});return {complete:true};};
 const request=async(u,_b,_raw,o)=>{calls.push([u.pathname,o?.method??"GET",o?.body]);const d=u.pathname.endsWith("/models")?{id:1,...modelSpec(factors)}:u.pathname.endsWith("/performance")?{id:jobId,model_id:1,job_type:"evaluate",status:"pending"}:{id:jobId,model_id:1,job_type:"evaluate",status:"completed",output:{wins:2,losses:2}};return Buffer.from(JSON.stringify({data:d}));};
 return {archive,immutable,scan,request,remaining:()=>5,clock,calls};}
test("exact catalog factors, no assumed ids",()=>{a.equal(modelSpec(factors).factors.length,4);a.throws(()=>modelSpec(factors.slice(1)),/lab_factor_missing/);a.throws(()=>modelSpec([...factors,factors[0]]),/lab_factor_missing/);});
test("save one research model, archive three season results before next evaluation, no duplicate mutations",async()=>{const f=fixtures();for(const season of ["2024-25","2025-26","2026-27"]){const r=await run(f);a.equal(r.status,"lab_season_completed");a.equal(r.evaluations.at(-1).season,season);a.equal(r.modelApproved,false);}a.equal((await run(f)).status,"lab_all_available_seasons_completed");a.equal(f.calls.filter(x=>x[0].endsWith("/models")).length,1);a.equal(f.calls.filter(x=>x[0].endsWith("/performance")).length,3);a.equal(f.calls.length,7);});
test("uncertain POST is never automatically retried",async()=>{const f=fixtures();let calls=0;f.request=async()=>{calls++;throw Error("timeout");};a.equal((await run(f)).status,"lab_stopped");a.equal((await run(f)).status,"lab_mutation_uncertain");a.equal(calls,1);});
