'use strict';
const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs');
const {decimal,fairEstimate,pairedReturns,middle,payout,movement}=require('../assets/independent-research.js');
const close=(x,y)=>a.ok(Math.abs(x-y)<1e-9,`${x} != ${y}`);
test('odds parsing and no-vig fair estimates do not infer live probabilities',()=>{
 close(decimal('+100'),2);close(decimal('-200'),1.5);close(decimal('2.25'),2.25);
 for(const v of [1,0,'-50','+110.5','1e2','',null,'NaN'])a.throws(()=>decimal(v));
 const r=fairEstimate('-110','-110','+105');close(r.fair,.5);close(r.oppositeFair,.5);
 close(r.expectedReturn,.025);close(r.breakEven,1/2.05);close(r.margin,2/(1+100/110)-1);
});
test('two-side outcomes use cent-rounded stakes and do not assume guaranteed gain',()=>{
 const r=pairedReturns('2.1','2.1',100);close(r.aStake,50);close(r.bStake,50);close(r.minimum,5);
 const x=pairedReturns('-110','-110',100);a.ok(x.minimum<0);
 a.throws(()=>pairedReturns('2.1','2.1',.01));a.throws(()=>pairedReturns('2.1','2.1',1.001));
});
test('middle examples require real integer-stat overlap and reject push-capable thresholds',()=>{
 const r=middle(24.5,26.5,'2','2','100');
 a.deepEqual([r.winFrom,r.winThrough],[25,26]);close(r.bothWin,100);
 for(const lines of [[24,26.5],[25.5,24.5],[24.5,24.5]])a.throws(()=>middle(...lines,'2','2',100));
});
test('manual payout supports loss, refund and net without default operator quotes',()=>{
 a.deepEqual(payout(10,0),{gross:0,net:-10});a.deepEqual(payout(10,1),{gross:10,net:0});
 a.deepEqual(payout(10,3.5),{gross:35,net:25});a.throws(()=>payout(10,-1));a.throws(()=>payout(10,''));
});
test('movement rejects unpublished claims and only reads validated count evidence',()=>{
 const d=require('../data/source-line-movement.json');a.equal(movement(d).rows.length,2);
 a.throws(()=>movement({...d,rawLinesPublished:1}));
 a.throws(()=>movement({...d,laterCaptureAt:d.earlierCaptureAt}));
 a.throws(()=>movement({...d,sports:{...d.sports,NHL:{...d.sports.NHL,newSourceOfferIDs:Number.MAX_SAFE_INTEGER}}}));
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 for(const id of ['ev','paired','middle','payout'])a.match(html,new RegExp('data-research-calc="'+id+'"'));
 a.match(html,/archived line activity/i);
});
