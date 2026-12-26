"use strict";
const test=require("node:test"),a=require("node:assert/strict");
const {buildBatch}=require("../scripts/neon-props-batch.cjs");
const idx="morning/challenger-pregame-v1/2026-12-11/index/0.json";
const snap=(rows,extra={})=>({kind:"restricted_challenger_pregame_v1",key:"morning/challenger-pregame-v1/2026-12-11/07-dddddddddddddddd.json",indexKey:idx,indexDigest:"c".repeat(64),digest:"d".repeat(64),startedAt:"2026-12-11T15:45:00Z",completedAt:"2026-12-11T16:35:00Z",readbackAt:"2026-12-11T16:40:00Z",
 revisions:{v1:"bfc753a139e7ba6e",v2:"137b7706d58d6b6d",v3:"15388355475c7ef7",v4:"62d35e5e7dc4b7cc"},v5:{revision:"0123456789abcdef"},rows,...extra});
const row=(id,extra={})=>({platform:"PrizePicks",sport:"NHL",market:"sog",line:2.5,tier:"goblin",offerId:id,asOf:"2026-12-11T14:00:00Z",startAt:"2026-12-12T00:00:00Z",
 pHigher:{v1:0.6,v2:0.55,v3:0.58,v4:0.61,v5:0.61},...extra});
const settle=(id,outcome,extra={})=>[JSON.stringify(["PrizePicks",id,"2026-12-11T14:00:00Z"]),{r:{platform:"PrizePicks",offerId:id,asOf:"2026-12-11T14:00:00Z",market:"sog",line:2.5,eventId:2025020999,playerId:8478402,outcome,actual:outcome==="higher"?4:outcome==="lower"?1:null,...extra},key:"morning/paper-cal-v1/assessments/2026-12-12.json",digest:"e".repeat(64),at:"2026-12-12T11:55:00Z"}];
const qual={kind:"public_model_qualification_v1",generatedAt:"2026-12-12T12:10:00Z",rule:"gates",slices:[
 {model:"v1",modelRevision:"bfc753a139e7ba6e",frozen:true,platform:"PrizePicks",sport:"NHL",tier:"goblin",market:"sog",slates:1,rows:2,brier:0.2,historicalBrier:0.25,calibrationError:0.1,brierDiffVsHistorical:null,qualified:false},
 {model:"esports_model",modelRevision:"a".repeat(16),frozen:false,platform:"PrizePicks",sport:"VALORANT",tier:"standard",market:"kills",slates:1,rows:1,qualified:false}]};

test("archived pregame rows become offers, five model predictions and independent grades; pending stays ungraded",()=>{
 const settled=new Map([settle("a","higher"),settle("b","pending"),settle("c","void")]);
 const b=buildBatch({snaps:[snap([row("a"),row("b"),row("c")])],settled,qualification:qual,qualificationSha:"f".repeat(64),generatedAt:"2026-12-12T12:15:00Z"});
 const [u]=b.documents;a.equal(b.counts.snapshot_documents,1);a.equal(u.snapshot_document.r2_key,idx);a.equal(u.snapshot_document.index_sha256,"c".repeat(64));a.equal(u.snapshot_document.sha256,"d".repeat(64));
 a.equal(u.snapshot_document.completed_at,"2026-12-11T16:35:00Z");a.equal(u.snapshot_document.model_revisions.v5,"0123456789abcdef");
 a.equal(b.counts.offers,3);a.equal(Object.values(b.counts.ungraded).reduce((t,v)=>t+v,0),1);a.ok(Object.keys(b.counts.ungraded)[0].endsWith(":pending"));a.equal(u.offers[0].event_id,"2025020999");a.equal(u.offers[0].native_offer_verified,true);
 a.equal(b.counts.predictions,15);a.ok(u.predictions.every(p=>p.predicted_at==="2026-12-11T15:45:00Z"));a.equal(u.predictions.find(p=>p.model==="v5").frozen,false);
 a.deepEqual(u.grades.map(g=>[g.outcome,g.actual]),[["higher",4],["void",null]]);
 a.equal(b.counts.qualification_slices,1);a.equal(b.qualification.slices[0].sport,"NHL");
});

test("rejects what the hardened schema would refuse and counts each reason; never invents identity or probability",()=>{
 const settled=new Map([settle("a","higher"),settle("m","higher",{line:3.5}),settle("late","higher"),settle("obs","higher"),settle("bad","lower",{actual:4})]);
 settled.set(JSON.stringify(["PrizePicks","obs","2026-12-11T16:00:00Z"]),settle("obs","higher")[1]);
 const rows=[row("a",{pHigher:{v1:1,v2:0.5}}),row("missing"),row("m"),row("s",{secondarySource:true}),row("e",{sport:"VALORANT"}),
  row("late",{startAt:"2026-12-11T16:50:00Z"}),row("obs",{asOf:"2026-12-11T16:00:00Z"}),row("bad")];
 const b=buildBatch({snaps:[snap(rows),snap([],{indexKey:"morning/challenger-pregame-v1/2026-12-11/07-dddddddddddddddd.json"}),snap([],{completedAt:"2026-12-11T17:00:00Z"})],
  settled,qualification:{kind:"x"},qualificationSha:"f".repeat(64),generatedAt:"2026-12-12T12:15:00Z"});
 a.deepEqual(b.counts.skipped,{probability_out_of_range:1,no_settlement_row_for_identity:1,identity_mismatch:1,secondary_odds_api_row:1,scope_outside_schema:1,
  readback_within_15_min_of_start:1,offer_observed_after_snapshot:1,grade_inconsistent_with_line:1,snapshot_evidence_invalid:1,snapshot_clock_invalid:1,qualification_report_unverified:1});
 a.equal(b.counts.predictions,6);a.equal(b.documents[0].predictions[0].model,"v2");a.equal(b.counts.grades,1);a.equal(b.qualification,null);
});
test("qualification slices keep only V1-V5 traditional slices with exact revisions",()=>{
 const b=buildBatch({snaps:[],settled:new Map(),qualification:qual,qualificationSha:"f".repeat(64),generatedAt:"2026-12-12T12:15:00Z"});
 a.equal(b.qualification.slices.length,1);a.deepEqual(b.counts.skipped,{slice_outside_schema:1});
});


const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {writeBatch,batchFailure}=require("../scripts/neon-props-batch.cjs");
test("bounded document writer preserves exact v2 batch bytes without whole-batch stringify",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"props-batch-test-"));
 try{
  const b=buildBatch({snaps:[snap([row("a"),row("b")])],settled:new Map([settle("a","higher"),settle("b","pending")]),qualification:qual,qualificationSha:"f".repeat(64),generatedAt:"2026-12-12T12:15:00Z"});
  const out=path.join(dir,"batch.json"),expected=JSON.stringify(b);let documents=0;
  writeBatch(out,b,{encode:x=>{a.notEqual(x,b);a.notEqual(x,b.documents);if(x?.snapshot_document)documents++;return JSON.stringify(x);}});
  a.equal(documents,b.documents.length);a.equal(fs.readFileSync(out,"utf8"),expected);a.equal(fs.statSync(out).mode&0o777,0o600);
  a.throws(()=>writeBatch(out,b,{encode:x=>{if(x?.snapshot_document)throw new RangeError("Invalid string length");return JSON.stringify(x);}}),/Invalid string length/);
  a.equal(fs.readFileSync(out,"utf8"),expected);a.deepEqual(fs.readdirSync(dir),["batch.json"]);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test("failure diagnostics disclose only fixed phases and allowlisted error categories",()=>{
 a.deepEqual(batchFailure(new RangeError("Invalid string length"),"write_batch"),{status:"props_batch_failed",reason:"invalid_string_length",errorClass:"RangeError",stage:"write_batch"});
 a.deepEqual(batchFailure(new Error("https://restricted.example/?token=abc"),"read_settlements"),{status:"props_batch_failed",reason:"unclassified",errorClass:"Error",stage:"read_settlements"});
 a.equal(batchFailure(Object.assign(new Error("private message"),{code:"ENOSPC"}),"write_batch").reason,"ENOSPC");
 a.equal(batchFailure(new Error("x"),"private_path").stage,"setup");
});


// The immutable archive still contains every original prediction; only the
// derived Neon cache omits strictly unchanged change-point repetitions.
const timed=(i,rows,extra={})=>snap(rows,{key:`morning/challenger-pregame-v1/2026-12-11/slot${i}-${String(i).repeat(16)}.json`,indexKey:`morning/challenger-pregame-v1/2026-12-11/index/${i}.json`,digest:String(i).repeat(64),startedAt:`2026-12-11T${15+i}:00:00Z`,completedAt:`2026-12-11T${15+i}:05:00Z`,readbackAt:`2026-12-11T${15+i}:10:00Z`,...extra});
const build=(snaps,settled=new Map([settle("a","higher"),settle("b","pending")]))=>buildBatch({snaps,settled,qualification:qual,qualificationSha:"f".repeat(64),generatedAt:"2026-12-12T12:15:00Z"});
const p=(v1,v2=0.55)=>row("a",{pHigher:{v1,v2},historicalHigher:0.5});

test("chronological change-only predictions preserve first, changes and reversions; every snapshot offer and grade stays",()=>{
 const inputs=[timed(5,[p(0.6)]),timed(3,[p(0.7)]),timed(1,[p(0.6)]),timed(4,[p(0.7)]),timed(2,[p(0.6)])];
 const before=JSON.stringify(inputs),b=build(inputs);
 a.deepEqual(b.documents.map(d=>d.snapshot_document.r2_key.split("/").pop()),["1.json","2.json","3.json","4.json","5.json"]);
 a.deepEqual(b.documents.map(d=>d.predictions.map(p=>[p.model,p.p_higher])),[[["v1",0.6],["v2",0.55]],[],[["v1",0.7]],[],[["v1",0.6]]]);
 a.equal(b.counts.predictions,4);a.equal(b.counts.unchanged_predictions_omitted,6);
 a.equal(b.counts.offers,5);a.equal(b.counts.grades,5);a.equal(JSON.stringify(inputs),before);
 a.deepEqual(build([...inputs].reverse()),b);
});

test("revision, historical baseline, original offer clock and exact offered identity are separate change keys",()=>{
 const x=timed(1,[p(0.6),row("b",{pHigher:{v1:0.6}})]),y=timed(2,[{...p(0.6),historicalHigher:0.51},row("b",{pHigher:{v1:0.6}})]),z=timed(3,[{...p(0.6),historicalHigher:0.51}],{revisions:{...x.revisions,v1:"a".repeat(16)}}),w=timed(4,[{...p(0.6),historicalHigher:0.51,tier:"standard"}],{revisions:z.revisions});
 const b=build([w,y,x,z]);a.deepEqual(b.documents.map(d=>d.predictions.length),[3,2,1,2]);a.equal(b.counts.unchanged_predictions_omitted,1+1);
 const different="2026-12-11T14:01:00Z",s=new Map([settle("a","higher"),[JSON.stringify(["PrizePicks","a",different]),settle("a","higher",{asOf:different})[1]]]);
 a.equal(build([timed(1,[p(0.6)]),timed(2,[{...p(0.6),asOf:different}])],s).counts.predictions,4);
});

test("same-clock alternatives and duplicate prediction identities stay visible for existing writer validation",()=>{
 const first=timed(1,[p(0.6)]),same=timed(2,[p(0.6)],{startedAt:first.startedAt,completedAt:first.completedAt,readbackAt:first.readbackAt});
 const duplicate=timed(3,[p(0.6),p(0.6)]),last=timed(4,[p(0.6)]);
 const b=build([last,duplicate,same,first]);a.deepEqual(b.documents.map(d=>d.predictions.length),[2,2,4,2]);a.equal(b.counts.unchanged_predictions_omitted,0);
});

test("window rollover re-emits first retained prediction rather than relying on omitted archives",()=>{
 const first=timed(1,[p(0.6)]),last=timed(2,[p(0.6)]);
 a.equal(build([last,first]).counts.predictions,2);a.equal(build([last]).counts.predictions,2);
});

test("invalid prior snapshots cannot suppress the first valid point; null and zero baselines differ",()=>{
 const invalid=timed(1,[p(0.6)],{readbackAt:"2026-12-12T00:00:00Z"});
 const x=timed(2,[{...p(0.6),historicalHigher:null}]),y=timed(3,[{...p(0.6),historicalHigher:0}]),z=timed(4,[{...p(0.6),historicalHigher:null}]);
 const b=build([z,y,invalid,x]);a.deepEqual(b.documents.map(d=>d.predictions.length),[0,2,2,2]);a.equal(b.counts.skipped.readback_within_15_min_of_start,1);a.equal(b.counts.unchanged_predictions_omitted,0);
});

test("staging workflow holds before the verified UTC transfer reset and preserves inclusive capture protection",()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process");
 const workflow=fs.readFileSync(path.join(__dirname,"../.github/workflows/neon-props-staging-intake.yml"),"utf8");
 const script=workflow.match(/id: window\n        run: \|\n((?:          .*\n)+)/)[1].replace(/^ {10}/gm,"");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"neon-hold-"));
 try {
  const run=at=>{
   const output=path.join(dir,"outputs");fs.writeFileSync(output,"");
   const stdout=execFileSync("bash",["-ec",'date(){ command date -d "$FAKE_AT" "$@"; }\n'+script],{encoding:"utf8",env:{...process.env,FAKE_AT:at,GITHUB_OUTPUT:output}});
   return {skip:fs.readFileSync(output,"utf8"),receipt:stdout?JSON.parse(stdout):null};
  };
  for(const at of ["2026-12-26T11:00:00Z","2026-12-31T23:59:59Z"]){
   const x=run(at);a.equal(x.skip,"skip=1\n");a.equal(x.receipt.reason,"neon_staging_transfer_quota_hold");a.equal(x.receipt.retryNotBefore,"2027-01-01T00:00:00Z");
  }
  for(const at of ["2027-01-01T00:00:00Z","2027-01-01T13:49:59Z","2027-01-01T15:41:00Z","2027-01-01T18:41:00Z"])a.deepEqual(run(at),{skip:"",receipt:null});
  for(const at of ["2027-01-01T13:50:00Z","2027-01-01T15:40:59Z","2027-01-01T16:50:00Z","2027-01-01T18:40:59Z"]){
   const x=run(at);a.equal(x.skip,"skip=1\n");a.equal(x.receipt.reason,"protected_capture_window");
  }
  // No heavy archive build, Neon setup/insert, or manual-apply flag check
  // may execute when the existing window step produces skip=1.
  for(const name of ["Build restricted props batch","Insert into pinned staging","Fail closed if apply was requested manually"]){
   const step=workflow.slice(workflow.indexOf("- name: "+name));a.match(step.split("\n")[1],/steps\.window\.outputs\.skip != '1'/);
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
