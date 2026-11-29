'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {matchupInputs}=require('../src/independent-matchup-inputs.cjs');
const [input,output,...bundles]=process.argv.slice(2);
if(!input||!output)throw Error('Usage: node scripts/independent-matchup-inputs.cjs <local-input.json> <new-local-output.json> [role-history.json ...]');
const root=fs.realpathSync(path.join(__dirname,'..')),parent=fs.realpathSync(path.dirname(path.resolve(output)));
if(parent===root||parent.startsWith(root+path.sep))throw Error('Write research output outside the repository');
const request=JSON.parse(fs.readFileSync(input,'utf8'));
// Accept collector exports without changing the original cutoff or using their
// clocks as target-role evidence. The normal per-row checks still govern.
if(bundles.length){
 if(request.rows!==undefined&&!Array.isArray(request.rows))throw Error('Invalid supplied rows');
 const extra=bundles.flatMap(file=>{
  const bundle=JSON.parse(fs.readFileSync(file,'utf8'));
  if(bundle.kind!=='independent_backfilled_role_rows_v1'||!Array.isArray(bundle.rows))throw Error('Invalid history bundle');
  return bundle.rows;
 });
 request.rows=[...(request.rows??[]),...extra];
}
const result=matchupInputs(request);
fs.writeFileSync(path.join(parent,path.basename(output)),JSON.stringify(result,null,2)+'\n',{flag:'wx',mode:0o600});
console.log(JSON.stringify({headToHead:result.headToHead.status,defenseVsPosition:result.defenseVsPosition.status}));
