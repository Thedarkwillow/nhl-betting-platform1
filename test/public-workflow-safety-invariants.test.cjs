"use strict";
// Policy invariants scanned across every workflow actually present in the public repository. These replace the
// legacy assertions about retired private-repo workflow files that do not exist here (see regression-skip-allowlist).
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const DIR=path.resolve(__dirname,"../.github/workflows");
const files=fs.readdirSync(DIR).filter(f=>/\.ya?ml$/.test(f)).sort();
const read=f=>fs.readFileSync(path.join(DIR,f),"utf8");
const strip=t=>t.split("\n").filter(l=>!/^\s*#/.test(l)).join("\n");
const triggers=t=>{const m=strip(t).match(/^on:\s*\n((?:[ \t]+.*\n?|\n)*)/m);return m?m[1]:"";};
const hasTrigger=(t,k)=>new RegExp("^\\s{2}"+k+":","m").test(triggers(t))||new RegExp("^on:\\s*\\[?.*\\b"+k+"\\b","m").test(strip(t));
function jobs(t){
 const s=strip(t),i=s.search(/^jobs:\s*$/m);if(i<0)return [];
 const body=s.slice(i).split("\n").slice(1),out=[];let cur=null;
 for(const l of body){const m=l.match(/^  ([A-Za-z0-9_-]+):\s*$/);if(m){cur={name:m[1],text:""};out.push(cur);}else if(cur)cur.text+=l+"\n";}
 return out;
}
const INERT=/^\s{4}if:\s*\$\{\{\s*false\s*\}\}\s*$/m;
test("scanned the real workflow set",()=>assert.ok(files.length>200));
test("retired PickFinder credentials are only referenced by jobs that are permanently disabled",()=>{
 const cred=/secrets\.PICKFINDER|PICKFINDER_(?:EMAIL|PASSWORD|STORAGE_STATE|SESSION|TOKEN)/;
 let checked=0;
 for(const f of files){
  for(const j of jobs(read(f))){
   if(!cred.test(j.text))continue;checked++;
   assert.match(j.text,INERT,f+" job "+j.name+" uses PickFinder credentials but is not `if: ${{ false }}`");
  }
 }
 assert.ok(checked>=5,"expected the known disabled PickFinder jobs to be detected, saw "+checked);
});
test("no scheduled workflow contacts or authenticates to the retired PickFinder service",()=>{
 // Directory names such as research/pickfinder-public-validation-v1 are archived legacy-named data, not service access;
 // provenance of each archive is reviewed separately. This targets credentials, the service domain and collector scripts.
 const access=/PICKFINDER_(?:EMAIL|PASSWORD|STORAGE|SESSION|TOKEN|AUTOMATION)|secrets\.PICKFINDER|pickfinder\.(?:app|gitbook)|(?:node|python3?)\s+scripts\/(?:collect|probe)[\w.-]*pickfinder|(?:node|python3?)\s+scripts\/pickfinder-(?:premium|public-runner|unattended|browser|public-auth|public-nba-context|paired-worker)/i;
 let scheduled=0;
 for(const f of files){const t=read(f);if(!hasTrigger(t,"schedule"))continue;scheduled++;
  for(const j of jobs(t))assert.doesNotMatch(j.text,access,f+" job "+j.name+" accesses PickFinder");}
 assert.ok(scheduled>50,"expected to scan the scheduled workflows");
});
test("no workflow references the retired TinyFish collector or its credentials",()=>{
 for(const f of files)assert.doesNotMatch(strip(read(f)),/TINYFISH|scripts\/collect-pickfinder-cloud/,f);
});
test("the set of workflows that check out the legacy private repository can only shrink",()=>{
 const base=JSON.parse(fs.readFileSync(path.resolve(__dirname,"../config/legacy-private-checkout-baseline.json"),"utf8"));
 const re=/repository:\s*Thedarkwillow\/nhl-betting-platform\s*$/m;
 const now=files.filter(f=>re.test(strip(read(f))));
 const added=now.filter(f=>!base.workflows.includes(f));
 assert.deepEqual(added,[],"new workflow(s) access the legacy private repository, which AGENTS.md forbids without authorization");
 assert.ok(now.length<=base.workflows.length);
 // Pinned, not endorsed: this count is reported in the roadmap as an open policy conflict for the owner.
 assert.ok(base.workflows.length<=219,"baseline may only shrink from the original 219");
 assert.equal(base.workflows.length,now.length,"remove migrated workflows from the baseline so the ratchet tightens");
});
test("no workflow submits entries or places wagers",()=>{
 for(const f of files)assert.doesNotMatch(strip(read(f)),/place[-_ ]?(?:bet|wager|entry)|submit[-_ ]?(?:entry|entries|wager)/i,f);
});
test("the full regression workflow is read-only, secret-free, schedule-free and isolated from capture locks",()=>{
 const f="full-regression.yml";assert.ok(files.includes(f),"missing "+f);
 const t=strip(read(f));
 assert.doesNotMatch(t,/secrets\./,"must not use secrets");
 assert.doesNotMatch(t,/^\s{2}(?:schedule|workflow_run|workflow_call):/m,"no schedule, so it never competes with 06:00/09:00 Pacific captures");
 assert.doesNotMatch(t,/git\s+(?:push|commit|rebase)|git-auto-commit|contents:\s*write/,"never writes to the repository");
 assert.match(t,/permissions:\s*\n\s+contents:\s*read\s*\n/);
 assert.match(t,/persist-credentials:\s*false/);
 const group=(t.match(/concurrency:\s*\n\s+group:\s*(.+)/)||[])[1];assert.ok(group&&/^full-regression-/.test(group.trim()),"own concurrency group");
 for(const other of files){if(other===f)continue;const g=(strip(read(other)).match(/concurrency:\s*\n\s+group:\s*(.+)/)||[])[1];if(g)assert.ok(!/full-regression/.test(g),other+" shares the regression lock");}
 assert.match(t,/check-regression-skips\.cjs/,"enforces the skip allowlist");
});
