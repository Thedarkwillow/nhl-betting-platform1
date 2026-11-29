'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {forecast}=require('../src/native-workload-matchup-challenger.cjs');
const {regularSeason}=require('../scripts/independent-court-ice-research.cjs');
const asOf=Date.parse('2026-11-28T23:00:00Z');
for(const [sport,metric] of [['NBA','pointsReboundsAssists'],['NHL','blockedShots']]){
  test(sport+' supplemental market uses only pinned prior observations',()=>{
    const target={sport,id:'01',team:'H',opponent:'A',event:'next',start:asOf+3600000};
    function example(i){
      const start=asOf-(2+i%24)*86400000;
      return {sport,id:'01',team:'H',opponent:i<7?'A':'B',event:'g'+i,start,
        knownAt:start+8*3600000,archiveDigest:'a'.repeat(64),exposure:20,values:{[metric]:2+i%5}};
    }
    const playerRows=Array.from({length:16},(_,i)=>example(i));
    const leagueSides=Array.from({length:52},(_,i)=>example(i));
    const input={target,metric,line:3.5,incumbentHigher:0.5,asOf,playerRows,leagueSides};
    const p=forecast(input);
    assert.ok(Number.isFinite(p.workloadDefense));
    assert.equal(p.priorGames,16);
    assert.equal(forecast({...input,playerRows:playerRows.map(x=>({...x,knownAt:asOf+1}))}),null);
  });
}
test('regular season excludes NBA and NHL playoff games',()=>{
 assert.equal(regularSeason('NBA',[{gameId:'0042600001'},{gameId:'0022600001'}]).length,1);
 assert.equal(regularSeason('NHL',[{games:[{event:{eventId:'2026020001'}},{event:{eventId:'2026030001'}}]}])[0].games.length,1);
});
