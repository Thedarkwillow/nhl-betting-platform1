'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const {prepare,grade}=require('../src/nfl-form-pregame-trial.cjs');
const clock='2026-11-29T16:00:00Z',startAt='2026-11-29T18:00:00Z',h='a'.repeat(64);
const scope={eventId:'e1',playerId:'p1',team:'AAA',startAt,observedAt:'2026-11-29T15:50:00Z',digest:h,independentlyVerified:true};
const offer={...scope,platform:'PrizePicks',offerId:'o1',opponent:'BBB',period:'full_game',metric:'receiving_yards',line:4.5,
 side:'Higher',season:2026,week:18,originalOfferVerified:true,offerDigest:h,
 availability:{...scope,status:'confirmed_active'},workload:{...scope,expectedRoutes:22}};
const rows=Array.from({length:20},(_,i)=>{
 const start=Date.parse(clock)-(23-i)*86400000;
 return {sport:'NFL',event:'g'+i,id:'p1',team:'AAA',opponent:i<4?'BBB':'CCC',season:2026,week:1+i%15,
  start,knownAt:start+3600000,archiveDigest:h,exposure:7,values:{receiving_yards:i<4||i>=15?8:1,receptions:i<4||i>=15?8:1}};
});
const run=(offers,history=rows)=>prepare({clock,offers,rows:history,current:()=>.5});
test('same exact decisions for all arms and both markets',()=>{
 const d=run([offer,{...offer,offerId:'o2',metric:'receptions',side:'Lower'}]);assert.equal(d.eligible.length,2);
 assert.ok(d.eligible[0].probabilities.formOpponent>d.eligible[0].probabilities.form);
 assert.ok(d.eligible[1].probabilities.formOpponent<d.eligible[1].probabilities.form);
 assert.equal(d.modelApproved,false);
});
test('rejects absent or late evidence and no full paired arm',()=>{
 for(const [what,x] of [['missing_exact_fresh_pregame_offer',{...offer,originalOfferVerified:false}],
  ['missing_verified_game_day_availability',{...offer,availability:null}],
  ['missing_verified_workload_input',{...offer,workload:{...offer.workload,observedAt:clock}}]]){
  const d=run([x]);assert.equal(d.eligible.length,0);assert.equal(d.blocked[what],1);
 }
 assert.equal(run([offer],rows.map(x=>({...x,opponent:'CCC'}))).blocked.insufficient_matched_history_for_all_arms,1);
});
test('grade joins only independent exact finals and rejects changed bytes',()=>{
 const bytes=Buffer.from(JSON.stringify(run([offer]))), sha=createHash('sha256').update(bytes).digest('hex');
 const f={...scope,opponent:'BBB',observedAt:'2026-11-29T21:00:00Z',played:true,independentFinalVerified:true,stats:{receiving_yards:8}};
 assert.equal(grade(bytes,sha,[{...f,opponent:'CCC'}]).receiving_yards.pending,1);
 assert.equal(grade(bytes,sha,[f]).receiving_yards.decisions,1);
 assert.throws(()=>grade(bytes,h,[f]),/Commitment/);
});
