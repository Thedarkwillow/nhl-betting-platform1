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

