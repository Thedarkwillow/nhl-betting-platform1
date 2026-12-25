"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {createHash}=require("node:crypto"),{spawnSync}=require("node:child_process");
const S=require("../src/settlement-archive.cjs"),{makeArchive}=require("../src/morning-r2-archive.cjs"),{rangeReader}=require("../src/settlement-range-reader.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex");
const config={account:"a".repeat(32),bucket:"test-bucket",access:"A".repeat(20),secret:"s".repeat(20)};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"settlement-ranges-"));
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
// The real worker with only its network replaced: objects come from files, delivered in small pieces and out of order.
const workerFile=path.join(dir,"worker.cjs");
fs.writeFileSync(workerFile,`"use strict";const fs=require("node:fs"),path=require("node:path");let n=0;
globalThis.fetch=async(url,{headers})=>{const f=path.join(${JSON.stringify(dir)},path.basename(new URL(url).pathname));
 if(f.endsWith("denied.json"))return new Response(null,{status:403});
 if(f.endsWith("crash.json"))process.exit(1);
 if(!fs.existsSync(f))return new Response(null,{status:404});
 const b=fs.readFileSync(f),[,s,e]=headers.range.match(/bytes=(\\d+)-(\\d+)/).map(Number),part=b.subarray(s,e+1);
 await new Promise(r=>setTimeout(r,(n++%3)*4));
 let p=0;return new Response(new ReadableStream({pull(c){if(p>=part.length)return c.close();c.enqueue(new Uint8Array(part.subarray(p,p+=501)));}}),{status:206,headers:{"content-range":"bytes "+s+"-"+(s+part.length-1)+"/"+b.length}});};
require(${JSON.stringify(path.resolve(__dirname,"../src/settlement-range-worker.cjs"))});`);
const docOf=(n,v=0)=>({kind:S.KIND,grades:Array.from({length:n},(_,i)=>({sport:"NBA",slot:"06",platform:"PrizePicks",offerId:"o"+i,asOf:"2026-12-16T14:00:00Z",
 note:'brace } [ quote " \\ é '+i,nested:{a:[1,{b:"]}"}]},outcome:i%7===v?"higher":"pending"})),report:{date:"2026-12-16",nested:{x:[1,2]}}});
function archive(fallback=async()=>{throw Error("fallback_not_expected");},opts={}){
 return {read:async()=>{throw Error("whole_read_not_expected");},sharedRange:rangeReader(config,fallback,{file:workerFile,slotBytes:5000,...opts})};
}
const key=f=>"morning/paper-cal-v1/assessments/"+f;
const put=(f,d)=>{const b=Buffer.from(JSON.stringify(d)+"\n");fs.writeFileSync(path.join(dir,f),b);return b;};

test("small documents: same result, digest and size as a whole read, including one read at a time and many at once",async()=>{
 const a=archive(),docs=[docOf(1),docOf(90),docOf(200,2),docOf(200,3)],bytes=docs.map((d,i)=>put("2026-12-1"+i+".json",d));
 for(const reuseMin of [0,1e9]){
  const got=await Promise.all(docs.map((_,i)=>S.readSettlement(a,key("2026-12-1"+i+".json"),{chunk:5000,reuseMin})));
  got.forEach((g,i)=>{assert.deepEqual(g.doc,docs[i]);assert.equal(g.digest,sha(bytes[i]));assert.equal(g.bytes,bytes[i].length);});
 }
 assert.equal(await S.readSettlement(a,key("2026-12-30.json"),{chunk:5000}),null);
 await assert.rejects(S.readSettlement(a,key("denied.json"),{chunk:5000}),/^Error: r2_read_denied$/);
});
test("streamed documents stay correct although each shared slot is reused, also with two readers at once",async()=>{
 const {readRanged}=S,a=archive(),d=docOf(400),e=docOf(400,4),b=put("2026-12-21.json",d),c=put("2026-12-22.json",e);
 for(const chunk of [97,1000,5000]){
  const [x,y]=await Promise.all([["2026-12-21.json"],["2026-12-22.json"]].map(([f])=>readRanged(a,key(f),{chunk,range:a.sharedRange})));
  assert.deepEqual(x.doc,d);assert.deepEqual(y.doc,e);assert.equal(x.digest,sha(b));assert.equal(y.digest,sha(c));
 }
 // A failed read gives its slots back: later reads still finish.
 fs.writeFileSync(path.join(dir,"bad.json"),b.subarray(0,b.length-60));
 for(let i=0;i<4;i++)await assert.rejects(readRanged(a,key("bad.json"),{chunk:1000,range:a.sharedRange}),/invalid_settlement_archive/);
 fs.writeFileSync(path.join(dir,"bad2.json"),Buffer.concat([Buffer.from("[1,2]"),b]));
 for(let i=0;i<4;i++)await assert.rejects(readRanged(a,key("bad2.json"),{chunk:1000,range:a.sharedRange}),/invalid_settlement_archive/);
 assert.deepEqual((await readRanged(a,key("2026-12-21.json"),{chunk:1000,range:a.sharedRange})).doc,d);
});
test("a worker that dies or cannot start is replaced by reads in this thread",async()=>{
 const d=docOf(150),b=put("2026-12-23.json",d);let used=0;
 const direct=async(k,s,e)=>{used++;return {bytes:b.subarray(s,e+1),total:b.length};};
 const a=archive(direct);
 assert.deepEqual((await S.readSettlement(a,key("crash.json"),{chunk:5000})).doc,d);
 assert.deepEqual((await S.readSettlement(a,key("2026-12-23.json"),{chunk:5000})).doc,d);assert.ok(used>2);
 const none=archive(direct,{file:path.join(dir,"no-such-worker.cjs")});
 assert.deepEqual((await S.readSettlement(none,key("2026-12-23.json"),{chunk:5000})).doc,d);
});
test("only the real client gets off-thread ranges, and an idle worker does not keep a process alive",()=>{
 assert.equal(typeof makeArchive(config).sharedRange,"function");
 assert.equal(makeArchive(config,{client:async()=>new Response(null,{status:404})}).sharedRange,undefined);
 assert.equal(makeArchive(config,{clock:()=>new Date(0)}).sharedRange,undefined);
 put("2026-12-24.json",docOf(3));
 const r=spawnSync(process.execPath,["-e",`const {rangeReader}=require(${JSON.stringify(path.resolve(__dirname,"../src/settlement-range-reader.cjs"))});
  rangeReader(${JSON.stringify(config)},null,{file:${JSON.stringify(workerFile)},slotBytes:5000})("${key("2026-12-24.json")}",0,99).then(r=>{console.log(r.bytes.length);r.release();});`],{encoding:"utf8",timeout:20000});
 assert.equal(r.status,0,r.stderr);assert.equal(r.stdout.trim(),"100");
});
