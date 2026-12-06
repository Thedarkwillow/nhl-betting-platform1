"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("fs"),os=require("os"),path=require("path"),cp=require("child_process");
const {pullInto,pushNew,DIRS}=require("../scripts/esports-prospective-r2-sync.cjs");
const chain=require("../scripts/r2-restricted-chain.cjs");
function fake(){const m=new Map();return {m,async read(k,o){if(!m.has(k)){if(o?.missingOk)return null;throw Error("missing");}return m.get(k);},async putIfAbsent(k,b){if(m.has(k))return false;m.set(k,b);return true;}};}
const P="morning/restricted-chain/esports-prospective";
test("pull places files by kind, attributes first-entry receipt clocks, and a later duplicate never moves provenance",async()=>{
 const f=fake();let t=Date.parse("2026-12-06T20:00:00Z");const clock=()=>new Date(t+=1000).toISOString();
 await chain.push(f,P,[{name:"freeze__20261207T063500Z.json",bytes:Buffer.from('{"rows":[1]}')}],{clock});
 await chain.push(f,P,[{name:"freeze__20261207T063500Z.json",bytes:Buffer.from('{"rows":[1]}')},{name:"offers__o1.json",bytes:Buffer.from("{}")},{name:"junk.txt",bytes:Buffer.from("x")}],{clock});
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"esp-")),r=await pullInto(f,root);
 a.equal(r.files,2);a.equal(r.withReceipt,2);
 const prov=JSON.parse(fs.readFileSync(path.join(root,".r2-provenance.json"),"utf8")).files;
 a.equal(prov[DIRS.freeze+"/20261207T063500Z.json"].entry,0);a.equal(prov[DIRS.offers+"/o1.json"].entry,1);
 a.ok(prov[DIRS.freeze+"/20261207T063500Z.json"].receiptAt<prov[DIRS.offers+"/o1.json"].receiptAt);
});
test("push sends only new freeze files and the next pull attributes them to their own entry",async()=>{
 const f=fake(),root=fs.mkdtempSync(path.join(os.tmpdir(),"esp-"));
 await pullInto(f,root);fs.mkdirSync(path.join(root,DIRS.freeze),{recursive:true});
 fs.writeFileSync(path.join(root,DIRS.freeze,"x1.json"),'{"a":1}');
 const p=await pushNew(f,root);a.equal(p.status,"restricted_chain_push_verified");
 a.equal((await pushNew(f,root)).status,"restricted_chain_push_verified","not yet in provenance until the next pull");
 const root2=fs.mkdtempSync(path.join(os.tmpdir(),"esp-"));await pullInto(f,root2);
 a.equal((await pushNew(f,root2)).status,"nothing_to_archive");
});
test("the prospective archive refuses R2 mode without provenance and rejects files lacking a receipt",()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"esp-"));
 fs.mkdirSync(path.join(root,DIRS.freeze),{recursive:true});fs.writeFileSync(path.join(root,DIRS.freeze,"a.json"),"{}");
 const run=()=>cp.spawnSync(process.execPath,["scripts/esports-prospective-archive.cjs",root,"audit"],{env:{PATH:process.env.PATH,RESTRICTED_STORAGE:"r2"},encoding:"utf8"});
 a.equal(run().status,1);
 fs.writeFileSync(path.join(root,".r2-provenance.json"),JSON.stringify({kind:"esports_r2_provenance_v1",files:{[DIRS.freeze+"/a.json"]:{entry:0,recordedAt:"2026-12-06T20:00:00.000Z",receiptAt:null}}}));
 const out=run();a.equal(out.status,0);a.match(out.stdout,/"frozenFiles":\{"read":0,"rejected":1\}/);
});

test("an empty chain still produces a valid root with an empty provenance file",async()=>{
 const f=fake(),root=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"esp-")),"not-created-yet");
 const r=await pullInto(f,root);a.equal(r.files,0);
 a.deepEqual(JSON.parse(fs.readFileSync(path.join(root,".r2-provenance.json"),"utf8")).files,{});
});
