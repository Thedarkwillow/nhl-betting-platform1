"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const m=require("../src/model-challenger-evaluation.cjs");
test("distribution probabilities are coherent",()=>{
 a.ok(Math.abs(m.sides(2.5,2.5,2.5)-0.4562)<0.01); // Poisson(2.5): P(X>=3)=0.456
 a.ok(m.sides(60,400,49.5)>0.65&&m.sides(60,400,70.5)<0.35);
 a.ok(m.sides(3,6,3)<m.sides(3,6,2.5)+1e-9);
});
// Synthetic league: each player's true mean is stable; the champion is a noisy overconfident hit-count estimate.
function league(){
 let x=7;const rnd=()=>{x^=x<<13;x>>>=0;x^=x>>>17;x^=x<<5;x>>>=0;return x/4294967296;};
 const pois=mu=>{let L=Math.exp(-mu),k=0,p=1;do{k++;p*=rnd();}while(p>L);return k-1;};
 const T=["BOS","TBL","NJD","LAK","SJS","TOR","MTL","UTA"],TE=["BOS","TB","NJ","LA","SJ","TOR","MTL","UTAH"];const finals=[],grades=[];const start=Date.parse("2026-10-01T00:00:00Z");
 for(let p=0;p<40;p++){const mu=1+p%5;
  for(let g=0;g<60;g++){
   const s=start+g*86400000,startAt=new Date(s).toISOString(),availableAt=new Date(s+4*3600000).toISOString(),v=pois(mu);
   finals.push({sport:"NHL",market:"sog",playerId:"p"+p,eventId:"e"+g+"_"+p,startAt,availableAt,value:v,officialFinal:true,opponent:T[g%8],workload:{unit:"ice_minutes",value:18}});
   if(g>=25){const line=mu-0.5,hit=v>line;const noisy=Math.min(0.9,Math.max(0.1,(hit?0.62:0.38)+(rnd()-0.5)*0.6));
    grades.push({platform:"PrizePicks",sport:"NHL",market:"sog",period:"full_game",eventId:"e"+g+"_"+p,playerId:"p"+p,line,tier:"standard",
     asOf:new Date(s-3*3600000).toISOString(),startAt,outcome:hit?"higher":"lower",opponent:TE[g%8],
     probability:{higher:rnd(),lower:rnd()},baseline:{higher:0.5,lower:0.5}});}
  }}
 return {finals,grades};
}
test("evaluation is chronological, leakage-free and never promotes",()=>{
 const {finals,grades}=league();
 const r=m.evaluate(grades,finals,{generatedAt:"2026-12-07T00:00:00Z",minHoldoutRows:100,minHoldoutSlates:10});
 a.equal(r.promotionEligible,false);a.equal(r.modelApproved,false);
 a.equal(r.rows.decided,grades.length);a.ok(r.rows.train>0&&r.rows.holdout>0);
 a.ok(r.rows.holdoutFrom>"2026-10-26");
 // A random champion should lose to the distribution challenger on this league.
 a.ok(r.holdout.distribution.brier<r.holdout.champion.brier);
 a.ok(r.holdoutBySport.NHL.models.distribution.vsChampion.ci95[1]<0);
 a.ok(r.holdoutBySport.NHL.supportedOverChampion.includes("distribution"));
 a.doesNotThrow(()=>m.validatePublic(r,Date.parse("2026-12-08T00:00:00Z")));
 a.ok(!/"p\d+"|"e\d+_/.test(JSON.stringify(r)));
});
test("a final published after the freeze clock is never used",()=>{
 const f={sport:"NHL",market:"sog",playerId:"p",officialFinal:true,opponent:"X"};
 const finals=Array.from({length:10},(_,i)=>({...f,eventId:"g"+i,startAt:"2026-11-0"+(i%9+1)+"T00:00:00Z",availableAt:"2026-11-20T00:00:00Z",value:9}));
 const idx=m.indexHistory(finals);
 const c=m.challengers({sport:"NHL",market:"sog",playerId:"p",eventId:"z",line:2.5,asOf:"2026-11-15T00:00:00Z",probability:{higher:.5,lower:.5}},idx);
 a.equal(c.priorGames,0);a.equal(c.distribution,undefined);
});
test("two holdout slates never satisfy the gate however large the effect",()=>{
 const {finals,grades}=league();
 const few=grades.filter(g=>g.asOf<"2026-10-31");
 const r=m.evaluate(few,finals,{generatedAt:"2026-12-07T00:00:00Z",minHoldoutRows:10});
 a.ok(r.holdoutSlates<10);a.equal(r.gateSampleSufficient,false);a.deepEqual(r.holdoutBySport.NHL.supportedOverChampion,[]);
});
test("opponent join accounts for every row and the registry repairs provider code differences",()=>{
 const {finals,grades}=league();
 const r=m.evaluate(grades,finals,{generatedAt:"2026-12-07T00:00:00Z"});
 const sum=o=>Object.values(o).reduce((s,x)=>s+Object.values(x).reduce((a,b)=>a+b,0),0);
 a.equal(sum(r.opponentJoin.raw.bySportReason),r.rows.decided);a.equal(sum(r.opponentJoin.canonical.bySportReason),r.rows.decided);
 a.ok(r.opponentJoin.canonical.total>r.opponentJoin.raw.total);
 a.ok(r.opponentJoin.raw.bySportReason.NHL.no_prior_games_vs_opponent>0);
 a.deepEqual(r.opponentJoin.unresolvedCodes,{});
});
test("unknown codes are reported, not guessed",()=>{
 const idx=m.indexHistory([]);
 const c=m.challengers({sport:"NBA",market:"points",playerId:"p",eventId:"z",line:20.5,asOf:"2026-11-15T00:00:00Z",opponent:"LA",probability:{higher:.5,lower:.5}},idx);
 a.equal(c.opponentJoin.canonical,"opponent_code_unresolved");a.equal(c.opponentJoin.code,"LA");
});
test("finals keep their earliest availability across snapshots and conflicting values are dropped",()=>{
 const {finalsAsOfEachFreeze}=require("../scripts/evaluate-model-challengers.cjs");
 const snap=(c)=>c<"2026-11-30"?[{sport:"NFL",market:"receptions",eventId:"g1",playerId:"p",startAt:"2026-11-20T18:00:00Z",availableAt:"2026-11-21T10:00:00Z",value:5},
  {sport:"NFL",market:"receptions",eventId:"g2",playerId:"p",startAt:"2026-11-20T18:00:00Z",availableAt:"2026-11-21T10:00:00Z",value:3}]
  :[{sport:"NFL",market:"receptions",eventId:"g1",playerId:"p",startAt:"2026-11-20T18:00:00Z",availableAt:"2026-12-06T23:00:00Z",value:5},
  {sport:"NFL",market:"receptions",eventId:"g2",playerId:"p",startAt:"2026-11-20T18:00:00Z",availableAt:"2026-12-06T23:00:00Z",value:4}];
 const f=finalsAsOfEachFreeze(".",[{asOf:"2026-11-29T17:00:00Z"}],"2026-12-07T00:00:00Z",(r,c)=>snap(c));
 a.equal(f.length,1);a.equal(f[0].availableAt,"2026-11-21T10:00:00Z");a.equal(f.snapshots,2);a.equal(f.conflictsDropped,1);
});
test("NFL workload share uses team opportunity totals available before the freeze only",()=>{
 const finals=[];
 for(let g=0;g<12;g++){const startAt=new Date(Date.parse("2026-09-07T17:00:00Z")+g*7*864e5).toISOString(),availableAt=new Date(Date.parse(startAt)+864e5).toISOString();
  for(const [pid,tg] of [["a",8],["b",4],["c",8]])finals.push({sport:"NFL",market:"receiving_yards",playerId:pid,eventId:"g"+g,team:"LA",opponent:"SF",startAt,availableAt,officialFinal:true,value:tg*8,workload:{unit:"targets",value:tg}});}
 const idx=m.indexHistory(finals);
 const r={sport:"NFL",market:"receiving_yards",playerId:"a",eventId:"next",team:"LAR",opponent:"SF",line:60.5,asOf:"2026-12-01T17:00:00Z",probability:{higher:.6,lower:.4},baseline:{higher:.5,lower:.5}};
 const c=m.challengers(r,idx);
 a.ok(c.shareGames>=5);a.ok(c.workloadShare>0.5); // share 0.4 x volume 20 x 8 yards = 64 > 60.5
 const early=m.challengers({...r,asOf:"2026-09-20T17:00:00Z"},idx);a.equal(early.workloadShare,undefined);
});
test("feature selection is fitted on training rows and reported with an ablation",()=>{
 const {finals,grades}=league();
 const r=m.evaluate(grades,finals,{generatedAt:"2026-12-07T00:00:00Z"});
 a.ok(r.selection.NHL.sport.model);a.ok(Number.isFinite(r.selection.NHL.sport.brier));
 a.equal(r.holdout.selectedPerMarket.n,r.rows.holdout);a.ok(r.holdout.coinFlip.brier===0.25);
 a.ok("matchupAdjustedShrunk" in r.ablation.NHL);
 // Changing only holdout outcomes cannot change the selection.
 const flipped=grades.map(g=>g.asOf>=r.rows.holdoutFrom?{...g,outcome:g.outcome==="higher"?"lower":"higher"}:g);
 const r2=m.evaluate(flipped,finals,{generatedAt:"2026-12-07T00:00:00Z"});
 a.deepEqual(r2.selection,r.selection);
});
test("frozen pregame shadow probabilities are scored when present",()=>{
 const {finals,grades}=league();
 const g=grades.map((x,i)=>i%2?{...x,teamMatchupShadow:{probability:{higher:x.outcome==="higher"?0.6:0.4,lower:x.outcome==="higher"?0.4:0.6}}}:x);
 const r=m.evaluate(g,finals,{generatedAt:"2026-12-07T00:00:00Z"});
 a.equal(r.coverage.frozenShadows.teamMatchupShadow,Math.floor(grades.length/2));
 a.ok(r.holdout.teamMatchupShadow.n>0&&r.holdout.teamMatchupShadow.brier<0.25);
});
test("NHL strength splits attach from the archive and are used only after their archive clock",async()=>{
 const {attachSpecialTeams}=require("../scripts/evaluate-model-challengers.cjs");
 const finals=[];
 for(let g=0;g<8;g++){const startAt=new Date(Date.parse("2026-11-01T00:00:00Z")+g*2*864e5).toISOString();
  finals.push({sport:"NHL",market:"shots_on_goal",playerId:"8470000",eventId:String(2026020100+g),startAt,availableAt:new Date(Date.parse(startAt)+864e5).toISOString(),officialFinal:true,value:3+g%2,team:"BOS",opponent:"TOR"});}
 const docs=new Map(finals.map((v,i)=>["morning/nhl-special-teams/v1/"+v.eventId+".json",Buffer.from(JSON.stringify({kind:"nhl_special_teams_game_v1",observedAt:i<6?"2026-11-20T00:00:00Z":"2026-12-30T00:00:00Z",players:[{playerId:8470000,ev:960,pp:180,pk:0}]}))]));
 const st=await attachSpecialTeams({read:async k=>docs.get(k)??null},finals,"2026-11-25T00:00:00Z");
 a.equal(st.finalsWithSplits,8);
 const c=m.challengers({sport:"NHL",market:"shots_on_goal",playerId:"8470000",eventId:"x",team:"BOS",opponent:"TOR",line:2.5,asOf:"2026-11-25T00:00:00Z",probability:{higher:.5,lower:.5}},m.indexHistory(finals));
 a.equal(c.specialTeamsGames,6);a.ok(c.specialTeamsExposure>0.5);
});
test("rest categories and a leakage-safe league rest factor",()=>{
 a.equal(m.restCategory("NBA",1),"back_to_back");a.equal(m.restCategory("NHL",2),"rested");a.equal(m.restCategory("NFL",4),"short_week");a.equal(m.restCategory("NFL",13),"long_rest");
 const {finals}=league();
 const c=m.challengers({sport:"NHL",market:"sog",playerId:"p1",eventId:"x",team:"BOS",opponent:"TOR",line:1.5,asOf:"2026-11-29T00:00:00Z",startAt:"2026-11-29T01:00:00Z",probability:{higher:.5,lower:.5}},m.indexHistory(finals));
 a.equal(c.restCategory,"back_to_back");a.ok(c.restAdjusted>0&&c.restAdjusted<1);
});
test("prospective reserve uses a fixed cut, frozen revision, and demotes itself when the model changes",()=>{
 const {finals,grades}=league();
 const ok=m.evaluate(grades,finals,{generatedAt:"2026-12-07T00:00:00Z",reserve:{opensFrom:"2026-11-20",frozenModelRevision:"abc",currentModelRevision:"abc"}});
 const r=ok.prospectiveReserve;
 a.equal(r.untouched,true);a.equal(r.rows.holdoutFrom,"2026-11-20");a.equal(r.status,"collecting_untouched_slates");
 a.equal(r.rows.holdout,grades.filter(g=>m.slateOf(g.asOf)>="2026-11-20").length);
 a.ok(r.holdout.champion&&r.holdout.fullContextDistribution);
 a.notEqual(ok.rows.holdoutFrom,"2026-11-20");a.match(ok.method.split,/development evidence/);
 const changed=m.evaluate(grades,finals,{generatedAt:"2026-12-07T00:00:00Z",reserve:{opensFrom:"2026-11-20",frozenModelRevision:"abc",currentModelRevision:"def"}});
 a.equal(changed.prospectiveReserve.untouched,false);a.match(changed.prospectiveReserve.status,/development_evidence_only/);
 const empty=m.evaluate(grades,finals,{generatedAt:"2026-12-07T00:00:00Z",reserve:{opensFrom:"2027-01-01",frozenModelRevision:"abc",currentModelRevision:"abc"}});
 a.equal(empty.prospectiveReserve.status,"awaiting_first_graded_reserve_slate");
 a.doesNotThrow(()=>m.validatePublic(ok,Date.parse("2026-12-08T00:00:00Z")));
});
test("the committed prospective reserve is frozen to the current model source",()=>{
 const fs=require("node:fs"),path=require("node:path"),root=path.join(__dirname,"..");
 const reg=JSON.parse(fs.readFileSync(path.join(root,"config/model-prospective-reserve.json"),"utf8"));
 const files=["src/model-challenger-evaluation.cjs","src/full-context-model.cjs","src/full-context-distribution.cjs"];
 const sha=require("node:crypto").createHash("sha256").update(Buffer.concat(files.map(f=>fs.readFileSync(path.join(root,f))))).digest("hex").slice(0,16);
 a.equal(reg.frozenModelRevision,sha,"model source changed: open a new prospective reserve on a later, unseen slate instead of re-tuning against this one");
 a.match(reg.opensFrom,/^\d{4}-\d{2}-\d{2}$/);
});
