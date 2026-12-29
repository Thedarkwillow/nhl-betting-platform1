"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs");
const {compactJson}=require("../scripts/compact-json-file.cjs");
test("only whitespace is dropped and the document stays the same",()=>{
 const doc={rows:[{p:0.1,s:"a  b\n é",n:null},{p:1e-7}],empty:{},list:[]};
 for(const indent of [undefined,1,2]){const out=compactJson(JSON.stringify(doc,null,indent)+"\n");a.deepEqual(JSON.parse(out),doc);a.equal(out,JSON.stringify(doc)+"\n");}
});
test("a layout that parsing would change is refused",()=>{
 for(const text of ['{"a":1,"a":2}','{"a":1.0}','{"a":12345678901234567890}','{"a" : 1}'])a.throws(()=>compactJson(text),/json_layout_not_reproducible/);
 a.throws(()=>compactJson("{"),SyntaxError);
});
test("the NHL grading workflow checks the file size before it commits",()=>{
 const y=fs.readFileSync(__dirname+"/../.github/workflows/private-nhl-prospective-grading.yml","utf8");
 const check=y.indexOf("node ../scripts/compact-json-file.cjs"),add=y.indexOf('git add -f -- "${files[@]}"');
 a.ok(check>0&&check<add);a.match(y,/git checkout -q HEAD -- "\$grade"\n/);
});
// The size step of the workflow itself, run in a scratch repository with a small limit.
test("a grade file over the limit is saved whole as .gz, and the .gz goes away once the plain file fits",()=>{
 const os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process"),root=path.join(__dirname,"..");
 const y=fs.readFileSync(path.join(root,".github/workflows/private-nhl-prospective-grading.yml"),"utf8"),from=y.indexOf("          max_bytes=95000000"),to=y.indexOf("          finish() {");a.ok(from>0&&to>from);
 const step=max=>"set -euo pipefail\nfiles=()\n"+y.slice(from,to).replace("95000000",String(max))+'\ntest "${#files[@]}" = 0 || git add -f -- "${files[@]}"\necho "oversized=$oversized"\n';
 const base=fs.mkdtempSync(path.join(os.tmpdir(),"grade-")),repo=path.join(base,"private"),f=path.join(repo,"outputs/grading/nhl-latest.json");
 try{
  fs.mkdirSync(path.join(base,"scripts"));fs.copyFileSync(path.join(root,"scripts/compact-json-file.cjs"),path.join(base,"scripts/compact-json-file.cjs"));fs.mkdirSync(path.dirname(f),{recursive:true});
  const git=(...x)=>execFileSync("git",["-c","user.name=t","-c","user.email=t@example.com","-c","commit.gpgsign=false",...x],{cwd:repo,encoding:"utf8"}),run=max=>execFileSync("bash",["-c",step(max)],{cwd:repo,encoding:"utf8",stdio:["ignore","pipe","pipe"]});
  git("init","-q");fs.writeFileSync(f,"{}\n");git("add","-f",f);git("commit","-qm","old");
  const doc={graded:Array.from({length:500},(_,i)=>({i,market:"points",line:0.5}))},text=JSON.stringify(doc,null,2)+"\n";fs.writeFileSync(f,text);
  a.match(run(5000),/oversized=0/);a.equal(fs.readFileSync(f,"utf8"),"{}\n");a.deepEqual(JSON.parse(require("node:zlib").gunzipSync(fs.readFileSync(f+".gz"))),doc);a.match(git("diff","--cached","--name-only"),/nhl-latest\.json\.gz/);git("commit","-qm","gz");
  fs.writeFileSync(f,text);a.match(run(100),/oversized=1/);a.ok(!fs.existsSync(f+".gz"));git("checkout","-q","HEAD","--",".");
  fs.writeFileSync(f,'{"a":1}\n');a.match(run(5000),/oversized=0/);a.ok(!fs.existsSync(f+".gz"));a.equal(fs.readFileSync(f,"utf8"),'{"a":1}\n');
 }finally{fs.rmSync(base,{recursive:true,force:true});}
});
test("the public ranking refresh reads the .gz copy when there is one",()=>{
 const y=fs.readFileSync(__dirname+"/../.github/workflows/refresh-allowlisted-nhl-rankings.yml","utf8"),restore=y.indexOf('gzip -dc "$grade.gz"');
 a.ok(restore>0&&restore<y.indexOf("if ! node scripts/export-public-nhl-data.cjs"));
});
