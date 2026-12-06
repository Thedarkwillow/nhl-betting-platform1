"use strict";const {test}=require("node:test"),a=require("node:assert/strict"),{mirror,REPO}=require("../scripts/bdl-private-backup.cjs");
test("no token means no network",async()=>{const r=await mirror({},[],{client:()=>{throw Error("unexpected")}});a.equal(r.status,"private_backup_credentials_missing");});
test("public destination or wrong repository is rejected",async()=>{for(const d of [{private:false,visibility:"public",full_name:REPO,default_branch:"main"},{private:true,visibility:"private",full_name:"Thedarkwillow/nhl-betting-platform",default_branch:"main"}])await a.rejects(mirror({},[],{token:"fixture",client:async()=>Response.json(d)}),/backup_repo_not_private/);});
test("empty private archive verification makes no provider calls",async()=>{const r=await mirror({},[],{token:"fixture",client:async()=>Response.json({private:true,visibility:"private",full_name:REPO,default_branch:"main"})});a.equal(r.providerRequests,0);a.equal(r.mirrored,0);a.equal(r.status,"private_backup_no_verified_pages");});


test("verified compressed page is mirrored and read back byte-for-byte; tampering is rejected",async()=>{
 const {partition,pageKey}=require("../scripts/bdl-history-archive.cjs"),{gzipSync}=require("node:zlib"),{createHash}=require("node:crypto");
 const p=partition("games",2025),raw=Buffer.from(JSON.stringify({data:[{id:10,season:2025}],meta:{}}));
 const bytes=Buffer.from(JSON.stringify({kind:"bdl_archive_page_v1",partition:p.id,index:0,cursor:null,nextCursor:null,previousDigest:null,observedAt:"2026-12-02T04:00:00Z",rawSha256:createHash("sha256").update(raw).digest("hex"),rows:1,gzipBase64:gzipSync(raw).toString("base64")})+"\n");
 const archive={read:async k=>k===pageKey(p,0)?bytes:null};
 let stored=null,tamper=false;
 const client=async(url,o)=>{if(url.endsWith(REPO))return Response.json({private:true,visibility:"private",full_name:REPO,default_branch:"main"});if(o.method==="PUT"){stored=Buffer.from(JSON.parse(o.body).content,"base64");return Response.json({});}return stored?Response.json({encoding:"base64",content:(tamper?Buffer.from("tampered"):stored).toString("base64")}):new Response("",{status:404});};
 const r=await mirror(archive,[p],{token:"fixture",client});a.equal(r.mirrored,1);a.equal(r.verified,1);a.equal(r.providerRequests,0);a.ok(stored.equals(bytes));
 const replay=await mirror(archive,[p],{token:"fixture",client});a.equal(replay.mirrored,0);a.equal(replay.verified,1);
 tamper=true;await a.rejects(mirror(archive,[p],{token:"fixture",client}),/backup_digest_mismatch/);
});
test("post-write read lag (404/503) is retried a bounded number of times, then fails closed",async()=>{
 const {partition,pageKey}=require("../scripts/bdl-history-archive.cjs"),{gzipSync}=require("node:zlib"),{createHash}=require("node:crypto");
 const p=partition("games",2025),raw=Buffer.from(JSON.stringify({data:[{id:10,season:2025}],meta:{}}));
 const bytes=Buffer.from(JSON.stringify({kind:"bdl_archive_page_v1",partition:p.id,index:0,cursor:null,nextCursor:null,previousDigest:null,observedAt:"2026-12-02T04:00:00Z",rawSha256:createHash("sha256").update(raw).digest("hex"),rows:1,gzipBase64:gzipSync(raw).toString("base64")}));
 const archive={read:async k=>k===pageKey(p,0)?bytes:null};
 const mk=lagReads=>{let stored=null,gets=0;return {gets:()=>gets,client:async(url,o)=>{if(url.endsWith(REPO))return Response.json({private:true,visibility:"private",full_name:REPO,default_branch:"main"});if(o.method==="PUT"){stored=bytes;return Response.json({});}if(!stored){gets++;return new Response("{}",{status:404});}gets++;if(gets<=lagReads+1)return new Response("{}",{status:503});return Response.json({encoding:"base64",content:stored.toString("base64")});}};};
 const ok=mk(2),r=await mirror(archive,[p],{token:"fixture",client:ok.client,retryDelayMs:1});a.equal(r.verified,1);
 const bad=mk(99);await a.rejects(mirror(archive,[p],{token:"fixture",client:bad.client,retryDelayMs:1}),/backup_read_failed_503/);
});
