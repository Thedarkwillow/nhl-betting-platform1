"use strict";
// Conservative code identity for the same-score fit lane. Automated report,
// receipt and roadmap commits do not create new score revisions. Any change
// to executable model or intake code/config does; do not reuse an old weight
// if it is unclear whether the same score was produced.
const {createHash}=require("node:crypto"),{execFileSync}=require("node:child_process");
const fs=require("node:fs"),path=require("node:path");
const sha=b=>createHash("sha256").update(b).digest("hex");
const roots=["src","scripts","config","assets/current-prop-research.js","package.json"];
function scoreRevision(root,{git=(args)=>execFileSync("git",args,{cwd:root,encoding:"buffer",timeout:15000,maxBuffer:32*1024*1024})}={}){
 const rev=String(git(["rev-parse","HEAD"])).trim();
 if(!/^[a-f0-9]{40}$/.test(rev))throw Error("score_revision_checkout");
 // Git object IDs establish the exact tracked tree; additionally hash the
 // actual checkout bytes and reject edited or missing sources. The scoring
 // workflow uses a shallow checkout, which still contains the full HEAD tree.
 const raw=git(["ls-tree","-r","-z",rev,"--",...roots]).toString("utf8");
 const files=[];let scoreModelRevision=null;
 for(const entry of raw.split("\0").filter(Boolean)){
  const m=/^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry);
  if(!m)throw Error("score_revision_tree");
  const f=m[3];
  // Only code and immutable configuration. Reports, raw data archives and
  // documentation are deliberately outside the revision namespace.
  if(!/\.(?:cjs|mjs|js|py|ts|tsx|json)$/.test(f))continue;
  const abs=path.resolve(root,f),relative=path.relative(root,abs);
  if(relative.startsWith("..")||path.isAbsolute(relative)||fs.lstatSync(abs).isSymbolicLink())throw Error("score_revision_path");
  const bytes=fs.readFileSync(abs);
  const blob=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
  if(blob!==m[2])throw Error("score_revision_worktree_changed");
  if(f==="src/lineup-conditioned-research.cjs")scoreModelRevision=/\bconst REV="(lineup_conditioned_workload_research_v[0-9]+)"/.exec(bytes.toString("utf8"))?.[1]??null;
  files.push([f,sha(bytes)]);
 }
 if(!files.some(([f])=>f==="src/lineup-conditioned-research.cjs")||
    !files.some(([f])=>f==="src/model-parity-context.cjs")||
    !files.some(([f])=>f==="scripts/fresh-watchlist-context.cjs")||
    !files.some(([f])=>f==="package.json"))throw Error("score_revision_incomplete");
 if(scoreModelRevision!==require("./full-context-consensus-fit.cjs").KEY)throw Error("score_revision_model_contract");
 files.sort((a,b)=>a[0].localeCompare(b[0]));
 return {scoreRevision:sha(JSON.stringify([scoreModelRevision,process.versions.node,files])),sourceFiles:files.length,checkout:rev,scoreModelRevision};
}
module.exports={scoreRevision};
