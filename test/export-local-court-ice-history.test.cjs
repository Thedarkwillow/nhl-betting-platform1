'use strict';
const {test}=require('node:test'),a=require('node:assert/strict');
const {packet}=require('../scripts/export-local-court-ice-history.cjs');
const {parse}=require('../assets/independent-player-history.js');
const clock='2026-11-28T21:00:00Z',start=Date.parse('2026-11-20T20:00Z');
const row=(o={})=>({sport:'NBA',id:'12',event:'0022600012',opponent:'TST',start,knownAt:start+86400000,
 archiveDigest:'0'.repeat(64),values:{points:24},...o});
const calc=(rows,o={})=>packet({sport:'NBA',metric:'points',player:'12',rows,clock,...o});
test('official court and ice records round-trip into independent browser format',()=>{
 const d=calc([row(),row({id:'13'})]);a.equal(parse(d).rows.length,1);
 a.equal(d.rows[0].availableAt,'2026-11-21T20:00:00.000Z');a.equal(d.rows[0].venue,'unknown');
 a.equal(d.rows[0].season,'2026-2027');a.equal(d.rows[0].value,24);
 const ice=calc([row({sport:'NHL',event:'2026020012',values:{sog:2}})],{sport:'NHL',metric:'sog'});
 a.equal(parse(ice).rows[0].market,'Shots on goal');
});
test('does not accept duplicate, late, unsupported or unverifiable records',()=>{
 for(const rows of [[row(),row()],[row({knownAt:Date.parse(clock)})],[row({archiveDigest:null})],[row({values:{points:null}})],[]])
  a.throws(()=>calc(rows));
 a.throws(()=>calc([row()],{metric:'unverified'}));
});
