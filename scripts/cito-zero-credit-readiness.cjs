"use strict";
const BASE="https://api.citoapi.com/api/v1";
const SPORTS=["cs2","valorant","lol","dota2","cod"];
const TIERS=new Set(["FREE","STARTER","PRO","BUSINESS","ENTERPRISE","BASIC","DEV","SCALE","ONE_GAME"]);
const count=x=>Number.isSafeInteger(x)&&x>=0?x:null;
// Structure only: key names, booleans, numbers, and short status/tier/plan strings. Never other strings.
function shapeOf(v,depth=2){
 if(v===null||typeof v!=="object")return typeof v;
 if(Array.isArray(v))return "array("+v.length+")";
 return Object.fromEntries(Object.entries(v).slice(0,20).map(([k,x])=>[k,typeof x==="boolean"||typeof x==="number"?x:typeof x==="string"&&/^(status|tier|plan|valid|message|error|code)$/i.test(k)?x.slice(0,40):depth?shapeOf(x,depth-1):typeof x]));
}
function healthSummary(d){
 const valid=d?.status==="healthy"&&d?.key?.valid===true;
 const tier=valid&&TIERS.has(d.key.tier)?d.key.tier:null;
 const monthly=d?.rateLimit?.monthly||{};
 return {keyValid:valid,tier,monthlyLimit:valid?count(monthly.limit):null,monthlyUsed:valid?count(monthly.used):null,monthlyRemaining:valid?count(monthly.remaining):null};
}
async function bounded(url,headers,client=fetch){
 const r=await client(url,{headers,redirect:"error",signal:AbortSignal.timeout(25000)});
 if(!r.ok)return {http:r.status,text:null};
 if(!r.body)throw Error("empty response");
 const reader=r.body.getReader(),chunks=[];let bytes=0;
 try{for(;;){const x=await reader.read();if(x.done)break;bytes+=x.value.length;if(bytes>2_000_000){await reader.cancel();throw Error("bound");}chunks.push(Buffer.from(x.value));}}finally{reader.releaseLock();}
 return {http:r.status,text:Buffer.concat(chunks).toString("utf8")};
}
function schema(text){
 // CSV header only; never print rows. Reject non-CSV/error bodies.
 const h=text.split(/\r?\n/,1)[0].replace(/^\uFEFF/,"");
 const cols=h.split(",").map(s=>s.replace(/^"|"$/g,""));
 if(cols.length<2||cols.length>250||!cols.every(x=>/^[A-Za-z_][A-Za-z0-9_ ]{0,79}$/.test(x)))throw Error("invalid header");
 return cols;
}
async function run(key,client=fetch){
 let health={configured:!!key,keyValid:false,tier:null,monthlyLimit:null,monthlyUsed:null,monthlyRemaining:null};
 // Cito's documentation shows both a Bearer header with base /v1 and an x-api-key header with base /api/v1.
 // Try each documented form on the health endpoint only, stopping at the first that confirms the key.
 if(key){health.attempts=[];
  for(const [form,url,h] of [["x-api-key /api/v1",BASE+"/health",{"x-api-key":key}],["bearer /api/v1",BASE+"/health",{Authorization:"Bearer "+key}],["bearer /v1","https://api.citoapi.com/v1/health",{Authorization:"Bearer "+key}]]){
   try{const r=await bounded(url,{...h,Accept:"application/json"},client);let d=null;try{d=r.text?JSON.parse(r.text):null;}catch{}
    const sum=d?healthSummary(d):{keyValid:false};health.attempts.push({form,http:r.http,shape:shapeOf(d)});
    if(sum.keyValid){health={...health,http:r.http,authForm:form,...sum};break;}
   }catch{health.attempts.push({form,status:"health_unavailable"});}
  }}
 const previews=[];
 for(const sport of SPORTS){
  for(const dataset of ["matches","players"]){
   try{const r=await bounded(BASE+"/exports/sample/"+sport+"/"+dataset+".csv",{Accept:"text/csv"},client);
    previews.push({sport,dataset,http:r.http,columns:r.text?schema(r.text):null,trainingEligible:false});
   }catch{previews.push({sport,dataset,status:"preview_unavailable",trainingEligible:false});}
  }
 }
 return {kind:"cito_zero_credit_readiness_v1",health,previews,documentedMeteredDataCalls:0,rawRowsPublished:0,actualPropLines:0,modelPromoted:false};
}
function credentialReady(r){return r?.health?.configured===true&&r.health.keyValid===true;}
function configuredKey(env=process.env){return env.CITO_API_KEY||env.CITO_API||env.CITO_KEY||env.CITO;}
if(require.main===module)run(configuredKey()).then(r=>{console.log(JSON.stringify(r));if(process.argv.includes("--require-key")&&!credentialReady(r)){console.error("Cito credential not verified");process.exitCode=1;}}).catch(()=>{console.error("Cito readiness failed closed");process.exitCode=1;});
module.exports={shapeOf,healthSummary,schema,run,credentialReady,configuredKey};
