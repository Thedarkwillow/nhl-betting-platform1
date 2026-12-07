"use strict";
// Read-only comparison of the primary R2 BDL archive with the dedicated private GitHub backup.
// Equality is decided by the git blob SHA of the exact archived bytes; a byte-for-byte restore sample is read back too.
// Counts only: no rows, paths or credentials are printed. No provider requests.
const crypto=require("node:crypto");
const {scan,pageKey}=require("./bdl-history-archive.cjs");
const {backupPlan,REPO}=require("./bdl-private-backup.cjs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const blobSha=b=>crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob "+b.length+"\0"),b])).digest("hex");
const label=p=>(p.sport||"NBA")+"/"+(p.kind||(p.aux?"auxiliary":"unknown"));
async function backupTree(token,client=fetch,repo=REPO){
 const h={Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"};
 const meta=await client("https://api.github.com/repos/"+repo,{headers:h}).then(r=>r.json());
 if(meta.private!==true||meta.full_name!==repo||meta.visibility!=="private")throw Error("backup_repo_unavailable");
 const r=await client("https://api.github.com/repos/"+repo+"/git/trees/"+meta.default_branch+"?recursive=1",{headers:h});
 if(!r.ok)throw Error("backup_tree_unavailable");
 const t=await r.json();
 return {truncated:t.truncated===true,files:new Map((t.tree||[]).filter(x=>x.type==="blob").map(x=>[x.path,x.sha]))};
}
async function audit(a,{token,client=fetch,sample=25,plan=()=>backupPlan(a)}={}){
 const tree=await backupTree(token,client),parts=await plan(),by={},seen=new Set();
 let pages=0,bytes=0,matching=0,missing=0,mismatched=0,complete=0,incomplete=0;const missingPaths=[];
 for(const p of parts){
  const L=by[label(p)]??={partitions:0,complete:0,pages:0,backedUp:0,missing:0,mismatched:0};L.partitions++;
  const s=await scan(a,p,{visit:async(_d,e,b)=>{
   const path=pageKey(p,e.index).replace(/^morning\//,"");seen.add(path);pages++;bytes+=b.length;L.pages++;
   const got=tree.files.get(path);
   if(!got){missing++;L.missing++;missingPaths.push(path);}
   else if(got!==blobSha(b)){mismatched++;L.mismatched++;}
   else{matching++;L.backedUp++;}
  }});
  if(s.complete){complete++;L.complete++;}else incomplete++;
 }
 const extra=[...tree.files.keys()].filter(k=>!seen.has(k)&&!k.startsWith(".")&&k!=="README.md").length;
 // Byte-for-byte restore sample: download backup objects and compare with the primary archive bytes.
 let restored=0,restoreChecked=0;
 for(const p of parts){
  if(restoreChecked>=sample)break;
  await scan(a,p,{visit:async(_d,e,b)=>{
   if(restoreChecked>=sample)return;
   const path=pageKey(p,e.index).replace(/^morning\//,"");if(!tree.files.has(path))return;
   restoreChecked++;
   const r=await client("https://api.github.com/repos/"+REPO+"/contents/"+path+"?ref=main",{headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json"}});
   if(r.ok){const d=await r.json();if(d.encoding==="base64"&&Buffer.from(d.content,"base64").equals(b))restored++;}
  }});
 }
 const accounted=missing===0&&mismatched===0&&!tree.truncated&&restoreChecked>0&&restored===restoreChecked;
 return {kind:"bdl_backup_audit_v1",partitions:parts.length,completePartitions:complete,incompletePartitions:incomplete,r2Pages:pages,r2Bytes:bytes,backupMatching:matching,backupMissing:missing,backupMismatched:mismatched,
  backupOnlyObjects:extra,treeTruncated:tree.truncated,restoreSampleChecked:restoreChecked,restoreSampleByteIdentical:restored,everyEligiblePageBackedUpAndVerified:accounted,byPartition:by,providerRequests:0,rawRowsPublished:0};
}
if(require.main===module)(async()=>{
 const token=process.env.BDL_PRIVATE_ARCHIVE_TOKEN;if(!token)throw Error("missing");
 // BDL_RESTORE_ALL=1 restores every page byte for byte instead of a 25-page sample.
 const r=await audit(archiveFrom(process.env),{token,sample:process.env.BDL_RESTORE_ALL==="1"?Infinity:25});console.log(JSON.stringify(r));
 if(!r.everyEligiblePageBackedUpAndVerified)process.exitCode=2;
})().catch(e=>{console.log(JSON.stringify({status:"bdl_backup_audit_stopped",reason:/^backup_[a-z_]+$/.test(e?.message??"")?e.message:"unclassified"}));process.exitCode=1;});
module.exports={audit,blobSha,backupTree,label};
