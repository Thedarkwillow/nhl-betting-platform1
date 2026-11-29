'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),{games,toDay,history,reports}=require('../assets/independent-live-desk.js');
const now=Date.parse('2026-11-29T07:30:00Z');
const fixture=(e={})=>({id:'1234',date:'2026-11-29T07:40Z',status:{type:{state:'pre'}},
 competitions:[{competitors:[{homeAway:'home',team:{abbreviation:'BOS'}},{homeAway:'away',team:{abbreviation:'CHI'}}]}],...e});
test('scoreboard limits events to the Pacific date and preserves schedule uncertainty',()=>{
 a.equal(toDay(now),'20261128');a.equal(toDay(now,true),'20261129');
 a.equal(games({events:[fixture()]},'20261128')[0].state,'Scheduled');
 a.equal(games({events:[fixture()]},'20261129').length,0);
 a.equal(games({events:[fixture({status:{type:{state:'pre',name:'STATUS_POSTPONED'}}})]},'20261128')[0].state,'Schedule changed');
 a.throws(()=>games({events:[fixture(),fixture()]},'20261128'));
});
test('injury reports require exact event and teams and do not invent clock or clearance',()=>{
 const event=games({events:[fixture()]},'20261128')[0];
 const doc={header:{id:'1234'},injuries:[{team:{abbreviation:'BOS'},injuries:[{athlete:{displayName:'Test Player'},status:'Out'}]}]};
 a.equal(reports(doc,event,now)[0].clockStatus,'Report time unverified');
 a.equal(reports({...doc,injuries:[]},event,now).length,0);
 a.throws(()=>reports({...doc,header:{id:'456'}},event,now));
 a.throws(()=>reports({...doc,injuries:[{team:{abbreviation:'NYK'},injuries:[]}]},event,now));
});
const line=(o={})=>({platform:'PrizePicks',source:'Independent example',sport:'NBA',eventId:'event-1',offerId:'offer-1',playerId:'id-1',
 player:'Example',market:'Points',period:'Full game',variant:'Standard',side:'Higher',startAt:'2026-11-29T08:00Z',observedAt:'2026-11-29T07:00Z',line:19.5,...o});
const calc=(...rows)=>history({kind:'independent_local_line_history_v1',rows},now);
test('local timeline sorts exact observations and never compares unaligned sources or offer IDs',()=>{
 const result=calc(line({line:20.5,observedAt:'2026-11-29T07:01Z'}),line(),line({source:'Backup fixture',line:17.5}),
  line({offerId:'repost-1'}),line({platform:'Underdog'}),line({variant:'Demon'}),line({side:'Lower'}));
 const r=result.find(x=>x.timeline.length===2);
 a.equal(result.length,6);a.equal(r.changes,1);a.equal(r.first.line,19.5);a.equal(r.last.line,20.5);a.equal(r.timeline[1].change,1);
});
test('no future, post-start, retired-source or duplicate observations',()=>{
 for(const rows of [[line(),line()],[line({observedAt:'2026-11-29T09:00Z'})],[line({observedAt:'2026-11-29T07:31Z'})],
   [line({source:'Outlier.bet'})],[line({line:'19.5'})]])a.throws(()=>calc(...rows));
});
