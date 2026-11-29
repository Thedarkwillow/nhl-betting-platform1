'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),{run,inspect}=require('../scripts/probe-dfs-backup-fields.cjs');
const now=Date.parse('2026-11-28T21:00:00Z'), e={id:'abc123def456',commence_time:'2026-11-29T01:00:00Z'};
test('exact lines and clocks are separate from prices and explicit multipliers',()=>{
 const d={...e,bookmakers:[{key:'underdog',markets:[{key:'m',last_update:'2026-11-28T20:56:00Z',outcomes:[
  {name:'Over',description:'Sample',price:-120,point:4.5},{name:'Under',description:'Sample',point:4.5,multiplier:1.1,sid:'provider-id'}]}]}]};
 const x=inspect(d,e,['m'],now).books[1];
 a.equal(x.exactLineRows,2);a.equal(x.freshTimestampRows,2);a.equal(x.normalizedPriceRows,1);a.equal(x.payoutMultiplierFieldRows,1);
 a.equal(x.providerSelectionIdRows,1);a.equal(inspect({...d,id:'wrong'},e,['m'],now).status,'event_or_shape_mismatch');
});
const response=(data,left,cost)=>({ok:true,status:200,data,headers:new Headers({'x-requests-remaining':String(left),'x-requests-last':String(cost)}),json:async()=>data});
test('uses at most one odds request per sport, both books, and six credits',async()=>{
 let calls=0,left=999;
 const r=await run('fixture',{now:()=>now,client:async u=>{
  if(u.pathname.endsWith('/sports'))return response([],left,0);
  if(u.pathname.endsWith('/events'))return response([e],left,0);
  calls++;a.equal(u.searchParams.get('bookmakers'),'prizepicks,underdog');left-=2;
  return response({...e,bookmakers:[]},left,2);
 }});
 a.equal(calls,3);a.equal(r.oddsCalls,3);a.equal(r.creditsCharged,6);a.equal(r.failoverEnabled,false);
});
test('unknown quota stops before any paid endpoint',async()=>{
 let calls=0;const result=await run('fixture',{now:()=>now,client:async()=>{calls++;return response([],null,0);}});
 a.equal(calls,1);a.equal(result.oddsCalls,0);
});
