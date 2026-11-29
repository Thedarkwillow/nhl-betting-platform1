'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {project}=require('../scripts/build-public-nfl-passing-research.cjs');
const g={gameId:'2026_01_NYG_DAL',season:2026,week:1,home:'DAL',away:'NYG',startAt:'2026-09-01T20:00:00Z',completedScoreObserved:true};
const r={gameId:g.gameId,playerId:'00-0000001',name:'Synthetic example',week:1,team:'DAL',opponent:'NYG',gameStartAt:g.startAt,stats:{attempts:4,passing_yards:-2}};
const doc={kind:'nflverse_public_native_history_v1',season:2026,observedAt:'2026-09-02T23:00:00.123456Z',games:[g],playerRows:[r,{...r,playerId:'00-0000002',stats:{attempts:0,passing_yards:0}}],attribution:{url:'https://github.com/nflverse/nflverse-data',licenseUrl:'https://creativecommons.org/licenses/by/4.0/'}};
test('publishes only eligible native passing facts without inventing final clocks',()=>{
 const v=project(doc,'a'.repeat(64));
 a.equal(v.rows.length,1);a.equal(v.rows[0].venue,'home');a.equal(v.rows[0].value,-2);
 a.equal(v.rows[0].finalAt,undefined);a.equal(v.rows[0].availableAt,doc.observedAt);a.equal(v.rows[0].stats,undefined);
});
test('rejects unverifiable lineage and duplicate rows',()=>{
 a.throws(()=>project({...doc,attribution:{}},'a'.repeat(64)));
 a.throws(()=>project({...doc,playerRows:[r,r]},'a'.repeat(64)));
});
