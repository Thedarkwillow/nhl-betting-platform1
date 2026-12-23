"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),{createHash}=require("node:crypto");
const R=require("../scripts/role-propline-archive-reader.cjs");
const sha=b=>createHash("sha256").update(b).digest("hex"),json=x=>Buffer.from(JSON.stringify(x));
const at="2026-12-23T19:35:00Z",obs="2026-12-23T19:32:00Z",retainedAt="2026-12-23T19:33:00Z",startAt="2026-12-23T23:30:00Z";
const lineup="morning/propline-lineups-v1/NBA/2026-12-23/19/30",injury=lineup.replace("lineups","injuries");
const row={sport:"NBA",eventId:"22600123",playerId:"1",team:"AAA",observedAt:obs,reportedAt:obs,startAt,identityDigests:["a".repeat(64),"b".repeat(64)]};
function fixture(){
 const m=new Map(),put=(k,lane,rows)=>{
  const raw=json({fixture:lane}),sourceDigest=sha(raw);
  const packet=json({kind:"restricted_propline_"+lane+"s_v1",sport:"NBA",sourceUrl:"https://api.prop-line.com/v1/sports/basketball_nba/"+lane+"s",sourceDigest,positiveParticipationVerified:false,observedAt:obs,rows}),digest=sha(packet);
  m.set(k+"/raw-"+sourceDigest+".json",raw);m.set(k+"/"+digest+".json",packet);
  m.set(k+"/receipt.json",json({kind:"restricted_propline_"+lane+"_receipt_v1",digest,retainedAt}));
  return {packet:k+"/"+digest+".json",raw:k+"/raw-"+sourceDigest+".json"};
 };
 // The production names use plural injuries and singular injury receipt.
 const l=put(lineup,"lineup",[{...row,providerStatus:"confirmed",kind:"nba_published_starter"}]);
 const raw=json({fixture:"injury"}),sourceDigest=sha(raw),packet=json({kind:"restricted_propline_injuries_v1",sport:"NBA",sourceUrl:"https://api.prop-line.com/v1/sports/basketball_nba/injuries",sourceDigest,positiveParticipationVerified:false,observedAt:obs,rows:[{...row,playerId:"2",providerStatus:"reported",kind:"out",reportScope:"nba_official_game_injury_report"}]}),digest=sha(packet);
 const i={packet:injury+"/"+digest+".json",raw:injury+"/raw-"+sourceDigest+".json"};
 m.set(i.packet,packet);m.set(i.raw,raw);m.set(injury+"/receipt.json",json({kind:"restricted_propline_injury_receipt_v1",digest,retainedAt}));
 return {m,l,i,a:{read:async k=>m.get(k)??null}};
}
test("both independent verified archives remain available",async()=>{
 const {a}=fixture();assert.deepEqual((await R.read(a,"NBA",at)).map(x=>x.kind),["nba_published_starter","out"]);
});
test("a corrupt lineup archive cannot erase an independently verified adverse injury",async()=>{
 const {m,l,a}=fixture();m.set(l.packet,Buffer.from("corrupt"));
 const rows=await R.read(a,"NBA",at);
 assert.deepEqual(rows.map(x=>[x.playerId,x.kind]),[["2","out"]]);
});
test("a corrupt lineup raw receipt cannot erase an independently verified adverse injury",async()=>{
 const {m,l,a}=fixture();m.set(l.raw,Buffer.from("corrupt"));
 assert.deepEqual((await R.read(a,"NBA",at)).map(x=>x.kind),["out"]);
});
test("a corrupt injury archive still withholds positive lineup evidence",async()=>{
 const {m,i,a}=fixture();m.set(i.packet,Buffer.from("corrupt"));
 await assert.rejects(R.read(a,"NBA",at),/propline_injury_digest/);
});
test("a later source receipt is never used for an earlier fresh offer",async()=>{
 const {a}=fixture();assert.deepEqual(await R.read(a,"NBA","2026-12-23T19:30:00Z"),[]);
});
