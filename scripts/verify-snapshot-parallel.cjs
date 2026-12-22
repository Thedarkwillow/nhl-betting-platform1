"use strict";
// Sequential reproduction of an archived challenger pregame snapshot: re-runs V1-V4 one after another in a single
// worker process at the snapshot's own start clock (worker mode never writes to the archive) and compares every
// offer's archived prediction with the sequential one. Counts only; no offers, players or probabilities are printed.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),{spawnSync}=require("node:child_process");
const {readSnapshots}=require("./challenger-pregame-snapshot.cjs"),{archiveFrom}=require("./morning-board-identity-join.cjs");
const MODELS=["v1","v2","v3","v4"];
function compare(snapshot,worker){
 const at=new Map(worker.keys.map((k,i)=>{const [platform,offerId,asOf]=JSON.parse(k);return [JSON.stringify([platform,offerId,asOf]),i];}));
 const out={archivedRows:snapshot.rows.length,matchedRows:0,unmatchedRows:0,byModel:{}};
 for(const m of MODELS)out.byModel[m]={compared:0,identical:0,different:0,archivedOnly:0,sequentialOnly:0,maxAbsDiff:0};
 for(const r of snapshot.rows){const i=at.get(JSON.stringify([r.platform,r.offerId,r.asOf]));if(i===undefined){out.unmatchedRows++;continue;}out.matchedRows++;
  for(const m of MODELS){const b=out.byModel[m],x=r.pHigher?.[m],raw=worker.values[m]?.[i],y=Number.isFinite(raw)?Math.round(raw*1e5)/1e5:null;
   if(x==null&&y==null)continue;if(x==null){b.sequentialOnly++;continue;}if(y==null){b.archivedOnly++;continue;}
   b.compared++;if(x===y)b.identical++;else{b.different++;b.maxAbsDiff=Math.max(b.maxAbsDiff,Math.abs(x-y));}}}
 out.verdict=out.unmatchedRows===0&&MODELS.every(m=>out.byModel[m].different===0&&out.byModel[m].archivedOnly===0&&out.byModel[m].sequentialOnly===0)?"identical":"differs";
 return out;
}
async function run(a,{date,index=null,ablation=null}){
 const snaps=await readSnapshots(a,date);if(!snaps.length)return {status:"no_snapshot",date};
 const s=snaps[index==null?snaps.length-1:Number(index)];if(!s)return {status:"no_snapshot_at_index",date,snapshots:snaps.length};
 // Ablation parity on the snapshot's own rows and clock; see ablationParity in challenger-pregame-snapshot.cjs.
 if(ablation){const r=spawnSync(process.execPath,[path.join(__dirname,"challenger-pregame-snapshot.cjs")],{env:{...process.env,SNAPSHOT_ABLATION_PARITY:ablation,SNAPSHOT_AT:s.startedAt},stdio:["ignore","pipe","inherit"],maxBuffer:1e7,encoding:"utf8"});
  if(r.status!==0)return {status:"ablation_parity_failed",date,exitCode:r.status};
  return {date,startedAt:s.startedAt,archivedRows:s.rows.length,models:ablation,...JSON.parse(r.stdout.trim().split("\n").at(-1))};}
 const out=path.join(os.tmpdir(),"verify-snapshot-"+process.pid+".json"),t=Date.now();
 const r=spawnSync(process.execPath,[path.join(__dirname,"challenger-pregame-snapshot.cjs")],{env:{...process.env,SNAPSHOT_WORKER_MODELS:MODELS.join(","),SNAPSHOT_AT:s.startedAt,SNAPSHOT_WORKER_OUT:out},stdio:["ignore","ignore","inherit"],maxBuffer:1e6});
 if(r.status!==0)return {status:"sequential_worker_failed",date,exitCode:r.status};
 const w=JSON.parse(fs.readFileSync(out,"utf8"));
 return {status:"compared",date,startedAt:s.startedAt,sequentialSeconds:Math.round((Date.now()-t)/1000),sequentialPeakRssMb:w.peakRssMb??null,...compare(s,w)};
}
module.exports={compare,run};
if(require.main===module)run(archiveFrom(process.env),{date:process.env.SNAPSHOT_DATE,index:process.env.SNAPSHOT_INDEX||null,ablation:process.env.VERIFY_ABLATION||null}).then(o=>{console.log(JSON.stringify(o));if(process.env.VERIFY_ABLATION&&o.verdict!=="identical")process.exitCode=1;})
 .catch(e=>{console.error(JSON.stringify({status:"verify_failed",reason:/^[a-z_0-9]+$/.test(e?.message)?e.message:"unclassified"}));process.exitCode=1;});
