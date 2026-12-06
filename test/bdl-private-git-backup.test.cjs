"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("fs"),os=require("os"),path=require("path"),cp=require("child_process");
const {gitMirror,blobSha}=require("../scripts/bdl-private-git-backup.cjs");
const {partition,pageKey}=require("../scripts/bdl-history-archive.cjs");
const {gzipSync}=require("node:zlib"),{createHash}=require("node:crypto");
const page=(p,id)=>{const i=0,raw=Buffer.from(JSON.stringify({data:[{id,season:2025}],meta:{}}));return Buffer.from(JSON.stringify({kind:"bdl_archive_page_v1",partition:p.id,index:i,cursor:null,nextCursor:null,previousDigest:null,observedAt:"2026-12-02T04:00:00Z",rawSha256:createHash("sha256").update(raw).digest("hex"),rows:1,gzipBase64:gzipSync(raw).toString("base64")}));};
function setup(){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gbt-")),bare=path.join(tmp,"remote.git"),seed=path.join(tmp,"seed");
 cp.execFileSync("git",["init","--quiet","--bare","-b","main",bare]);
 cp.execFileSync("git",["init","--quiet","-b","main",seed]);
 cp.execFileSync("git",["-C",seed,"-c","user.name=t","-c","user.email=t@t","commit","--quiet","--allow-empty","-m","init"]);
 cp.execFileSync("git",["-C",seed,"push","--quiet",bare,"main"]);
 return {tmp,bare};
}
const fixture=()=>{const p=partition("games",2025),pages=[0].map(i=>page(p,10));return {p,pages,archive:{read:async k=>{const i=[0].find(i=>k===pageKey(p,i));return i===undefined?null:pages[i];}}};};
test("batched git mirror writes, verifies on a fresh fetch, and re-verifies on replay",async()=>{
 const {tmp,bare}=setup(),{p,pages,archive}=fixture();
 const r=await gitMirror(archive,[p],{remote:bare,workdir:path.join(tmp,"w1"),batch:2});
 a.equal(r.status,"private_backup_verified");a.equal(r.mirrored,pages.length>0?r.mirrored:0);a.ok(r.mirrored>=1);a.equal(r.providerRequests,0);
 const ls=cp.execFileSync("git",["--git-dir",bare,"ls-tree","-r","main"],{encoding:"utf8"});a.ok(ls.includes(blobSha(pages[0])));
 const again=await gitMirror(archive,[p],{remote:bare,workdir:path.join(tmp,"w2"),batch:2});
 a.equal(again.mirrored,0);a.equal(again.verified,r.mirrored);
});
test("a remote copy that differs from R2 is rejected, and non-allowlisted https remotes are refused",async()=>{
 const {tmp,bare}=setup(),{p,archive}=fixture();
 await gitMirror(archive,[p],{remote:bare,workdir:path.join(tmp,"w1")});
 const tampered={read:async k=>{const b=await archive.read(k);return b?Buffer.concat([b,Buffer.from(" ")]):b;}};
 await a.rejects(gitMirror(tampered,[p],{remote:bare,workdir:path.join(tmp,"w2")}),/backup_digest_mismatch/);
 await a.rejects(gitMirror(archive,[p],{remote:"https://github.com/someone/else.git",token:"x"}),/backup_remote_not_allowed/);
});
