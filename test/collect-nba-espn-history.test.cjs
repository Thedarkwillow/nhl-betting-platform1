"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const m=require("../scripts/collect-nba-espn-history.cjs");
// Oldest qualifying archived game: targets are newest first, so the fixture stays fixed as new boxes are archived.
const all=m.targets(require("node:path").join(__dirname,"..")).filter(x=>x.doc.rows.filter(p=>p.appeared).length>=16);
const t=all.at(-1),tNewest=all[0];// collect() walks newest first
const minStr=x=>{const v=Number(x);return Number.isFinite(v)?String(Math.round(v)):String(x??"0");};
function summary(target,{scoreDelta=0,badPlayer=false,frameNoise=false}={}){
 const d=target.doc,teams=[[target.home,"home",true],[target.away,"away",false]];
 const LABELS=["MIN","FG","3PT","FT","OREB","DREB","REB","AST","STL","BLK","TO","PF","+/-","PTS"];
 const players=teams.map(([team,,home],ti)=>({team:{id:String(ti+1),abbreviation:team},statistics:[{labels:LABELS,athletes:[
  ...d.rows.filter(p=>p.home===home&&p.appeared).map((p,i)=>{const tpa=p.threePointersMade+1,fgm=Math.max(p.threePointersMade,Math.floor((p.points-p.threePointersMade)/2)),fga=fgm+3,ftm=Math.max(0,p.points-2*fgm-p.threePointersMade);
   return {athlete:{id:String(1000*(ti+1)+i),displayName:badPlayer&&i===0?"Nobody Here":p.player},starter:i<5,stats:[minStr(p.minutes),fgm+"-"+fga,p.threePointersMade+"-"+tpa,ftm+"-"+(ftm+1),"1",String(Math.max(0,p.rebounds-1)),String(p.rebounds),String(p.assists),"0","0","1","2","0",String(p.points+(badPlayer&&i===0?1:0))]};}),
  {athlete:{id:String(1000*(ti+1)+99),displayName:"Bench Guy "+ti},didNotPlay:true,reason:"DNP-COACH'S DECISION",stats:[]}]}]}));
 const sum=home=>d.rows.filter(p=>p.home===home&&p.appeared).reduce((s,p)=>s+p.points,0);
 const plays=[];let id=1;
 for(const [ti,pl] of players.entries())for(const ath of pl.statistics[0].athletes.filter(x=>!x.didNotPlay).slice(0,5))for(let k=0;k<6;k++){
  const three=k%3===0,x=three?(k%2?2:25):25+(k%5),y=three?(k%2?3:26):1+(k%4)*3,dist=Math.hypot(x-25,y-1);
  plays.push({id:String(id++),shootingPlay:true,pointsAttempted:three?3:2,scoringPlay:k%2===0,scoreValue:k%2===0?(three?3:2):0,coordinate:{x,y},participants:[{athlete:{id:ath.athlete.id}}],team:{id:String(ti+1)},
   text:Math.round(frameNoise?dist+10:dist)+"-foot shot"});}
 return {header:{id:"401",competitions:[{id:"401",date:target.startAt,status:{type:{completed:true}},competitors:[{homeAway:"home",team:{abbreviation:target.home},score:String(sum(true)+scoreDelta)},{homeAway:"away",team:{abbreviation:target.away},score:String(sum(false))}]}]},
  boxscore:{players},plays};
}
test("reconciles to the official box, records did-not-play flags, verifies zones and labels derived stats",()=>{
 const g=m.reconcileGame(summary(t),t);
 a.equal(g.players.length,t.doc.rows.filter(p=>p.appeared).length);a.equal(g.absences.length,2);a.equal(g.absences[0].reason,"DNP-COACH'S DECISION");
 a.equal(g.shotFrame.status,"verified");a.ok(g.players.some(p=>Array.isArray(p.zones)));a.ok(g.teams.home.zones.flat().reduce((s,x)=>s+x,0)>0);
 a.ok(g.derived.possessions>0&&g.derived.pace>0);// Usage is derived; a player with seconds on the floor can exceed 100, so only finiteness and sign are checked.
 a.ok(g.players.every(p=>p.derived.usage===null||(Number.isFinite(p.derived.usage)&&p.derived.usage>=0)));
});
test("any disagreement quarantines the game; an unverified coordinate frame withholds zones only",()=>{
 a.throws(()=>m.reconcileGame(summary(t,{scoreDelta:1}),t),/espn_score_mismatch/);
 a.throws(()=>m.reconcileGame(summary(t,{badPlayer:true}),t),/espn_player_identity/);
 const g=m.reconcileGame(summary(t,{frameNoise:true}),t);a.equal(g.shotFrame.status,"unverified_zones_withheld");a.ok(g.players.every(p=>p.zones===null));a.equal(g.teams.home.zones,null);
});
test("collect archives once per game with done markers, quarantines failures and never re-fetches",async()=>{
 const store=new Map(),arc={read:async(k,{missingOk}={})=>store.has(k)?store.get(k):(missingOk?null:(()=>{throw Error("missing")})()),putIfAbsent:async(k,b)=>{if(!store.has(k))store.set(k,b);}};
 const only=[t];const root=require("node:path").join(__dirname,"..");
 const orig=m.targets;
 let calls=0;const client=async url=>{calls++;const body=url.includes("scoreboard")?{events:[{id:"401",competitions:summary(tNewest).header.competitions}]}:summary(tNewest);
  return {status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(body))};};
 const r=await m.collect(arc,{root,client,pause:async()=>{},maxRequests:4,minGap:0});
 a.ok(r.archived>=1);a.ok([...store.keys()].some(k=>k.startsWith(m.BASE+"/done/"+tNewest.gameId)));a.equal(r.bdlRequests,0);
 const before=calls;const r2=await m.collect(arc,{root,client,pause:async()=>{},maxRequests:4,minGap:0});
 a.ok(r2.alreadyDone>=r.archived);
});
// Synthetic official box: uniqueness is intentional, not an accidental property of a moving archive.
function signatureFixture({ambiguous=false}={}){
 const player=(playerId,player,team,home,points,rebounds,assists,threePointersMade,minutes)=>({playerId,player,team,home,appeared:true,points,rebounds,assists,threePointersMade,minutes});
 const rows=[
  player("101","Home Alpha","BOS",true,18,6,4,2,30),
  player("102","Home Beta","BOS",true,10,3,2,0,24),
  player("201","Away Alpha","NYK",false,16,5,3,2,29),
  player("202","Away Beta","NYK",false,12,4,1,0,25)
 ];
 if(ambiguous)for(const k of ["points","rebounds","assists","threePointersMade","minutes"])rows[1][k]=rows[0][k];
 return {gameId:"0022600001",startAt:"2026-11-01T00:00:00Z",home:"BOS",away:"NYK",doc:{rows}};
}
test("a name variant binds only through a unique identical box signature",()=>{
 const target=signatureFixture(),s=summary(target);
 s.boxscore.players[0].statistics[0].athletes[0].athlete.displayName="Totally Different Name";
 const g=m.reconcileGame(s,target),matched=g.players.filter(p=>p.identityMethod==="box_signature");
 a.equal(matched.length,1);a.equal(matched[0].playerId,"101");
 a.equal(g.players.length,target.doc.rows.length);
});
test("ambiguous and mismatched box signatures quarantine rather than guess identity",()=>{
 const target=signatureFixture({ambiguous:true}),s=summary(target);
 s.boxscore.players[0].statistics[0].athletes[0].athlete.displayName="Totally Different Name";
 a.throws(()=>m.reconcileGame(s,target),/espn_player_identity/);
 const unique=signatureFixture(),bad=summary(unique),blk=bad.boxscore.players[0].statistics[0];
 blk.athletes[0].athlete.displayName="Totally Different Name";
 blk.athletes[0].stats[blk.labels.indexOf("REB")]="99";
 a.throws(()=>m.reconcileGame(bad,unique),/espn_player_identity/);
});

test("numeric official fractional minutes reconcile only within the original tolerance",()=>{
 for(const nameVariant of [false,true]){
  const target=signatureFixture(),s=summary(target),p=s.boxscore.players[0].statistics[0].athletes[0];
  if(nameVariant)p.athlete.displayName="Different Name";
  target.doc.rows[0].minutes=30.15;a.equal(m.reconcileGame(s,target).players[0].playerId,"101");
  target.doc.rows[0].minutes=31;a.equal(m.reconcileGame(s,target).players[0].playerId,"101");
  target.doc.rows[0].minutes=31.01;a.throws(()=>m.reconcileGame(s,target),nameVariant?/espn_player_identity/:/espn_box_totals/);
 }
});
test("missing or malformed official minutes never certify name or fallback signatures",()=>{
 for(const invalid of [null,undefined,NaN,Infinity,-0.1,true,"30:60","1e3",""]){
  for(const nameVariant of [false,true]){
   const target=signatureFixture(),s=summary(target);
   if(nameVariant)s.boxscore.players[0].statistics[0].athletes[0].athlete.displayName="Different Name";
   target.doc.rows[0].minutes=invalid;
   a.throws(()=>m.reconcileGame(s,target),/espn_official_minutes_invalid/);
  }
 }
 const target=signatureFixture(),s=summary(target);
 target.doc.rows[0].minutes="30:15";a.equal(m.reconcileGame(s,target).players[0].playerId,"101");
 s.boxscore.players[0].statistics[0].athletes[0].stats[0]="29:60";a.throws(()=>m.reconcileGame(s,target),/espn_box_values/);
});
test("unknown-minute compatible competitor does not create a false unique fallback",()=>{
 const target=signatureFixture({ambiguous:true}),s=summary(target);
 s.boxscore.players[0].statistics[0].athletes[0].athlete.displayName="Different Name";
 target.doc.rows[1].minutes=null;
 a.throws(()=>m.reconcileGame(s,target),/espn_player_identity/);
});


test("ESPN scoreboard and summary require the same exact official game clock, final scores, team and event ID",()=>{
 const target=signatureFixture(),s=summary(target),event={id:"401",competitions:s.header.competitions};
 a.equal(m.exactScoreboardEvent([event],target),event);
 a.equal(m.exactSummary(s,target,"401"),true);
 a.equal(m.exactScoreboardEvent([event,structuredClone(event)],target),null);
 for(const change of [
  q=>{q.competitions[0].date="2026-11-01T00:01:00Z"},
  q=>{delete q.competitions[0].date},
  q=>{q.competitions[0].status.type.completed=false},
  q=>{q.competitions[0].competitors[0].score="0"},
  q=>{q.competitions[0].id="402"},
  q=>{q.id="402"}
 ]){
  const q=structuredClone(event);change(q);
  a.equal(m.exactScoreboardEvent([q],target),null);
  a.equal(m.exactSummary({header:q},target,"401"),false);
 }
 const sameInstant=structuredClone(event);sameInstant.competitions[0].date="2026-10-31T20:00:00-04:00";
 a.equal(m.exactScoreboardEvent([sameInstant],target),sameInstant);
});
test("ESPN scoreboard date follows Eastern daylight and standard time",()=>{
 a.equal(m.etDate("2026-07-01T04:30:00Z"),"20260701");
 a.equal(m.etDate("2026-12-01T04:30:00Z"),"20261130");
});
test("collection cannot fetch a wrong-clock summary or archive a mismatched event, and 401 stops the batch",async()=>{
 const root=require("node:path").join(__dirname,".."),good=summary(tNewest);
 for(const mode of ["wrong_scoreboard_clock","wrong_summary_id","denied"]){
  const store=new Map(),calls=[],arc={read:async(k,{missingOk}={})=>store.get(k)??null,putIfAbsent:async(k,b)=>{if(store.has(k))return false;store.set(k,b);return true;}};
  const client=async url=>{
   calls.push(url);
   if(mode==="denied")return {status:401};
   const s=structuredClone(good);
   if(url.includes("/scoreboard")){
    if(mode==="wrong_scoreboard_clock")s.header.competitions[0].date=new Date(Date.parse(tNewest.startAt)+60000).toISOString();
    return {status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify({events:[{id:"401",competitions:s.header.competitions}]}))};
   }
   s.header.id="402";return {status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(s))};
  };
  const r=await m.collect(arc,{root,client,pause:async()=>{},maxRequests:2,minGap:0});
  a.equal(r.archived,0);
  a.ok(![...store.keys()].some(k=>k.startsWith(m.BASE+"/done/")));
  if(mode==="wrong_scoreboard_clock"){a.ok(calls.every(u=>u.includes("/scoreboard")));a.ok(r.scoreboardRejects.no_exact_game_clock>=1);}
  if(mode==="wrong_summary_id")a.equal(r.quarantined.espn_summary_event_unverified,1);
  if(mode==="denied"){a.equal(calls.length,1);a.equal(r.stopped,"http_401");}
 }
});


test("unknown or non-integer box values never become accepted zeros; fixed field reasons identify the rejection",()=>{
 for(const bad of [null,undefined,"", "  ",false,true,-1,1.5,"1e3", "9007199254740993"]){
  const target=signatureFixture(),s=summary(target),block=s.boxscore.players[0].statistics[0];
  block.athletes[0].stats[block.labels.indexOf("PF")]=bad;
  a.throws(()=>m.reconcileGame(s,target),/espn_box_values_pf/);
 }
 for(const [field,value,reason] of [["FG","9007199254740992-9007199254740993","fg"],["3PT","2-1","tp"],["FT","-","ft"],["MIN","--","minutes"]]){
  const target=signatureFixture(),s=summary(target),block=s.boxscore.players[0].statistics[0];
  block.athletes[0].stats[block.labels.indexOf(field)]=value;
  a.throws(()=>m.reconcileGame(s,target),new RegExp("espn_box_values_"+reason));
 }
 const target=signatureFixture(),s=summary(target),block=s.boxscore.players[0].statistics[0];
 block.athletes[0].stats[block.labels.indexOf("PF")]="0";
 a.equal(m.reconcileGame(s,target).players[0].pf,0);
});

test("empty ESPN stats without explicit didNotPlay never create a DNP receipt",()=>{
 const target=signatureFixture(),s=summary(target),block=s.boxscore.players[0].statistics[0];
 const bench=block.athletes.at(-1);delete bench.didNotPlay;
 a.throws(()=>m.reconcileGame(s,target),/espn_box_values_missing_stats/);
 bench.didNotPlay=true;a.equal(m.reconcileGame(s,target).absences.length,2);
});


function setupMinuteAttempt(file){
 const fs=require('node:fs'),vm=require('node:vm');
 const target=signatureFixture(),doc={...target.doc,kind:"nba_official_web_final_history_v1",gameId:target.gameId,startAt:target.startAt};let day="2026-12-23T09:00:00Z",bad=true;
 const saved=new Map(),calls=[],arc={read:async k=>saved.get(k)??null,putIfAbsent:async(k,b)=>{if(!saved.has(k))saved.set(k,b);}};
 const m={exports:{}};
 const req=k=>k==="./morning-board-identity-join.cjs"?{archiveFrom(){},immutable:async(a,k,b)=>a.putIfAbsent(k,b)}:k==="./report-native-workload-matchup.cjs"?{archive:()=>[doc]}:require(k);
 vm.runInNewContext(fs.readFileSync(file,"utf8"),{require:req,module:m,__dirname:".",Buffer,fetch,AbortSignal,Intl,Date,setTimeout,process,console,JSON});
 const client=async url=>{calls.push(url);const s=summary(target);if(bad)s.boxscore.players[0].statistics[0].athletes[0].stats[0]="--";return {status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(url.includes("/scoreboard")?{events:[{id:"401",competitions:s.header.competitions}]}:s))};};
 return {saved,calls,doc,good:()=>{bad=false},tomorrow:()=>{day="2026-12-24T09:00:00Z"},run:()=>m.exports.collect(arc,{client,pause:async()=>{},now:()=>new Date(day)})};
}
const file=require.resolve("../scripts/collect-nba-espn-history.cjs");
test("exact same-day invalid minutes cannot repeatedly consume source requests; next day allowed",async()=>{const p=setupMinuteAttempt(file);const x=await p.run();a.equal(x.quarantined.espn_box_values_minutes,1);a.equal(x.archived,0);a.equal(p.calls.length,2);const y=await p.run();a.equal(y.minuteAttemptsHeld,1);a.equal(y.requests,0);p.tomorrow();p.good();const z=await p.run();a.equal(z.archived,1);});
test("changed official target digest permits retry",async()=>{const p=setupMinuteAttempt(file);await p.run();p.doc.revision="corrected";p.good();a.equal((await p.run()).archived,1);});
test("corrupt attempt receipt is explicitly held for day but never becomes a game",async()=>{const p=setupMinuteAttempt(file);await p.run();const k=[...p.saved.keys()].find(k=>k.includes("/minute-attempts/"));a.ok(k);p.saved.set(k,Buffer.from("{"));const y=await p.run();a.equal(y.minuteAttemptUnverified,1);a.equal(y.requests,0);a.equal(y.archived,0);});



test("minute rejection diagnostics distinguish malformed categories without admitting any value",()=>{
 for(const [value,detail] of [[null,"missing"],["","blank"],[false,"type_invalid"],[NaN,"nonfinite"],[-1,"negative"],["20.5","fractional_text"],["20:60","clock_seconds_invalid"],["20:1","clock_shape_invalid"],["--","text_invalid"]]){
  const target=signatureFixture(),s=summary(target),blk=s.boxscore.players[0].statistics[0];
  blk.athletes[0].stats[blk.labels.indexOf("MIN")]=value;
  a.throws(()=>m.reconcileGame(s,target),e=>e.message==="espn_box_values_minutes"&&e.minuteReason===detail);
 }
 const p=signatureFixture();a.equal(m.reconcileGame(summary(p),p).players.length,4);
});
test("exact minute diagnostics persist and repeat only as counts from same-day holds",async()=>{
 const p=setupMinuteAttempt(file),x=await p.run();a.equal(x.minuteRejectDetails.text_invalid,1);a.equal(x.requests,2);
 const y=await p.run();a.equal(y.minuteHeldDetails.text_invalid,1);a.equal(y.requests,0);
 const k=[...p.saved.keys()].find(k=>k.includes("/minute-attempts/")),legacy=JSON.parse(p.saved.get(k));delete legacy.minuteReason;
 p.saved.set(k,Buffer.from(JSON.stringify(legacy)));const z=await p.run();a.equal(z.minuteHeldDetails.legacy_or_unverified_detail,1);a.equal(z.requests,0);
});

test("ESPN source athlete identity must be unique across both boxes and explicit absences",()=>{
 const target=signatureFixture();
 const block=(s,i)=>s.boxscore.players[i].statistics[0].athletes;
 for(const mutate of [
  s=>{block(s,0)[1].athlete.id=block(s,0)[0].athlete.id;},
  s=>{block(s,1)[0].athlete.id=block(s,0)[0].athlete.id;},
  s=>{block(s,0).at(-1).athlete.id=block(s,0)[0].athlete.id;},
  s=>{block(s,0).at(-1).athlete.displayName=block(s,0)[0].athlete.displayName;},
  s=>{block(s,0)[0].athlete.id=null;},
  s=>{block(s,0)[0].athlete.id=true;},
  s=>{block(s,0)[0].athlete.id=Number.MAX_SAFE_INTEGER+1;}
 ]){
  const s=summary(target);mutate(s);
  a.throws(()=>m.reconcileGame(s,target),/espn_(source_player_identity|duplicate_source_player|absence_conflict)/);
 }
 const s=summary(target);
 block(s,0)[0].athlete.id=Number(block(s,0)[0].athlete.id);
 const g=m.reconcileGame(s,target);
 a.equal(g.players.length,4);a.equal(g.absences.length,2);
 a.equal(g.players[0].espnId,"1000");
});

test("identity and box-total rejects retain bounded details without accepting mismatches",()=>{
 const target=signatureFixture(),s=summary(target),b=s.boxscore.players[0].statistics[0];
 b.athletes[0].athlete.displayName="Unmatched";
 b.athletes[0].stats[b.labels.indexOf("PTS")]="99";
 a.throws(()=>m.reconcileGame(s,target),e=>e.message==="espn_player_identity"&&e.reconcileReason==="name_missing_signature_missing");
 const amb=signatureFixture({ambiguous:true}),q=summary(amb);
 q.boxscore.players[0].statistics[0].athletes[0].athlete.displayName="Unmatched";
 a.throws(()=>m.reconcileGame(q,amb),e=>e.message==="espn_player_identity"&&e.reconcileReason==="name_missing_signature_ambiguous");
 const t=signatureFixture(),p=summary(t),block=p.boxscore.players[0].statistics[0];
 block.athletes[0].stats[block.labels.indexOf("AST")]="99";
 a.throws(()=>m.reconcileGame(p,t),e=>e.message==="espn_box_totals"&&e.reconcileReason==="assists_mismatch");
});
test("reconciled official player IDs must not repeat across appearing rows",()=>{
 const t=signatureFixture();t.doc.rows[2].playerId=t.doc.rows[0].playerId;
 a.throws(()=>m.reconcileGame(summary(t),t),/espn_duplicate_official_player/);
});
function setupReconcileAttempt(mode){
 const fs=require("node:fs"),vm=require("node:vm"),target=signatureFixture(),doc={...target.doc,kind:"nba_official_web_final_history_v1",gameId:target.gameId,startAt:target.startAt};let at="2026-12-24T09:00:00Z",bad=true;
 const saved=new Map(),calls=[],arc={read:async k=>saved.get(k)??null,putIfAbsent:async(k,b)=>{if(!saved.has(k))saved.set(k,b);}};
 const mod={exports:{}},req=k=>k==="./morning-board-identity-join.cjs"?{archiveFrom(){},immutable:async(a,k,b)=>a.putIfAbsent(k,b)}:k==="./report-native-workload-matchup.cjs"?{archive:()=>[doc]}:require(k);
 vm.runInNewContext(fs.readFileSync(file,"utf8"),{require:req,module:mod,__dirname:".",Buffer,fetch,AbortSignal,Intl,Date,setTimeout,process,console,JSON});
 const client=async url=>{calls.push(url);const s=summary(target),b=s.boxscore.players[0].statistics[0];if(bad){if(mode==="http"&&url.includes("/scoreboard"))return {status:503};if(mode==="no_pair")s.header.competitions[0].competitors[0].team.abbreviation="XXX";else if(mode==="clock")s.header.competitions[0].date=new Date(Date.parse(target.startAt)+60000).toISOString();else{if(mode==="identity")b.athletes[0].athlete.displayName="Unmatched";b.athletes[0].stats[b.labels.indexOf("AST")]="99";}}
  return {status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify(url.includes("/scoreboard")?{events:[{id:"401",competitions:s.header.competitions}]}:s))};};
 return {saved,calls,doc,good:()=>{bad=false},tomorrow:()=>{at="2026-12-25T09:00:00Z"},run:()=>mod.exports.collect(arc,{client,pause:async()=>{},now:()=>new Date(at)})};
}
test("same exact target identity/box disagreement holds only that UTC day and preserves changed target recovery",async()=>{
 for(const mode of ["identity","totals"]){
  const p=setupReconcileAttempt(mode),x=await p.run(),reason=mode==="identity"?"espn_player_identity":"espn_box_totals",detail=mode==="identity"?"name_missing_signature_missing":"assists_mismatch";
  a.equal(x.quarantined[reason],1);a.equal(x.reconcileRejectDetails[detail],1);a.equal(x.archived,0);a.equal(x.requests,2);
  const y=await p.run();a.equal(y.reconcileAttemptsHeld,1);a.equal(y.reconcileHeldDetails[detail],1);a.equal(y.requests,0);
  const k=[...p.saved.keys()].find(k=>k.includes("/reconcile-attempts/"));a.ok(k);a.ok(![...p.saved.keys()].some(k=>k.includes("/done/")));
  p.saved.set(k,Buffer.from("{"));const z=await p.run();a.equal(z.reconcileAttemptUnverified,1);a.equal(z.requests,0);a.equal(z.archived,0);
  p.good();if(mode==="identity")p.tomorrow();else p.doc.revision="corrected";
  const finish=await p.run();a.equal(finish.archived,1);a.equal(finish.requests,2);
 }
});


test("an exact final target with a different scoreboard game clock is held only for the same UTC day",async()=>{
 for(const recover of ["new_day","corrected_target"]){
  const p=setupReconcileAttempt("clock"),x=await p.run();
  a.equal(x.scoreboardRejects.no_exact_game_clock,1);a.equal(x.requests,1);a.equal(x.archived,0);
  const y=await p.run();a.equal(y.scoreboardClockAttemptsHeld,1);a.equal(y.requests,0);a.equal(y.archived,0);
  const k=[...p.saved.keys()].find(k=>k.includes("/scoreboard-clock-attempts/"));a.ok(k);
  p.saved.set(k,Buffer.from("{"));const z=await p.run();a.equal(z.scoreboardClockAttemptUnverified,1);a.equal(z.requests,0);
  p.good();if(recover==="new_day")p.tomorrow();else p.doc.revision="corrected";
  const finish=await p.run();a.equal(finish.archived,1);a.equal(finish.requests,2);
 }
});

test("temporary HTTP or absent team pair does not create a deterministic clock hold",async()=>{
 for(const mode of ["http","no_pair"]){
  const p=setupReconcileAttempt(mode),x=await p.run();
  a.equal(x.archived,0);a.equal(x.requests,1);
  a.ok(![...p.saved.keys()].some(k=>k.includes("/scoreboard-clock-attempts/")));
  p.good();a.equal((await p.run()).archived,1);
 }
});

test("source minute precision survives archive replay at the original exact tolerance boundary",()=>{
 const F=require("../scripts/research-nba-reconciled-fouls.cjs"),target=signatureFixture(),s=summary(target),p=s.boxscore.players[0].statistics[0].athletes[0];
 target.doc.kind="nba_official_web_final_history_v1";
 target.doc.rows[0].minutes=29+1/60;p.stats[0]="30:01";
 const d={kind:"nba_espn_reconciled_game_v1",gameId:target.gameId,startAt:target.startAt,home:target.home,away:target.away,observedAt:"2026-11-02T00:00:00Z",responseSha256:"a".repeat(64),...m.reconcileGame(s,target)};
 const at="2026-11-03T00:00:00Z";
 a.equal(d.players[0].minutes,30.02);  // legacy presentation/feature value unchanged
 a.equal(F.reconcile(d,target,at)[0].minutes,30.02);
 a.equal(d.players[0].sourceMinutesUnrounded,30+1/60);
 // The historical rounded-only packet is not sufficient proof to reopen the hold.
 const old=structuredClone(d);delete old.players[0].sourceMinutesUnrounded;
 a.throws(()=>F.reconcile(old,target,at),e=>e.message==="foul_player_identity_minutes_mismatch"&&e.minuteReplayDetail==="legacy_rounding_boundary_possible");
 for(const bad of [null,true,"30:01",29,Infinity]){const q=structuredClone(d);q.players[0].sourceMinutesUnrounded=bad;a.throws(()=>F.reconcile(q,target,at),/foul_player_identity_source_minutes/);}
 const larger=structuredClone(old);larger.players[0].minutes=32;
 a.throws(()=>F.reconcile(larger,target,at),e=>e.message==="foul_player_identity_minutes_mismatch"&&e.minuteReplayDetail==="legacy_difference_exceeds_rounding");
 // Correction of official evidence beyond the original threshold still fails closed.
 const corrected=structuredClone(target);corrected.doc.rows[0].minutes=29;
 a.throws(()=>F.reconcile(d,corrected,at),e=>e.message==="foul_player_identity_minutes_mismatch"&&e.minuteReplayDetail==="exact_source_outside_tolerance");
 a.throws(()=>m.reconcileGame(s,corrected),/espn_box_totals/);
});
test("geometric coordinate coverage is not a complete player shot chart",()=>{
 const t=signatureFixture(),g=m.reconcileGame(summary(t),t);
 a.equal(g.shotFrame.status,"verified");
 const c=g.shotFrame.chartCompleteness;
 a.equal(c.status,"incomplete_box_reconciliation");a.equal(c.appearingPlayers,4);
 a.ok(c.attemptsMismatch>0);a.ok(c.makesMismatch>0);a.ok(c.threeAttemptsMismatch>0);a.ok(c.threeMakesMismatch>0);
 a.equal(c.completePlayers,0);a.ok(g.derived.possessions>0);
});
test("complete chart uses all positive attempts and makes; missing coordinate frame remains unknown",()=>{
 const t=signatureFixture(),g=m.reconcileGame(summary(t,{frameNoise:true}),t);
 a.equal(g.shotFrame.chartCompleteness.status,"unverified_coordinate_frame");
 a.equal(g.shotFrame.chartCompleteness.completePlayers,0);
 const exact={fga:6,fgm:3,tpa:2,tpm:1,ftm:1,pts:8,zones:[[4,2],[0,0],[0,0],[2,1],[0,0]]};
 const zero={fga:0,fgm:0,tpa:0,tpm:0,ftm:2,pts:2,zones:null};
 const c=m.chartCompleteness([exact,zero],true);a.equal(c.status,"complete_box_reconciled");a.equal(c.completePlayers,2);
 const missing=m.chartCompleteness([{...exact,zones:null}],true);a.equal(missing.status,"incomplete_box_reconciliation");a.equal(missing.missingChart,1);
 const missingMiss=m.chartCompleteness([{...exact,zones:[[3,2],[0,0],[0,0],[2,1],[0,0]]}],true);
 a.equal(missingMiss.attemptsMismatch,1);a.equal(missingMiss.makesMismatch,0);a.equal(missingMiss.completePlayers,0);
});

test("shot diagnostics partition accepted and skipped plays without changing chart acceptance",()=>{
 const target=signatureFixture(),s=summary(target);s.boxscore.players[0].statistics[0].athletes[0].stats[1]="8-8";
 const base=m.reconcileGame(s,target),p=s.plays[0],miss={...p,id:"new-miss",pointsAttempted:3,scoringPlay:false,coordinate:{x:25,y:40},text:"39-foot shot",clock:{displayValue:"0:02.5"},period:{number:2}};
 s.plays.push({...p,id:"no-shooter",participants:[]},{...p},{...p,id:"bad-value",pointsAttempted:1},{...p,id:"no-coord",coordinate:{}},{...p,id:"outside",coordinate:{x:51,y:1}},{...p,id:"flag",scoringPlay:null},{...p,id:"distance",coordinate:{x:25,y:2}},{...p,id:"ft",text:"Free throw"},{...p,id:"other",shootingPlay:false},miss,{...miss,id:"bad-clock",clock:{displayValue:"unknown"}},{...miss,id:"late-fourth",period:{number:4}});
 const g=m.reconcileGame(s,target),d=g.shotFrame.playDiagnostics;
 a.equal(d.shootingPlays,base.shotFrame.shots+11);
 for(const k of ["freeThrow","shooterUnmatched","duplicateId","unsupportedAttemptValue","coordinateMissingOrInvalid","coordinateOutsideFrame","scoringFlagUnverified","shotValueDistanceMismatch"])a.equal(d.skipped[k],1,k);
 a.equal(d.shootingPlays,d.accepted+Object.values(d.skipped).reduce((x,y)=>x+y,0));
 a.equal(d.accepted,g.shotFrame.shots);a.equal(d.acceptedLongMissedThreeClockUnknown,1);
 a.equal(d.acceptedLateLongMissedThree,2);a.equal(d.acceptedLateLongMissedThreeFirstThreePeriods,1);
 a.equal(g.shotFrame.shots,base.shotFrame.shots+3);a.equal(g.shotFrame.status,"verified");
 // Extra missed shot counts are research diagnostics, not a rule to remove any accepted attempt.
 a.ok(g.players[0].zones.flat().reduce((x,y)=>x+y,0)>base.players[0].zones.flat().reduce((x,y)=>x+y,0));
 a.equal(d.surplusAttemptPlayerCharts,1);a.equal(d.surplusChartsWithLateLongMissedThree,1);a.equal(d.lateLongMissedThreeOnSurplusCharts,2);
 a.ok(!JSON.stringify(d).includes("new-miss"));a.ok(!JSON.stringify(d).includes("1000"));
});


test("bounded rejected minute source sample is rehashed and replayed without repeating provider requests",async()=>{
 const p=setupMinuteAttempt(file),x=await p.run();
 a.equal(x.archived,0);a.equal(x.minuteSourceProof.retained,1);a.equal(x.minuteSourceProof.replayed,1);
 const sample=[...p.saved.keys()].filter(k=>k.includes("/minute-source-proof/"));
 a.equal(sample.length,1);a.equal(x.requests,2);
 const y=await p.run();a.equal(y.requests,0);a.equal(y.archived,0);a.equal(y.minuteSourceProof.replayed,1);
 const q=JSON.parse(p.saved.get(sample[0]));q.rawBase64=Buffer.from("{}").toString("base64");
 p.saved.set(sample[0],Buffer.from(JSON.stringify(q)));
 const z=await p.run();a.equal(z.requests,0);a.equal(z.archived,0);a.equal(z.minuteSourceProof.invalid,1);
});

test("changed target cannot overwrite the day's one restricted minute sample",async()=>{
 const p=setupMinuteAttempt(file);await p.run();
 const k=[...p.saved.keys()].find(k=>k.includes("/minute-source-proof/")),original=Buffer.from(p.saved.get(k));
 p.doc.revision="corrected";const y=await p.run();
 a.equal(y.requests,2);a.equal(y.archived,0);a.equal(y.minuteSourceProof.retained,0);a.deepEqual(p.saved.get(k),original);
 p.tomorrow();const z=await p.run();a.equal(z.minuteSourceProof.retained,1);
 a.equal([...p.saved.keys()].filter(x=>x.includes("/minute-source-proof/")).length,2);
});
