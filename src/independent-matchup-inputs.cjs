'use strict';

const titles=new Set(['NBA','NHL','NFL','CS2','VALORANT','DOTA2','LOL','COD']);
const esports=new Set(['CS2','VALORANT','DOTA2','LOL','COD']);
const present=x=>typeof x==='string'&&x.trim()===x&&x.length>0;
const number=Number.isFinite;
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length;
const roleReady=r=>present(r?.role)&&present(r.roleNamespace)&&r.roleVerified===true&&hash(r.roleDigest);
const segmentOk=x=>!esports.has(x.sport)||present(x.segment)&&
 (x.sport!=='COD'||present(x.mode));

function matchupInputs({target,rows,asOf}){
 if(!titles.has(target?.sport)||!['event','id','team','opponent','metric','period','identityNamespace'].every(k=>present(target[k]))||
   target.team===target.opponent||!segmentOk(target)||!number(asOf)||!number(target.start)||target.start-asOf<=900000||
   !number(target.line)||target.line<0||!Array.isArray(rows))throw Error('Invalid pregame matchup scope');
 const byKey=new Map(),conflicts=new Set();
 for(const r of rows){
  if(!r||r.sport!==target.sport||r.identityNamespace!==target.identityNamespace||
   !['event','id','team','opponent'].every(k=>present(r[k]))||r.team===r.opponent||
   r.event===target.event||r.metric!==target.metric||r.period!==target.period||
   (esports.has(target.sport)&&(r.segment!==target.segment||r.mode!==target.mode))||
   !number(r.start)||!number(r.knownAt)||!(r.start<r.knownAt&&r.knownAt<asOf)||
   !hash(r.archiveDigest)||!number(r.value)||r.value<0||r.appeared!==true)continue;
  const key=JSON.stringify([r.event,r.id]);
  const signature=JSON.stringify([r.team,r.opponent,r.start,r.value,r.role??null,r.roleNamespace??null,roleReady(r),roleReady(r)&&number(r.roleKnownAt)&&r.roleKnownAt<asOf]);
  const prior=byKey.get(key);
  if(prior&&prior.signature!==signature)conflicts.add(key);
  else if(!prior||r.knownAt<prior.row.knownAt)byKey.set(key,{row:r,signature});
 }
 const valid=[...byKey.entries()].filter(([k])=>!conflicts.has(k)).map(([,v])=>v.row);
 // Role and opponent aggregates never include the target player's own H2H observations.
 const head=valid.filter(r=>r.id===target.id&&r.opponent===target.opponent);
 function split(group){
  const vals=group.map(r=>r.value), pushes=vals.filter(x=>x===target.line).length;
  return {appearances:vals.length,games:new Set(group.map(r=>r.event)).size,above:vals.filter(x=>x>target.line).length,
   below:vals.filter(x=>x<target.line).length,pushes,meanPerAppearance:vals.length?mean(vals):null};
 }
 let defense={status:'missing_verified_position_or_role',opponent:null,reference:null,allowedRatio:null};
 let defenseRows=[];
 if(roleReady(target)&&number(target.roleKnownAt)&&target.roleKnownAt<asOf){
  const sameRole=valid.filter(r=>r.id!==target.id&&roleReady(r)&&r.role===target.role&&r.roleNamespace===target.roleNamespace&&number(r.roleKnownAt)&&r.roleKnownAt<asOf);
  const opponent=sameRole.filter(r=>r.opponent===target.opponent),reference=sameRole.filter(r=>r.opponent!==target.opponent);
  const a=split(opponent),b=split(reference);
  const ready=a.games>=5&&b.games>=20&&b.meanPerAppearance>0;
  defense={status:ready?'historical_context':'insufficient_role_sample',opponent:a,reference:b,
   allowedRatio:ready?a.meanPerAppearance/b.meanPerAppearance:null};
  defenseRows=sameRole;
 }
 const sourceDigests=[...head.map(r=>r.archiveDigest),...defenseRows.flatMap(r=>[r.archiveDigest,r.roleDigest])];
 if(defenseRows.length)sourceDigests.push(target.roleDigest);
 return {kind:'independent_matchup_inputs_v1',headToHead:{...split(head),status:head.length>=3?'historical_context':'insufficient_head_to_head'},
  defenseVsPosition:defense,conflictingRowsExcluded:conflicts.size,
  sourceDigests:[...new Set(sourceDigests)].sort(),
  modelApproved:false};
}
// NBA/NHL archive records have verified native identities and outcomes, but do not
// certify a game's role for every player. Reuse them for H2H without inferring roles.
function nativeRows(rows,metric,identityNamespace){
 return rows.map(r=>({sport:r.sport,event:r.event,id:r.id,team:r.team,opponent:r.opponent,
  metric,period:'full_game',identityNamespace,start:r.start,knownAt:r.knownAt,archiveDigest:r.archiveDigest,
  value:r.values?.[metric],appeared:true}));
}
module.exports={matchupInputs,nativeRows};
