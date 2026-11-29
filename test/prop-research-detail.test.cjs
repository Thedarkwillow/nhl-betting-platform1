'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const f=require('../assets/prop-research-detail.js');
const observedAt='2026-11-20T00:00:00Z', before='2026-11-21T18:00:00Z';
test('rank compares only complete same-period league denominators',()=>{
 const teams=Array.from({length:32},(_,i)=>i===0?'TEN':String(i));
 const rows=teams.flatMap(t=>Array.from({length:5},(_,j)=>['g'+j,t,'1st half',t==='TEN'?3:2,t==='TEN'?{TE:1}:null,{}]));
 const packet={kind:'independent_nfl_receptions_detail_v1',observedAt,defenseRows:rows};
 assert.equal(f.defense(packet,{opponent:'TEN',period:'1st half',before}).rank,32);
 assert.deepEqual([f.defense(packet,{opponent:'TEN',period:'1st half',before,role:'TE'}).average,f.defense(packet,{opponent:'TEN',period:'1st half',before,role:'TE'}).rank],[1,null]);
 assert.equal(f.defense(packet,{opponent:'TEN',period:'Full game',before}).average,null);
 assert.equal(f.defense(packet,{opponent:'TEN',period:'1st half',before:observedAt}),null);
});
test('closing lines require exact historical event and period; one-sided/whole lines are not fair prices',()=>{
 const base={sport:'NFL',playerId:'p',market:'Receptions',period:'1st half'};
 const prior={...base,eventId:'old',eventAt:'2026-11-01T22:00:00Z',value:1,status:'played'};
 const template={...base,book:'b',variant:'standard',source:'b',receipt:'a'.repeat(64),odds:-110,side:'higher',line:1.5};
 const close={...template,eventId:prior.eventId,eventAt:prior.eventAt,observedAt:'2026-11-01T21:59:00Z',close:true};
 const current={...template,eventId:'now',eventAt:'2026-11-21T18:30:00Z',observedAt:'2026-11-21T17:55:00Z',line:.5};
 const c={before,side:'higher',book:'b',variant:'standard',eventId:'now',line:.5};
 const run=rows=>f.bookView(rows,[prior],base,c);
 assert.equal(run([{...close,period:'Full game'}]).outcomes[0].closeLine,undefined);
 assert.equal(run([close]).outcomes[0].closeResult,'Miss');
 assert.equal(run([current]).fair,null);
 assert.equal(run([current,{...current,side:'lower'}]).fair.higher,.5);
 assert.equal(run([current,{...current,side:'lower',receipt:'b'.repeat(64)}]).fair,null);
});
test('map and mode defense do not mix and exclude the target player',()=>{
 const scope={sport:'COD',playerId:'me',market:'kills',period:'map',segment:{kind:'map',name:'Protocol',mode:'Hardpoint'}};
 const rows=Array.from({length:26},(_,i)=>({...scope,playerId:i===25?'me':'other',role:'AR',roleSource:'archive',eventId:String(i),value:10,
  opponent:i<5?'A':'B',status:'played',eventAt:'2026-11-01T22:00:00Z',availableAt:observedAt}));
 const by=f.localRoleDefense(rows,scope,{opponent:'A',before});
 assert.deepEqual(by.map(x=>[x.games,x.referenceGames,x.target]),[[5,20,10]]);
 rows[0].segment={...scope.segment,mode:'Control'};
 assert.equal(f.localRoleDefense(rows,scope,{opponent:'A',before})[0].target,null);
});
