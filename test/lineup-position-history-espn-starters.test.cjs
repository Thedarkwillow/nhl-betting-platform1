"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{createHash}=require("node:crypto"),H=require("../scripts/lineup-position-history.cjs"),F=require("../scripts/research-nba-reconciled-fouls.cjs");
const at="2026-12-23T12:00:00Z",startAt="2026-12-20T00:00:00Z",indexedAt="2026-12-23T11:00:00Z",id="22600123",hash="b".repeat(64),role={eventId:id,team:"BOS",startAt,retainedAt:indexedAt,digest:hash,starterIds:["1","2","3","4","5"]};
test("exact historical starter merge quarantines a disagreement and never uses late evidence",()=>{
 const q={...role,eventId:"00"+id,startAt:"2026-12-20T00:00:00.000Z",starterIds:["5","4","3","2","1"]};
 a.equal(H.mergeNBAHistory([role,q],at).length,1);
 a.deepEqual(H.mergeNBAHistory([role,{...q,starterIds:["1","2","3","4","6"]},role],at),[]);
 a.deepEqual(H.mergeNBAHistory([{...role,retainedAt:"2026-12-23T13:00:00Z"}],at),[]);
 a.deepEqual(H.mergeNBAHistory([{...role,eventId:"999999999999999999999"}],at),[]);
});
test("archive-only starter reader uses exact current teams and verified past readback, not current lineup",async()=>{
 const raw=Buffer.from(JSON.stringify({kind:"restricted_nba_espn_foul_research_v1",asOf:indexedAt,researchOnly:true,source:"fixture",sources:[{eventId:id,espnDocSha256:hash,officialDocSha256:hash}],rates:[],starterRoles:[{eventId:id,team:"BOS",startAt,starterIds:role.starterIds,source:"espn_final_explicit_starters_official_roster_reconciled"}]})+"\n");
 const digest=createHash("sha256").update(raw).digest("hex"),base="morning/nba-espn-foul-research-v1",key=base+"/2026-12-23/"+digest+".json";
 const data=new Map([[key,raw],[key.replace(/\.json$/,"-receipt.json"),Buffer.from(JSON.stringify({kind:"restricted_nba_foul_profile_receipt_v1",asOf:indexedAt,readbackAt:indexedAt,digest}))],[base+"/starter-index/2026-12-23/11/BOS.json",Buffer.from(JSON.stringify({kind:"restricted_nba_starter_profile_team_index_v1",team:"BOS",digest,asOf:indexedAt,readbackAt:indexedAt,indexAt:indexedAt}))]]);
 const seen=[],archive={read:async k=>{seen.push(k);return data.get(k)??null;}},events=[{sport:"NBA",observedAt:"2026-12-23T10:00:00Z",startAt:"2026-12-24T01:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}];
 const rows=await H.espnHistorical(archive,at,events);a.equal(rows.length,1);a.equal(rows[0].retainedAt,indexedAt);a.equal(rows[0].digest,digest);a.equal(rows[0].source,"espn_final_explicit_starters_official_roster_reconciled");a.ok(!("position" in rows[0]));a.ok(seen.every(k=>k.startsWith(base)));
 a.deepEqual(await H.espnHistorical(archive,indexedAt,events),[]);a.deepEqual(await H.espnHistorical(archive,at,[{...events[0],observedAt:"2026-12-23T13:00:00Z"}]),[]);
 data.set(key,Buffer.from("{}"));a.deepEqual(await H.espnHistorical(archive,at,events),[]);
});

test("conflicting clocks quarantine the entire canonical event across sources and teams",()=>{
 const same={...role,eventId:"00"+id,team:"NYK",startAt:"2026-12-20T00:00:00.000Z",starterIds:["6","7","8","9","10"]};
 const wrong={...same,startAt:"2026-12-20T00:01:00Z"};
 const independent={...role,eventId:"22600124"};
 a.equal(H.mergeNBAHistory([role,same],at).length,2);
 a.deepEqual(H.mergeNBAHistory([role,wrong,role,independent],at),[ {...independent,startAt:"2026-12-20T00:00:00.000Z"} ]);
});
test("starter merge rejects malformed team and noncanonical or unsafe player identities",()=>{
 for(const change of [{team:null},{team:"Boston"},{starterIds:["1","2","3","4",5]},{starterIds:["1","2","3","4","01"]},{starterIds:["1","2","3","4","0"]},{starterIds:["1","2","3","4","99999999999999999"]}]){
  a.deepEqual(H.mergeNBAHistory([{...role,...change}],at),[]);
 }
});
test("starter index reads are bounded across teams and preserve no-receipt outcomes",async()=>{
 const codes=["ATL","BOS","CHI","CLE","DAL","DEN","DET","GSW"];
 let active=0,peak=0,reads=0;
 const archive={read:async()=>{reads++;active++;peak=Math.max(peak,active);await Promise.resolve();active--;return null;}};
 const events=Array.from({length:4},(_,i)=>({sport:"NBA",observedAt:"2026-12-23T10:00:00Z",startAt:"2026-12-24T01:00:00Z",teams:codes.slice(i*2,i*2+2).map(code=>({code}))}));
 a.deepEqual(await H.espnHistorical(archive,at,events),[]);
 a.equal(reads,8*25);a.equal(peak,4);
});

test("an event with a third team or a starter on both teams is quarantined across all sources",()=>{
 const other={...role,team:"NYK",starterIds:["6","7","8","9","10"]};
 const independent={...role,eventId:"22600124"};
 const clean=H.mergeNBAHistory([role,other,independent],at);
 a.equal(clean.length,3);
 for(const bad of [
   {...other,starterIds:["1","7","8","9","10"]},
   {...other,team:"LAL",starterIds:["11","12","13","14","15"]}
 ]){
   a.deepEqual(H.mergeNBAHistory([role,other,bad,independent],at),[{...independent,startAt:"2026-12-20T00:00:00.000Z"}]);
 }
});

test("retained historical starter archive supports exact V3 role cohorts but never confirms current participation",async()=>{
 const M=require("../src/lineup-conditioned-research.cjs"),base="morning/nba-espn-foul-research-v1",sources=[],starterRoles=[],finals=[];
 for(let i=0;i<12;i++){
  const eventId=String(22600100+i),clock=new Date(Date.parse(at)-(20-i)*86400000).toISOString(),starter=i%2===0;
  sources.push({eventId,espnDocSha256:hash,officialDocSha256:hash});
  starterRoles.push({eventId:"00"+eventId,team:"BOS",startAt:clock,starterIds:starter?["1","2","3","4","5"]:["2","3","4","5","6"],source:"espn_final_explicit_starters_official_roster_reconciled"});
  // Source IDs in a real retained packet must match exactly before the
  // consumer normalizes them to the official final's canonical IDs.
  sources[i].eventId="00"+eventId;
  finals.push({sport:"NBA",market:"points",playerId:"1",eventId,team:"BOS",opponent:"NYK",startAt:clock,availableAt:new Date(Date.parse(clock)+4*3600000).toISOString(),officialFinal:true,value:starter?26:8,workload:{unit:"minutes",value:starter?36:15}});
 }
 const raw=Buffer.from(JSON.stringify({kind:"restricted_nba_espn_foul_research_v1",asOf:indexedAt,researchOnly:true,source:"fixture",sources,rates:[],starterRoles})+"\n");
 const digest=createHash("sha256").update(raw).digest("hex"),key=base+"/2026-12-23/"+digest+".json";
 const data=new Map([[key,raw],[key.replace(/\.json$/,"-receipt.json"),Buffer.from(JSON.stringify({kind:"restricted_nba_foul_profile_receipt_v1",asOf:indexedAt,readbackAt:indexedAt,digest}))],[base+"/starter-index/2026-12-23/11/BOS.json",Buffer.from(JSON.stringify({kind:"restricted_nba_starter_profile_team_index_v1",team:"BOS",digest,asOf:indexedAt,readbackAt:indexedAt,indexAt:indexedAt}))]]);
 const archive={read:async k=>data.get(k)??null},startAt="2026-12-24T01:00:00Z",events=[{sport:"NBA",observedAt:"2026-12-23T10:00:00Z",startAt,teams:[{code:"BOS"},{code:"NYK"}]}];
 const history=H.mergeNBAHistory(await H.espnHistorical(archive,at,events),at);
 a.equal(history.length,12);
 const offer={sport:"NBA",market:"points",playerId:"1",eventId:"22600500",team:"BOS",opponent:"NYK",startAt,line:15.5,tier:"goblin",archivedContextShadow:{status:"paper_challenger",knownThrough:at,probability:{higher:.45,lower:.55,tie:0}}};
 const claims=[{eventId:offer.eventId,startAt,playerId:"1",team:"BOS",kind:"nba_published_starter",role:"starter",reportedAt:"2026-12-23T10:00:00Z",retainedAt:indexedAt,digest:hash}];
 const no=M.evaluate(M.index(finals,at,"NBA"),offer,claims,at),ix=M.index(finals,at,"NBA",{nbaHistoryRoles:history}),only=M.evaluate(ix,offer,[],at),yes=M.evaluate(ix,offer,claims,at);
 a.equal(no.status,"no_supported_current_condition");a.equal(only.status,"no_supported_current_condition");
 a.equal(yes.status,"scored");a.equal(yes.positionRole.matchedGames,6);a.equal(yes.positionRole.comparisonGames,6);a.ok(yes.expectedWorkload>yes.baselineWorkload);a.equal(yes.changed,true);
 a.equal(yes.playerParticipationVerified,false);a.equal(yes.completeInjuryContextVerified,false);a.equal(yes.approved,false);a.equal(yes.calibrated,false);
 const late=H.mergeNBAHistory(await H.espnHistorical(archive,indexedAt,events),indexedAt);a.deepEqual(late,[]);
});
test("historical starter diagnostics distinguish verified, missing, corrupt and unavailable team receipts without admitting a bad row",async()=>{
 const base="morning/nba-espn-foul-research-v1",raw=Buffer.from(JSON.stringify({
  kind:"restricted_nba_espn_foul_research_v1",asOf:indexedAt,researchOnly:true,source:"fixture",
  sources:[{eventId:id,espnDocSha256:hash,officialDocSha256:hash}],rates:[],
  starterRoles:[{eventId:id,team:"BOS",startAt,starterIds:role.starterIds,source:"espn_final_explicit_starters_official_roster_reconciled"}]
 })+"\n"),digest=createHash("sha256").update(raw).digest("hex"),key=base+"/2026-12-23/"+digest+".json";
 const index=(team,d=digest)=>Buffer.from(JSON.stringify({kind:"restricted_nba_starter_profile_team_index_v1",team,digest:d,asOf:indexedAt,readbackAt:indexedAt,indexAt:indexedAt}));
 const prefix=base+"/starter-index/2026-12-23/11/";
 const data=new Map([[key,raw],[key.replace(/\.json$/,"-receipt.json"),Buffer.from(JSON.stringify({kind:"restricted_nba_foul_profile_receipt_v1",asOf:indexedAt,readbackAt:indexedAt,digest}))],
  [prefix+"BOS.json",index("BOS")],[prefix+"ATL.json",index("ATL","a".repeat(64))],[prefix+"CLE.json",Buffer.from("not json")]]);
 const archive={read:async k=>{if(k.endsWith("/CHI.json"))throw Error("transport details must not appear");return data.get(k)??null;}};
 const events=[["BOS","NYK"],["ATL","CHI"],["CLE","DAL"]].map(teams=>({sport:"NBA",observedAt:"2026-12-23T10:00:00Z",startAt:"2026-12-24T01:00:00Z",teams:teams.map(code=>({code}))}));
 const diagnostics={},rows=await H.espnHistorical(archive,at,events,{diagnostics});
 a.equal(rows.length,1);a.equal(rows[0].team,"BOS");
 a.deepEqual(diagnostics,{nbaStarterTeamsQueried:6,nbaStarterTeamsVerified:1,nbaStarterTeamsMissing:2,nbaStarterTeamsInvalid:2,nbaStarterTeamsReadFailed:1,nbaStarterRows:1});
 a.ok(!JSON.stringify(diagnostics).includes("transport details"));
});

test("NHL archive-only projected history isolates corrupt slots and gives counts-only reasons",async()=>{
 const cutoff="2026-12-23T12:00:00Z",capturedAt="2026-12-22T18:00:00Z",readbackAt="2026-12-22T18:01:00Z",gameAt="2026-12-22T23:00:00Z";
 const sha=b=>createHash("sha256").update(b).digest("hex"),buf=x=>Buffer.from(JSON.stringify(x)),m=new Map();
 const base=(date,slot)=>"morning/nhl-official-preview-v1/"+date+"/"+slot;
 const doc={kind:"restricted_nhl_preview_context_v1",capturedAt,sources:[{gameId:2026020123,startAt:gameAt,home:"BOS",away:"NYR"}],rows:[],projectedRoles:[{gameId:2026020123,playerId:123,team:"BOS",eventStartsAt:gameAt,role:"F2"}]};
 const validate=d=>{if(d.kind!==doc.kind||!Array.isArray(d.sources)||!Array.isArray(d.projectedRoles))throw Error("fixture_schema");return d;};
 function put(date,slot,d=doc,opts={}){
  const k=base(date,slot),p=buf(d),h=sha(p);m.set(k+"/receipt.json",buf({kind:"restricted_nhl_preview_receipt_v1",sha256:h,readbackAt,...opts.receipt}));
  m.set(k+"/"+h+".json",opts.badDigest?buf({corrupt:true}):p);
 }
 put("2026-12-22","early");
 put("2026-12-22","midday",doc,{badDigest:true});
 put("2026-12-22","afternoon",doc,{receipt:{readbackAt:gameAt}});
 put("2026-12-22","manual",{...doc,kind:"wrong"});
 put("2026-12-23","early",doc); // packet cannot be filed under another Pacific capture date
 m.set(base("2026-12-23","midday")+"/receipt.json",Buffer.from("{"));
 put("2026-12-23","afternoon",doc,{receipt:{readbackAt:"2026-12-23T13:00:00Z"}});
 const failed=base("2026-12-23","manual")+"/receipt.json";
 const a1={read:async k=>{if(k===failed)throw Error("transport");return m.get(k)??null;}},diagnostics={};
 const rows=await H.nhlHistorical(a1,cutoff,{days:1,validate,sha,diagnostics});
 a.equal(rows.length,1);a.equal(rows[0].role,"F2");a.equal(rows[0].retainedAt,readbackAt);
 a.equal(diagnostics.nhlHistorySlotsQueried,10);a.equal(diagnostics.nhlHistoryReceiptMissing,2);
 a.equal(diagnostics.nhlHistoryReceiptInvalid,1);a.equal(diagnostics.nhlHistoryReceiptFuture,1);
 a.equal(diagnostics.nhlHistoryArchiveReadFailed,1);a.equal(diagnostics.nhlHistoryPacketDigestInvalid,1);
 a.equal(diagnostics.nhlHistoryPacketInvalid,1);a.equal(diagnostics.nhlHistoryPacketClockInvalid,2);
 a.equal(diagnostics.nhlHistoryPacketsVerified,1);a.equal(diagnostics.nhlHistoryProjectedRows,1);
});

test("historical starter consumer joins complementary receipts within bounded hours and shares profile bytes by key",async()=>{
 const base="morning/nba-espn-foul-research-v1",m=new Map(),reads=new Map();
 function put(hour,ids){
  const asOf="2026-12-23T"+hour+":00:00Z",sources=ids.map(eventId=>({eventId,espnDocSha256:hash,officialDocSha256:hash}));
  const starterRoles=ids.flatMap(eventId=>["BOS","NYK"].map(team=>({eventId,team,startAt,starterIds:team==="BOS"?["1","2","3","4","5"]:["6","7","8","9","10"],source:"espn_final_explicit_starters_official_roster_reconciled"})));
  const raw=Buffer.from(JSON.stringify({kind:"restricted_nba_espn_foul_research_v1",asOf,researchOnly:true,sources,rates:[],starterRoles})),digest=createHash("sha256").update(raw).digest("hex"),k=base+"/2026-12-23/"+digest+".json";
  m.set(k,raw);m.set(k.replace(/\.json$/,"-receipt.json"),Buffer.from(JSON.stringify({kind:"restricted_nba_foul_profile_receipt_v1",digest,asOf,readbackAt:asOf})));
  for(const team of ["BOS","NYK"])m.set(base+"/starter-index/2026-12-23/"+hour+"/"+team+".json",Buffer.from(JSON.stringify({kind:"restricted_nba_starter_profile_team_index_v1",team,digest,asOf,readbackAt:asOf,indexAt:asOf})));
  return k;
 }
 const newer=put("11",["22600123"]),older=put("10",["22600123","22600124"]);put("03",["22600125"]);
 const archive={read:async k=>{reads.set(k,(reads.get(k)??0)+1);return m.get(k)??null;}};
 const events=[{sport:"NBA",observedAt:"2026-12-23T10:00:00Z",startAt:"2026-12-24T01:00:00Z",teams:[{code:"BOS"},{code:"NYK"}]}];
 const d={},rows=H.mergeNBAHistory(await H.espnHistorical(archive,at,events,{diagnostics:d}),at);
 a.equal(rows.length,4);a.equal(d.nbaStarterRows,4);a.equal(d.nbaStarterTeamsVerified,2);
 for(const k of [newer,older]){a.equal(reads.get(k),1);a.equal(reads.get(k.replace(/\.json$/,"-receipt.json")),1);}
 a.ok(![...reads.keys()].some(k=>k.includes("/03/")));
});

test("NHL history rechecks missing immutable preview receipts at a later cut and caches only present evidence",async()=>{
 const before="2026-12-22T17:00:00Z",capturedAt="2026-12-22T18:00:00Z",readbackAt="2026-12-22T18:01:00Z",gameAt="2026-12-22T20:00:00Z",after="2026-12-22T23:00:00Z";
 const sha=b=>createHash("sha256").update(b).digest("hex"),buf=x=>Buffer.from(JSON.stringify(x)),m=new Map(),reads=new Map();
 const k="morning/nhl-official-preview-v1/2026-12-22/midday",doc={kind:"restricted_nhl_preview_context_v1",capturedAt,sources:[{gameId:2026020123,startAt:gameAt,home:"BOS",away:"NYR"}],rows:[],projectedRoles:[{gameId:2026020123,playerId:123,team:"BOS",eventStartsAt:gameAt,role:"F2"}]};
 const bytes=buf(doc),digest=sha(bytes),receipt=k+"/receipt.json",packet=k+"/"+digest+".json";
 const arc={read:async key=>{reads.set(key,(reads.get(key)??0)+1);return m.get(key)??null;}},validate=d=>{a.equal(d.kind,doc.kind);return d;},opts={days:0,sha,validate};
 a.deepEqual(await H.nhlHistorical(arc,before,opts),[]);
 m.set(receipt,buf({kind:"restricted_nhl_preview_receipt_v1",sha256:digest,readbackAt}));m.set(packet,bytes);
 const diagnostic={};a.deepEqual(await H.nhlHistorical(arc,before,{...opts,diagnostics:diagnostic}),[]);
 a.equal(diagnostic.nhlHistoryReceiptFuture,1);a.equal(reads.get(packet),undefined);
 const rows=await H.nhlHistorical(arc,after,opts);
 a.equal(rows.length,1);a.equal(rows[0].role,"F2");a.equal(rows[0].retainedAt,readbackAt);
 a.deepEqual(await H.nhlHistorical(arc,after,opts),rows);a.equal(reads.get(receipt),2);a.equal(reads.get(packet),1);
 a.deepEqual(await H.nhlHistorical(arc,before,opts),[]);
});

function goalieMidnight(){
 const at="2026-12-29T00:35:00Z", observedAt="2026-12-28T23:10:00Z", readbackAt="2026-12-28T23:15:00Z", startAt="2026-12-29T01:30:00Z", eventId="2026020581", playerId="1234", team="BOS", opponent="NYR";
 const start={eventId,playerId,team,opponent,startAt,observedAt,official:true,status:"confirmed",sourceUrl:"https://www.nhl.com/news/official-starter",sourceSha256:hash};
 const final={eventId:"2026020571",playerId,team,opponent,startAt:"2026-12-25T01:30:00Z",availableAt:"2026-12-25T05:30:00Z",official:true,sourceSha256:hash,started:true,shotsAgainst:30,saves:28};
 const events=[{sport:"NHL",eventId,startAt,observedAt,teams:[{code:team},{code:opponent}],roster:[{playerId,team,position:"G"}]}];
 const data=new Map(),reads=[],archive={read:async k=>{reads.push(k);return data.get(k)??null;}};
 function packet(date,clock,starts=[start],finals=[final]){
  const key="morning/goalie-saves-paper-v1/"+date,raw=Buffer.from(JSON.stringify({kind:"restricted_nhl_goalie_paper_evidence_v1",starts,finals})),sha256=createHash("sha256").update(raw).digest("hex");
  data.set(key+"/receipt.json",Buffer.from(JSON.stringify({kind:"restricted_nhl_goalie_paper_receipt_v1",readbackAt:clock,sha256})));data.set(key+"/"+sha256+".json",raw);return {key,sha256};
 }
 return {at,observedAt,readbackAt,start,final,events,archive,data,reads,packet};
}
test("goalie exact current role and prior finals survive UTC rollover only when latest receipt is not yet available",async()=>{
 const f=goalieMidnight(),p=f.packet("2026-12-28",f.readbackAt),diagnostics={},out=await H.goalieInputs(f.archive,f.at,f.events,diagnostics);
 a.deepEqual(diagnostics,{nhlGoalieReceiptMissing:1,nhlGoalieReceiptVerified:1,nhlGoalieReceiptUtcDayOffset:1,nhlGoalieStartRows:1,nhlGoalieOfficialProofRows:1,nhlGoalieTargets:1,nhlGoalieConfirmedTargets:1,nhlGoalieHistoryRows:1});a.equal(f.reads.length,3);
 a.equal(out.goalieClaims.length,1);a.equal(out.goalieClaims[0].digest,p.sha256);a.equal(out.goalieHistory.length,1);a.equal(out.goalieClaims[0].retainedAt,f.readbackAt);
 f.packet("2026-12-29","2026-12-29T00:50:00Z",[]);
 a.equal((await H.goalieInputs(f.archive,f.at,f.events)).goalieClaims.length,1);
 // A valid newly available packet with no positive starts is authoritative;
 // do not resurrect a confirmation from an older packet.
 f.packet("2026-12-29","2026-12-29T00:30:00Z",[]);
 a.equal((await H.goalieInputs(f.archive,f.at,f.events)).goalieClaims.length,0);
});
test("previous UTC goalie receipt still obeys source freshness, digest, exact clocks and conflict guards",async()=>{
 const f=goalieMidnight();f.packet("2026-12-28",f.readbackAt,[{...f.start,observedAt:"2026-12-28T19:00:00Z"}]);
 const stale=await H.goalieInputs(f.archive,f.at,f.events);a.equal(stale.goalieClaims.length,0);a.equal(stale.goalieHistory.length,1);
 f.packet("2026-12-28",f.readbackAt,[{...f.start,startAt:"2026-12-29T02:30:00Z"}]);a.equal((await H.goalieInputs(f.archive,f.at,f.events)).goalieClaims.length,0);
 f.packet("2026-12-28",f.readbackAt,[f.start,{...f.start,playerId:"5678"}]);a.equal((await H.goalieInputs(f.archive,f.at,f.events)).goalieClaims.length,0);
 const p=f.packet("2026-12-28",f.readbackAt);f.data.set(p.key+"/"+p.sha256+".json",Buffer.from("{}"));
 await a.rejects(H.goalieInputs(f.archive,f.at,f.events),/goalie_receipt_digest/);
 // An invalid current receipt must not cause fallback.
 f.packet("2026-12-28",f.readbackAt);f.data.set("morning/goalie-saves-paper-v1/2026-12-29/receipt.json",Buffer.from("{}"));
 a.deepEqual(await H.goalieInputs(f.archive,f.at,f.events),{});
});

test("goalie evidence dispositions distinguish missing, stale, conflicting and invalid receipt without changing acceptance",async()=>{
 const f=goalieMidnight(),d={};
 a.deepEqual(await H.goalieInputs(f.archive,f.at,f.events,d),{});a.equal(d.nhlGoalieReceiptMissing,2);
 f.packet("2026-12-28",f.readbackAt,[{...f.start,observedAt:"2026-12-28T19:00:00Z"}]);
 const stale={};a.equal((await H.goalieInputs(f.archive,f.at,f.events,stale)).goalieClaims.length,0);a.equal(stale.nhlGoalieNoPositiveTargets,1);a.equal(stale.nhlGoalieOfficialProofRows,1);
 f.packet("2026-12-28",f.readbackAt,[f.start,{...f.start,playerId:"5678"}]);
 const conflict={};a.equal((await H.goalieInputs(f.archive,f.at,f.events,conflict)).goalieClaims.length,0);a.equal(conflict.nhlGoalieConflictTargets,1);
 const p=f.packet("2026-12-28",f.readbackAt);f.data.set(p.key+"/"+p.sha256+".json",Buffer.from("{}"));
 const bad={};await a.rejects(H.goalieInputs(f.archive,f.at,f.events,bad),/goalie_receipt_digest/);a.equal(bad.nhlGoalieReceiptDigestInvalid,1);
});
