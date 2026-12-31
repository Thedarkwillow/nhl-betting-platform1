"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto"),D=require("../src/nba-explicit-foul-draws.cjs"),F=require("../scripts/research-nba-reconciled-fouls.cjs"),P=require("../scripts/v5-prior-profile-evidence.cjs");
const names={"11":"Home Alpha","21":"Away Beta","22":"Away Zero"},ps=[{playerId:"1",espnId:"11",team:"BOS",pf:2,pts:10,tpm:1,minutes:30},{playerId:"2",espnId:"21",team:"NYK",pf:1,pts:6,tpm:0,minutes:20},{playerId:"3",espnId:"22",team:"NYK",pf:0,pts:0,tpm:0,minutes:1}];
const event=(k,x,y)=>({id:String(k),type:{text:"Personal Foul"},text:names[x]+" personal foul ("+names[y]+" draws the foul)",participants:[{athlete:{id:y}},{athlete:{id:x}}]});
const plays=[event(101,"11","21"),event(102,"11","21"),event(103,"21","11")];
test("explicit text binds opposing identities independently of participant order and reconciles every personal foul",()=>{
 const e=D.inspect(plays,ps,names);a.equal(e.status,"complete_box_reconciled");a.deepEqual([...D.completeDraws(e,ps)],[["1",1],["2",2],["3",0]]);
});
test("partial attribution, missing second participant, ambiguous names, repeated IDs and mismatched individual box fail closed",()=>{
 for(const xs of [plays.slice(0,2),[{...plays[0],text:"Home Alpha personal foul"},...plays.slice(1)],[{...plays[0],participants:[{athlete:{id:"11"}}]},...plays.slice(1)],[{...plays[0],id:plays[1].id},...plays.slice(1)],[{...plays[0],text:"Home Alpha personal foul (Away Zero draws the foul)"},...plays.slice(1)]]){
  const e=D.inspect(xs,ps,names);a.notEqual(e.status,"complete_box_reconciled");a.equal(D.completeDraws(e,ps),null);
 }
 const e=D.inspect(plays,ps,{...names,"22":"Away Beta"});a.equal(D.completeDraws(e,ps),null);
 const wrong=ps.map((p,i)=>({...p,pf:[1,2,0][i]}));a.equal(D.completeDraws(D.inspect(plays,wrong,names),wrong),null);
 a.equal(D.completeDraws(D.inspect([],ps,names),ps),null);
});
test("technical fouls are excluded, duplicate or modified normalized evidence fails independent reparse",()=>{
 const e=D.inspect([...plays,{id:"104",type:{text:"Technical Foul"},text:"Home Alpha technical foul"}],ps,names);
 a.equal(e.status,"complete_box_reconciled");
 for(const altered of [{...e,events:e.events.map((x,i)=>i?x:{...x,drawerId:"3"})},{...e,events:e.events.map((x,i)=>i?x:{...x,text:"Away Beta personal foul (Home Alpha draws the foul)"})},{...e,held:{unverified_explicit_attribution:1}}])a.equal(D.completeDraws(altered,ps),null);
});
const at="2026-12-20T22:00:00Z",make=(i,complete=true)=>{
 const gameId=String(100+i),startAt="2026-12-"+String(10+i)+"T00:00:00Z",home="BOS",away="NYK";
 const doc={kind:"nba_official_web_final_history_v1",rows:ps.map(x=>({playerId:x.playerId,team:x.team,home:x.team===home,appeared:true,points:x.pts,threePointersMade:x.tpm,minutes:x.minutes}))};
 return {target:{gameId,startAt,home,away,doc},d:{kind:"nba_espn_reconciled_game_v1",gameId,startAt,observedAt:"2026-12-19T00:00:00Z",responseSha256:"a".repeat(64),home,away,players:ps,teams:{home:{team:home,pf:2,pts:10},away:{team:away,pf:1,pts:6}},foulDrawEvidence:D.inspect(complete?plays:plays.slice(0,2),ps,names)}};
};
test("five complete games create a separate explicit-draw rate; partial game does not dilute its denominator",async()=>{
 const entries=Array.from({length:6},(_,i)=>make(i,i<5)),mem=new Map(),base="morning/nba-espn-history-v1";
 for(const {target:t,d} of entries){const raw=Buffer.from(JSON.stringify(d)),h=createHash("sha256").update(raw).digest("hex").slice(0,16),key=base+"/games/2026-12/"+t.gameId+"-"+h+".json";mem.set(key,raw);mem.set(base+"/done/"+t.gameId+".json",Buffer.from(JSON.stringify({gameId:t.gameId,key,players:3})));}
 const a0={read:async k=>mem.get(k)??null,putIfAbsent:async(k,v)=>{if(mem.has(k))return false;mem.set(k,v);return true;}};
 const r=await F.run(a0,[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}],{clock:()=>at,targets:()=>entries.map(x=>x.target),store:async(a,k,b)=>mem.set(k,b),protectedWindow:()=>false});
 a.equal(r.completeFoulDrawGames,5);a.equal(r.playersWithFiveExplicitFoulDrawGames,3);a.equal(r.paidRequests,0);
 const v=await F.readTeam(a0,"BOS","2026-12-20T22:05:00Z"),row=v.rates[0];
 a.equal(row.games,6);a.equal(row.foulsDrawnPer36,null);a.equal(row.explicitFoulDraws.games,5);a.equal(row.explicitFoulDraws.minutes,150);a.equal(row.explicitFoulDraws.draws,5);a.equal(row.explicitFoulDraws.per36,1.2);a.equal(v.modelApproved,false);
 const feature=P.feature({sport:"NBA",team:"BOS",opponent:"NYK",playerId:"1"},"2026-12-20T22:05:00Z",v,null);
 a.deepEqual(feature.explicitFoulDraws,row.explicitFoulDraws);a.equal(feature.foulsDrawn,null);
 const partial=F.reconcile(entries.at(-1).d,entries.at(-1).target,at);a.ok(partial.every(x=>x.explicitFoulDraws===undefined));
});
test("ordinary ESPN summary reconciliation archives foul-draw evidence from the same payload, without extra requests",()=>{
 const C=require("../scripts/collect-nba-espn-history.cjs"),target=make(0).target,labels=["MIN","FG","3PT","FT","OREB","DREB","REB","AST","STL","BLK","TO","PF","+/-","PTS"];
 // The original box identity/point/rebound/assist/three/minute reconciliation stays intact.
 for(const r of target.doc.rows){r.player=names[ps.find(x=>x.playerId===r.playerId).espnId];r.rebounds=0;r.assists=0;}
 const box=["BOS","NYK"].map(team=>({team:{abbreviation:team},statistics:[{labels,athletes:ps.filter(p=>p.team===team).map(p=>({athlete:{id:p.espnId,displayName:names[p.espnId]},starter:true,stats:[String(p.minutes),"0-0",p.tpm+"-"+p.tpm,"0-0","0","0","0","0","0","0","0",String(p.pf),"0",String(p.pts)]}))}]}));
 const summary={header:{competitions:[{status:{type:{completed:true}},competitors:[{homeAway:"home",team:{abbreviation:"BOS"},score:"10"},{homeAway:"away",team:{abbreviation:"NYK"},score:"6"}]}]},boxscore:{players:box},plays};
 // Make valid shooting pairs for the two scoring players.
 box[0].statistics[0].athletes[0].stats[1]="4-8";
 box[1].statistics[0].athletes[0].stats[1]="3-5";
 const d=C.reconcileGame(summary,target);
 a.equal(d.foulDrawEvidence.status,"complete_box_reconciled");a.deepEqual([...D.completeDraws(d.foulDrawEvidence,d.players)],[["1",1],["2",2],["3",0]]);
 const partial=C.reconcileGame({...summary,plays:plays.slice(0,2)},target);a.notEqual(partial.foulDrawEvidence.status,"complete_box_reconciled");a.equal(partial.players.length,3);
});

test("an explicit contradictory source team is held even when the player names match",()=>{
 const xs=plays.map((x,i)=>i?x:{...x,team:{id:"1000"}});
 a.equal(D.inspect(xs,ps,names,{"1000":"NYK"}).status,"explicit_observations_only");
 const e=D.inspect(xs,ps,names,{"1000":"BOS"});a.equal(e.status,"complete_box_reconciled");a.equal(D.completeDraws(e,ps).get("2"),2);
});

test("foul-play rejection reasons distinguish missing explicit text, participants, names and teams without accepting partial evidence",()=>{
 const cases=[
  [{...plays[0],text:"Home Alpha personal foul"},"explicit_sentence_unverified",null],
  [{...plays[0],participants:[{athlete:{id:"11"}}]},"participants_unverified",null],
  [{...plays[0],text:"Unknown Name personal foul (Away Beta draws the foul)"},"committer_name_unmatched",null],
  [{...plays[0],text:"Home Alpha personal foul (Away Zero draws the foul)"},"participants_unverified",null],
  [{...plays[0],team:{id:"999"}},"source_team_unmatched",{}],
  [{...plays[0],team:{id:"999"}},"source_team_conflict",{"999":"NYK"}],
  [{...plays[0],type:{text:""}},"structured_type_unverified",null]
 ];
 for(const [p,reason,codes] of cases){
  const e=D.inspect([p,...plays.slice(1)],ps,names,codes);
  a.equal(e.held[reason],1);a.equal(e.status,"explicit_observations_only");a.equal(D.completeDraws(e,ps),null);
 }
 a.equal(D.inspect([],ps,names).held.plays_unavailable,1);
 const valid=D.inspect(plays,ps,names);a.equal(valid.status,"complete_box_reconciled");a.deepEqual(D.completeDraws(valid,ps),new Map([["1",1],["2",2],["3",0]]));
});
test("ordinary foul archive audit distinguishes absent historical evidence, unavailable plays and replay rejection while retaining unchanged PF profiles",async()=>{
 const entries=Array.from({length:6},(_,i)=>make(i,i!==1)),mem=new Map(),base="morning/nba-espn-history-v1";
 delete entries[0].d.foulDrawEvidence;
 entries[2].d.foulDrawEvidence=D.inspect([],ps,names);
 entries[3].d.foulDrawEvidence.events[0].drawerId="3";
 entries[4].d.foulDrawEvidence={...entries[4].d.foulDrawEvidence,status:"unknown",held:{"raw private text":1}};
 for(const {target:t,d} of entries){const raw=Buffer.from(JSON.stringify(d)),h=createHash("sha256").update(raw).digest("hex").slice(0,16),key=base+"/games/2026-12/"+t.gameId+"-"+h+".json";mem.set(key,raw);mem.set(base+"/done/"+t.gameId+".json",Buffer.from(JSON.stringify({gameId:t.gameId,key,players:3})));}
 const arc={read:async k=>mem.get(k)??null,putIfAbsent:async(k,v)=>{if(mem.has(k))return false;mem.set(k,v);return true;}};
 const report=await F.run(arc,[{sport:"NBA",startAt:"2026-12-21T00:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}],{clock:()=>at,targets:()=>entries.map(x=>x.target),store:async(a,k,b)=>mem.set(k,b),protectedWindow:()=>false});
 a.equal(report.readbackGames,6);a.equal(report.completeFoulDrawGames,1);a.equal(report.playersWithFiveGames,3);a.equal(report.playersWithFiveExplicitFoulDrawGames,0);
 a.deepEqual(report.foulDrawAudit.byStatus,{legacy_no_evidence:1,partial_attribution:1,source_unavailable:1,complete_replay_rejected:1,invalid_evidence_contract:1,complete_replay_verified:1});
 a.equal(report.foulDrawAudit.held.plays_unavailable,1);a.equal(report.foulDrawAudit.held["raw private text"],undefined);
 a.equal(report.foulDrawAudit.candidatePlays,8);a.equal(report.foulDrawAudit.observedAttributedEvents,8);
 a.equal(report.requests,0);
 const p=await F.readTeam(arc,"BOS","2026-12-20T22:05:00Z");a.equal(p.rates[0].games,6);a.equal(p.rates[0].foulsDrawnPer36,null);a.equal(p.rates[0].explicitFoulDraws,undefined);
});

test("nonempty raw foul candidate list with no explicit attribution stays separate from unavailable plays",()=>{
 const e=D.inspect(plays.map(x=>({...x,text:"Personal foul"})),ps,names);
 a.equal(e.candidatePlays,3);a.equal(e.events.length,0);a.equal(D.completeDraws(e,ps),null);
 const report={byStatus:{},candidatePlays:0,observedAttributedEvents:0,expectedPersonalFouls:0,held:{}};
 D.auditEvidence(e,false,report);
 D.auditEvidence({...e,held:{"untrusted raw text":3}},false,report);
 a.deepEqual(report.byStatus,{no_explicit_attribution:2});
 a.deepEqual(report.held,{explicit_sentence_unverified:3,legacy_or_unverified_reason:3});
 a.equal(report.observedAttributedEvents,0);a.equal(report.candidatePlays,6);
});
