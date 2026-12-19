"use strict";
// One traversal per archive directory instead of a git process and history walk per receipt.
// Multiple recorded changes remain disqualifying. Git emits full ISO commit clocks.
const {execFileSync}=require("node:child_process");
function clocks(root,dir){
 const git=args=>execFileSync("git",args,{cwd:root,encoding:"utf8",stdio:["ignore","pipe","pipe"],maxBuffer:128e6,timeout:120000});
 const raw=git(["log","--full-history","--no-renames","--format=%x1e%H%x09%cI","--name-only","--",dir]);
 const out=new Map();
 for(const block of raw.split("\x1e").slice(1)){
  const [header,...files]=block.trim().split("\n"),[commit,first]=header.split("\t");
  if(!/^[a-f0-9]{40}$/.test(commit)||!Number.isFinite(Date.parse(first)))throw Error("receipt_commit_clock");
  for(const file of new Set(files.filter(x=>x.startsWith(dir+"/")&&/\/[a-f0-9]{64}\.json$/.test(x)))){
   if(out.has(file))out.set(file,null);else out.set(file,{commit,first});
  }
 }
 // A changed, deleted, untracked or renamed worktree file is not the committed evidence.
 const dirty=git(["status","--porcelain=v1","--no-renames","--untracked-files=all","-z","--",dir]);
 for(const entry of dirty.split("\0"))if(entry.length>3)out.delete(entry.slice(3));
 return out;
}
module.exports={clocks};
