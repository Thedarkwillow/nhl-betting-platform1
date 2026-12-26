"use strict";
const t=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto"),S=require("../scripts/nhl-pp-final-schedule.cjs");
const at="2026-12-25T20:00:00Z",started="2026-12-19T17:00:00Z",eventId="2026020567",
 events=[{sport:"NHL",observedAt:at,startAt:"2026-12-25T23:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
const game=(patch={})=>({id:Number(eventId),gameState:"OFF",startTimeUTC:started,awayTeam:{abbrev:"AAA"},homeTeam:{abbrev:"BBB"},...patch});
const doc=(...games)=>({gameWeek:[{games}]});
function archive(...docs){
 const m=new Map(),ds=S.anchors(at);
 for(const [i,d] of docs.entries()){
  const raw=Buffer.from(JSON.stringify(d)),digest=createHash("sha256").update(raw).digest("hex"),k="morning/nhl-pp-workload-v1/schedules/"+ds[i];
  m.set(k+"/receipt.json",Buffer.from(JSON.stringify({kind:"nhl_pp_official_schedule_receipt_v1",digest,observedAt:at,readbackAt:at})));
  m.set(k+"/"+digest+".json",raw);
 }
 return {read:async k=>m.get(k)??null};
}
t("same exact instant and team pair survives equivalent clock format in both retained schedule paths",async()=>{
 const alternate=game({startTimeUTC:"2026-12-19T17:00:00.000Z"});
 a.equal(S.parse(doc(game(),alternate),at).length,1);
 const rows=await S.read(archive(doc(game()),doc(alternate)),events,at);
 a.equal(rows.length,1);a.equal(rows[0].eventId,eventId);a.deepEqual(rows[0].teams,["AAA","BBB"]);
 a.match(rows[0].scheduleDigest,/^[a-f0-9]{64}$/);
});
t("same event with conflicting team pair is quarantined irrespective of upcoming club scope or anchor order",async()=>{
 const irrelevant=game({awayTeam:{abbrev:"DDD"},homeTeam:{abbrev:"EEE"}});
 const relevant=game({homeTeam:{abbrev:"FFF"}});
 for(const other of [irrelevant,relevant])for(const order of [[doc(game()),doc(other)],[doc(other),doc(game())]])
  a.deepEqual(await S.read(archive(...order,doc(game())),events,at),[]);
});
t("local duplicated conflict cannot disappear and be resurrected by another retained anchor",async()=>{
 const conflicting=game({homeTeam:{abbrev:"FFF"}});
 a.deepEqual(S.parse(doc(game(),conflicting,game()),at),[]);
 for(const order of [[doc(game(),conflicting),doc(game())],[doc(game()),doc(game(),conflicting)]])
  a.deepEqual(await S.read(archive(...order,doc(game())),events,at),[]);
});
t("different exact start clock remains quarantined, clean separate IDs retain verified receipt",async()=>{
 const other=game({id:2026020568});
 const rows=await S.read(archive(doc(game(),other),doc(game({startTimeUTC:"2026-12-19T17:01:00Z"})),doc(game())),events,at);
 a.deepEqual(rows.map(x=>x.eventId),["2026020568"]);a.equal(rows[0].scheduleAnchor,S.anchors(at)[0]);
});
