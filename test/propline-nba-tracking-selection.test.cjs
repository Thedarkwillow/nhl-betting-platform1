"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const C=require("../scripts/propline-nba-shot-rotation.cjs"),P=require("../scripts/nba-shot-zone-paper.cjs");
const at="2026-12-30T18:00:00Z",h="a".repeat(64),h2="b".repeat(64),id=i=>"00226"+String(i).padStart(5,"0");
const clock=i=>new Date(Date.parse("2026-12-29T00:00:00Z")-i*3600000).toISOString();
const row=(pid,team,opponent)=>({playerId:String(pid),team,opponent,appeared:true,identityVerified:true,officialGameFinalVerified:true,minutes:20});
const target=(i,home,away,rows=[])=>({id:id(i),home,away,doc:{startAt:clock(i),rows:rows.map(r=>({...r,home:r.team===home}))}});
const game=(i,home,away,rows)=>({eventId:id(i),startAt:clock(i),home,away,coordinateFrame:C.F,rows});
const packet=games=>({sha256:h,observedAt:"2026-12-30T16:00:00Z",readbackAt:"2026-12-30T17:00:00Z",games});
const event=(over={})=>({sport:"NBA",eventId:id(999),observedAt:"2026-12-30T17:00:00Z",startAt:"2026-12-31T02:00:00Z",identityProofs:[h,h2],teams:[{code:"BOS",homeAway:"home"},{code:"NYK",homeAway:"away"}],roster:[{playerId:"101",team:"BOS"},{playerId:"102",team:"NYK"}],...over});
const select=(targets,packets,events,cap=8)=>C.selectTrackingTargets?C.selectTrackingTargets(targets,packets,events,at,cap):{targets:P.prioritize(targets,packets,events,at).slice(0,cap),eligibleUnretained:P.prioritize(targets,packets,events,at).length};
test("tracks the full unique eligible pool independently of the unchanged eight-game cap",()=>{
 const targets=Array.from({length:12},(_,i)=>target(i+1,"BOS","NYK"));
 const out=select([...targets,targets[0]],[],[event()]);
 a.equal(out.eligibleUnretained,12);a.equal(out.targets.length,8);a.equal(new Set(out.targets.map(t=>t.id)).size,8);
 a.equal(select(targets,[],[event()],30).targets.length,8);
});
test("prioritizes one exact roster player's eighth prior same-team appearance instead of more generic team games",()=>{
 const prior=packet(Array.from({length:7},(_,i)=>game(i+1,"BOS","MIA",[row(101,"BOS","MIA")])));
 const useful=target(20,"BOS","CHI",[row(101,"BOS","CHI")]),generic=target(10,"BOS","NYK",[row(999,"BOS","NYK")]);
 const out=select([generic,useful],[prior],[event()],1);
 a.equal(out.targets[0].id,useful.id);
 a.equal(out.rosterPlayers,2);a.equal(out.rosterPriorityTargets,1);
});
test("does not treat invalid current proof, wrong-team player, nonappearance, conflict or future packet as sample progress",()=>{
 const t=target(20,"BOS","CHI",[row(101,"BOS","CHI")]),generic=target(10,"BOS","NYK",[row(999,"BOS","NYK")]);
 const prior=packet(Array.from({length:7},(_,i)=>game(i+1,"BOS","MIA",[row(101,"BOS","MIA")])));
 for(const bad of [{identityProofs:[h]},{observedAt:"2026-12-30T19:00:00Z"},{observedAt:"2026-12-28T17:00:00Z"},{startAt:"2026-12-30T18:15:00Z"},{startAt:"2026-12-31T18:01:00Z"}])a.equal(select([generic,t],[prior],[event(bad)],1).rosterPlayers,0);
 a.equal(select([generic,t],[prior,prior],[event()],1).verifiedTrackingGames,7);
 for(const bad of [target(20,"CHI","BOS",[row(101,"CHI","BOS")]),target(20,"BOS","CHI",[{...row(101,"BOS","CHI"),appeared:false}])]){
  const out=select([generic,bad],[prior],[event()],1);a.equal(out.rosterPriorityTargets,0);
 }
 const conflict=packet([game(1,"BOS","MIA",[row(999,"BOS","MIA")])]);
 const future={...prior,readbackAt:"2027-01-01T00:00:00Z"};
 a.equal(select([generic,t],[prior,conflict],[event()],1).conflictingTrackingGames,1);
 a.equal(select([generic,t],[future],[event()],1).verifiedTrackingGames,0);
});
test("keeps a reference game among the eight when eligible outside the near-slate clubs",()=>{
 const candidates=Array.from({length:10},(_,i)=>target(i+1,"BOS","NYK",[row(101,"BOS","NYK")]));
 const ref=target(30,"CHI","MIA");
 const out=select([...candidates,ref],[],[event()]);
 a.equal(out.targets.length,8);a.equal(out.targets[7].id,ref.id);
});
test("ordinary collector reports the full matched pool, stays bounded and does not replay a denied batch",async()=>{
 const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"tracking-target-pool-")),dir=path.join(root,"research/pickfinder-public-validation-v1/nba-final-history");
 fs.mkdirSync(dir,{recursive:true});
 const saved=new Map(),archive={read:async k=>saved.get(k)??null,putIfAbsent:async(k,b)=>{if(saved.has(k))return false;saved.set(k,b);return true;}};
 const {immutable}=require("../scripts/morning-board-identity-join.cjs");
 try{
  const scores=[];
  for(let i=1;i<=12;i++){
   const t=target(i,"BOS","NYK",[{...row(101,"BOS","NYK"),points:2},{...row(102,"NYK","BOS"),points:1}]);
   const doc={...t.doc,kind:"nba_official_web_final_history_v1",gameId:Number(t.id),sourceUrl:"https://www.nba.com/game/nyk-vs-bos-"+t.id+"/box-score",officialFinalClockVerified:true,capturedAt:at,scheduleEvidence:{independentResponseSha256:h}};
   const raw=Buffer.from(JSON.stringify(doc));fs.writeFileSync(path.join(dir,createHash("sha256").update(raw).digest("hex")+".json"),raw);
   scores.push({id:String(300+i),sport_key:"basketball_nba",status:"final",commence_time:t.doc.startAt,home_score:2,away_score:1});
  }
  const calls=[],options={root,clock:()=>at,events:[event()],cap:100,store:immutable,request:async url=>{
   calls.push(url);if(!url.includes("/scores?"))throw Error("historical_quota_hold");
   return Buffer.from(JSON.stringify(scores));
  }};
  const s=await C.collect(archive,options);
  a.equal(s.matchedFinals,12);a.equal(s.eligibleUnretained,12);a.equal(s.targets,8);a.equal(s.games,0);a.equal(s.paidRequests,0);
  a.equal(s.stopped,"historical_quota_hold");a.equal(calls.length,2);
  a.equal((await C.collect(archive,options)).status,"already_claimed");a.equal(calls.length,2);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
