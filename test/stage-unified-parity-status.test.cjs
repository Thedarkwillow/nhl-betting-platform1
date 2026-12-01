"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{stage}=require("../scripts/stage-unified-parity-status.cjs");
const day="2026-11-29",at="2026-11-30T20:00:00Z";
test("missing receipts remain unknown, distinct scopes never combined, raw rows never exposed",()=>{
 const paper={kind:"public_morning_paper_calibration_receipt_v1",generatedAt:at,date:"2026-11-30",rawRowsPublished:0,paidCredits:0,dailyCoverage:{scopes:[
 {date:day,slot:"09",sport:"NBA",platform:"PrizePicks",lane:"deployment",frozenRows:23,officialStatResolved:20,outcomes:{higher:10,lower:9,tie:1,void:0,pending:3},raw:"SECRET_SENTINEL"}]}};
 const original={kind:"public_original_daily_grade_v1",slateDate:day,rawPropRowsExposed:0,nhl:{all:{registered:38,correct:20,incorrect:18,push:0,decided:38,pending:0}},nfl:{registered:257,correct:131,incorrect:98,decided:229,push:0,unresolvedPerSlate:28}};
 const x=stage({papers:[paper],originals:[original],at}),d=x.days.find(x=>x.date===day);
 a.equal(d.paper.length,18);a.equal(d.esports.length,40);
 a.equal(d.paper.find(x=>x.lane==="deployment"&&x.sport==="NBA"&&x.slot==="09").frozenRows,23);
 a.equal(d.paper.find(x=>x.lane==="scheduled"&&x.sport==="NBA"&&x.slot==="09").frozenRows,null);
 a.equal(d.directional[0].correct,20);a.equal(d.directional[1].pending,28);
 a.equal(d.esports[0].counts,null);a.equal(x.separateCohorts,true);a.ok(!JSON.stringify(x).includes("SECRET_SENTINEL"));
 paper.dailyCoverage.scopes[0].officialStatResolved=22;
 a.equal(stage({papers:[paper],at}).days.find(x=>x.date===day).paper.find(x=>x.lane==="deployment"&&x.sport==="NBA"&&x.slot==="09").frozenRows,null);
});
test("board coverage distinguishes verified counts from missing receipts and keeps raw fields private",()=>{
 const audit={kind:"public_morning_prop_evidence_audit_v1",date:day,auditAt:at,rawRowsPublished:0,paidRequests:0,results:[{sport:"NBA",platform:"PrizePicks",slots:[{slot:"06",status:"restricted_audit_readback_verified",offers:3,categories:[{market:"points",period:"full_game",offers:3,missing:{shot_zone_defense:2},player:"SENTINEL"}]},{slot:"09",status:"missing_scheduled_receipt"}],lineHistory:{status:"missing_comparable_slot"}}]};
 const x=stage({audits:[audit],at}),b=x.days[0].boards.find(r=>r.sport==="NBA"&&r.platform==="PrizePicks");
 a.equal(b.slots[0].offers,3);a.equal(b.slots[0].categories[0].missing.shot_zone_defense,2);a.equal(b.slots[1].offers,null);a.ok(!JSON.stringify(x).includes("SENTINEL"));
});

test("Pages artifact staging is syntactically complete",()=>{
 const fs=require("node:fs"),cp=require("node:child_process");
 const yaml=fs.readFileSync(require("node:path").resolve(__dirname,"../.github/workflows/publish.yml"),"utf8");
 const stage=yaml.split("      - name: Stage unified counts-only coverage and grading\n")[1]?.split("\n      - name:")[0];
 a.ok(stage);
 const shell=stage.split("        run: |\n")[1].split("\n").map(l=>l.slice(10)).join("\n");
 a.match(shell,/stage-unified-parity-status\.cjs/);
 a.equal(cp.spawnSync("bash",["-n"],{input:shell,encoding:"utf8"}).status,0);
});
