const {test}=require("node:test"),a=require("node:assert/strict"),{audit,protectedWindow}=require("../scripts/agent-coordination-audit.cjs");
test("Pacific windows including DST",()=>{a.equal(protectedWindow("2026-12-10T14:00:00Z"),true);a.equal(protectedWindow("2026-07-10T16:00:00Z"),true);a.equal(protectedWindow("2026-12-10T19:00:00Z"),false);});
test("detect conflicts, frozen paths, failures, stale and unconfirmed lanes",()=>{const now=Date.parse("2026-12-10T19:00:00Z"),mk=(agent)=>({agent,version:1,updatedAt:"2026-12-09T00:00:00Z",claims:[{task:"X",paths:["a"],status:"active"}],handoffs:[],acknowledged:[]});const s={"claude-models":mk("claude-models"),"claude-esports":mk("claude-esports"),chatgpt:{...mk("chatgpt"),updatedAt:null,claims:[]}};s["claude-models"].handoffs=[{id:"H",to:"chatgpt",task:"X",request:"review",status:"open"}];const r=audit(s,[{number:1,paths:["a"]},{number:2,paths:["a"]}],[{id:3,name:"test",conclusion:"failure"}],now,["a"]);for(const kind of ["duplicate_task","claimed_path_overlap","pr_path_overlap","frozen_path_review","failed_workflow","stale_registry","unconfirmed_registry","pending_handoff"])a.ok(r.findings.some(x=>x.kind===kind),kind);});
test("workflow concurrency: one group per PR, the production audit keeps its single group",()=>{
 const y=require("node:fs").readFileSync(require("node:path").join(__dirname,"../.github/workflows/agent-coordination-audit.yml"),"utf8");
 const c=y.split("\nconcurrency:\n")[1].split("\njobs:")[0];
 a.match(c,/group: \$\{\{ github\.event_name == 'pull_request' && format\('agent-coordination-audit-pr-\{0\}', github\.event\.pull_request\.number\) \|\| 'agent-coordination-audit' \}\}/);
 a.match(c,/cancel-in-progress: false/);
 // Triggers and permissions unchanged.
 a.match(y,/on:\n  pull_request:\n[\s\S]*?  schedule:\n    - cron: '17 \* \* \* \*'\n  workflow_dispatch:\npermissions:\n  contents: read\n  pull-requests: read\n  actions: read\n/);
});
