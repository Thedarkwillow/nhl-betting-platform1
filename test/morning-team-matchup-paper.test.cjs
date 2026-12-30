"use strict";
const t=require("node:test"),a=require("node:assert/strict");
const m=require("../scripts/morning-team-matchup-paper.cjs"),{evaluate}=require("../src/morning-paper-calibration.cjs");
const at="2026-11-29T14:00:00Z",known="2026-11-29T13:00:00Z",startAt="2026-11-29T21:00:00Z",d="a".repeat(64);
const sample=(s,market,playerId="42")=>Array.from({length:8},(_,i)=>({sport:s,market,playerId,eventId:"prior"+i,
 startAt:new Date(Date.parse(at)-(i+2)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+1)*86400000).toISOString(),officialFinal:true,value:11}));
const memory=()=>{const x=new Map();return {read:async k=>x.get(k),putIfAbsent:async(k,b)=>!x.has(k)&&!!x.set(k,b)};};
t("archive readback must precede the board and corrupt or stale packets fail closed",async()=>{
 const teams=Array.from({length:30},(_,i)=>[String.fromCharCode(65+Math.floor(i/26),65+i%26),10,1000+i,1000+29-i]);
 const raw=Buffer.from(JSON.stringify({kind:"nba_standings_scoring_v1",season:"2026–27",digest:d,rows:teams,observedAt:known}));
 const mem=memory();
 const int=await m.archivePacket(mem,"NBA",[raw],()=>known);
 a.equal(int.teams,30);
 a.equal(await m.readPacket(mem,"NBA","2026-11-29T12:59:59Z"),null);
 const p=await m.readPacket(mem,"NBA",at);
 const forOffer=m.prepare(p,at,sample("NBA","points")),o={sport:"NBA",market:"points",playerId:"42",team:"AA",opponent:"AB",
  period:"full_game",line:10.5,eventId:"live",startAt};
 const v=forOffer(o);
 a.ok(v&&v.scale>1);a.equal(v.knownThrough,known);a.equal(v.approved,false);
 a.equal(forOffer({...o,period:"1H"}),null);
 a.equal(await m.readPacket(mem,"NBA","2026-12-02T14:01:00Z"),null);
 const wrapped={...mem,read:async(k,...args)=>k.endsWith("receipt.json")?mem.read(k,...args):Buffer.from("broken")};
 await a.rejects(m.readPacket(wrapped,"NBA",at),/digest/);
});
t("NFL model uses reconciled opportunity share, depth and red-zone shares in supported markets",()=>{
 const pid="00-0000042",op="BBB",club="AAA",Z=Array.from({length:12},(_,i)=>i===5?[5,2]:[0,0]);
 const make=(i,team,opp,own)=>({id:"e"+i,start:new Date(Date.parse(at)-(i+1)*86400000).toISOString(),team,opp,pass:35,run:25,
  targets:30,redTargets:12,rec:[[pid,"WR",own&&i<4?8:5,2,own&&i<4?5:2,Z]],qb:[[pid,25,14,Z]],rush:[[pid,18,4]]});
 const players=Array.from({length:42},(_,i)=>i<8?make(i,club,op,true):make(i,i<16?"CCC":"DDD",i<16?op:"EEE",false));
 const teamGames=players.map((p,i)=>[p.id,p.start,[[p.team,[220,100]],[p.opp,[240,110]]],known]);
 const packet={sport:"NFL",receipt:d,data:{sourceAt:known,players,teamGames},readbackAt:known,observedAt:known};
 for(const market of ["passing_completions","receptions","receiving_touchdowns","rushing_attempts"]){
  const pred=m.prepare(packet,at,sample("NFL",market,pid))({sport:"NFL",period:"full_game",market,playerId:pid,eventId:"live",
   team:club,opponent:op,startAt,line:10.5});
  a.ok(pred);a.equal(pred.workload.playerGames,8);a.equal(pred.team.ownGames,8);
  if(market==="receptions")a.equal(pred.workload.zonesCompared,1);
  if(market==="receiving_touchdowns")a.ok(pred.workload.redRecent>pred.workload.redShare);
 }
});
t("paired grading counts only prospectively attached matchup forecasts",()=>{
 const row={sport:"NBA",market:"points",eventId:"e1",playerId:"p",asOf:at,startAt,officialFinalAt:"2026-11-30T00:00:00Z",
  outcome:"higher",line:12,probability:{higher:.51,lower:.49},baseline:{higher:.50,lower:.50},
  teamMatchupShadow:{revision:m.REV,knownThrough:known,packet:d,probability:{higher:.65,lower:.25,tie:.10}}};
 const r=evaluate([row],null);a.equal(r.teamMatchupShadow.againstIncumbent.distinctGames,1);a.equal(r.teamMatchupShadow.approved,false);
 a.equal(evaluate([{...row,teamMatchupShadow:{...row.teamMatchupShadow,knownThrough:startAt}}],null).teamMatchupShadow,null);
});
t("NHL uses full-team shot pace and requires the confirmed starter arm for saves",()=>{
 const p={sport:"NHL",receipt:d,observedAt:known,readbackAt:known,data:{sourceAt:known,teamRows:[
  ["SEA",10,30,35,300,380,20,25],["EDM",10,35,30,380,300,25,20]]}};
 const opts={sport:"NHL",period:"full_game",playerId:"42",team:"SEA",opponent:"EDM",line:10.5,eventId:"live",startAt};
 const f=m.prepare(p,at,[...sample("NHL","sog"),...sample("NHL","saves")]);
 a.ok(f({...opts,market:"sog"}).scale<1);
 a.equal(f({...opts,market:"saves"}),null);
 a.ok(f({...opts,market:"saves",positionShadow:{revision:"nhl_confirmed_starter_saves_shadow_v1"}}).scale>1);
});
t("whole-number tie grade tracks three-outcome Brier separately",()=>{
 const row={sport:"NBA",market:"points",eventId:"e1",playerId:"p",asOf:at,startAt,
  officialFinalAt:"2026-11-30T00:00:00Z",outcome:"tie",line:12,probability:{higher:.45,lower:.45,tie:.10},
  baseline:{higher:.45,lower:.45,tie:.10},teamMatchupShadow:{revision:m.REV,knownThrough:known,packet:d,probability:{higher:.4,lower:.4,tie:.2}}};
 const r=evaluate([row],null).teamMatchupShadow;a.equal(r.allOutcomes.ties,1);a.equal(r.againstIncumbent,null);
 a.ok(r.allOutcomes.eventWeightedBrier.challenger<r.allOutcomes.eventWeightedBrier.incumbent);
});

t("team matchup collector diagnostics classify failed intake without more requests or changing admission",async()=>{
 const onlyNHL=()=>{const mem=memory();return {...mem,read:async k=>k.endsWith("/receipt.json")&&!k.includes("/NHL/")?Buffer.from("existing"):mem.read(k)};};
 const run=async(fetch,mem=onlyNHL())=>(await m.collect(mem,{clock:()=>at,fetch})).find(x=>x.sport==="NHL");
 for(const status of [403,404,429]){
  let calls=0;const r=await run(async()=>{calls++;throw Object.assign(Error("fixture"),{code:22,stderr:Buffer.from("curl: (22) The requested URL returned error: "+status+"\n")});});
  a.equal(calls,1);a.deepEqual(r,{sport:"NHL",status:"matchup_packet_unavailable",reason:"source_http_rejected",httpStatus:status});
 }
 for(const [code,reason] of [[28,"source_timeout"],[63,"source_size_limit"],[6,"source_transport_failed"]]){
  const r=await run(async()=>{throw Object.assign(Error("fixture"),{code});});
  a.equal(r.status,"matchup_packet_unavailable");a.equal(r.reason,reason);
 }
 a.equal((await run(async()=>Buffer.from("not JSON"))).reason,"source_json_invalid");
 a.equal((await run(async()=>Buffer.from("{}"))).reason,"packet_validation_rejected");
 let n=0;const mem=onlyNHL(),raw=Buffer.from(JSON.stringify({kind:"nhl_official_matchup_summary_v1",season:"2026–27",digest:d,observedAt:known,rows:nhlRows()}));
 const fetch=async()=>{n++;return raw;};
 a.equal((await run(fetch,mem)).status,"matchup_input_readback_verified");
 a.equal((await run(fetch,mem)).status,"existing_matchup_packet");a.equal(n,1);
 const denied={...onlyNHL(),read:async()=>{throw Error("fixture")}};
 a.equal((await run(fetch,denied)).reason,"archive_receipt_lookup_failed");a.equal(n,1);
});

const officialNhlTeams=["NJD","NYI","NYR","PHI","PIT","BOS","BUF","MTL","OTT","TOR","CAR","FLA","TBL","WSH","CHI","DET","NSH","STL","CGY","COL","EDM","VAN","ANA","DAL","LAK","SJS","CBJ","MIN","WPG","VGK","SEA","UTA"];
const nhlRows=()=>officialNhlTeams.map(c=>[c,10,30,30,300,300,20,20]);
const nhlDoc=rows=>({kind:"nhl_official_matchup_summary_v1",season:"2026–27",digest:d,observedAt:known,rows});
t("NHL matchup summary cannot substitute a balanced but unknown club or impossible season count",()=>{
 a.equal(m.normalized("NHL",[nhlDoc(nhlRows())],at).teamRows.length,32);
 for(const patch of [r=>r[0][0]="ZZZ",r=>r[0][0]=["NJD"],r=>r[0][1]=83,r=>r[0][1]=11]){
  const rows=nhlRows();patch(rows);
  a.throws(()=>m.normalized("NHL",[nhlDoc(rows)],at),/invalid_or_stale_team_summary/);
 }
});
t("NHL matchup archive revalidates exact complete league scope even with correct digest",async()=>{
 const {createHash}=require("node:crypto"),mem=memory(),base="morning/team-workload-matchup-v1/"+at.slice(0,10)+"/NHL";
 const rows=nhlRows();rows[0][0]="ZZZ";
 const packet=Buffer.from(JSON.stringify({kind:"restricted_team_workload_matchup_v1",sport:"NHL",observedAt:known,sources:[d],data:{sourceAt:known,teamRows:rows}})+"\n");
 const key=createHash("sha256").update(packet).digest("hex");
 await mem.putIfAbsent(base+"/"+key+".json",packet);
 await mem.putIfAbsent(base+"/receipt.json",Buffer.from(JSON.stringify({kind:"team_workload_matchup_receipt_v1",key,readbackAt:known})));
 await a.rejects(m.readPacket(mem,"NHL",at),/invalid_or_stale_team_summary/);
});
