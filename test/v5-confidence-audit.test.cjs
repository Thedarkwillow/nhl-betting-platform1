"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {audit,effectEvidence,offerSideEvidence}=require("../src/v5-confidence-audit.cjs");
const v4="aaaaaaaaaaaaaaaa",v5="bbbbbbbbbbbbbbbb",asOf="2026-12-19T16:00:00Z",startAt="2026-12-19T23:00:00Z",readbackAt="2026-12-19T17:00:00Z",officialFinalAt="2026-12-20T02:00:00Z";
function record(id,{tier="goblin",sport="NHL",sides=["Lower"],p4=.8,p5=.1,actual=0,grade=true,...rest}={}){
 const g={platform:"PrizePicks",sport,market:"points",tier,sides,asOf,startAt,officialFinalAt,line:.5,offerId:id,eventId:id,playerId:id,period:"full_game",actual,outcome:actual>.5?"higher":"lower",...rest};
 const x={platform:g.platform,sport,market:g.market,tier,asOf,startAt,line:g.line,offerId:id,pHigher:{v4:p4,v5:p5},...offerSideEvidence(g)};
 return {x,g:grade?g:null};
}
const snap=(rows,extras={})=>({readbackAt,revisions:{v4},v5:{revision:v5},rows,...extras});
const roll=(r,tier,sport="NHL",lane="snapshot")=>r.groups.find(g=>g.tier===tier&&g.sport===sport&&g.lane===lane&&g.market===null);
test("actual offered Goblin Lower remains Lower even when model prefers unoffered Higher; standard ranks independently",()=>{
 const l=record("lower"),h=record("higher",{sides:["Higher"],p4:.9,p5:.8,actual:1}),s=record("standard",{tier:"standard",sides:["Higher","Lower"],p4:.9,p5:.8,actual:1});
 const r=audit([snap([l.x,h.x,s.x])],[l.g,h.g,s.g]),g=roll(r,"goblin"),st=roll(r,"standard");
 a.equal(g.live.scoredByBoth,2);a.equal(g.live.pairedV4.bySide.lower.hits,1);a.equal(g.live.pairedV4.bySide.higher.hits,1);
 a.equal(g.bands.find(b=>b.rankModel==="v5"&&b.selection===1).v5.bySide.lower.hits,1);
 a.equal(st.live.pairedDecided,1);
 a.equal(g.sideEvidence.archived,2);
 a.doesNotMatch(JSON.stringify(r),/"(?:playerId|offerId|eventId)"/);
});
test("archived sides permit pregame rank despite missing grade; legacy missing side counted; near-game requires exact parent",()=>{
 const first=record("first",{p5:.01,grade:false}),second=record("second",{p5:.3}),legacy=record("legacy",{grade:false});
 delete legacy.x.offeredSides;delete legacy.x.offeredSideTiers;
 const n={...second.x,pHigher:{v5_pregame:.25},v4Archived:.8,snapshotReadbackAt:readbackAt};
 const nwrong={...n,offerId:"unjoined"};
 const r=audit([snap([first.x,second.x,legacy.x]),{readbackAt:"2026-12-19T21:00:00Z",revisions:{v5_pregame:v5},rows:[n,nwrong]}],[second.g]);
 const g=roll(r,"goblin");
 a.equal(g.sideEvidence.missing,1);a.equal(g.eligibleForRanking,2);
 const b=g.bands.find(x=>x.rankModel==="v5"&&x.selection===1);
 a.equal(b.selected,1);a.equal(b.decided,0);a.equal(b.gradeReasons.missingGrade,1);
 a.equal(roll(r,"goblin","NHL","near_game").live.changedFromV4,1);
 a.equal(r.rejected.missingExactParentOrRevision,1);
});
test("factor input difference is distinct from score change; actual scorer ablations captured separately and graded",()=>{
 const x=record("x",{p4:.5,p5:.6,actual:1,sides:["Higher"],sport:"NFL"});
 const c={injury:.8,advanced:{measuredWorkload:.9,opponentDefense:.75}};
 const f=effectEvidence(c,.6,ctx=>ctx.injury==null?.5:.6);
 a.deepEqual(f,{injuryRedistribution:.5,measuredWorkload:.6,opponentDefense:.6});
 x.x.v5Inputs={...c,scoreWithout:f};
 const r=roll(audit([snap([x.x])],[x.g]),"goblin","NFL");
 a.equal(r.live.factors.injuryRedistribution.changedScore,1);
 a.equal(r.live.factors.measuredWorkload.rawDifferentFromV4,1);
 a.equal(r.live.factors.measuredWorkload.changedScore,0);
 a.equal(r.live.factors.injuryRedistribution.brierDeltaAblation,-.09);
});
test("archived explicit side tiers prevent wrong-tier recommendation; conflicting grade cannot count",()=>{
 const x=record("x",{sides:["Higher","Lower"],sideTiers:{Higher:"demon",Lower:"goblin"},p5:.9});
 const r=roll(audit([snap([x.x])],[x.g]),"goblin");
 a.equal(r.live.pairedV5.bySide.higher.n,0);a.equal(r.live.pairedV5.bySide.lower.n,1);
 const conflicting={...x.g,actual:2,outcome:"higher"};
 const v=roll(audit([snap([x.x])],[x.g,conflicting]),"goblin");
 a.equal(v.live.pairedDecided,0);a.equal(v.live.gradeReasons.gradeConflict,1);
});
