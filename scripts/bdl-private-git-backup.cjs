"use strict";
// Batched git-transport mirror of already verified R2 pages into the private backup repository.
// GitHub's content-creation rate limits stop the one-request-per-page contents API; git push has no such per-file limit.
// Every page is compared byte-for-byte with R2 (existing ones too), and every pushed blob is re-verified on a fresh fetch.
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),crypto=require("node:crypto"),{execFileSync}=require("node:child_process");
const {scan,pageKey}=require("./bdl-history-archive.cjs");
const {backupPlan,REPO}=require("./bdl-private-backup.cjs");
const {archiveFrom}=require("./morning-board-identity-join.cjs");
const blobSha=b=>crypto.createHash("sha1").update(Buffer.concat([Buffer.from("blob "+b.length+"\0"),b])).digest("hex");
const git=(cwd,args,env)=>execFileSync("git",args,{cwd,env:{...process.env,...env},encoding:"utf8",maxBuffer:64*1024*1024,stdio:["ignore","pipe","pipe"],timeout:600000}).trim();
function authEnv(token){
 if(!token)return {};
 const b=Buffer.from("x-access-token:"+token).toString("base64");
 return {GIT_CONFIG_COUNT:"1",GIT_CONFIG_KEY_0:"http.https://github.com/.extraheader",GIT_CONFIG_VALUE_0:"AUTHORIZATION: basic "+b,GIT_TERMINAL_PROMPT:"0"};
}
async function gitMirror(archive,parts,{token,remote="https://github.com/"+REPO+".git",workdir=fs.mkdtempSync(path.join(os.tmpdir(),"bdl-backup-")),batch=300,maxNew=3000,deadline=Date.now()+40*60000}={}){
 if(remote.startsWith("https://")&&remote!=="https://github.com/"+REPO+".git")throw Error("backup_remote_not_allowed");
 if(remote.startsWith("https://")&&!token)return {status:"private_backup_credentials_missing",mirrored:0,verified:0,providerRequests:0};
 const env=authEnv(remote.startsWith("https://")?token:null),dir=path.join(workdir,"repo");fs.mkdirSync(workdir,{recursive:true});
 try{git(workdir,["clone","--quiet",...(remote.startsWith("https://")?["--depth","1"]:[]),"--branch","main",remote,dir],env);}catch{throw Error("backup_clone_failed");}
 git(dir,["config","user.name","BDL archive backup"]);git(dir,["config","user.email","41898282+github-actions[bot]@users.noreply.github.com"]);
 let mirrored=0,verified=0,staged=[],stopped=false;
 const flush=()=>{
  if(!staged.length)return;
  git(dir,["add","--",...staged.map(s=>s.rel)]);
  git(dir,["commit","--quiet","-m","Archive verified BDL pages ("+staged.length+")"]);
  let pushed=false;
  for(let i=0;i<4&&!pushed;i++){try{git(dir,["push","--quiet","origin","HEAD:main"],env);pushed=true;}catch{try{git(dir,["pull","--quiet","--rebase","origin","main"],env);}catch{throw Error("backup_push_failed");}}}
  if(!pushed)throw Error("backup_push_failed");
  // Independent readback: fresh fetch, then compare the remote blob hash of every pushed page with the R2 bytes.
  git(dir,["fetch","--quiet","origin","main"],env);
  const remoteSha=git(dir,["rev-parse","origin/main"]);
  const tree=new Map(git(dir,["ls-tree","-r",remoteSha,"--",...staged.map(s=>s.rel)]).split("\n").filter(Boolean).map(l=>{const m=/^\d+ blob ([0-9a-f]{40})\t(.+)$/.exec(l);return m?[m[2],m[1]]:null;}).filter(Boolean));
  for(const s of staged)if(tree.get(s.rel)!==s.sha)throw Error("backup_digest_mismatch");
  verified+=staged.length;mirrored+=staged.length;staged=[];
 };
 for(const p of parts){
  if(stopped)break;
  await scan(archive,p,{visit:async(_d,e,bytes)=>{
   if(stopped)return;
   if(bytes.length>700000)throw Error("backup_page_too_large");
   const rel=pageKey(p,e.index).replace(/^morning\//,""),file=path.join(dir,rel);
   if(fs.existsSync(file)){if(!fs.readFileSync(file).equals(bytes))throw Error("backup_digest_mismatch");verified++;return;}
   if(mirrored+staged.length>=maxNew||Date.now()>deadline){stopped=true;return;}
   fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes,{flag:"wx"});
   staged.push({rel,sha:blobSha(bytes)});
   if(staged.length>=batch)flush();
  }});
 }
 flush();
 fs.rmSync(workdir,{recursive:true,force:true});
 return {status:verified>0?"private_backup_verified":"private_backup_no_verified_pages",mirrored,verified,providerRequests:0,rawRowsPublished:0,transport:"git_batch",capReached:stopped};
}
if(require.main===module)(async()=>{
 const token=process.env.BDL_PRIVATE_ARCHIVE_TOKEN;
 if(!token){console.log(JSON.stringify({status:"private_backup_credentials_missing",mirrored:0,providerRequests:0}));process.exitCode=1;return;}
 const a=archiveFrom(process.env),parts=await backupPlan(a);
 const r=await gitMirror(a,parts,{token});console.log(JSON.stringify(r));if(r.status!=="private_backup_verified")process.exitCode=1;
})().catch(e=>{const m=/^backup_[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified";console.log(JSON.stringify({status:"private_backup_stopped_safely",reason:m,providerRequests:0}));console.error("Private git backup stopped safely");process.exitCode=1;});
module.exports={gitMirror,blobSha};
