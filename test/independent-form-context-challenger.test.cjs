'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),{estimate}=require('../src/independent-form-context-challenger.cjs');
const cutoff=Date.parse('2026-11-29T18:00:00Z'),day=86400000;
const spec={NBA:'points',NHL:'sog',NFL:'receiving_yards'};
for(const [sport,metric] of Object.entries(spec))test(sport+' uses disjoint history with immutable forward clocks',()=>{
 const t={sport,event:'target',id:'10',team:'AAA',opponent:'BBB',start:cutoff+3600000,season:2026,week:18};
 const rows=Array.from({length:19},(_,i)=>{
  const start=cutoff-(20-i+2)*day;
  return {sport,event:'g'+i,id:'10',team:'AAA',opponent:i<3||i>=14?'BBB':'CCC',knownAt:start+day/2,start,
   archiveDigest:'a'.repeat(64),season:2026,week:1+Math.floor(i/2),exposure:30,values:{[metric]:i<3||i>=14?8:1}};
 });
 const opts={target:t,playerRows:rows,metric,line:4.5,incumbentHigher:.5,asOf:cutoff};
 const p=estimate(opts);
 a.equal(p.features.windows.L5.higher,5);a.equal(p.features.windows.L20.n,19);a.equal(p.features.olderSameOpponent.n,3);
 a.equal(p.features.olderOtherOpponents.higher,0);a.ok(p.formOpponentHigher>p.formHigher);a.equal(p.modelApproved,false);
 a.deepEqual(p.sourceDigests,['a'.repeat(64)]);
 for(const extra of [{...rows[18],event:t.event},{...rows[18],event:'late',knownAt:cutoff},{...rows[18],event:'unknown',archiveDigest:null},
  {...rows[18],event:'another team',team:'ZZZ'},{...rows[18],event:'late game',start:t.start-day/4}])
   a.deepEqual(estimate({...opts,playerRows:[...rows,extra]}),p);
 a.equal(estimate({...opts,playerRows:[...rows,rows.at(-1)]}),null);
 a.equal(estimate({...opts,line:4}),null);
 const noMatch=rows.map(r=>({...r,opponent:'CCC'}));
 a.equal(estimate({...opts,playerRows:noMatch}).formOpponentHigher,null);
});
