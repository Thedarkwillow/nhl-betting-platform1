"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process");
const {scoreRevision}=require("../src/full-context-score-revision.cjs"),{KEY}=require("../src/full-context-consensus-fit.cjs");
const git=(root,...args)=>execFileSync("git",args,{cwd:root,encoding:"utf8",stdio:["ignore","pipe","ignore"]}).trim();
function fixture(fn){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"pn-score-rev-"));
 try{
  git(root,"init","-q");git(root,"config","user.email","fixture@example.invalid");git(root,"config","user.name","Fixture");
  const put=(p,s)=>{fs.mkdirSync(path.dirname(path.join(root,p)),{recursive:true});fs.writeFileSync(path.join(root,p),s);};
  const commit=()=>{git(root,"add",".");git(root,"commit","-qm","fixture");};
  put("src/lineup-conditioned-research.cjs",`const REV="${KEY}"; module.exports={REV};\\n`);put("src/model-parity-context.cjs","module.exports={};\n");put("scripts/fresh-watchlist-context.cjs","module.exports={};\n");put("package.json","{}\n");commit();
  fn(root,put,commit);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
}
test("automated data and roadmap changes retain exact score revision",()=>fixture((root,put,commit)=>{
 const a1=scoreRevision(root);put("data/model-qualification.json","{}");put("docs/roadmap.md","x");commit();const a2=scoreRevision(root);
 a.equal(a1.scoreRevision,a2.scoreRevision);a.notEqual(a1.checkout,a2.checkout);
}));
test("actual scorer, adapters and config code changes reset fit revision",()=>fixture((root,put,commit)=>{
 const a1=scoreRevision(root);put("src/lineup-conditioned-research.cjs",`const REV="${KEY}"; module.exports={REV,changed:true};\n`);commit();
 const a2=scoreRevision(root);a.notEqual(a1.scoreRevision,a2.scoreRevision);
 put("config/score-config.json",'{"revision":1}');commit();a.notEqual(a2.scoreRevision,scoreRevision(root).scoreRevision);
}));
test("dirty checkout cannot claim a tracked score revision",()=>fixture((root,put)=>{
 put("scripts/fresh-watchlist-context.cjs","module.exports={changed:true};\n");
 a.throws(()=>scoreRevision(root),/score_revision_worktree_changed/);
}));
test("missing or symlinked scoring files cannot produce a fit fingerprint",()=>fixture((root,put)=>{
 fs.rmSync(path.join(root,"src/model-parity-context.cjs"));fs.symlinkSync("lineup-conditioned-research.cjs",path.join(root,"src/model-parity-context.cjs"));
 a.throws(()=>scoreRevision(root),/score_revision_path/);
}));

test("actual scorer declaration must match the independently fitted model revision",()=>fixture((root,put,commit)=>{
 a.equal(scoreRevision(root).scoreModelRevision,KEY);
 put("src/lineup-conditioned-research.cjs",'const REV="lineup_conditioned_workload_research_v2"; module.exports={REV};\n');commit();
 a.throws(()=>scoreRevision(root),/score_revision_model_contract/);
}));
