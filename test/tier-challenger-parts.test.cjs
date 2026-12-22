"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const X=require("../src/tier-challenger-evaluation.cjs"),P=require("../src/tier-challenger-parts.cjs");
const D="a".repeat(64);
// Synthetic NHL league (as in challenger-v2-evaluation.test.cjs) moved to November-December so every model's
// reserve date falls inside it, with standard rows plus PrizePicks Goblin/Demon and Underdog alternate offers.
function league({seed=11,players=10,games=60}={}){
 let s=seed;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const pois=mu=>{let L=Math.exp(-mu),k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const T=["BOS","TBL","NJD","LAK","SJS","TOR","MTL","UTA"];const finals=[],grades=[];const start=Date.parse("2026-10-20T20:00:00Z");
 for(let p=0;p<players;p++){const mu=1.5+p%5,team=T[p%8];
  for(let g=0;g<games;g++){
   const t=start+g*86400000,startAt=new Date(t).toISOString(),availableAt=new Date(t+4*3600000).toISOString(),home=(g+p)%2===0,opp=T[(p+1+g)%8]===team?T[(p+2+g)%8]:T[(p+1+g)%8];
   const v=pois(mu*(home?1.35:0.7)),eventId="e"+g+"_"+p;
   finals.push({sport:"NHL",market:"sog",playerId:"p"+p,eventId,startAt,availableAt,value:v,officialFinal:true,team,opponent:opp,workload:{unit:"ice_minutes",value:18},venueV2:home?"home":"away"});
   if(g<25)continue;
   const row=(platform,tier,line)=>grades.push({platform,sport:"NHL",market:"sog",period:"full_game",eventId,playerId:"p"+p,line,tier,team,opponent:opp,
    asOf:new Date(t-3*3600000).toISOString(),startAt,outcome:v>line?"higher":"lower",probability:{higher:0.5,lower:0.5},baseline:{higher:0.5,lower:0.5}});
   row("PrizePicks","standard",mu-0.5);row("Underdog","standard",mu-0.5);
   row("PrizePicks","goblin",Math.max(0.5,mu-1.5));row("PrizePicks","demon",mu+1.5);row("Underdog","native_variant",mu+0.5);
  }}
 return {finals,grades};
}
const opts={generatedAt:"2026-12-20T00:00:00.000Z"};
const parts=(grades,finals,o=opts)=>P.UNITS.map(u=>P.part(u.tier,u.phase,grades,finals,o,D));
test("parallel tier x phase parts merge to the serial report byte for byte, with fitted scores",()=>{
 const {finals,grades}=league();
 const serial=X.evaluateTiers(grades,finals,opts);
 const ps=parts(grades,finals),merged=P.merge(ps,D);
 a.equal(JSON.stringify(merged),JSON.stringify(serial));
 for(const tier of P.TIERS){const t=serial.tiers[tier];a.ok(t.rows>100,tier+" rows");
  a.ok(t.development.identicalRows>0,tier+" identical development rows");
  for(const m of ["v1","v2","v3","v4"]){a.ok(t.development.models[m]?.n>0,tier+" development "+m);a.ok(t.prospective[m].metrics?.n>0,tier+" prospective "+m);}}
 // Completion order does not matter.
 a.equal(JSON.stringify(P.merge([...ps].reverse(),D)),JSON.stringify(serial));
});
test("skipping the discarded ablation leaves every written probability identical and always restores the frozen group lists",()=>{
 const {finals,grades}=league({players:10,games:55}),before=JSON.stringify(X.GROUP_LISTS),ctx=X.tierInputs(grades,finals,opts);
 const score=(name,skipAblation)=>{const {rows,idx}=X.buildTierRows(grades,finals,"demon");
  X.scoreModel(name,rows,ctx.std,finals,idx,X.RESERVES[name],{...ctx,skipAblation});return JSON.stringify(rows.map(r=>r.c));};
 for(const name of ["v1","v2","v3","v4"]){const full=score(name,false);
  a.ok(full.includes(X.KEYS[name]),name+" scored");a.equal(score(name,true),full,name);a.equal(JSON.stringify(X.GROUP_LISTS),before);
  X.withoutAblation(name,()=>a.equal(Object.keys(X.GROUP_LISTS[name]).length,0));
  a.throws(()=>X.withoutAblation(name,()=>{throw Error("boom");}),/boom/);a.equal(JSON.stringify(X.GROUP_LISTS),before);}
});
test("merge rejects missing, duplicate, mixed-digest and inconsistent parts",()=>{
 const {finals,grades}=league({players:8,games:45});
 const ps=parts(grades,finals);
 a.throws(()=>P.merge(ps.slice(1),D));
 a.throws(()=>P.merge([...ps.slice(1),ps[1]],D));
 a.throws(()=>P.merge(ps.map((p,i)=>i===2?{...p,inputDigest:"b".repeat(64)}:p),D));
 a.throws(()=>P.merge(ps,"b".repeat(64)));
 a.throws(()=>P.merge(ps.map((p,i)=>i===3?{...p,meta:{...p.meta,generatedAt:"2026-12-21T00:00:00.000Z"}}:p),D));
 a.throws(()=>P.merge(ps.map((p,i)=>i===0?{...p,result:{...p.result,rows:p.result.rows+1}}:p),D));
 a.throws(()=>P.merge(ps.map((p,i)=>i===1?{...p,result:{...p.result,prospective:{v1:p.result.prospective.v1}}}:p),D));
 a.throws(()=>P.part("goblin","development",grades,finals,opts,"short"));
 a.throws(()=>P.part("standard","development",grades,finals,opts,D));
});
test("empty inputs merge to the serial empty report",()=>{
 const o={generatedAt:"2026-12-10T00:00:00Z",stdRows:[]};
 a.equal(JSON.stringify(P.merge(parts([],[],o),D)),JSON.stringify(X.evaluateTiers([],[],o)));
});
const S=require("../src/tier-input-snapshot.cjs"),E=require("../scripts/evaluate-tier-challengers.cjs");
const memArchive=()=>{const m=new Map();return {m,async putIfAbsent(k,b){if(m.has(k))return false;m.set(k,Buffer.from(b));return true;},async read(k,{missingOk=false}={}){if(!m.has(k)){if(missingOk)return null;throw Error("r2_read_denied");}return Buffer.from(m.get(k));}};};
const immutable=async(a,k,b)=>{await a.putIfAbsent(k,b);const got=await a.read(k);if(!b.equals(got))throw Error("immutable_readback_mismatch");return S.sha(b);};
test("input snapshot is lossless, chunked, digest-checked and refuses non-plain values",async()=>{
 const odd={a:NaN,b:Infinity,c:-Infinity,d:-0,e:undefined,f:[1,undefined,null],g:{h:"x"}};
 const input={header:{generatedAt:"2026-12-20T00:00:00.000Z",lookbackDays:45,v5Weights:{},sources:{n:1}},grades:[odd,{k:1}],finals:[],espn:[{deep:{x:[1,2]}}],nflSnaps:null,nflRosters:[]};
 const gz=await S.encodeSnapshot(input),back=await S.decodeSnapshot(gz);
 a.deepStrictEqual(back,input);a.ok(Object.is(back.grades[0].d,-0));a.ok("e" in back.grades[0]);
 const arch=memArchive();
 const w=await S.writeSnapshot(arch,"morning/tier-challenger-inputs-v1/2026-12-20/1-1",gz,{immutable});
 a.deepStrictEqual(await S.decodeSnapshot((await S.readSnapshot(arch,w.manifestKey,w.digest)).bytes),input);
 await a.rejects(S.readSnapshot(arch,w.manifestKey,"b".repeat(64)));
 await a.rejects(S.readSnapshot(arch,w.manifestKey,"short"));
 const chunkKey=[...arch.m.keys()].find(k=>k.includes("-part-0000"));arch.m.set(chunkKey,Buffer.concat([arch.m.get(chunkKey),Buffer.from("x")]));
 await a.rejects(S.readSnapshot(arch,w.manifestKey,w.digest));
 await a.rejects(S.encodeSnapshot({...input,grades:[{m:new Map()}]}));
 await a.rejects(S.encodeSnapshot({...input,grades:[{t:new Date(0)}]}));
 await a.rejects(S.encodeSnapshot({...input,grades:[{"$tierSnapshotTag":"u"}]}));
});
test("workflow modes: parts from the pinned snapshot merge to the serial report; publication needs verified parity",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
 const {finals,grades}=league();
 const input={header:{generatedAt:"2026-12-20T00:00:00.000Z",lookbackDays:45,v5Weights:{},sources:{settlementDocuments:3}},grades,finals,espn:[],nflSnaps:null,nflRosters:null};
 const arch=memArchive(),gz=await S.encodeSnapshot(input),w=await S.writeSnapshot(arch,"morning/tier-challenger-inputs-v1/2026-12-20/1-1",gz,{immutable});
 const pinned=await E.loadPinned(arch,w.manifestKey,w.digest);
 const serial=E.finish(X.evaluateTiers(grades,finals,E.evalOptions(input)),input);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"tier-parts-")),files=P.UNITS.map(u=>{const f=path.join(dir,u.tier+"-"+u.phase+".json");fs.writeFileSync(f,JSON.stringify(E.runPart(pinned,u.tier,u.phase,w.digest)));return f;});
 const meta={digest:w.digest,generatedAt:input.header.generatedAt,sources:input.header.sources},pf=path.join(dir,"parity.json");
 const v=E.parity(pinned,w.digest);a.equal(v.status,"identical");a.ok(v.tried[0].scoredModelRows>0);
 fs.writeFileSync(pf,JSON.stringify(v));
 a.equal(JSON.stringify(E.mergeFiles(meta,files,pf)),JSON.stringify(serial));
 fs.writeFileSync(pf,JSON.stringify({...v,status:"parity_mismatch"}));a.throws(()=>E.mergeFiles(meta,files,pf),/parity_not_verified/);
 fs.writeFileSync(pf,JSON.stringify({...v,inputDigest:"b".repeat(64)}));a.throws(()=>E.mergeFiles(meta,files,pf),/parity_not_verified/);
 fs.writeFileSync(pf,JSON.stringify(v));a.throws(()=>E.mergeFiles(meta,files.slice(1),pf));
 a.throws(()=>E.mergeFiles({...meta,generatedAt:"2026-12-21T00:00:00.000Z"},files,pf),/cutoff/);
});

const zlib=require("node:zlib");
const streamFixture={header:{generatedAt:"2026-12-20T00:00:00Z"},grades:[null,{text:"雪😀",a:undefined,b:NaN,c:Infinity,d:-Infinity,e:-0}],finals:[],espn:[null],nflSnaps:null,nflRosters:[]};
test("streamed snapshot preserves exact tagged values, literal null and null sections at chunk boundaries",async()=>{
 const gz=await S.encodeSnapshot(streamFixture);
 for(const chunkSize of [64,128,1024,65536]){
  let stats;
  a.deepStrictEqual(await S.decodeSnapshot(gz,{chunkSize,onStats:s=>stats=s}),streamFixture);
  a.ok(stats.expandedBytes>0&&stats.maxLineBytes>0&&stats.lines===5);
 }
});
test("stream decoder rejects truncated gzip, malformed counts, oversized lines and duplicate null sentinel",async()=>{
 const gz=await S.encodeSnapshot(streamFixture);
 await a.rejects(S.decodeSnapshot(gz.subarray(0,-3)));
 await a.rejects(S.decodeSnapshot(gz,{maxLineBytes:8}),/line_limit/);
 const raw=zlib.gunzipSync(gz).toString();
 const [header,...rest]=raw.trimEnd().split("\n");
 const h=JSON.parse(header);h.counts.grades=99;
 await a.rejects(S.decodeSnapshot(zlib.gzipSync([JSON.stringify(h),...rest].join("\n")+"\n")),/count_mismatch/);
 await a.rejects(S.decodeSnapshot(zlib.gzipSync(raw+'["nflSnaps",null]\n')),/count_mismatch/);
});
test("over 2^31 expanded bytes without a whole-buffer string conversion",async()=>{
 // Whitespace is legal JSON. Padding gives an actual >2 GiB expanded gzip with small parsed records.
 const n=2050,header={kind:S.KIND,counts:{grades:n,finals:0,espn:0,nflSnaps:null,nflRosters:null}};
 const gz=zlib.createGzip({level:1}),chunks=[];
 gz.on("data",c=>chunks.push(c));
 const done=new Promise((resolve,reject)=>{gz.on("end",resolve);gz.on("error",reject);});
 const put=async v=>{if(!gz.write(v))await new Promise(resolve=>gz.once("drain",resolve));};
 await put(JSON.stringify(header)+"\n");
 const padding=" ".repeat(1024*1024);
 for(let i=0;i<n;i++)await put(JSON.stringify(["grades",i])+padding+"\n");
 await put('["nflSnaps",null]\n["nflRosters",null]\n');gz.end();await done;
 let stats;const out=await S.decodeSnapshot(Buffer.concat(chunks),{onStats:s=>stats=s});
 a.ok(stats.expandedBytes>2**31);a.equal(out.grades.length,n);
 a.deepStrictEqual(out.grades,Array.from({length:n},(_,i)=>i));
 console.log(JSON.stringify(stats));
});

test("tier prepare PBP archive discovery matches the original exact grade-clock reads across DST and repeated grades",async()=>{
 const tier=require("../scripts/evaluate-tier-challengers.cjs"),reader=require("../scripts/v5-nfl-pbp-archive.cjs");
 const clocks=["2026-03-08T09:59:59Z","2026-03-08T10:00:00Z","2026-11-01T08:59:59Z","2026-12-21T20:00:00Z"];
 const input=Array.from({length:10000},(_,i)=>({sport:"NFL",asOf:clocks[i%4]}));
 input.push({sport:"NBA",asOf:"2026-01-01T00:00:00Z"},{sport:"NFL",asOf:"invalid"},{sport:"NFL"});
 const keys=[],baselineKeys=[],baseline=await reader.load({read:async k=>{baselineKeys.push(k);return null;}},clocks.map(asOf=>({sport:"NFL",asOf})));
 const snapshot=await tier.loadPbpArchive({read:async k=>{keys.push(k);return null;}},input);
 a.equal(snapshot.distinctOfferClocks,4);a.deepStrictEqual(keys,baselineKeys);
 a.deepStrictEqual(snapshot.pbp.diagnostics,baseline.diagnostics);a.deepStrictEqual(snapshot.pbp.packets,baseline.packets);
 a.deepStrictEqual(snapshot.pbp.forOffer(input[0]),baseline.forOffer(input[0]));a.equal(input.length,10003);
});
