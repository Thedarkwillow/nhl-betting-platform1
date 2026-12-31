"use strict";
// Temporary, read-only: old one-at-a-time readers against readIndexed on the real archive. Counts, seconds and digests only.
const {createHash}=require("node:crypto"),{archiveFrom}=require("./morning-board-identity-join.cjs"),{readIndexed}=require("../src/indexed-archive-documents.cjs"),{dayClock}=require("./public-morning-readiness.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
async function serial(a,p){const out=[];for(let i=0;i<500;i++){const b=await a.read(p+i+".json",{missingOk:true});if(!b)break;const x=JSON.parse(b),d=await a.read(x.key,{missingOk:true});if(d&&sha(d)===x.digest)out.push({x,doc:JSON.parse(d)});}return out;}
const digest=o=>{const h=createHash("sha256");for(const x of o)h.update(JSON.stringify(x));return h.digest("hex").slice(0,16);};
(async()=>{const a=archiveFrom(process.env),now=Date.now(),sum={};let turn=0;
 for(const [kind,p] of [["holds",d=>"morning/context-holds-v1/"+d+"/index/"],["reforecasts",d=>"morning/pregame-reforecast-v1/"+d+"/index/"],["rescores",d=>"morning/challenger-pregame-v1/"+d+"/v5-pregame-index/"]])for(const back of [1,5,12,18]){
  const date=dayClock(now-back*86400000).date,res={};
  for(const [name,f] of turn++%2?[["serial",serial],["ahead",readIndexed]]:[["ahead",readIndexed],["serial",serial]]){const t=Date.now(),o=await f(a,p(date));res[name]={docs:o.length,ms:Date.now()-t,digest:digest(o)};}
  const s=sum[kind]??={docs:0,serialMs:0,aheadMs:0,identical:true};s.docs+=res.serial.docs;s.serialMs+=res.serial.ms;s.aheadMs+=res.ahead.ms;s.identical&&=res.serial.digest===res.ahead.digest&&res.serial.docs===res.ahead.docs;
  console.log(JSON.stringify({kind,date,...res}));}
 console.log(JSON.stringify({summary:sum}));})().catch(e=>{console.error(e.message);process.exitCode=1;});
