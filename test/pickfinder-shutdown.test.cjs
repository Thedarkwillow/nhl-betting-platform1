'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const jobs={
 "pickfinder-archived-model-inputs.yml": [
  "offline",
  "reviewed-history-shadow"
 ],
 "pickfinder-browser-engine-probe.yml": [
  "live"
 ],
 "pickfinder-comparison-history.yml": [
  "public-page-probe"
 ],
 "pickfinder-historical-cache-audit.yml": [
  "audit"
 ],
 "pickfinder-paired-worker-benchmark.yml": [
  "benchmark"
 ],
 "pickfinder-pf26-cohort-audit.yml": [
  "replay"
 ],
 "pickfinder-premium-hosted.yml": [
  "run"
 ],
 "pickfinder-public-activity.yml": [
  "report"
 ],
 "pickfinder-public-auth-diagnostic.yml": [
  "diagnose"
 ],
 "pickfinder-public-checkpoint-progress.yml": [
  "report"
 ],
 "pickfinder-public-directory.yml": [
  "collect"
 ],
 "pickfinder-public-identity.yml": [
  "reconcile",
  "current-registry"
 ],
 "pickfinder-public-model-validation.yml": [
  "validate"
 ],
 "pickfinder-public-nba-context.yml": [
  "collect"
 ],
 "pickfinder-public-preview.yml": [
  "collect"
 ],
 "morning-private-archive-health.yml": [
  "audit"
 ],
 "multisport-archive-evidence.yml": [
  "free-research"
 ]
};
test('PickFinder workflow jobs cannot run on schedule, push or manual dispatch',()=>{
 for(const [name,ids] of Object.entries(jobs)){
  const yaml=fs.readFileSync(path.join(__dirname,'../.github/workflows',name),'utf8');
  assert.doesNotMatch(yaml,/^  schedule:/m,name);
  for(const job of ids){
   const block=yaml.split('\n  '+job+':\n')[1]?.split(/\n  [\w-]+:\n/)[0];
   assert.ok(block,name+' '+job);
   assert.ok(block.split('\n').includes('    if: ${{ false }}'),name+' '+job);
  }
 }
});
