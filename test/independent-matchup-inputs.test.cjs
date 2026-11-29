'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),{matchupInputs,nativeRows}=require('../src/independent-matchup-inputs.cjs');
const at=Date.parse('2026-11-29T17:00Z'),h='a'.repeat(64);
for(const sport of ['NBA','NHL','NFL','CS2','VALORANT','DOTA2','LOL','COD']){
 test(sport+' separates player H2H from other players in the same verified role',()=>{
  const scope={sport,metric:'example-stat',period:'full',identityNamespace:'source-'+sport,segment:'map-A',mode:'mode-A'};
  const role={role:'same-role',roleNamespace:'verified-'+sport,roleVerified:true,roleDigest:h,roleKnownAt:at-1};
  const target={...scope,...role,event:'future',id:'player',team:'team',opponent:'opp',start:at+3600000,line:5};
  const row=(i,opp,id,value,extra={})=>({...scope,...role,event:'e'+i,id,team:'team',opponent:opp,start:at-7200000,
   knownAt:at-3600000,archiveDigest:h,appeared:true,value,...extra});
  const rows=[row(100,'opp','player',2),row(101,'opp','player',5),row(102,'opp','player',8),
   ...Array.from({length:5},(_,i)=>row(i,'opp','peer',8)),
   ...Array.from({length:20},(_,i)=>row(i+10,'other','peer',4)),
   row(103,'opp','player',25,{event:'future'}),row(104,'opp','player',25,{knownAt:at}),
   row(105,'opp','peer',25,{roleVerified:false}),row(106,'opp','peer',25,{roleKnownAt:at}),
   row(107,'opp','peer',25,{identityNamespace:'wrong'}),
   ...(sport==='COD'?[row(108,'opp','peer',25,{mode:'wrong'})]:[])];
  const run=(x=target,r=rows)=>matchupInputs({target:x,rows:r,asOf:at});
  const result=run();
  a.deepEqual([result.headToHead.appearances,result.headToHead.above,result.headToHead.pushes],[3,1,1]);
  a.equal(result.defenseVsPosition.allowedRatio,2);
  a.equal(result.defenseVsPosition.opponent.appearances,5);
  a.equal(run({...target,roleVerified:false}).defenseVsPosition.status,'missing_verified_position_or_role');
  const conflicting=run(target,[...rows,{...rows[0],value:11}]);
  a.equal(conflicting.conflictingRowsExcluded,1);a.equal(conflicting.headToHead.appearances,2);
  a.equal(result.modelApproved,false);
 });
}
test('native rows carry identity and outcomes but do not infer a role',()=>{
 const r=nativeRows([{sport:'NBA',event:'game',id:'1',team:'A',opponent:'B',values:{points:10}}],'points','nba:official');
 a.equal(r[0].value,10);a.equal(r[0].role,undefined);
});
