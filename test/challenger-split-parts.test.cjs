"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const P=require("../src/challenger-split-parts.cjs"),R=require("../scripts/challenger-split-report.cjs");
const V={v3:require("../scripts/evaluate-challenger-v3.cjs"),v4:require("../scripts/evaluate-challenger-v4.cjs")};
const validate={v3:require("../src/challenger-v3-evaluation.cjs").validatePublic,v4:require("../src/challenger-v4-evaluation.cjs").validatePublic};
const D="a".repeat(64),AT="2026-12-20T00:00:00.000Z",json=x=>JSON.parse(JSON.stringify(x));
// Synthetic NHL league from October 20 to December 18, with standard offers over the last weeks, so the development
// cut and the December 10 reserve both contain fitted, scored rows.
function league({seed=11,players=10,games=60}={}){
 let s=seed;const rnd=()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
 const pois=mu=>{let L=Math.exp(-mu),k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const T=["BOS","TBL","NJD","LAK","SJS","TOR","MTL","UTA"],finals=[],grades=[],start=Date.parse("2026-10-20T20:00:00Z");
 for(let p=0;p<players;p++){const mu=1.5+p%5,team=T[p%8];
  for(let g=0;g<games;g++){
   const t=start+g*86400000,startAt=new Date(t).toISOString(),home=(g+p)%2===0,opponent=T[(p+1+g)%8]===team?T[(p+2+g)%8]:T[(p+1+g)%8];
   const v=pois(mu*(home?1.35:0.7)),eventId="e"+g+"_"+p,base={sport:"NHL",market:"sog",eventId,playerId:"p"+p,startAt,team,opponent};
   finals.push({...base,availableAt:new Date(t+4*3600000).toISOString(),value:v,officialFinal:true,workload:{unit:"ice_minutes",value:18},venueV2:home?"home":"away"});
   if(g<25)continue;
   for(const [platform,tier,line] of [["PrizePicks","standard",mu-0.5],["Underdog","standard",mu-0.5],["PrizePicks","goblin",Math.max(0.5,mu-1.5)]])
    grades.push({...base,platform,tier,line,period:"full_game",asOf:new Date(t-3*3600000).toISOString(),outcome:v>line?"higher":"lower",probability:{higher:0.5,lower:0.5},baseline:{higher:0.5,lower:0.5}});
  }}
 return {finals,grades};
}
function input({grades,finals}){
 return {header:{generatedAt:AT,nbaArchive:{candidates:0,archived:0,unreadable:0},nflArchive:{seasons:[],requests:0},sources:{settlementDocuments:3,lookbackDays:45,officialFinals:finals.length}},
  grades:grades.filter(g=>g.tier==="standard"),finals,espn:[],nflSnaps:[],nflRosters:[]};
}
const partsOf=(v,i,digest=D)=>P.PHASES.map(phase=>json({challenger:v,phase,inputDigest:digest,report:V[v].evaluateInputs(i,{phase})}));
for(const v of ["v3","v4"])test(v+" splits join to the serial report byte for byte, with scored rows in both",()=>{
 const i=input(league()),serial=V[v].evaluateInputs(i),ps=partsOf(v,i),out=P.merge(ps,D,validate[v]);
 a.equal(JSON.stringify(out),JSON.stringify(serial));
 for(const k of P.PHASES){a.ok(serial[k].rows.tripleScored>50,k);a.ok(Object.values(serial[k][v].ablation).some(x=>x?.rows>0),k+" ablation");}
 a.notEqual(serial.development.cut,serial.reserve.cut);a.equal(serial.reserve.untouched,true);
 a.equal(JSON.stringify(P.merge([...ps].reverse(),D,validate[v])),JSON.stringify(serial));
 // Dropping the other tiers before scoring changes nothing.
 const all=league();a.equal(JSON.stringify(V[v].evaluateInputs({...i,grades:all.grades})),JSON.stringify(serial));
});
for(const v of ["v3","v4"])test(v+" report is byte-identical when the older models' discarded ablation refits are skipped",()=>{
 const {GROUP_LISTS,withoutAblation}=require("../src/ablation-skip.cjs"),before=JSON.stringify(GROUP_LISTS),i=input(league());
 const full=V[v].evaluateInputs(i,{skipDiscarded:false}),fast=V[v].evaluateInputs(i);
 a.equal(JSON.stringify(fast),JSON.stringify(full));a.ok(full.reserve.rows.tripleScored>50);
 a.equal(JSON.stringify(GROUP_LISTS),before);
 // The lists come back after an error too, and an unknown model never runs.
 a.throws(()=>withoutAblation(["v1","v3"],()=>{a.equal(Object.keys(GROUP_LISTS.v1).length,0);throw Error("x");}),/^Error: x$/);a.equal(JSON.stringify(GROUP_LISTS),before);
 a.throws(()=>withoutAblation(["v1","v9"],()=>1),/ablation_skip_unknown_model/);
});
for(const v of ["v3","v4"])test(v+" ablation shares join to the serial report byte for byte; incomplete or differing shares are refused",()=>{
 const {GROUP_LISTS,shareGroups,withAblationGroups}=require("../src/ablation-skip.cjs"),before=JSON.stringify(GROUP_LISTS),i=input(league()),serial=V[v].evaluateInputs(i);
 const shares=()=>P.PHASES.flatMap(phase=>[1,2].map(k=>({challenger:v,phase,share:[k,2],inputDigest:D,report:V[v].evaluateInputs(i,{phase,share:[k,2]})}))),ps=json(shares());
 const pin={challenger:v,digest:D,absent:[],generatedAt:AT},join=x=>R.merge(v,pin,json(x));
 a.equal(JSON.stringify(join(ps)),JSON.stringify(serial));a.equal(JSON.stringify(join([...ps].reverse())),JSON.stringify(serial));
 a.equal(JSON.stringify(GROUP_LISTS),before);
 // Both shares carry real refits, and no share does the other's work.
 for(const p of ps){const t=p.report[p.phase][v].ablation;a.deepEqual(Object.keys(t),shareGroups(v,p.share));a.ok(Object.values(t).filter(x=>x?.rows>0).length>={v3:4,v4:5}[v]);}
 const bad=(fn,re)=>{const c=json(ps);a.throws(()=>join(fn(c)??c),re);};
 bad(c=>c.slice(1),/share_count/);bad(c=>[c[0],c[0],c[2],c[3]],/share_missing_or_duplicate/);
 bad(c=>{delete c[1].share;},/share_missing_or_duplicate/);
 bad(c=>{c[1].report.development.models.v3.brier+=1e-5;},/share_mismatch/);
 bad(c=>{c[1].inputDigest="b".repeat(64);},/share_mismatch/);
 bad(c=>{delete c[3].report.reserve[v].ablation.rest;},/share_groups/);
 bad(c=>{c[3].report.reserve[v].ablation.recentForm={rows:1,helpsBy:0};delete c[3].report.reserve[v].ablation.rest;},/share_groups/);
 const none=input({grades:[],finals:[]}),empty=P.PHASES.flatMap(phase=>[1,2].map(k=>json({challenger:v,phase,share:[k,2],inputDigest:D,report:V[v].evaluateInputs(none,{phase,share:[k,2]})})));
 a.equal(JSON.stringify(join(empty)),JSON.stringify(V[v].evaluateInputs(none)));
 a.deepEqual(R.shareOf("2/2"),[2,2]);a.equal(R.shareOf(undefined),null);for(const s of ["3/2","0/2","1","x"])a.throws(()=>R.shareOf(s),/invalid_share/);
 a.throws(()=>withAblationGroups({[v]:["nope"]},()=>1),/unknown_group/);
});
test("join rejects missing, duplicate, mixed or inconsistent splits",()=>{
 const ps=partsOf("v3",input(league({players:8,games:45}))),bad=(fn,re)=>{const c=json(ps);const r=fn(c)??c;a.throws(()=>P.merge(r,D,validate.v3),re);};
 bad(c=>c.slice(1),/count/);bad(c=>[c[0],c[0]],/duplicate/);
 bad(c=>{c[1].inputDigest="b".repeat(64);},/digest/);
 bad(c=>{c[1].report.generatedAt="2026-12-21T00:00:00.000Z";},/shared/);
 bad(c=>{c[1].report.challenger.revision="x";},/shared/);
 bad(c=>{c[1].report.reserve.rows.train++;},/row_total/);
 bad(c=>{c[1].report.reserve=null;},/reserve_missing/);
 bad(c=>{c[0].report.reserve=c[1].report.reserve;},/development_has_reserve/);
 bad(c=>{c[1].report.development=c[0].report.development;},/reserve_has_development/);
 a.throws(()=>P.merge(ps,"short",validate.v3));a.throws(()=>P.phaseOptions({},"other"),/unknown_phase/);
});
test("no graded rows yet: splits still join to the serial report",()=>{
 for(const v of ["v3","v4"]){const i=input({grades:[],finals:[]});a.equal(JSON.stringify(P.merge(partsOf(v,i),D,validate[v])),JSON.stringify(V[v].evaluateInputs(i)));}
});
test("input digest covers every section, row order and row boundaries",()=>{
 const i={header:{x:1},grades:[{a:1},{a:2}],finals:[],nfl:null},d=P.inputDigest(i);
 a.match(d,/^[a-f0-9]{64}$/);a.equal(P.inputDigest(json(i)),d);
 for(const c of [{...i,header:{x:2}},{...i,grades:[{a:2},{a:1}]},{...i,grades:[{a:1}],finals:[{a:2}]},{...i,nfl:[]}])a.notEqual(P.inputDigest(c),d);
 const many=Array.from({length:4001},(_,k)=>({k})),m=P.inputDigest({r:many});many[4000].k=-1;a.notEqual(P.inputDigest({r:many}),m);
});
// "shared" is the production archive: settlement documents are read through sharedRange, never through read().
for(const mode of ["whole","shared"])test("prepare, part and merge ("+mode+" reads): later archive writes stay out, changed inputs and code stop the run",async()=>{
 const {grades,finals}=league({players:4,games:60}),key="morning/paper-cal-v1/assessments/2026-12-19.json",store=new Map();
 const doc=g=>Buffer.from(JSON.stringify({kind:"restricted_morning_paper_settlement_v1",grades:g})+"\n");
 store.set(key,doc(grades));
 const arch={async read(k,{missingOk=false}={}){if(store.has(k))return store.get(k);if(missingOk)return null;throw Error("r2_read_denied");},async readRange(k){return store.get(k)??null;}};
 if(mode==="shared")arch.sharedRange=async(k,from,to)=>{const b=store.get(k);return b?{bytes:b.subarray(from,Math.min(to+1,b.length)),total:b.length,release(){}}:null;};
 // Real settlement reads and scoring; only the committed finals (absent from this fixture) are supplied directly.
 const {readGrades}=require("../scripts/evaluate-model-challengers.cjs"),script={evaluateInputs:V.v3.evaluateInputs,
  async loadInputs(x,{now}){const at=now().toISOString(),{grades:g,docs}=await readGrades(x,Date.parse(at),45);
   return {header:{generatedAt:at,sources:{settlementDocuments:docs,lookbackDays:45,officialFinals:finals.length}},grades:g,finals:json(finals)};}};
 const o={script,codeRevision:"c1"},pin=json(await R.prepare("v3",arch,{...o,now:()=>new Date(AT)}));
 a.equal(pin.sources.settlementDocuments,1);a.ok(pin.absent.length>0);a.ok(!JSON.stringify(pin).includes("morning/"));
 store.set(key.replace(".json","-recovery.json"),doc(grades.slice(0,5)));// archived after the pin
 const ps=json(await Promise.all(P.PHASES.map(p=>R.part("v3",arch,pin,p,o)))),out=R.merge("v3",pin,ps,{codeRevision:"c1"});
 a.equal(out.sources.settlementDocuments,1);a.equal(out.generatedAt,AT);
 await a.rejects(R.part("v3",arch,pin,"development",{...o,codeRevision:"c2"}),/code_revision/);
 await a.rejects(R.part("v4",arch,pin,"development",o),/invalid_pin/);await a.rejects(R.part("v3",arch,pin,"other",o),/invalid_phase/);
 a.throws(()=>R.merge("v3",{...pin,generatedAt:"2026-12-21T00:00:00.000Z"},ps,{codeRevision:"c1"}),/cutoff/);
 a.throws(()=>R.merge("v3",pin,[{...ps[0],challenger:"v4"},ps[1]],{codeRevision:"c1"}),/challenger_mismatch/);
 store.set(key,doc(grades.slice(1)));await a.rejects(R.part("v3",arch,pin,"development",o),/inputs_changed/);
});
for(const v of ["v3","v4"])test(v+" workflow runs both splits from one pin and publishes only the joined report",()=>{
 const s=require("node:fs").readFileSync(".github/workflows/challenger-"+v+"-evaluation.yml","utf8");
 a.match(s,/phase: \[development, reserve\]/);a.match(s,/needs: \[prepare, part\]/);
 for(const m of ["prepare","part","merge"])a.ok(s.includes("challenger-split-report.cjs "+m+" "+v+" "),m);
 const want=["development-1","development-2","reserve-1","reserve-2"];
 a.deepEqual([...s.matchAll(/challenger-artifacts\/challenger-part-([a-z0-9-]+)\//g)].map(m=>m[1]),want);a.match(s,/share: \[1, 2\]/);
 a.equal(s.split("contents: write").length,2);a.ok(s.indexOf("contents: write")>s.indexOf("\n  report:"));
});
