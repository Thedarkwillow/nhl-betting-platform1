"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("fs"),os=require("os"),path=require("path"),cp=require("child_process");
test("a restricted root without .git is refused unless R2 storage is declared; the repo root is always refused",()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"r2root-")),root=path.join(tmp,"restricted");fs.mkdirSync(root);
 const run=(r,env={})=>cp.spawnSync(process.execPath,["scripts/esports-free-source-adapters.cjs",r,path.join(tmp,"out.json")],{env:{PATH:process.env.PATH,RESTRICTED_DESTINATION_VERIFIED:"1",RUNNER_TEMP:tmp,...env},encoding:"utf8"});
 a.equal(run(root).status,1);
 a.equal(run(path.resolve(".")).status,1);
 a.equal(run(path.resolve("."),{RESTRICTED_STORAGE:"r2"}).status,1,"repository root stays refused");
 a.match(fs.readFileSync("scripts/esports-free-source-adapters.cjs","utf8"),/RESTRICTED_STORAGE==="r2"/);
});
