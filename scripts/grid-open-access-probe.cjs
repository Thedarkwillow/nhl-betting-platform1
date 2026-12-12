"use strict";
// Counts-only probe of the GRID Open Access central-data API (configured key, no-charge confirmed): how many series
// each title has in total, in the last 30 days, and in the next 7 days, plus the newest scheduled date. No names, no
// statistics, no archive writes. Explains why the daily collector finds 0 series.
const {request}=require("./esports-free-source-adapters.cjs");
const titles=[["CS2","28"],["DOTA2","2"],["LOL","3"],["VALORANT","6"]];
async function probe(env=process.env,client=fetch,now=Date.now()){
 const key=env.GRID_API_KEY||env.RIOT_GRID_API_KEY||env.GRID,out={kind:"grid_open_access_probe_v1",at:new Date(now).toISOString(),credentialConfigured:!!key,requests:0,paidRequests:0,titles:{}};
 if(!key)return {...out,status:"missing_credential"};
 const q=async gql=>{out.requests++;const r=await request("https://api-op.grid.gg/central-data/graphql",{method:"POST",headers:{"x-api-key":key,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({query:gql})},client);
  if(r.data?.errors?.length)return {error:String(r.data.errors[0]?.message??"graphql").replace(/[^A-Za-z0-9 _.:-]/g,"").slice(0,80)};return r.data.data;};
 const iso=t=>new Date(t).toISOString();
 for(const [t,id] of titles){const x={};
  for(const [k,f] of [["all",""],["last30d",`,startTimeScheduled:{gte:"${iso(now-30*86400000)}",lte:"${iso(now)}"}`],["next7d",`,startTimeScheduled:{gte:"${iso(now)}",lte:"${iso(now+7*86400000)}"}`]]){
   try{const d=await q(`query { allSeries(first:1,filter:{titleId:"${id}"${f}},orderBy:StartTimeScheduled,orderDirection:DESC){ totalCount edges { node { startTimeScheduled } } } }`);
    x[k]=d?.error?{error:d.error}:{total:d?.allSeries?.totalCount??null,newest:d?.allSeries?.edges?.[0]?.node?.startTimeScheduled?.slice(0,10)??null};}
   catch(e){x[k]={error:Number.isInteger(e.status)?"http_"+e.status:"request_failed"};}}
  out.titles[t]=x;}
 return {...out,status:"probed"};
}
if(require.main===module)probe().then(r=>console.log(JSON.stringify(r))).catch(()=>{process.exitCode=1;});
module.exports={probe};
