"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {run,conclude}=require("../scripts/evaluate-playing-time.cjs");
const ev=(ci,share=.9)=>({status:"evaluated",recentVsLongBaseline:{ci95:ci},holdout:{sampling:{shareL20SpanOver120Days:share}}});
test("an advantage is reported only when it survives the age-limited comparison too",()=>{
 assert.equal(conclude(ev([-.7,-.3]),ev([-.3,-.1])).recentBeatsLongBaseline,true);
 const nr=conclude(ev([-.7,-.3]),ev([-.2,.1]));assert.equal(nr.recentBeatsLongBaseline,false);assert.match(nr.statement,/NOT ROBUST/);
 assert.match(conclude(ev([-.1,.1]),ev([-.1,.1])).statement,/no demonstrated difference/);
 assert.match(conclude(ev([.05,.2]),ev([-.1,.1])).statement,/long baseline is at least as accurate/);
 assert.match(conclude({status:"insufficient_data"},{status:"insufficient_data"}).statement,/insufficient data/);
});
test("every archived record used is digest-verified and carries its declared publisher",()=>{
 const r=run();
 for(const [sport,x] of Object.entries(r.sports)){
  assert.equal(x.provenance.digestMismatch,0,sport+" has records whose content does not match their digest filename");
  assert.equal(x.provenance.unreadable,0,sport);assert.ok(x.provenance.usedFiles>0,sport);
  assert.ok(x.provenance.declaredPublisher&&x.provenance.declaredKind);
 }
 assert.match(r.sports.NFL.provenance.licenses.join(" "),/CC BY 4\.0/);
});
test("the report is deterministic, and reproduces the committed one whenever the archive inputs are unchanged",()=>{
 const committed=JSON.parse(fs.readFileSync(path.join(__dirname,"../research/playing-time-evaluation-v1/report.json"),"utf8"));
 const a=run(),b=run();assert.deepEqual(a,b,"two runs over the same inputs must be identical");
 // Collection adds archive files over time, so a committed report legitimately goes stale. Staleness is not a failure,
 // but an unchanged input set must reproduce the committed numbers exactly.
 if(a.inputsFingerprint===committed.inputsFingerprint)assert.deepEqual(a,committed);
 else assert.equal(committed.retrospectiveOnly,true,"stale committed report must still be marked retrospective");
});
test("report is retrospective, records no prospective projections and states what data is unavailable",()=>{
 const r=run();assert.equal(r.retrospectiveOnly,true);assert.equal(r.prospectiveProjectionsRecorded,0);
 assert.ok(r.unavailable.NFL.some(x=>/snap/.test(x)));assert.ok(r.unavailable.NHL.some(x=>/shift/.test(x)));
 for(const x of Object.values(r.sports)){assert.equal(x.result.holdout===null||x.result.holdout.rows>=300,true);assert.match(x.result.claim,/retrospective|no accuracy/);}
});
