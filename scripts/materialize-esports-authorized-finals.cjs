"use strict";
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom,sha}=require("./morning-board-identity-join.cjs");
const prefix="esports/authorized-finals/v1";
async function load(archive,root){
 const manifest=await archive.read(prefix+"/latest.json",{missingOk:true});
 if(!manifest)return {status:"no_authorized_final_batches",batches:0};
 if(!Buffer.isBuffer(manifest)||manifest.length>12000)throw Error("manifest_size");
 const m=JSON.parse(manifest);
 if(m.kind!=="restricted_esports_authorized_final_index_v1"||!Array.isArray(m.sha256)||
    m.sha256.length>30||new Set(m.sha256).size!==m.sha256.length||
    !m.sha256.every(k=>typeof k==="string"&&/^[a-f0-9]{64}$/.test(k)))throw Error("manifest_invalid");
 const dir=path.join(root,"outputs/esports/authorized-final-results");
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 for(const k of m.sha256){
  const data=await archive.read(prefix+"/batches/"+k+".json");
  if(!Buffer.isBuffer(data)||!data.length||data.length>4000000||sha(data)!==k)throw Error("batch_readback_unverified");
  const d=JSON.parse(data);
  if(d.kind!=="authorized_esports_final_result_batch_v1"||d.sourceAuthorized!==true||
    !Array.isArray(d.offers)||!Array.isArray(d.finals))throw Error("batch_contract_invalid");
  fs.writeFileSync(path.join(dir,k+".json"),data,{flag:"wx",mode:0o600});
 }
 return {status:m.sha256.length?"verified_restricted_batch_readback":"no_authorized_final_batches",batches:m.sha256.length};
}
if(require.main===module)load(archiveFrom(process.env),process.argv[2]).then(x=>console.log(JSON.stringify({...x,rawRowsPublished:0,paidRequests:0}))).catch(()=>{
 console.error(JSON.stringify({status:"restricted_batch_readback_unverified",rawRowsPublished:0,paidRequests:0}));process.exitCode=1;
});
module.exports={load};
