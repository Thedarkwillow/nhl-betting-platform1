"use strict";
// Metadata-only probe of public Kaggle CS2 datasets (owner direction 2026-12-12). Reports which credential shape works
// (new single-string token as Bearer, or legacy username + key as Basic), then each dataset's license, last update,
// size and file/column names. Downloads no data rows and never prints secret values.
const DATASETS=["griffindesroches/cs2-hltv-professional-match-statistics-dataset","griffindesroches/cs2-professional-hltv-match-data-time-series","ektarr/counter-strike-pro-matches"];
const API="https://www.kaggle.com/api/v1";
function credentials(env){
 const token=["KAGGLE_API_TOKEN","KAGGLE_KEY","KAGGLE_TOKEN","KAGGLE_API_KEY","KAGGLE"].map(k=>[k,env[k]]).filter(([,v])=>typeof v==="string"&&v.trim());
 const user=typeof env.KAGGLE_USERNAME==="string"&&env.KAGGLE_USERNAME.trim()?env.KAGGLE_USERNAME.trim():null;
 const out=[];
 for(const [name,v] of token){out.push({label:"bearer:"+name,headers:{Authorization:"Bearer "+v.trim()}});
  if(user)out.push({label:"basic:KAGGLE_USERNAME+"+name,headers:{Authorization:"Basic "+Buffer.from(user+":"+v.trim()).toString("base64")}});}
 return {present:{tokenSecrets:token.map(([k])=>k),username:!!user},candidates:out};
}
function pick(d){
 if(!d||typeof d!=="object")return null;
 return {title:d.title??null,licenseName:d.licenseName??(Array.isArray(d.licenses)?d.licenses.map(l=>l.name).join(","):null),lastUpdated:d.lastUpdated??null,
  totalBytes:d.totalBytes??null,downloadCount:d.downloadCount??null,currentVersionNumber:d.currentVersionNumber??null,subtitle:d.subtitle??null,
  description:typeof d.description==="string"?d.description.replace(/\s+/g," ").slice(0,1500):null};
}
async function run(env=process.env,client=fetch,log=console.log){
 const {present,candidates}=credentials(env);const report={kind:"kaggle_cs2_dataset_probe_v1",present,auth:[],datasets:[]};
 let ok=null;
 for(const c of candidates){const r=await client(API+"/datasets/view/"+DATASETS[0],{headers:{...c.headers,Accept:"application/json"}});report.auth.push({label:c.label,status:r.status});if(r.ok){ok=c;break;}}
 if(!ok){report.status=candidates.length?"no_working_credential":"no_kaggle_secret";log(JSON.stringify(report));return report;}
 report.working=ok.label;
 for(const ds of DATASETS){
  const x={dataset:ds};
  try{const v=await client(API+"/datasets/view/"+ds,{headers:{...ok.headers,Accept:"application/json"}});x.viewStatus=v.status;if(v.ok)x.meta=pick(await v.json());
   const f=await client(API+"/datasets/list/"+ds,{headers:{...ok.headers,Accept:"application/json"}});x.filesStatus=f.status;
   if(f.ok){const j=await f.json();const files=j.datasetFiles||j.files||[];x.files=files.slice(0,40).map(z=>({name:z.name??z.nameNullable??null,bytes:z.totalBytes??z.totalBytesNullable??null,
    columns:Array.isArray(z.columns)?z.columns.slice(0,80).map(c=>c.name??c.nameNullable):null}));}
   // Header row only for small CSVs (column names, never rows): stream the first chunk and stop.
   for(const f of (x.files||[]).filter(z=>/\.csv$/i.test(z.name||"")).slice(0,8)){
    const h=await client(API+"/datasets/download/"+ds+"/"+encodeURIComponent(f.name),{headers:{...ok.headers}});f.headerStatus=h.status;
    if(h.ok&&h.body&&!/zip/.test(h.headers?.get?.("content-type")||"")){const rd=h.body.getReader();let buf="";while(!buf.includes("\n")&&buf.length<20000){const {done,value}=await rd.read();if(done)break;buf+=Buffer.from(value).toString("utf8");}
     try{await rd.cancel();}catch{}f.header=buf.split(/\r?\n/)[0].split(",").slice(0,120);}
    else if(h.ok)f.headerNote="zipped";
   }
  }catch(e){x.error=String(e?.name||"error");}
  report.datasets.push(x);
 }
 report.status="metadata_read";log(JSON.stringify(report));return report;
}
if(require.main===module)run().catch(()=>{console.error("kaggle probe failed");process.exitCode=1;});
module.exports={credentials,pick,run,DATASETS};
