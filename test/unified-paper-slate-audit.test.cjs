"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {firstRows,traditionalSummary,frames,validDay,run,identityAudit}=require("../scripts/unified-paper-slate-audit.cjs");
const row={platform:"PrizePicks",sport:"NHL",eventId:"event",playerId:"player",market:"sog",period:"full_game",tier:"standard",line:2.5,model:"recent-weighted-appearance-v1",asOf:"2026-12-04T14:20:00Z",startAt:"2026-12-06T03:00:00Z",sides:["Higher","Lower"],probability:{higher:.6,lower:.4,tie:0},baseline:{higher:.5,lower:.5,tie:0}};
test("first threshold uses earlier original, rejects same-clock conflicts",()=>{
 const later={...row,asOf:"2026-12-05T14:20:00Z",probability:{higher:.3,lower:.7,tie:0}};
 a.equal(firstRows([later,row]).rows[0],row);
 a.equal(firstRows([row,{...row,probability:later.probability}]).conflictingKeys,1);
 a.equal(firstRows([row,{...row,probability:later.probability}]).rows.length,0);
});
test("slate audit uses actual Pacific start date rather than capture date",()=>{
 const other={...row,eventId:"other",startAt:"2026-12-06T10:00:00Z"};
 const final={sport:"NHL",market:"sog",eventId:"event",playerId:"player",startAt:row.startAt,availableAt:"2026-12-06T06:00:00Z",value:3,officialFinal:true};
 const result=traditionalSummary([row,{...row,asOf:"2026-12-05T14:20:00Z"},other],"2026-12-05",[final],"2026-12-06T15:00:00Z");
 a.equal(result.registered,1);a.equal(result.duplicateRows,1);
 const g=result.scopes.find(s=>s.sport==="NHL"&&s.platform==="PrizePicks");
 a.equal(g.outcomes.higher,1);a.equal(g.byTier.standard.correct,1);
 a.equal(result.scopes.find(s=>s.sport==="NBA").registered,null);
});
test("all expected archive scopes are counted and absent is not invalid",async()=>{
 const f=await frames({},"2026-12-05",2,async(a,d,s,sport,lane)=>{
 if(d==="2026-12-05"&&s==="06"&&sport==="NBA"&&lane==="scheduled")throw Error("bad");
 return null;
 },async()=>null);
 a.deepEqual(f.coverage.traditional,{verified:0,missing:71,invalid:1});
 a.deepEqual(f.targetDay.esports,{verified:0,missing:4,invalid:0});
});
test("closed-slate report rejects invalid dates and emits only aggregate rows",async()=>{
 a.equal(validDay("2026-02-30"),false);
 const opt={at:"2026-12-06T15:00:00Z",loadFrames:async()=>({traditional:[],es:[],coverage:{},targetDay:{}}),loadHistory:()=>[],loadEsports:async()=>({registered:0}),loadIdentity:async()=>[]};
 await a.rejects(run({}, {...opt,date:"2026-12-06"}),/closed_slate/);
 const p=await run({},opt);a.equal(p.date,"2026-12-05");a.equal(p.paidRequests,0);a.equal(p.traditional.registered,0);
 a.equal(p.traditional.scopes[0].registered,null);a.equal(p.platformSettlementVerified,false);
});
test("identity audit distinguishes absent and unverified original source evidence",async()=>{
 const x=await identityAudit({},"2026-12-05","2026-12-06T15:00:00Z",{readNative:async(a,d,s,t)=>{if(t==="CS2")throw Error("invalid");return null;}});
 a.equal(x.length,12);a.equal(x.filter(r=>r.status==="source_or_identity_evidence_unverified").length,2);
 a.equal(x.filter(r=>r.status==="no_verified_native_receipt").length,10);
});

test("NBA final audit resolves only exact event clock, directed team pair, and unambiguous player; never a freeze",()=>{
 const {nbaFinalAudit}=require("../scripts/unified-paper-slate-audit.cjs");
 const identity={startAt:"2026-12-06T03:00:00Z",observedAt:"2026-12-05T14:06:00Z",team:"NY",opponent:"BOS",player:"Test Player"};
 const offer={identity,market:"points",line:12.5};
 const player={gameId:22600123,playerId:42,player:"Test Player",team:"NYK",opponent:"BOS",appeared:true,identityVerified:true,officialGameFinalVerified:true,points:15};
 const doc={kind:"nba_official_web_final_history_v1",source:"nba.com official game box score",sourceUrl:"https://www.nba.com/game/example/box-score",
 sourceResponseSha256:"a".repeat(64),officialFinalClockVerified:true,gameId:player.gameId,startAt:identity.startAt,capturedAt:"2026-12-06T06:00:00Z",rows:[player]};
 const at="2026-12-06T16:00:00Z";
 let a1=nbaFinalAudit([offer,{...offer,line:15},{...offer,identity:{...identity,opponent:"LAL"}},{...offer,identity:{...identity,startAt:"2026-12-06T03:01:00Z"}}],[doc],"2026-12-05",at);
 a.equal(a1.matched,2);a.equal(a1.unmatched,2);a.equal(a1.higher,1);a.equal(a1.tie,1);a.equal(a1.prospectiveFreeze,false);
 a1=nbaFinalAudit([offer],[doc,{...doc,rows:[{...player,points:16}]}],"2026-12-05",at);
 a.equal(a1.ambiguous,1);a.equal(a1.officialStatResolved,0);
 a.equal(nbaFinalAudit([offer],[{...doc,rows:[{...player,appeared:false}]}],"2026-12-05",at).matched,0);
 a.equal(nbaFinalAudit([offer],[{...doc,capturedAt:"2026-12-07T06:00:00Z"}],"2026-12-05",at).matched,0);
});
test("prior closed-frame summary includes older slates and excludes upcoming games",()=>{
 const later={...row,eventId:"future",startAt:"2026-12-07T03:00:00Z"};
 const old={...row,eventId:"old",startAt:"2026-12-04T03:00:00Z",asOf:"2026-12-03T14:20:00Z"};
 const result=traditionalSummary([row,old,later],null,[],"2026-12-06T16:00:00Z");
 a.equal(result.registered,2);a.equal(result.scopes.find(s=>s.sport==="NHL"&&s.platform==="PrizePicks").outcomes.pending,2);
});
