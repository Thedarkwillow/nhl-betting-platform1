"use strict";
// Shared immutable restricted storage for collectors that previously committed to the legacy private repository.
// Each push appends one numbered chain entry (putIfAbsent + readback); pull replays the chain into a local directory.
// Counts-only output. No listing is needed: entries are probed sequentially from 0.
const fs=require("node:fs"),path=require("node:path");
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const SAFE=/^[A-Za-z0-9._-]{1,120}$/,PREFIX=/^morning\/restricted-chain\/[a-z0-9-]{3,60}$/;
const pad=n=>String(n).padStart(6,"0");
async function head(a,prefix){let n=0;while(await a.read(prefix+"/chain/"+pad(n)+".json",{missingOk:true}))n++;return n;}
async function push(a,prefix,files,{meta={},attempts=5}={}){
 if(!PREFIX.test(prefix))throw Error("chain_prefix");
 const stored=[];
 for(const f of files){
  if(!SAFE.test(f.name)||!Buffer.isBuffer(f.bytes)||f.bytes.length>8_000_000)throw Error("chain_file");
  const digest=await immutable(a,prefix+"/objects/"+sha(f.bytes)+".bin",f.bytes);
  stored.push({name:f.name,digest,size:f.bytes.length});
 }
 const entry=Buffer.from(JSON.stringify({kind:"restricted_chain_entry_v1",meta,files:stored})+"\n");
 for(let i=0;i<attempts;i++){
  const n=await head(a,prefix),key=prefix+"/chain/"+pad(n)+".json";
  if(await a.putIfAbsent(key,entry)){
   const back=await a.read(key);if(!Buffer.from(back).equals(entry))throw Error("chain_readback");
   return {status:"restricted_chain_push_verified",entry:n,files:stored.length,bytes:stored.reduce((s,x)=>s+x.size,0)};
  }
 }
 throw Error("chain_contention");
}
async function pull(a,prefix){
 if(!PREFIX.test(prefix))throw Error("chain_prefix");
 const out=[];
 for(let n=0;;n++){
  const raw=await a.read(prefix+"/chain/"+pad(n)+".json",{missingOk:true});if(!raw)break;
  const e=JSON.parse(raw.toString());if(e.kind!=="restricted_chain_entry_v1")throw Error("chain_entry");
  for(const f of e.files){const b=await a.read(prefix+"/objects/"+f.digest+".bin");if(sha(b)!==f.digest)throw Error("chain_object_digest");out.push({name:f.name,bytes:b,entry:n});}
 }
 return out;
}
if(require.main===module)(async()=>{
 const [cmd,prefix,target]=process.argv.slice(2),a=archiveFrom(process.env);
 if(cmd==="pull"){
  fs.mkdirSync(target,{recursive:true});
  const files=await pull(a,prefix);for(const f of files)fs.writeFileSync(path.join(target,f.name),f.bytes,{mode:0o600});
  console.log(JSON.stringify({status:"restricted_chain_pull_verified",files:files.length}));
 }else if(cmd==="push"){
  if(!fs.existsSync(target)){console.log(JSON.stringify({status:"nothing_to_archive"}));return;}
  const st=fs.statSync(target),list=st.isDirectory()?fs.readdirSync(target).map(n=>({name:n,bytes:fs.readFileSync(path.join(target,n))})):[{name:path.basename(target),bytes:fs.readFileSync(target)}];
  const run=process.env.GITHUB_RUN_ID||"0",att=process.env.GITHUB_RUN_ATTEMPT||"1";
  // Same-named files are namespaced by run so a rerun never collides with an earlier object.
  const r=await push(a,prefix,list.map(f=>({name:run+"-"+att+"-"+f.name,bytes:f.bytes})),{meta:{runId:run,attempt:att}});
  console.log(JSON.stringify(r));
 }else throw Error("usage");
})().catch(e=>{console.log(JSON.stringify({status:"restricted_chain_stopped_safely",reason:/^chain_[a-z_]+$/.test(e?.message??"")?e.message:"unclassified"}));process.exitCode=1;});
module.exports={push,pull,head};
