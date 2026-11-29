'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {parse,scopeKey,summarize}=require('../assets/independent-player-history.js');
const row=(i,o={})=>({sport:'NBA',playerId:'1',player:'Example',market:'Points',period:'Full game',eventId:'example-'+i,
 season:'2026',opponent:'AAA',venue:'home',eventAt:'2026-11-'+String(i).padStart(2,'0')+'T20:00:00Z',
 finalAt:'2026-11-'+String(i).padStart(2,'0')+'T23:00:00Z',status:'played',value:25,...o});
const packet=rows=>({kind:'independent_local_player_game_log_v1',source:'Independent example',rows});
const calc=(r,o={})=>summarize(parse(packet(r)).rows,{scope:scopeKey(row(1)),line:24,side:'higher',before:'2026-11-20T00:00:00Z',...o});
test('report preserves played, miss, push, DNP and missing denominators in exact latest windows',()=>{
 const w=calc([row(16,{status:'dnp',value:null}),row(13,{status:'missing',value:null}),row(15,{value:24}),row(14,{value:23}),row(12),row(11)]);
 a.deepEqual(w.windows[0],{n:5,hit:1,miss:1,push:1,dnp:1,missing:1,decided:2,rate:.5,records:5});
 a.equal(w.all.hit,2);a.equal(w.streak,null);
});
test('strictly scoped filters preserve clock, market, period and side',()=>{
 const w=calc([row(8),row(9,{value:10,opponent:'BBB'}),row(9,{period:'First half'}),row(10)],{opponent:'BBB',side:'lower',before:'2026-11-09T23:00:00Z'});
 a.equal(w.all.hit,1);a.equal(w.all.records,1);a.deepEqual(w.streak,{kind:'hit',count:1});
});
test('refuses duplicates, contradictory availability, ambiguous clocks and retired source labels',()=>{
 a.throws(()=>parse(packet([row(1),row(1,{value:23})])));
 a.throws(()=>parse(packet([row(1,{status:'dnp'})])));
 a.throws(()=>parse(packet([row(1,{finalAt:'2026-11-01'})])));
 a.throws(()=>parse({...packet([row(1)]),source:'PickFinder'}));
 a.throws(()=>calc([row(1)],{line:NaN}));
});
