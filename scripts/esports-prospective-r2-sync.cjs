"use strict";
// Moves esports prospective evidence between the R2 chain and a local restricted root with first-entry provenance.
const fs=require("node:fs"),path=require("node:path");
const chain=require("./r2-restricted-chain.cjs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const PREFIX="morning/restricted-chain/esports-prospective";
const DIRS={offers:"outputs/esports/authorized-original-offers",maps:"outputs/esports/authorized-map-statistics",freeze:"outputs/esports/prospective-frozen"};
const NAME=/^(offers|maps|freeze)__([A-Za-z0-9_-]{1,120}\.json)$/;
async function pullInto(a,root){
 fs.mkdirSync(root,{recursive:true,mode:0o700});
 const files=await chain.pull(a,PREFIX),prov={};
 for(const f of files){
  const m=NAME.exec(f.name);if(!m)continue;
  const rel=DIRS[m[1]]+"/"+m[2];
  if(prov[rel])continue; // first occurrence wins; later duplicates never move provenance
  fs.mkdirSync(path.join(root,DIRS[m[1]]),{recursive:true,mode:0o700});
  fs.writeFileSync(path.join(root,rel),f.bytes,{mode:0o600,flag:"w"});
  prov[rel]={entry:f.entry,recordedAt:f.recordedAt,receiptAt:f.receiptAt};
 }
 fs.writeFileSync(path.join(root,".r2-provenance.json"),JSON.stringify({kind:"esports_r2_provenance_v1",files:prov})+"\n",{mode:0o600});
 return {status:"esports_r2_pull_verified",files:Object.keys(prov).length,withReceipt:Object.values(prov).filter(x=>x.receiptAt).length};
}
async function pushNew(a,root,{clock}={}){
 const prov=JSON.parse(fs.readFileSync(path.join(root,".r2-provenance.json"),"utf8")).files,dir=path.join(root,DIRS.freeze);
 if(!fs.existsSync(dir))return {status:"nothing_to_archive"};
 const fresh=fs.readdirSync(dir).filter(n=>/^[A-Za-z0-9_-]{1,120}\.json$/.test(n)&&!prov[DIRS.freeze+"/"+n]);
 if(!fresh.length)return {status:"nothing_to_archive"};
 return chain.push(a,PREFIX,fresh.map(n=>({name:"freeze__"+n,bytes:fs.readFileSync(path.join(dir,n))})),{meta:{kind:"esports_prospective_freeze"},...(clock?{clock}:{})});
}
if(require.main===module)(async()=>{
 const [cmd,root]=process.argv.slice(2),a=archiveFrom(process.env);
 if(!root)throw Error("usage");
 if(cmd==="pull")console.log(JSON.stringify(await pullInto(a,root)));
 else if(cmd==="push")console.log(JSON.stringify(await pushNew(a,root)));
 else throw Error("usage");
})().catch(e=>{console.log(JSON.stringify({status:"esports_r2_sync_stopped_safely",reason:/^(chain|lock)_[a-z_]+$/.test(e?.message??"")?e.message:"unclassified"}));process.exitCode=1;});
module.exports={pullInto,pushNew,PREFIX,DIRS};
