"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const R=require("../scripts/v5-pregame-rescore.cjs");
const {evaluate}=require("../src/model-qualification.cjs");
const T=Date.parse("2026-12-11T22:00:00Z"); // 14:00 PT, outside protected windows
const row=(id,startMin,extra={})=>({platform:"PrizePicks",sport:"NHL",market:"sog",tier:"goblin",offerId:id,asOf:"2026-12-11T14:00:00Z",
 startAt:new Date(T+startMin*60000).toISOString(),line:1.5,pHigher:{v1:0.5,v2:0.5,v3:0.5,v4:0.55},...extra});

test("selects only rows starting in (clock+15 min, clock+3 h] with an archived V4, from snapshots read back before the clock",()=>{
 const snaps=[{readbackAt:"2026-12-11T19:00:00Z",rows:[row("in",60),row("soon",10),row("late",200),row("nov4",60,{pHigher:{v1:0.5}}),row("sec",60,{secondarySource:true})]},
  {readbackAt:"2026-12-11T23:00:00Z",rows:[row("future-snapshot",60)]}];
 assert.deepEqual(R.select(snaps,T).map(p=>p.row.offerId),["in"]);
});

test("latest snapshot wins per offer; the archived V4 is carried unchanged",()=>{
 const a={readbackAt:"2026-12-11T16:00:00Z",rows:[row("x",60,{pHigher:{v4:0.51}})]},b={readbackAt:"2026-12-11T19:00:00Z",rows:[row("x",60,{pHigher:{v4:0.57}})]};
 const [p]=R.select([b,a],T);assert.equal(p.row.pHigher.v4,0.57);assert.equal(p.readbackAt,b.readbackAt);
});

test("decisions read back after the clock are ignored; the latest earlier one wins",()=>{
 const d=(at,s)=>({readbackAt:at,decisions:[{platform:"PrizePicks",offerId:"x",asOf:"2026-12-11T14:00:00Z",injuryStatus:s}]});
 const {hold,used}=R.decisionsFrom([d("2026-12-11T20:00:00Z","questionable"),d("2026-12-11T21:30:00Z","out"),d("2026-12-11T22:30:00Z","active")],T);
 assert.equal(used,2);assert.equal([...hold.values()][0].injuryStatus,"out");
});

function fakeArchive(files){const m=new Map(Object.entries(files).map(([k,v])=>[k,Buffer.from(v)])),writes=[];
 return {writes,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);writes.push(k);return true;},
  writeIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);writes.push(k);return true;}};}
const snapFiles=rows=>{const doc=JSON.stringify({kind:"restricted_challenger_pregame_v1",rows})+"\n",key="morning/challenger-pregame-v1/2026-12-11/18-abc.json";
 return {[key]:doc,"morning/challenger-pregame-v1/2026-12-11/index/0.json":JSON.stringify({key,digest:createHash("sha256").update(doc).digest("hex"),readbackAt:"2026-12-11T19:00:00Z"})};};

test("writes nothing when no rows are in the horizon or no decision exists",async()=>{
 let a=fakeArchive(snapFiles([row("far",400)]));
 assert.equal((await R.run(a,{now:()=>T})).status,"no_rows_in_horizon");assert.equal(a.writes.length,0);
 a=fakeArchive(snapFiles([row("in",60)]));
 const r=await R.run(a,{now:()=>T});assert.equal(r.status,"no_decisions_in_horizon");assert.equal(r.rows,1);assert.equal(a.writes.length,0);
});

test("skips protected capture windows",async()=>{
 const r=await R.run(fakeArchive({}),{now:()=>Date.parse("2026-12-11T14:30:00Z")}); // 06:30 PT
 assert.equal(r.status,"protected_window_skip");
});

test("qualification labels v5_pregame as development: reported, never qualified",()=>{
 // Each slate has its own real pregame readback clock and independently graded exact offer identity.
 const snapshots=[],grades=[];
 for(let d=1;d<=12;d++){
  const day=`2026-11-${String(d).padStart(2,"0")}`,asOf=day+"T14:00:00Z",startAt=day+"T23:00:00Z",rows=[];
  for(let i=0;i<30;i++){const id=d+"-"+i;
   rows.push({platform:"PrizePicks",sport:"NHL",market:"sog",tier:"goblin",offerId:id,asOf,startAt,line:1.5,pHigher:{v5_pregame:i%2?0.9:0.1}});
   grades.push({platform:"PrizePicks",sport:"NHL",market:"sog",tier:"goblin",offerId:id,asOf,startAt,line:1.5,period:"full_game",
    eventId:"event-"+d,playerId:"player-"+i,sides:["Higher"],outcome:i%2?"higher":"lower",actual:i%2?2:1,
    officialFinalAt:new Date(Date.parse(startAt)+3*3600000).toISOString(),baseline:{higher:1,lower:1}});}
  snapshots.push({readbackAt:day+"T15:00:00Z",revisions:{v5_pregame:"0123456789abcdef"},rows});
 }
 const out=evaluate(snapshots,grades);
 assert.equal(out.length,1);assert.equal(out[0].model,"v5_pregame");assert.equal(out[0].frozen,false);assert.equal(out[0].qualified,false);assert.equal(out[0].rows,360);
});
test("V5 rescore: protected window blocks unless the owner-approved Sunday exception is set",async()=>{
 const {run}=require("../scripts/v5-pregame-rescore.cjs"),prev=process.env.CONTEXT_WINDOW_EXCEPTION;
 const empty={read:async()=>null,list:async()=>[]};
 try{
  delete process.env.CONTEXT_WINDOW_EXCEPTION;
  require("node:assert/strict").equal((await run(empty,{now:()=>Date.parse("2026-12-13T09:20:00-08:00")})).status,"protected_window_skip");
  process.env.CONTEXT_WINDOW_EXCEPTION="nfl_sunday_0915";
  require("node:assert/strict").equal((await run(empty,{now:()=>Date.parse("2026-12-12T09:20:00-08:00")})).status,"protected_window_skip");
  const r=await run(empty,{now:()=>Date.parse("2026-12-13T09:20:00-08:00")}).catch(e=>({status:"threw:"+e.message}));
  require("node:assert/strict").notEqual(r.status,"protected_window_skip");
 }finally{if(prev===undefined)delete process.env.CONTEXT_WINDOW_EXCEPTION;else process.env.CONTEXT_WINDOW_EXCEPTION=prev;}
});


test("frozen offers index: an exact copy is one offer; a different bet, player or game under one key is held",()=>{
 const g={...row("x",60),playerId:"7",eventId:"e1",team:"BOS",opponent:"NYR"},key=JSON.stringify([g.platform,g.offerId,g.asOf]);
 assert.equal(R.freezeIndex([g,{...g}]).get(key),g);
 for(const other of [{line:2.5},{tier:"demon"},{market:"assists"},{startAt:row("x",90).startAt},{playerId:"8"},{eventId:"e2"},{team:"NYR"},{opponent:null}]){
  assert.equal(R.freezeIndex([g,{...g,...other}]).get(key),null);
  assert.equal(R.freezeIndex([g,{...g,...other},g]).get(key),null); // a later copy never clears a conflict
 }
 assert.equal(R.bindReason(row("x",60),null,null),"freezeConflict");
});

test("a snapshot row binds only to the same frozen offer and the same held game",()=>{
 const x=row("x",60),g={...x,playerId:"7",eventId:"e1"},d={sport:"NHL",market:"sog",startAt:x.startAt};
 assert.equal(R.bindReason(x,g,d),null);
 assert.equal(R.bindReason(x,g,{}),null); // older decisions without these fields still apply
 assert.equal(R.bindReason(x,undefined,d),"missingOffer");
 assert.equal(R.bindReason({...x,startAt:x.startAt.replace(".000Z","Z")},g,d),null); // same clock, other spelling
 for(const other of [{line:2.5},{tier:"demon"},{market:"assists"},{startAt:row("x",90).startAt}])assert.equal(R.bindReason(x,{...g,...other},d),"offerMismatch");
 for(const other of [{sport:"NBA"},{market:"assists"},{startAt:row("x",90).startAt}])assert.equal(R.bindReason(x,g,{...d,...other}),"decisionMismatch");
});

test("the archived rescore keeps the frozen player, game and teams, and never a conflicting offer",async()=>{
 const S=require("../scripts/challenger-pregame-snapshot.cjs"),H=require("../scripts/context-holds.cjs"),M=require("../scripts/morning-paper-research.cjs");
 const old=[S.todaysRows,H.readHolds,M.history],offer=(id,extra={})=>({...row(id,60),period:"full_game",sides:["Higher"],playerId:"7",eventId:"e1",team:"BOS",opponent:"NYR",baseline:{higher:1,lower:1},...extra});
 const ids=["ok","noteam","twice","moved","held","gone"];
 try{
  S.todaysRows=async()=>[offer("ok"),offer("noteam",{team:null}),offer("twice"),offer("twice",{playerId:"8"}),offer("moved",{line:2.5}),offer("held")];
  H.readHolds=async()=>[{readbackAt:"2026-12-11T21:00:00Z",decisions:ids.map(id=>({platform:"PrizePicks",sport:"NHL",market:"sog",offerId:id,asOf:row(id,60).asOf,startAt:row(id,id==="held"?90:60).startAt,injuryStatus:null}))}];
  M.history=()=>[];
  const a=fakeArchive(snapFiles(ids.map(id=>row(id,60)))),r=await R.run(a,{now:()=>T});
  assert.equal(r.status,"v5_pregame_archived");assert.equal(r.archived,2);assert.equal(r.missingOffer,1);
  assert.deepEqual(r.identityRejected,{freezeConflict:1,offerMismatch:1,decisionMismatch:1});
  const [doc]=await R.readRescores(a,"2026-12-11"),[ok,noteam]=doc.rows;
  assert.deepEqual([ok.offerId,ok.playerId,ok.eventId,ok.team,ok.opponent],["ok","7","e1","BOS","NYR"]);
  assert.equal(ok.v4Archived,0.55);assert.equal(ok.pHigher.v5_pregame,0.55); // identity never moves the probability
  assert.equal("team" in noteam,false);assert.equal(noteam.opponent,"NYR");
  // The research-only reader can now prove the parent's identity itself.
  const L=require("../scripts/v5-role-workload-pregame.cjs"),diag={},parents=L.latestParents([doc],new Date(T+60000).toISOString());
  assert.equal(L.bindParentOffers(parents,L.uniqueOffers([offer("ok"),offer("noteam",{team:null})]),diag).length,2);
  assert.equal(diag.legacyIdentityNotRetained,1);
 }finally{[S.todaysRows,H.readHolds,M.history]=old;}
});
