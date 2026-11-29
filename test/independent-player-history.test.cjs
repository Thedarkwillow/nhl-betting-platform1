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
const seg=(kind,id,name,mode)=>({kind,id,...(name?{name}:{}),...(mode?{mode}:{})});
test('opens all eight sports or titles and refuses ambiguous esports scopes',()=>{
 for(const sport of ['NBA','NHL','NFL','CS2','VALORANT','DOTA2','LOL','COD']){
  const esports=!['NBA','NHL','NFL'].includes(sport);
  const input=row(1,{sport,...(esports?{segment:seg('series','series-1')}:{})});
  a.equal(parse(packet([input])).rows[0].sport,sport);
 }
 for(const invalid of [
  row(1,{sport:'CS2'}),row(1,{sport:'VALORANT',segment:seg('map','map-1')}),
  row(1,{sport:'COD',segment:seg('map','map-1','Raid')}),
  row(1,{sport:'DOTA2',segment:seg('series','series-1','invented map')}),
  row(1,{segment:seg('map','map-1','Mirage')})
 ])a.throws(()=>parse(packet([invalid])),/segment/);
});
test('map names, COD modes, series and source segment identities do not mix',()=>{
 const x=row(1,{sport:'COD',market:'Kills',period:'Match selection',segment:seg('map','map-1','Raid','Hardpoint')});
 const valid=[x,{...x,segment:seg('map','map-2','Raid','Search and Destroy')},
  {...x,segment:seg('map','map-3','Skyline','Hardpoint')},{...x,segment:seg('series','series-1')},
  {...x,segment:seg('mode','mode-1','Hardpoint')}];
 a.equal(new Set(parse(packet(valid)).rows.map(scopeKey)).size,5);
 a.equal(calc(valid,{scope:scopeKey(x)}).all.records,1);
 a.throws(()=>parse(packet([x,{...x,segment:seg('map','map-1','Raid','Search and Destroy')}])) ,/Duplicate/);
});
test('twenty-game mean uses only played results and the frozen cutoff excludes ties',()=>{
 const input=[row(1,{value:25}),row(2,{value:21}),row(3,{status:'dnp',value:null}),row(4,{value:200}),row(5,{value:100})];
 const summary=calc(input,{before:'2026-11-04T23:00:00Z',strictBefore:true});
 a.deepEqual(summary.averages.at(-1),{n:20,played:2,mean:23,difference:-1});
 a.equal(summary.windows.at(-1).records,3);
 a.equal(calc(input,{before:'2026-11-04T23:00:00Z'}).all.records,4);
 a.equal(calc([input[2]]).averages.at(-1).mean,null);
 a.throws(()=>parse({...packet([input[0]]),source:'Outlier.bet'}));
});
