"use strict";
const t=require("node:test"),a=require("node:assert/strict"),P=require("../src/nhl-power-play-evidence.cjs"),M=require("../src/lineup-conditioned-research.cjs"),C=require("../scripts/collect-nhl-power-play-workload.cjs");
const h="a".repeat(64),at="2026-12-20T22:00:00Z",startAt="2026-12-19T17:00:00Z",eventId="2026020567";
function fixture(){
 const teams=["AAA","BBB"],game={id:Number(eventId),startTimeUTC:startAt,gameDate:"2026-12-19",gameState:"OFF",periodDescriptor:{periodType:"REG"},playerByGameStats:{}},landing={...game,summary:{scoring:[{goals:[]}]}};
 let html="<html>Event Summary<p>Game 0567</p><p>Final</p><p>Saturday, December 19, 2026</p>",roster=[];
 for(const [i,side] of ["away","home"].entries()){
  const tm={abbrev:teams[i],score:i===0?1:0,placeName:{default:"Test"},commonName:{default:teams[i]}};
  game[side+"Team"]=tm;landing[side+"Team"]=tm;
  const ps={forwards:[],defense:[]};game.playerByGameStats[side+"Team"]=ps;
  const cls=i===0?"visitorsectionheading":"homesectionheading";
  html+='<tr><td colspan="3" rowspan="2" class="'+cls+'">Test '+teams[i]+'</td></tr><tr>'+["TOT","SHF","AVG","PP","SH","EV"].map(x=>"<td>"+x+"</td>").join("")+"</tr>";
  for(let j=1;j<=18;j++){
   const id=i*100+j,pp=j===1?"02:00":"00:00",position=j<=12?"C":"D",goals=i===0&&j===1?1:0;
   ps[j<=12?"forwards":"defense"].push({playerId:id,sweaterNumber:j,name:{default:"P. Test"+j},position,toi:"20:00",powerPlayGoals:goals});roster.push({playerId:String(id),team:teams[i],minutes:20});
   const row=[j,position,"TEST"+j+", PLAYER",goals,"","",0,"","","20:00","20","01:00",pp,"00:00",j===1?"18:00":"20:00",...Array(10).fill("")];html+="<tr>"+row.map(x=>"<td>"+x+"</td>").join("")+"</tr>";
  }
  html+="<tr><td>TEAM TOTALS</td></tr>";
 }
 landing.summary.scoring[0].goals.push({playerId:1,teamAbbrev:{default:"AAA"},strength:"pp",assists:[]});
 return {game,landing,html,expected:{eventId,startAt,teams,roster}};
}
t("reports reconcile exact PP TOI, PPP and zero-usage roster rows; malformed data rejected",()=>{
 const f=fixture(),r=P.parse(f.html,f.game,f.landing,f.expected);a.equal(r.length,36);a.equal(r.filter(x=>x.ppSeconds===0).length,34);a.equal(r.reduce((s,x)=>s+x.powerPlayPoints,0),1);
 a.throws(()=>P.parse(f.html.replace("02:00","05:00"),f.game,f.landing,f.expected),/toi_reconcile/);
 a.throws(()=>P.parse(f.html,f.game,{...f.landing,gameState:"LIVE"},f.expected),/final_identity/);
 a.throws(()=>P.parse(f.html,f.game,{...f.landing,summary:{scoring:[]}},f.expected),/score_reconcile/);
 a.throws(()=>P.parse(f.html,f.game,f.landing,{...f.expected,eventId:"2026020568"}),/final_identity/);
});
t("official Event Summary team heading uses the same exact HTML text decoding as table cells",()=>{
 const f=fixture(),plain=P.parse(f.html,f.game,f.landing,f.expected);
 for(const entity of ["&nbsp;","&#160;"]){const html=f.html.replace("Test AAA","Test"+entity+"AAA").replace("Test BBB","Test"+entity+"BBB");a.deepEqual(P.parse(html,f.game,f.landing,f.expected),plain);}
 for(const html of [f.html.replace("Test AAA","Other&nbsp;AAA"),f.html.replace("Test AAA","Test&nbsp;CCC")])a.throws(()=>P.parse(html,f.game,f.landing,f.expected),/nhl_pp_summary_team_name/);
});
t("team heading decodes equivalent official HTML character references exactly once",()=>{
 const f=fixture();
 f.game.awayTeam.placeName.default="Montréal";f.game.awayTeam.commonName.default="Canadiens";
 f.html=f.html.replace("Test AAA","Montréal Canadiens");
 const plain=P.parse(f.html,f.game,f.landing,f.expected);
 for(const label of ["Montr&eacute;al Canadiens","Montr&#233;al Canadiens","Montr&#xE9;al Canadiens","Montréal&#xA0;Canadiens","MONTR&Eacute;AL CANADIENS"]){
  const html=f.html.replace("Montréal Canadiens",label);a.deepEqual(P.parse(html,f.game,f.landing,f.expected),plain,label);
 }
 for(const label of ["Montr&amp;eacute;al Canadiens","Montr&#xE9;al Bruins","Montr&#x110000;al Canadiens","Montr&#0;al Canadiens","Montr&unknown;al Canadiens","Montr&#x3c;éal Canadiens","Montr&eacute;al Canadiens&#x200B;"]){
  a.throws(()=>P.parse(f.html.replace("Montréal Canadiens",label),f.game,f.landing,f.expected),/nhl_pp_summary_team_name/,label);
 }
});
t("bounded archive claims, immutable raw data and reparse; reject tampered source",async()=>{
 const f=fixture(),m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}},store=async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");};
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const opts={clock:()=>at,store,protectedWindow:()=>false,client:async url=>new Response(url.endsWith("boxscore")?JSON.stringify(f.game):url.endsWith("landing")?JSON.stringify(f.landing):f.html)};
 const x=await C.collect(archive,rp,events,opts);a.equal(x.readbackGames,1);a.equal(x.requests,3);a.equal(x.rows,36);
 a.equal((await C.collect(archive,rp,events,opts)).requests,0);
 const rows=await C.read(archive,rp,events,at);a.equal(rows.length,36);a.equal(rows.filter(r=>r.workload.value===0).length,34);a.ok(rows.every(r=>r.workload.unit==="power_play_minutes"));
 const k=[...m.keys()].find(k=>k.includes("/event-"));m.set(k,Buffer.from("tampered"));await a.rejects(C.read(archive,rp,events,at),/source_readback/);
});
t("PP workload collector counts exact position conflicts without promoting a mismatched position",async()=>{
 const f=fixture();
 // Another forward spot is the same player and keeps the box position; a defenseman is a conflict.
 f.game.playerByGameStats.awayTeam.forwards[0].position="R";
 a.equal(P.parse(f.html,f.game,f.landing,f.expected).find(x=>x.playerId===String(f.game.playerByGameStats.awayTeam.forwards[0].playerId)).position,"R");
 f.game.playerByGameStats.awayTeam.forwards[0].position="D";
 const m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}};
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const r=await C.collect(archive,rp,events,{clock:()=>at,protectedWindow:()=>false,store:async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");},client:async url=>new Response(url.endsWith("boxscore")?JSON.stringify(f.game):url.endsWith("landing")?JSON.stringify(f.landing):f.html)});
 a.equal(r.readbackGames,0);a.equal(r.requests,3);a.deepEqual(r.failures,{nhl_pp_sweater_name_identity_position:1});a.deepEqual(r.failureDetails,{position_c_vs_d:1});a.equal(m.has("morning/nhl-pp-workload-v1/games/"+eventId+"/receipt.json"),false);
 const details={};P.countFailureDetail(details,{message:"nhl_pp_sweater_name_identity_position",failureDetail:"raw_player_name"});a.deepEqual(details,{});
});
t("research uses zero exposure and measured PP only, not generic even-strength ice time",()=>{
 const o={sport:"NHL",team:"AAA",opponent:"BBB",playerId:"1",eventId:"next",startAt:"2026-12-21T01:00:00Z",market:"powerPlayPoints",line:.5,archivedContextShadow:{status:"paper_challenger",knownThrough:at,probability:{higher:.4,lower:.6,tie:0}}};
 const rows=Array.from({length:14},(_,i)=>({...o,eventId:"past"+i,startAt:new Date(Date.parse(at)-(i+2)*864e5).toISOString(),availableAt:new Date(Date.parse(at)-(i+1)*864e5).toISOString(),value:i%2,officialFinal:true,workload:{unit:"power_play_minutes",value:i%2?2:0},ppEvidenceDigest:h}));
 const claims=[{eventId:"next",startAt:o.startAt,team:"AAA",playerId:"1",kind:"nhl_projected_role",role:"F1",reportedAt:at,retainedAt:at,digest:h}];
 const x=M.evaluate(M.index(rows,at,"NHL"),o,claims,at);a.equal(x.status,"no_supported_current_condition");a.equal(x.powerPlayWorkload.zeroExposureGames,7);a.equal(x.powerPlayWorkload.expectedMinutes,1);
 const bad=rows.map(r=>({...r,workload:{unit:"ice_minutes",value:20}}));a.equal(M.evaluate(M.index(bad,at,"NHL"),o,claims,at).status,"insufficient_power_play_workload_history");
});
t("joint reported teammate absence changes separate PPP research score only with real-shaped historical comparison contract",()=>{
 const o={sport:"NHL",team:"AAA",opponent:"BBB",playerId:"1",eventId:"next",startAt:"2026-12-21T01:00:00Z",market:"powerPlayPoints",line:.5,archivedContextShadow:{status:"paper_challenger",knownThrough:at,probability:{higher:.4,lower:.6,tie:0}}},rows=[];
 for(let i=0;i<14;i++){
  const st=new Date(Date.parse(at)-(i+2)*864e5).toISOString(),av=new Date(Date.parse(st)+4*3600000).toISOString(),g="past"+i,absent=i>=2&&i<=8;
  rows.push({...o,eventId:g,startAt:st,availableAt:av,value:absent?1:0,officialFinal:true,workload:{unit:"power_play_minutes",value:absent?4:0},ppEvidenceDigest:h});
  // Complete historical participation cohort; absent teammate is bracketed
  // by same-team actual participation on earlier and later dates.
  for(let j=1;j<=19;j++)if(absent?j!==2:j!==19)rows.push({...o,market:"__lineup_presence",playerId:String(j),eventId:g,startAt:st,availableAt:av,value:0,officialFinal:true,workload:{unit:"ice_minutes",value:15},positionV2:j<=12?"F":"D"});
 }
 const q={eventId:"next",startAt:o.startAt,team:"AAA",playerId:"2",kind:"out",reportedAt:at,retainedAt:at,digest:h};
 const result=M.evaluate(M.index(rows,at,"NHL"),o,[q],at);
 a.equal(result.status,"scored");a.equal(result.changed,true);a.equal(result.approved,false);a.ok(result.expectedWorkload>result.baselineWorkload);a.ok(result.probability.higher>.4);
});
t("official historical schedule fallback verifies full final independently when position archive has no eligible games",async()=>{
 const f=fixture(),m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}},store=async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");};
 const events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const schedule={gameWeek:[{games:[{id:Number(eventId),gameState:"OFF",startTimeUTC:startAt,homeTeam:{abbrev:"BBB"},awayTeam:{abbrev:"AAA"}}]}]};
 const opts={clock:()=>at,store,protectedWindow:()=>false,client:async url=>new Response(url.includes("/schedule/")?JSON.stringify(schedule):url.endsWith("boxscore")?JSON.stringify(f.game):url.endsWith("landing")?JSON.stringify(f.landing):f.html)};
 const x=await C.collect(archive,null,events,opts);a.equal(x.scheduleDiscovered,1);a.equal(x.readbackGames,1);a.equal(x.rows,36);a.equal(x.requests,5);
 const r=await C.read(archive,null,events,at);a.equal(r.length,36);a.equal(r.filter(x=>x.workload.value===0).length,34);
 const k=[...m.keys()].find(k=>k.includes("/schedules/")&&/\/[a-f0-9]{64}\.json$/.test(k));m.set(k,Buffer.from("tampered"));await a.rejects(C.read(archive,null,events,at),/schedule_digest/);
});

t("official shootout finals retain regulation/OT PP workload without granting a shootout point",()=>{
 const f=fixture();
 f.game.periodDescriptor={number:5,periodType:"SO"};f.landing.periodDescriptor={number:5,periodType:"SO"};
 f.game.gameOutcome={lastPeriodType:"SO"};f.landing.gameOutcome={lastPeriodType:"SO"};
 f.game.awayTeam.score=2;f.game.homeTeam.score=1;
 const first=f.landing.summary.scoring[0].goals;
 f.landing.summary.scoring=[
  {periodDescriptor:{number:1,periodType:"REG"},goals:first},
  {periodDescriptor:{number:2,periodType:"REG"},goals:[{playerId:101,teamAbbrev:{default:"BBB"},strength:"ev",assists:[]}]},
  {periodDescriptor:{number:3,periodType:"REG"},goals:[]},
  {periodDescriptor:{number:4,periodType:"OT"},goals:[]}
 ];
 const r=P.parse(f.html,f.game,f.landing,f.expected);
 a.equal(r.length,36);a.equal(r.reduce((s,x)=>s+x.powerPlayPoints,0),1);a.equal(r.find(x=>x.playerId==="101").powerPlayPoints,0);
 // Conflicting explicit outcome, missing periods, unknown score difference,
 // a shootout scoring record in the ordinary goals array, and untied end of
 // overtime must all remain held; never simply subtract a score blindly.
 for(const mutate of [
  q=>{q.landing.periodDescriptor.periodType="OT"},
  q=>{q.landing.gameOutcome.lastPeriodType="OT"},
  q=>{q.landing.summary.scoring.pop()},
  q=>{q.landing.summary.scoring[2].periodDescriptor.periodType="SO"},
  q=>{q.game.awayTeam.score=3},
  q=>{q.landing.summary.scoring[1].goals=[]},
  q=>{q.landing.summary.scoring[3].goals=[{playerId:1,teamAbbrev:{default:"AAA"},strength:"ev",assists:[]}]}
 ]){
  const q=structuredClone(f);mutate(q);a.throws(()=>P.parse(q.html,q.game,q.landing,q.expected));
 }
});

function specialTeamsSummary(m,f){
 const {createHash}=require("node:crypto"),sha=b=>createHash("sha256").update(b).digest("hex"),base="morning/nhl-special-teams/v1",k=base+"/"+eventId+".json";
 const rows=P.parse(f.html,f.game,f.landing,f.expected),sources={event:Buffer.from(f.html),box:Buffer.from(JSON.stringify(f.game)),landing:Buffer.from(JSON.stringify(f.landing))};
 const digests=Object.fromEntries(Object.entries(sources).map(([n,b])=>[n,sha(b)]));
 for(const [n,b] of Object.entries(sources))m.set(base+"/official-totals/"+eventId+"/"+n+"-"+digests[n],b);
 const record={kind:"nhl_special_teams_game_v1",gameId:eventId,observedAt:"2026-12-20T20:00:00Z",officialTotalsSource:"nhl_verified_event_summary",
  officialTotalsEvidence:{source:"official_event_summary_box_landing",digests},issues:[],reconciliation:{players:36,matched:36,missingOfficial:0,badOfficial:0,unknownPosition:0,within2s:36},
  players:rows.map(r=>({playerId:Number(r.playerId),pos:r.position,total:r.totalSeconds,pp:r.ppSeconds,pk:r.shSeconds,ev:r.evSeconds}))};
 m.set(k,Buffer.from(JSON.stringify(record)));return {record,k,base,digests};
}
t("reuse independently reconciled and retained NHL special-teams sources as verified PP workload without another provider call",async()=>{
 const f=fixture(),m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}},store=async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");};
 specialTeamsSummary(m,f);
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const x=await C.collect(archive,rp,events,{clock:()=>at,store,protectedWindow:()=>false,client:async()=>{throw Error("unexpected_source_call")}});
 a.equal(x.readbackGames,1);a.equal(x.rows,36);a.equal(x.requests,0);a.equal(x.reusedSpecialTeams,1);
 const rows=await C.read(archive,rp,events,at);a.equal(rows.length,36);a.equal(rows.filter(r=>r.workload.value===0).length,34);
 const p=[...m.entries()].filter(([k])=>k.startsWith("morning/nhl-pp-workload-v1/games/"+eventId+"/")&&/^[a-f0-9]{64}[.]json$/.test(k.split("/").at(-1))).map(([,b])=>JSON.parse(b))[0];
 a.equal(p.sourceEvidence.kind,"retained_verified_special_teams_summary_v1");a.match(p.sourceEvidence.archiveDigest,/^[a-f0-9]{64}$/);
});
t("invalid or late retained special-teams summaries never trigger source replay or create a PP receipt",async()=>{
 const f=fixture(),rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 for(const mutate of [
  (m,s)=>m.set(s.base+"/official-totals/"+eventId+"/event-"+s.digests.event,Buffer.from("corrupt")),
  (m,s)=>{s.record.observedAt="2026-12-21T00:00:00Z";m.set(s.k,Buffer.from(JSON.stringify(s.record)))},
  (m,s)=>{s.record.players[0].pp+=20;m.set(s.k,Buffer.from(JSON.stringify(s.record)))},
  (m,s)=>{s.record.reconciliation.matched=35;m.set(s.k,Buffer.from(JSON.stringify(s.record)))}
 ]){
  const m=new Map(),s=specialTeamsSummary(m,f);mutate(m,s);
  const archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}},store=async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");};
  const x=await C.collect(archive,rp,events,{clock:()=>at,store,protectedWindow:()=>false,client:async()=>{throw Error("unexpected_source_call")}});
  a.equal(x.readbackGames,0);a.equal(x.requests,0);a.equal(m.has("morning/nhl-pp-workload-v1/games/"+eventId+"/receipt.json"),false);
  a.equal(Object.values(x.failures).reduce((n,v)=>n+v,0),1);
 }
});

t("exact PP historical readback survives schedule-to-position provenance and equivalent UTC clock spelling",async()=>{
 const f=fixture(),m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}},store=async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");};
 const events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const schedule={gameWeek:[{games:[{id:Number(eventId),gameState:"OFF",startTimeUTC:startAt,homeTeam:{abbrev:"BBB"},awayTeam:{abbrev:"AAA"}}]}]};
 const opts={clock:()=>at,store,protectedWindow:()=>false,client:async url=>new Response(url.includes("/schedule/")?JSON.stringify(schedule):url.endsWith("boxscore")?JSON.stringify(f.game):url.endsWith("landing")?JSON.stringify(f.landing):f.html)};
 a.equal((await C.collect(archive,null,events,opts)).readbackGames,1);
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt:new Date(startAt).toISOString(),opponent:x.team==="AAA"?"BBB":"AAA"}))};
 const rows=await C.read(archive,rp,events,at);
 a.equal(rows.length,36);a.ok(rows.every(r=>r.startAt===startAt&&r.availableAt===at));
 const repeat=await C.collect(archive,rp,events,{...opts,client:async()=>{throw Error("duplicate_call")}});
 a.equal(repeat.requests,0);
 const wrongClock=structuredClone(rp);for(const row of wrongClock.rows)row.startAt=new Date(Date.parse(startAt)+1000).toISOString();
 a.equal((await C.read(archive,wrongClock,events,at)).length,0);
 const wrongTeam=structuredClone(rp);for(const row of wrongTeam.rows){if(row.team==="BBB")row.team="CCC";else row.opponent="CCC";}
 a.equal((await C.read(archive,wrongTeam,events,at)).length,0);
 const wrongWork=structuredClone(rp);wrongWork.rows[0].minutes+=1;
 await a.rejects(C.read(archive,wrongWork,events,at),/readback_mismatch/);
});

t("explicit empty fifth shootout scoring bucket is equivalent to omitted bucket; nonempty or inconsistent buckets stay held",()=>{
 const f=fixture();
 f.game.periodDescriptor={number:5,periodType:"SO"};f.landing.periodDescriptor={number:5,periodType:"SO"};
 f.game.gameOutcome={lastPeriodType:"SO"};f.landing.gameOutcome={lastPeriodType:"SO"};
 f.game.awayTeam.score=2;f.game.homeTeam.score=1;
 const first=f.landing.summary.scoring[0].goals;
 f.landing.summary.scoring=[
  {periodDescriptor:{number:1,periodType:"REG"},goals:first},
  {periodDescriptor:{number:2,periodType:"REG"},goals:[{playerId:101,teamAbbrev:{default:"BBB"},strength:"ev",assists:[]}]},
  {periodDescriptor:{number:3,periodType:"REG"},goals:[]},
  {periodDescriptor:{number:4,periodType:"OT"},goals:[]}
 ];
 const legacy=P.parse(f.html,f.game,f.landing,f.expected);
 f.landing.summary.scoring.push({periodDescriptor:{number:5,periodType:"SO"},goals:[]});
 a.deepEqual(P.parse(f.html,f.game,f.landing,f.expected),legacy);
 for(const [change,detail] of [
  [p=>{p.periodDescriptor.periodType="OT"},"shootout_fifth_metadata"],
  [p=>{p.periodDescriptor.number=4},"shootout_fifth_metadata"],
  [p=>{delete p.goals},"shootout_fifth_goals_missing"],
  [p=>{p.goals=[{playerId:1,teamAbbrev:{default:"AAA"},strength:"pp",assists:[]}]},"shootout_fifth_goals_nonempty"]
 ]){
  const q=structuredClone(f),counts={};change(q.landing.summary.scoring[4]);
  a.throws(()=>P.parse(q.html,q.game,q.landing,q.expected),e=>{P.countFailureDetail(counts,e);return e.message==="nhl_pp_shootout_fifth_bucket";});
  a.deepEqual(counts,{[detail]:1});
 }
 for(const mutate of [
  q=>{q.game.periodDescriptor.number=4;},
  q=>{delete q.landing.periodDescriptor.number;},
  q=>{q.landing.summary.scoring.push({periodDescriptor:{number:6,periodType:"SO"},goals:[]});}
 ]){
  const q=structuredClone(f);mutate(q);a.throws(()=>P.parse(q.html,q.game,q.landing,q.expected));
 }
});

t("production PP readback retains only independently verified games when one immutable game fails", async()=>{
 const f=fixture(),g=fixture();
 const id2="2026020568",start2="2026-12-18T17:00:00Z";
 g.expected.eventId=id2;g.expected.startAt=start2;
 for(const d of [g.game,g.landing]){d.id=Number(id2);d.startTimeUTC=start2;d.gameDate="2026-12-18";}
 g.html=g.html.replace("Game 0567","Game 0568").replace("Saturday, December 19, 2026","Friday, December 18, 2026");
 const m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}};
 const rp={packetSha256:h,readbackAt:at,rows:[f,g].flatMap(x=>x.expected.roster.map(r=>({...r,eventId:x.expected.eventId,startAt:x.expected.startAt,opponent:r.team==="AAA"?"BBB":"AAA"})))};
 const events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const opts={clock:()=>at,protectedWindow:()=>false,store:async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");},client:async url=>{const x=url.includes("0568")?g:f;return new Response(url.endsWith("boxscore")?JSON.stringify(x.game):url.endsWith("landing")?JSON.stringify(x.landing):x.html);}};
 const collected=await C.collect(archive,rp,events,opts);a.equal(collected.readbackGames,2);a.equal(collected.requests,6);
 const baseline=await C.read(archive,rp,events,at),expected=baseline.filter(x=>x.eventId===id2);
 a.equal(baseline.length,72);a.equal(expected.length,36);
 const rawKey=[...m.keys()].find(k=>k.includes("/"+eventId+"/event-")),raw=m.get(rawKey),receiptKey="morning/nhl-pp-workload-v1/games/"+eventId+"/receipt.json",receipt=m.get(receiptKey);
 for(const [key,bad] of [[rawKey,Buffer.from("tampered")],[receiptKey,Buffer.from("{bad json")]]){
  const old=m.get(key),size=m.size;m.set(key,bad);
  await a.rejects(C.read(archive,rp,events,at));
  const diagnostics={};const rows=await C.read(archive,rp,events,at,{isolateInvalidGames:true,diagnostics});
  a.deepEqual(rows,expected);a.equal(diagnostics.nhlPpEligibleGames,2);a.equal(diagnostics.nhlPpVerifiedGames,1);a.equal(diagnostics.nhlPpVerifiedRows,36);a.equal(diagnostics.nhlPpInvalidGames,1);
  a.equal(diagnostics[key===rawKey?"nhlPpInvalidSourceBytes":"nhlPpInvalidReceiptJson"],1);
  const liveDiagnostics={},live=await require("../scripts/lineup-position-history.cjs").prepare(archive,"NHL",at,rp,events,{includeNhlHistory:false,diagnostics:liveDiagnostics});
  a.deepEqual(live.lineupMarketRows.filter(x=>x.workload?.unit==="power_play_minutes"),expected);
  a.equal(liveDiagnostics.nhlPpVerifiedGames,1);a.equal(liveDiagnostics.nhlPpInvalidGames,1);
  a.equal(m.size,size);m.set(key,old);
 }
 a.deepEqual(m.get(rawKey),raw);a.deepEqual(m.get(receiptKey),receipt);
 // Unknown transport/access failure must still abort the isolated attempt.
 const broken={...archive,read:async k=>{if(k===rawKey)throw Error("unverified_archive_access");return archive.read(k);}};
 await a.rejects(C.read(broken,rp,events,at,{isolateInvalidGames:true,diagnostics:{}}),/unverified_archive_access/);
 const failDiagnostics={},held=await require("../scripts/lineup-position-history.cjs").prepare(broken,"NHL",at,rp,events,{includeNhlHistory:false,diagnostics:failDiagnostics});
 a.equal(held.lineupMarketRows.filter(x=>x.workload?.unit==="power_play_minutes").length,0);
 a.equal(failDiagnostics.nhlPpGlobalReadHeld,1);a.equal(failDiagnostics.nhlPpVerifiedRows,0);
});

t("next-day archive-only PP prewarm reuses exact retained workload now, never claims missing source or repeats",async()=>{
 const f=fixture(),m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}};
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))};
 const events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T15:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const opts={clock:()=>at,protectedWindow:()=>false,store:async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");},client:async()=>{throw Error("unexpected_source_call");}};
 const before=await C.prewarmRetained(archive,rp,events,opts);
 a.equal(before.eligibleGames,1);a.equal(before.noRetainedEvidence,1);a.equal(before.requests,0);a.equal(m.size,0);
 specialTeamsSummary(m,f);
 const result=await C.prewarmRetained(archive,rp,events,opts);a.equal(result.reusedSpecialTeams,1);a.equal(result.readbackGames,1);a.equal(result.rows,36);a.equal(result.requests,0);
 a.equal((await C.prewarmRetained(archive,rp,events,opts)).readbackGames,0);
 const later="2026-12-21T10:00:00Z",nearRp={...rp,readbackAt:at};
 const rows=await C.read(archive,nearRp,events,later);
 a.equal(rows.length,36);a.equal(rows.filter(x=>x.workload.value===0).length,34);a.ok(rows.every(x=>x.availableAt===at));
 const denied=new Map(),badArchive={read:async k=>denied.get(k)??null,putIfAbsent:async(k,b)=>{if(denied.has(k))return false;denied.set(k,b);return true;}};
 const retained=specialTeamsSummary(denied,f);denied.set(retained.base+"/official-totals/"+eventId+"/event-"+retained.digests.event,Buffer.from("bad"));
 const failed=await C.prewarmRetained(badArchive,rp,events,opts);a.equal(failed.readbackGames,0);a.equal(failed.invalidRetainedEvidence,1);a.equal(failed.requests,0);a.deepEqual(failed.invalidRetainedReasons,{special_teams_source_readback:1});
 a.equal([...denied.keys()].some(k=>k.includes("/attempts/")||k.includes("/nhl-pp-workload-v1/games/")),false);
 // A prior ordinary same-day claim cannot be bypassed; no archive-only writes.
 const claim="morning/nhl-pp-workload-v1/games/"+eventId+"/attempts/"+at.slice(0,10)+".json";
 denied.set(claim,Buffer.from("{}"));specialTeamsSummary(denied,f);
 const held=await C.prewarmRetained(badArchive,rp,events,opts);a.equal(held.readbackGames,0);a.equal(held.alreadyClaimed,1);
 a.equal((await C.prewarmRetained(archive,rp,[{...events[0],startAt:"2026-12-21T01:00:00Z"}],opts)).eligibleGames,0);
 a.equal((await C.prewarmRetained(archive,rp,events,{...opts,protectedWindow:()=>true})).status,"protected_window_skip");
 const deniedSource={...badArchive,read:async k=>{if(k.includes("nhl-special-teams/v1/"))throw Error("unverified_archive_access");return badArchive.read(k);}};
 denied.delete(claim);
 await a.rejects(C.prewarmRetained(deniedSource,rp,events,opts),/unverified_archive_access/);
});

t("PP consumers cannot resurrect a quarantined schedule or role-packet identity",async()=>{
 const f=fixture(),m=new Map(),archive={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,b);return true;}};
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))};
 const events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const opts={clock:()=>at,protectedWindow:()=>false,store:async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");},client:async()=>{throw Error("unexpected_source_call");}};
 specialTeamsSummary(m,f);
 const initial=await C.collect(archive,rp,events,opts);a.equal(initial.readbackGames,1);
 const {createHash}=require("node:crypto"),N=require("../scripts/nhl-pp-final-schedule.cjs");
 const game={id:Number(eventId),gameState:"OFF",startTimeUTC:startAt,awayTeam:{abbrev:"AAA"},homeTeam:{abbrev:"BBB"}};
 function put(i,g){
  const raw=Buffer.from(JSON.stringify({gameWeek:[{games:[g]}]})),digest=createHash("sha256").update(raw).digest("hex"),k="morning/nhl-pp-workload-v1/schedules/"+N.anchors(at)[i];
  m.set(k+"/receipt.json",Buffer.from(JSON.stringify({kind:"nhl_pp_official_schedule_receipt_v1",digest,observedAt:at,readbackAt:at})));
  m.set(k+"/"+digest+".json",raw);
  return k;
 }
 put(0,game);a.equal((await C.read(archive,rp,events,at)).length,36);
 const k=put(1,{...game,awayTeam:{abbrev:"DDD"},homeTeam:{abbrev:"EEE"}});
 const diagnostic={};a.deepEqual(await C.read(archive,rp,events,at,{diagnostics:diagnostic}),[]);
 a.equal(diagnostic.nhlPpIdentityConflictIds,1);
 const held=await C.collect(archive,rp,events,opts);a.equal(held.eligibleGames,0);a.equal(held.identityConflictIds,1);a.equal(held.requests,0);
 const next=[{...events[0],startAt:"2026-12-21T15:00:00Z"}];
 a.equal((await C.prewarmRetained(archive,rp,next,opts)).eligibleGames,0);
 m.delete(k+"/receipt.json");
 const conflicting={...rp,rows:[...rp.rows,{...rp.rows[0],team:"DDD",opponent:"EEE"}]};
 a.deepEqual(await C.read(archive,conflicting,events,at),[]);
 a.equal((await C.collect(archive,conflicting,events,opts)).eligibleGames,0);
 const wrongClock={...rp,rows:[...rp.rows,{...rp.rows[0],startAt:new Date(Date.parse(startAt)+1000).toISOString()}]};
 a.deepEqual(await C.read(archive,wrongClock,events,at),[]);
 // A valid schedule for an incompatible pair outside the club filter may
 // not be hidden by the role source; only the known clean game is accepted.
 put(0,{...game,awayTeam:{abbrev:"DDD"},homeTeam:{abbrev:"EEE"}});
 a.deepEqual(await C.read(archive,rp,events,at),[]);
 put(0,game);a.equal((await C.read(archive,rp,events,at)).length,36);
});

t("position-packet rows with exactly equivalent UTC clock strings can complete the same roster",()=>{
 const f=fixture(),events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map((x,i)=>({...x,eventId,startAt:i%2?new Date(startAt).toISOString():startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))};
 a.equal(C.eligible(rp,events,at).length,1);
});

t("goal roster rejection records only finite categories and never accepts a goalie or unmatched side",()=>{
 const cases=[
  ["goal_scorer_id_invalid",f=>{f.landing.summary.scoring[0].goals[0].playerId="1";}],
  ["goal_scorer_other_skater_team",f=>{f.landing.summary.scoring[0].goals[0].playerId=101;}],
  ["goal_scorer_unlisted",f=>{f.landing.summary.scoring[0].goals[0].playerId=989;}],
  ["goal_assist_id_invalid",f=>{f.landing.summary.scoring[0].goals[0].assists=[{}];}],
  ["goal_assist_other_skater_team",f=>{f.landing.summary.scoring[0].goals[0].assists=[{playerId:101}];}],
  ["goal_assist_same_team_goalie_box",f=>{f.game.playerByGameStats.awayTeam.goalies=[{playerId:989}];f.landing.summary.scoring[0].goals[0].assists=[{playerId:989}];}],
  ["goal_assist_other_team_goalie_box",f=>{f.game.playerByGameStats.homeTeam.goalies=[{playerId:989}];f.landing.summary.scoring[0].goals[0].assists=[{playerId:989}];}],
  ["goal_assist_goalie_box_ambiguous",f=>{f.game.playerByGameStats.awayTeam.goalies=[{playerId:989}];f.game.playerByGameStats.homeTeam.goalies=[{playerId:989}];f.landing.summary.scoring[0].goals[0].assists=[{playerId:989}];}],
  ["goal_assist_unlisted",f=>{f.landing.summary.scoring[0].goals[0].assists=[{playerId:989}];}]
 ];
 const counts={};
 for(const [detail,mutate] of cases){
  const f=fixture();mutate(f);
  a.throws(()=>P.parse(f.html,f.game,f.landing,f.expected),e=>{
   a.equal(e.message,"nhl_pp_goal_identity_roster");a.equal(e.failureDetail,detail);P.countFailureDetail(counts,e);return true;
  });
 }
 a.deepEqual(counts,Object.fromEntries(cases.map(([d])=>[d,1])));
 P.countFailureDetail(counts,{message:"nhl_pp_goal_identity_roster",failureDetail:"goal_assist_989"});
 a.equal(Object.keys(counts).length,cases.length);
 a.equal(P.parse(fixture().html,fixture().game,fixture().landing,fixture().expected).length,36);
});

t("direct PP rejection retains exact raw triple; next UTC day reparses without another provider request",async()=>{
 const f=fixture(),m=new Map(),arc={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 // The ordinary production failure class is a nonempty SO fifth bucket.
 f.game.periodDescriptor={number:5,periodType:"SO"};f.landing.periodDescriptor={number:5,periodType:"SO"};
 f.game.gameOutcome={lastPeriodType:"SO"};f.landing.gameOutcome={lastPeriodType:"SO"};
 f.game.awayTeam.score=2;f.game.homeTeam.score=1;
 f.landing.summary.scoring=[
  {periodDescriptor:{number:1,periodType:"REG"},goals:f.landing.summary.scoring[0].goals},
  {periodDescriptor:{number:2,periodType:"REG"},goals:[{playerId:101,teamAbbrev:{default:"BBB"},strength:"ev",assists:[]}]},
  {periodDescriptor:{number:3,periodType:"REG"},goals:[]},
  {periodDescriptor:{number:4,periodType:"OT"},goals:[]},
  {periodDescriptor:{number:5,periodType:"SO"},goals:[{playerId:1,teamAbbrev:{default:"AAA"},strength:"pp",assists:[]}]}
 ];
 const store=async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate");};
 const opts={clock:()=>at,store,protectedWindow:()=>false,client:async url=>new Response(url.endsWith("boxscore")?JSON.stringify(f.game):url.endsWith("landing")?JSON.stringify(f.landing):f.html)};
 const x=await C.collect(arc,rp,events,opts);
 const base="morning/nhl-pp-workload-v1/games/"+eventId+"/raw-sources-v1",receipt=m.get(base+"/receipt.json");
 a.equal(x.requests,3);a.equal(x.readbackGames,0);a.ok(receipt);a.equal(x.rawSourceReadbacks,1);a.equal(m.has("morning/nhl-pp-workload-v1/games/"+eventId+"/receipt.json"),false);
 const d=JSON.parse(receipt);
 for(const name of ["event","box","landing"])a.equal(require("crypto").createHash("sha256").update(m.get(base.replace("/raw-sources-v1","")+"/"+name+"-"+d.digests[name])).digest("hex"),d.digests[name]);
 const later="2026-12-21T00:01:00Z";
 a.deepEqual(x.failureProofDetails,{shootout_fifth_single_winner_skater_no_assists_other:1});
 const pre=await C.prewarmRetained(arc,rp,[{...events[0],startAt:"2026-12-21T15:00:00Z"}],{...opts,clock:()=>later});
 a.equal(pre.requests,0);a.equal(pre.readbackGames,0);a.equal(pre.invalidRetainedEvidence,1);
 a.deepEqual(pre.invalidRetainedProofDetails,{shootout_fifth_single_winner_skater_no_assists_other:1});
 a.equal(m.has("morning/nhl-pp-workload-v1/games/"+eventId+"/attempts/"+later.slice(0,10)+".json"),false);
 const y=await C.collect(arc,rp,events,{...opts,clock:()=>later,client:async()=>{throw Error("duplicate_provider_call")}});
 a.equal(y.requests,0);a.equal(y.readbackGames,0);a.equal(y.reusedRawSources,1);a.deepEqual(y.failures,{nhl_pp_shootout_fifth_bucket:1});a.deepEqual(y.failureDetails,{shootout_fifth_goals_nonempty:1});a.deepEqual(y.failureProofDetails,{shootout_fifth_single_winner_skater_no_assists_other:1});
});

t("ordinary PP collector reuses exact retained historical raw triple, but corrupted receipt cannot force source repeat",async()=>{
 const f=fixture(),rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const raw={event:Buffer.from(f.html),box:Buffer.from(JSON.stringify(f.game)),landing:Buffer.from(JSON.stringify(f.landing))},digests=Object.fromEntries(Object.entries(raw).map(([k,b])=>[k,require("crypto").createHash("sha256").update(b).digest("hex")]));
 const base="morning/nhl-power-play-history/v1/sources/"+eventId;
 for(const broken of [false,"bytes","teams","clock"]){
  const m=new Map(Object.entries(raw).map(([k,b])=>[base+"/"+k+"-"+digests[k],b]));
  m.set(base+"/receipt.json",Buffer.from(JSON.stringify({kind:"nhl_pp_history_raw_receipt_v1",gameId:eventId,startAt,clubs:broken==="teams"?["AAA","CCC"]:["AAA","BBB"],observedAt:broken==="clock"?"2026-12-21T00:01:00Z":at,digests})));
  if(broken==="bytes")m.set(base+"/box-"+digests.box,Buffer.from("corrupt"));
  const arc={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};
  const result=await C.collect(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,store:async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate")},client:async()=>{throw Error("duplicate_provider_call")}});
  a.equal(result.requests,0);a.equal(result.readbackGames,broken?0:1);a.equal(result.reusedRawSources,broken?0:1);
  if(broken)a.deepEqual(result.failures,{[broken==="bytes"?"nhl_pp_raw_source_readback":"nhl_pp_raw_source_receipt"]:1});
  else a.equal((await C.read(arc,rp,events,at)).length,36);
 }
});

t("an already claimed historical direct attempt holds ordinary PP source requests without interpreting it as a failure",async()=>{
 const f=fixture(),m=new Map([["morning/nhl-power-play-history/v1/attempts/"+eventId+"/"+at.slice(0,10)+".json",Buffer.from(JSON.stringify({observedAt:at}))]]);
 const arc={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const r=await C.collect(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,store:async()=>{throw Error("unexpected_write")},client:async()=>{throw Error("duplicate_provider_call")}});
 a.equal(r.requests,0);a.equal(r.historicalAttemptHeld,1);a.equal(r.readbackGames,0);a.deepEqual(r.failures,{});
});

function goalieAssistFixture(){
 const f=fixture(),goalie={playerId:501,sweaterNumber:30,name:{default:"G. Keeper"},position:"G",toi:"60:00"};
 f.game.playerByGameStats.awayTeam.goalies=[goalie];
 // Explicit official summary scoring labels and goalie row: all credited
 // assists, positive TOI and strength splits independently reconcile.
 f.html=f.html.replace('Test AAA</td></tr>','Test AAA</td><td>G</td><td>A</td><td>P</td></tr>');
 const row=[30,"G","KEEPER, GOALIE",0,1,1,0,"","","60:00","1","60:00","02:00","00:00","58:00",...Array(10).fill("")];
 f.html=f.html.replace('<tr><td>TEAM TOTALS</td></tr>',"<tr>"+row.map(x=>"<td>"+x+"</td>").join("")+"</tr><tr><td>TEAM TOTALS</td></tr>");
 f.landing.summary.scoring[0].goals[0].assists=[{playerId:501}];
 return f;
}
t("exact official goalie assist is reconciled across all sources without granting goalie a skater workload row",()=>{
 const f=goalieAssistFixture(),r=P.parse(f.html,f.game,f.landing,f.expected);
 a.equal(r.length,36);a.equal(r.some(x=>x.playerId==="501"),false);
 a.equal(r.reduce((s,x)=>s+x.powerPlayPoints,0),1);
 a.equal(r.find(x=>x.playerId==="1").powerPlayPoints,1);
});
t("goalie credit does not erase a verified second skater assist or turn EV goals into PP points",()=>{
 const f=goalieAssistFixture();
 const old='<td>2</td><td>C</td><td>TEST2, PLAYER</td><td>0</td><td></td><td></td><td>0</td><td></td><td></td><td>20:00</td><td>20</td><td>01:00</td><td>00:00</td><td>00:00</td><td>20:00</td>';
 const edited=old.replace('<td>00:00</td><td>00:00</td><td>20:00</td>','<td>02:00</td><td>00:00</td><td>18:00</td>');
 a.ok(f.html.includes(old));f.html=f.html.replace(old,edited);
 f.landing.summary.scoring[0].goals[0].assists.push({playerId:2});
 const r=P.parse(f.html,f.game,f.landing,f.expected);
 a.equal(r.find(x=>x.playerId==="2").powerPlayPoints,1);
 a.equal(r.reduce((s,x)=>s+x.powerPlayPoints,0),2);
 const ev=goalieAssistFixture();
 ev.game.playerByGameStats.awayTeam.forwards[0].powerPlayGoals=0;
 ev.landing.summary.scoring[0].goals[0].strength="ev";
 a.equal(P.parse(ev.html,ev.game,ev.landing,ev.expected).reduce((s,x)=>s+x.powerPlayPoints,0),0);
});
t("goalie assist stays held without exact summary, with conflicting identity, clocks, strength, or total credits",()=>{
 for(const change of [
  f=>{f.html=f.html.replace('<td>G</td><td>A</td><td>P</td>','<td>G</td><td>P</td><td>A</td>');},
  f=>{f.html=f.html.replace('KEEPER, GOALIE','OTHER, GOALIE');},
  f=>{f.game.playerByGameStats.awayTeam.goalies[0].toi="59:00";},
  f=>{f.html=f.html.replace('60:00</td><td>1</td><td>60:00</td><td>02:00</td><td>00:00</td><td>58:00','60:00</td><td>1</td><td>60:00</td><td>00:00</td><td>00:00</td><td>60:00');},
  f=>{f.html=f.html.replace('KEEPER, GOALIE</td><td>0</td><td>1</td><td>1','KEEPER, GOALIE</td><td>0</td><td>2</td><td>2');},
  f=>{f.game.playerByGameStats.homeTeam.goalies=[{...f.game.playerByGameStats.awayTeam.goalies[0]}];},
  f=>{f.game.playerByGameStats.awayTeam.goalies[0].position="D";},
  f=>{f.game.playerByGameStats.awayTeam.goalies[0].sweaterNumber=1;},
  f=>{f.landing.summary.scoring[0].goals[0].assists.push({playerId:501});},
  f=>{f.landing.summary.scoring[0].goals[0].playerId=501;f.landing.summary.scoring[0].goals[0].assists=[];}
 ]){
  const f=goalieAssistFixture();change(f);a.throws(()=>P.parse(f.html,f.game,f.landing,f.expected));
 }
});

t("a same-team goalie scorer requires independently counted exact summary goal and assist credits",()=>{
 const f=goalieAssistFixture();
 f.game.playerByGameStats.awayTeam.forwards[0].powerPlayGoals=0;
 const g=f.landing.summary.scoring[0].goals[0];g.playerId=501;g.assists=[{playerId:1}];g.strength="ev";
 f.html=f.html.replace("KEEPER, GOALIE</td><td>0</td><td>1</td><td>1","KEEPER, GOALIE</td><td>1</td><td>0</td><td>1");
 const r=P.parse(f.html,f.game,f.landing,f.expected);
 a.equal(r.length,36);a.equal(r.some(x=>x.playerId==="501"),false);
 a.equal(r.reduce((s,x)=>s+x.powerPlayPoints,0),0);
 // Contradicting goalie goals, assists or points remain held.
 for(const suffix of ["0</td><td>1</td><td>1","1</td><td>1</td><td>2","2</td><td>0</td><td>2","1</td><td>0</td><td>2"]){
  const q=structuredClone(f);q.html=q.html.replace("KEEPER, GOALIE</td><td>1</td><td>0</td><td>1","KEEPER, GOALIE</td><td>"+suffix);
  a.throws(()=>P.parse(q.html,q.game,q.landing,q.expected));
 }
});

t("archive-only PP prewarm replays exact historical and local raw triples without consuming a claim on invalid or absent evidence",async()=>{
 const f=goalieAssistFixture(),rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))};
 const events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T15:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const localBase="morning/nhl-pp-workload-v1/games/"+eventId;
 const histBase="morning/nhl-power-play-history/v1/sources/"+eventId;
 for(const [local,broken] of [[true,null],[false,null],[true,"bytes"],[false,"scope"],[false,"late"],[true,"parse"],[true,"position"],[true,"claim"],[false,"absent"]]){
  const landing=structuredClone(f.landing);if(broken==="parse")landing.gameState="LIVE";
  const box=structuredClone(f.game);if(broken==="position")box.playerByGameStats.awayTeam.forwards[0].position="D";
  const raw={event:Buffer.from(f.html),box:Buffer.from(JSON.stringify(box)),landing:Buffer.from(JSON.stringify(landing))};
  const digests=Object.fromEntries(Object.entries(raw).map(([k,b])=>[k,require("crypto").createHash("sha256").update(b).digest("hex")]));
  const base=local?localBase:histBase,locator=local?base+"/raw-sources-v1/receipt.json":base+"/receipt.json";
  const m=new Map(Object.entries(raw).map(([k,b])=>[base+"/"+k+"-"+digests[k],b]));
  m.set(locator,Buffer.from(JSON.stringify({kind:local?"nhl_pp_workload_raw_source_v1":"nhl_pp_history_raw_receipt_v1",gameId:eventId,startAt,[local?"teams":"clubs"]:broken==="scope"?["AAA","CCC"]:["AAA","BBB"],observedAt:broken==="late"?"2026-12-21T00:01:00Z":at,digests})));
  if(broken==="bytes")m.set(base+"/box-"+digests.box,Buffer.from("corrupt"));
  if(broken==="absent")m.delete(locator);
  const claim=localBase+"/attempts/"+at.slice(0,10)+".json";
  if(broken==="claim")m.set(claim,Buffer.from("{}"));
  const arc={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};
  const r=await C.prewarmRetained(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,store:async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate")},client:async()=>{throw Error("unexpected_provider_call")}});
  a.equal(r.requests,0);a.equal(r.readbackGames,broken?0:1);
  a.equal(r.reusedRawSources,broken?0:1);
  a.equal(r.invalidRetainedEvidence,broken&&broken!=="claim"&&broken!=="absent"?1:0);
  a.equal(r.noRetainedEvidence,broken==="absent"?1:0);
  const reason=({bytes:"nhl_pp_raw_source_readback",scope:"nhl_pp_raw_source_receipt",late:"nhl_pp_raw_source_receipt",parse:"nhl_pp_final_identity",position:"nhl_pp_sweater_name_identity_position"})[broken];
  a.deepEqual(r.invalidRetainedReasons,reason?{[reason]:1}:{});
  a.deepEqual(r.invalidRetainedDetails,broken==="position"?{position_c_vs_d:1}:{});
  a.equal(m.has(claim),!broken||broken==="claim");
  a.equal(m.has(localBase+"/receipt.json"),!broken);
  if(!broken){
   const receipt=JSON.parse(m.get(localBase+"/receipt.json")),doc=JSON.parse(m.get(localBase+"/"+receipt.digest+".json"));
   a.equal(doc.sourceEvidence.kind,local?"nhl_pp_workload_raw_source_v1":"nhl_pp_history_raw_receipt_v1");
   a.equal(doc.rows.length,36);
   a.equal((await C.read(arc,rp,events,"2026-12-21T10:00:00Z")).length,36);
  }
 }
});

t("historical in-flight hold preserves local claim for a later same-UTC-day verified raw receipt",async()=>{
 const f=fixture(),history="morning/nhl-power-play-history/v1",base=history+"/sources/"+eventId,k="morning/nhl-pp-workload-v1/games/"+eventId;
 const marker=history+"/attempts/"+eventId+"/"+at.slice(0,10)+".json",claim=k+"/attempts/"+at.slice(0,10)+".json",m=new Map([[marker,Buffer.from("{}")]]);
 const arc={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));return true;}};
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const opts={clock:()=>at,protectedWindow:()=>false,store:async(a,k,b)=>{if(!await a.putIfAbsent(k,b))throw Error("duplicate")},client:async()=>{throw Error("duplicate_provider_call")}};
 const first=await C.collect(arc,rp,events,opts);a.equal(first.historicalAttemptHeld,1);a.equal(first.requests,0);a.equal(m.has(claim),false);a.equal(m.has(marker),true);
 const raw={event:Buffer.from(f.html),box:Buffer.from(JSON.stringify(f.game)),landing:Buffer.from(JSON.stringify(f.landing))},digests=Object.fromEntries(Object.entries(raw).map(([n,b])=>[n,require("crypto").createHash("sha256").update(b).digest("hex")]));
 for(const [name,b] of Object.entries(raw))m.set(base+"/"+name+"-"+digests[name],b);
 m.set(base+"/receipt.json",Buffer.from(JSON.stringify({kind:"nhl_pp_history_raw_receipt_v1",gameId:eventId,startAt,clubs:["AAA","BBB"],observedAt:at,digests})));
 const next=await C.collect(arc,rp,events,opts);a.equal(next.requests,0);a.equal(next.reusedRawSources,1);a.equal(next.rows,36);a.equal(m.has(claim),true);a.equal(m.has(marker),true);
 a.equal((await C.read(arc,rp,events,at)).length,36);
 a.equal((await C.collect(arc,rp,events,opts)).readbackGames,0);
});

t("historical preflight is bounded and rotates the tail while preserving newest priority and all existing claims",async()=>{
 const f=fixture(),history="morning/nhl-power-play-history/v1",k="morning/nhl-pp-workload-v1/games/",ids=Array.from({length:30},(_,i)=>String(2026020567+i)),m=new Map(),seen=[];
 for(const id of ids)m.set(history+"/attempts/"+id+"/"+at.slice(0,10)+".json",Buffer.from("{}"));
 const arc={read:async key=>{if(key.startsWith(history+"/attempts/"))seen.push(key);return m.get(key)??null;},putIfAbsent:async()=>{throw Error("unexpected_claim")}};
 const rp={packetSha256:h,readbackAt:at,rows:ids.flatMap((id,i)=>f.expected.roster.map(x=>({...x,eventId:id,startAt:new Date(Date.parse(startAt)-i*3600000).toISOString(),opponent:x.team==="AAA"?"BBB":"AAA"})))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const run=clock=>C.collect(arc,rp,events,{clock:()=>clock,maxGames:2,protectedWindow:()=>false,store:async()=>{throw Error("unexpected_write")},client:async()=>{throw Error("duplicate_provider_call")}});
 const x=await run(at),first=seen.splice(0);a.equal(x.requests,0);a.equal(x.historicalPreflightProbes,6);a.equal(x.historicalAttemptHeld,6);a.equal(m.size,30);
 const y=await run("2026-12-20T23:00:00Z");a.equal(y.requests,0);a.equal(y.historicalPreflightProbes,6);a.equal(y.historicalAttemptHeld,6);
 a.deepEqual(first.slice(0,2),seen.slice(0,2));a.notDeepEqual(first.slice(2),seen.slice(2));a.equal(m.size,30);
});

t("historical marker appearing after local claim still blocks new provider requests",async()=>{
 const f=fixture(),marker="morning/nhl-power-play-history/v1/attempts/"+eventId+"/"+at.slice(0,10)+".json",m=new Map();
 const arc={read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>{if(m.has(k))return false;m.set(k,Buffer.from(b));m.set(marker,Buffer.from("{}"));return true;}};
 const rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const r=await C.collect(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,store:async()=>{throw Error("unexpected_write")},client:async()=>{throw Error("duplicate_provider_call")}});
 a.equal(r.historicalAttemptHeld,1);a.equal(r.requests,0);a.equal(r.readbackGames,0);a.equal(m.size,2);
});

t("same-team goalie rejection emits a bounded proof stage without changing the roster hold",()=>{
 const cases=[
  ["goalie_summary_scoring_columns",f=>{f.html=f.html.replace('<td>G</td><td>A</td><td>P</td>','<td>G</td><td>P</td><td>A</td>');}],
  ["goalie_summary_name",f=>{f.html=f.html.replace('KEEPER, GOALIE','OTHER, GOALIE');}],
  ["goalie_summary_total_mismatch",f=>{f.game.playerByGameStats.awayTeam.goalies[0].toi="59:00";}],
  ["goalie_summary_strength_zero",f=>{f.html=f.html.replace('60:00</td><td>1</td><td>60:00</td><td>02:00</td><td>00:00</td><td>58:00','60:00</td><td>1</td><td>60:00</td><td>00:00</td><td>00:00</td><td>60:00');}],
  ["goalie_box_position",f=>{f.game.playerByGameStats.awayTeam.goalies[0].position="D";}],
  ["goalie_summary_sweater_position",f=>{f.game.playerByGameStats.awayTeam.goalies[0].sweaterNumber=1;}],
  ["goalie_box_clock_missing",f=>{f.game.playerByGameStats.awayTeam.goalies[0].toi=null;}]
 ];
 const details={},proof={};
 for(const [reason,mutate] of cases){
  const f=goalieAssistFixture();mutate(f);
  a.throws(()=>P.parse(f.html,f.game,f.landing,f.expected),e=>{
   a.equal(e.message,"nhl_pp_goal_identity_roster");a.equal(e.failureDetail,"goal_assist_same_team_goalie_box");
   a.equal(e.proofDetail,reason);P.countFailureDetail(details,e,proof);return true;
  });
 }
 a.deepEqual(details,{goal_assist_same_team_goalie_box:cases.length});
 a.deepEqual(proof,Object.fromEntries(cases.map(([name])=>[name,1])));
 P.countFailureDetail(details,{message:"nhl_pp_goal_identity_roster",failureDetail:"goal_assist_same_team_goalie_box",proofDetail:"private_player"},proof);
 a.equal(Object.keys(proof).length,cases.length);
});

t("nonempty fifth SO bucket remains held with a fixed shape diagnostic",()=>{
 function shootout(){
  const f=fixture();
  f.game.periodDescriptor={number:5,periodType:"SO"};f.landing.periodDescriptor={number:5,periodType:"SO"};
  f.game.awayTeam.score=2;f.game.homeTeam.score=1;
  const first=f.landing.summary.scoring[0].goals;
  f.landing.summary.scoring=[
   {periodDescriptor:{number:1,periodType:"REG"},goals:first},
   {periodDescriptor:{number:2,periodType:"REG"},goals:[{playerId:101,teamAbbrev:{default:"BBB"},strength:"ev",assists:[]}]},
   {periodDescriptor:{number:3,periodType:"REG"},goals:[]},
   {periodDescriptor:{number:4,periodType:"OT"},goals:[]},
   {periodDescriptor:{number:5,periodType:"SO"},goals:[{playerId:1,teamAbbrev:{default:"AAA"},strength:"so",assists:[]}]}
  ];
  return f;
 }
 for(const [reason,change] of [
  ["shootout_fifth_single_winner_skater_no_assists_so",()=>{}],
  ["shootout_fifth_single_winner_skater_no_assists_missing",g=>{delete g[0].strength;}],
  ["shootout_fifth_ev_marker_summary_columns",g=>{g[0].strength="ev";}],
  ["shootout_fifth_single_winner_skater_no_assists_other",g=>{g[0].strength="raw";}],
  ["shootout_fifth_single_assists_present",g=>{g[0].assists=[{playerId:2}];}],
  ["shootout_fifth_single_assists_missing",g=>{delete g[0].assists;}],
  ["shootout_fifth_single_team_not_final_winner",g=>{g[0].teamAbbrev.default="BBB";g[0].playerId=101;}],
  ["shootout_fifth_single_skater_unverified",g=>{g[0].playerId=999;}],
  ["shootout_fifth_multiple_rows",g=>{g.push({...g[0]});}],
  ["shootout_fifth_single_row_invalid",g=>{g[0]=null;}]
 ]){
  const f=shootout(),details={},proof={};change(f.landing.summary.scoring[4].goals);
  a.throws(()=>P.parse(f.html,f.game,f.landing,f.expected),e=>{
    a.equal(e.message,"nhl_pp_shootout_fifth_bucket");a.equal(e.failureDetail,"shootout_fifth_goals_nonempty");
    P.countFailureDetail(details,e,proof);return true;
  });
  a.deepEqual(details,{shootout_fifth_goals_nonempty:1});a.deepEqual(proof,{[reason]:1});
 }
});


function markerFixture(){
 const f=fixture();f.game.periodDescriptor={number:5,periodType:"SO"};f.landing.periodDescriptor={number:5,periodType:"SO"};f.game.gameOutcome={lastPeriodType:"SO"};f.landing.gameOutcome={lastPeriodType:"SO"};f.game.awayTeam.score=2;f.game.homeTeam.score=1;
 const first=f.landing.summary.scoring[0].goals;f.landing.summary.scoring=[{periodDescriptor:{number:1,periodType:"REG"},goals:first},{periodDescriptor:{number:2,periodType:"REG"},goals:[{playerId:101,teamAbbrev:{default:"BBB"},strength:"ev",assists:[]}]},{periodDescriptor:{number:3,periodType:"REG"},goals:[]},{periodDescriptor:{number:4,periodType:"OT"},goals:[]},{periodDescriptor:{number:5,periodType:"SO"},goals:[{playerId:2,teamAbbrev:{default:"AAA"},strength:"ev",assists:[]}]}];
 f.html=f.html.replace(/(class="(?:visitor|home)sectionheading">Test (?:AAA|BBB)<\/td>)/g,'$1<td>G</td><td>A</td><td>P</td>');
 let i=0;f.html=f.html.replace(/(<td>TEST\d+, PLAYER<\/td>)<td>\d<\/td><td><\/td><td><\/td>/g,(_m,head)=>{const g=i++%18===0?1:0;return head+'<td>'+g+'</td><td>0</td><td>'+g+'</td>';});
 for(const side of ["away","home"])for(const r of [...f.game.playerByGameStats[side+"Team"].forwards,...f.game.playerByGameStats[side+"Team"].defense]){r.goals=r.playerId%100===1?1:0;r.assists=0;r.points=r.goals;}
 return f;
}
t("explicit EV SO winner marker requires complete independently reconciled ordinary box and summary G/A/P",()=>{
const f=markerFixture();const result=P.parse(f.html,f.game,f.landing,f.expected);a.equal(result.length,36);a.equal(result.find(x=>x.playerId==="2").powerPlayPoints,0);a.equal(result.reduce((sum,x)=>sum+x.powerPlayPoints,0),1);
for(const bad of [f=>{f.game.playerByGameStats.awayTeam.forwards[1].goals=1},f=>{f.landing.summary.scoring[4].goals[0].assists=[{playerId:3}]},f=>{f.landing.summary.scoring[4].goals[0].teamAbbrev.default="BBB"},f=>{f.html=f.html.replace("<td>G</td><td>A</td><td>P</td>","")},f=>{f.landing.summary.scoring[1].goals=[]}]){const q=markerFixture();bad(q);a.throws(()=>P.parse(q.html,q.game,q.landing,q.expected));}


});


t("post-marker G/A/P proof failures stay held with exact bounded substage",()=>{
 const cases=[
  ["shootout_fifth_ev_marker_summary_columns",f=>{f.html=f.html.replace("<td>G</td><td>A</td><td>P</td>","");}],
  ["shootout_fifth_ev_marker_summary_credit_blank",f=>{f.html=f.html.replace("TEST1, PLAYER</td><td>1</td><td>0</td><td>1","TEST1, PLAYER</td><td></td><td>0</td><td>1");}],
  ["shootout_fifth_ev_marker_summary_credit_invalid",f=>{f.html=f.html.replace("TEST2, PLAYER</td><td>0</td><td>0</td><td>0","TEST2, PLAYER</td><td>--</td><td>0</td><td>0");}],
  ["shootout_fifth_ev_marker_summary_credit_mismatch",f=>{f.html=f.html.replace("TEST2, PLAYER</td><td>0</td><td>0</td><td>0","TEST2, PLAYER</td><td>1</td><td>0</td><td>1");}],
  ["shootout_fifth_ev_marker_box_credit_invalid",f=>{delete f.game.playerByGameStats.awayTeam.forwards[1].goals;}],
  ["shootout_fifth_ev_marker_box_credit_mismatch",f=>{f.game.playerByGameStats.awayTeam.forwards[1].goals=1;}]
 ];
 const proof={},details={};
 for(const [reason,mutate] of cases){
  const f=markerFixture();mutate(f);
  a.throws(()=>P.parse(f.html,f.game,f.landing,f.expected),e=>{
   a.equal(e.message,"nhl_pp_shootout_fifth_bucket");a.equal(e.failureDetail,"shootout_fifth_goals_nonempty");
   a.equal(e.proofDetail,reason);P.countFailureDetail(details,e,proof);return true;
  });
 }
 a.deepEqual(details,{shootout_fifth_goals_nonempty:cases.length});
 a.deepEqual(proof,Object.fromEntries(cases.map(([name])=>[name,1])));
 P.countFailureDetail(details,{message:"nhl_pp_shootout_fifth_bucket",failureDetail:"shootout_fifth_goals_nonempty",proofDetail:"untrusted_source"},proof);
 a.equal(Object.keys(proof).length,cases.length);
 const f=markerFixture();a.equal(P.parse(f.html,f.game,f.landing,f.expected).length,36);
});
t("explicit goalie credit distinguishes blank from invalid cells without accepting either",()=>{
 const cases=[
  ["goalie_summary_credit_all_blank","</td><td></td><td></td><td>"],
  ["goalie_blank_goal_summary_credit_blank","</td><td>1</td><td>1</td><td>"],
  ["goalie_summary_credit_invalid","--</td><td>1</td><td>1</td><td>"]
 ];
 const proof={},details={};
 for(const [reason,replace] of cases){
  const f=goalieAssistFixture();f.html=f.html.replace("KEEPER, GOALIE</td><td>0</td><td>1</td><td>1</td><td>","KEEPER, GOALIE</td><td>"+replace);
  // The source mutation must be exactly the goalie G/A/P cells.
  a.notEqual(f.html,goalieAssistFixture().html);
  a.throws(()=>P.parse(f.html,f.game,f.landing,f.expected),e=>{
   a.equal(e.message,"nhl_pp_goal_identity_roster");a.equal(e.failureDetail,"goal_assist_same_team_goalie_box");
   a.equal(e.proofDetail,reason);P.countFailureDetail(details,e,proof);return true;
  });
 }
 a.deepEqual(proof,Object.fromEntries(cases.map(([name])=>[name,1])));
 const f=goalieAssistFixture();a.equal(P.parse(f.html,f.game,f.landing,f.expected).length,36);
});

t("shootout marker blank zero-credit cells require explicit matching official box and ordinary scoring proof",()=>{
 const f=markerFixture(),expected=P.parse(f.html,f.game,f.landing,f.expected);
 // Event Summary can omit zero credit cells. They never supply a count:
 // the independently explicit box and complete ordinary goals list do.
 f.html=f.html.replace(/(<td>TEST\d+, PLAYER<\/td>)<td>0<\/td><td>0<\/td><td>0<\/td>/g,"$1<td></td><td></td><td></td>")
  .replace(/(<td>TEST1, PLAYER<\/td><td>1<\/td>)<td>0<\/td>(<td>1<\/td>)/g,"$1<td></td>$2");
 a.deepEqual(P.parse(f.html,f.game,f.landing,f.expected),expected);
 for(const mutate of [
  q=>{delete q.game.playerByGameStats.awayTeam.forwards[1].goals;},
  q=>{q.game.playerByGameStats.awayTeam.forwards[1].assists=1;},
  q=>{q.html=q.html.replace("TEST1, PLAYER</td><td>1</td><td></td><td>1","TEST1, PLAYER</td><td></td><td></td><td>1");},
  q=>{q.html=q.html.replace("TEST1, PLAYER</td><td>1</td><td></td><td>1","TEST1, PLAYER</td><td>1</td><td></td><td></td>");},
  q=>{q.html=q.html.replace("TEST2, PLAYER</td><td></td><td></td><td></td>","TEST2, PLAYER</td><td>--</td><td></td><td></td>");},
  q=>{q.landing.summary.scoring[0].goals[0].assists=[{playerId:2}];},
  q=>{q.landing.summary.scoring[1].goals=[];},
  q=>{q.game.playerByGameStats.awayTeam.forwards[1].goals=null;},
 ]){const q=structuredClone(f);mutate(q);a.throws(()=>P.parse(q.html,q.game,q.landing,q.expected));}
});

t("shootout marker still requires each positive assist and point explicitly in Event Summary",()=>{
 const f=markerFixture(),p=f.game.playerByGameStats.awayTeam.forwards[1];
 f.landing.summary.scoring[0].goals[0].assists=[{playerId:2}];f.landing.summary.scoring[0].goals[0].strength="ev";f.game.playerByGameStats.awayTeam.forwards[0].powerPlayGoals=0;p.assists=1;p.points=1;
 f.html=f.html.replace("TEST2, PLAYER</td><td>0</td><td>0</td><td>0","TEST2, PLAYER</td><td></td><td>1</td><td>1");
 const r=P.parse(f.html,f.game,f.landing,f.expected);
 a.equal(r.find(x=>x.playerId==="2").powerPlayPoints,0);
 for(const replacement of ["TEST2, PLAYER</td><td></td><td></td><td>1","TEST2, PLAYER</td><td></td><td>1</td><td></td>"]){
  const q=structuredClone(f);q.html=q.html.replace("TEST2, PLAYER</td><td></td><td>1</td><td>1",replacement);
  a.throws(()=>P.parse(q.html,q.game,q.landing,q.expected),e=>e.proofDetail==="shootout_fifth_ev_marker_summary_credit_blank");
 }
});

function goalieBlankGoalFixture(){
 const f=goalieAssistFixture();
 f.html=f.html.replace('Test BBB</td></tr>','Test BBB</td><td>G</td><td>A</td><td>P</td></tr>');
 // All skater credits explicitly recorded in the independent box and the
 // Event Summary; only zero summary cells may be omitted.
 let i=0;
 f.html=f.html.replace(/(<td>TEST\d+, PLAYER<\/td>)<td>\d<\/td><td><\/td><td><\/td>/g,(_m,head)=>{
  const g=i++===0?1:0;return head+'<td>'+(g||'')+'</td><td></td><td>'+(g||'')+'</td>';
 });
 a.equal(i,36);
 for(const side of ["away","home"])for(const p of [...f.game.playerByGameStats[side+"Team"].forwards,...f.game.playerByGameStats[side+"Team"].defense]){
  p.goals=p.playerId===1?1:0;p.assists=0;p.points=p.goals;
 }
 f.html=f.html.replace("KEEPER, GOALIE</td><td>0</td><td>1</td><td>1","KEEPER, GOALIE</td><td></td><td>1</td><td>1");
 return f;
}
t("an omitted goalie goal cell is uniquely proved zero by explicit positive equal assists and points plus all skater and final-score credit reconciliation",()=>{
 const f=goalieBlankGoalFixture(),rows=P.parse(f.html,f.game,f.landing,f.expected);
 a.equal(rows.length,36);a.equal(rows.some(x=>x.playerId==="501"),false);
 a.equal(rows.reduce((sum,x)=>sum+x.powerPlayPoints,0),1);
});
t("the narrow goalie omission proof fails closed on missing positive credit or conflicting box, summary, ordinary credits, and TOI",()=>{
 for(const change of [
  f=>{f.html=f.html.replace("KEEPER, GOALIE</td><td></td><td>1</td><td>1","KEEPER, GOALIE</td><td></td><td></td><td>1");},
  f=>{f.html=f.html.replace("KEEPER, GOALIE</td><td></td><td>1</td><td>1","KEEPER, GOALIE</td><td></td><td>1</td><td></td>");},
  f=>{f.html=f.html.replace("KEEPER, GOALIE</td><td></td><td>1</td><td>1","KEEPER, GOALIE</td><td></td><td>1</td><td>2");},
  f=>{f.game.playerByGameStats.awayTeam.goalies[0].goals=1;},
  f=>{f.game.playerByGameStats.awayTeam.goalies[0].assists=null;},
  f=>{delete f.game.playerByGameStats.awayTeam.forwards[0].goals;},
  f=>{f.game.playerByGameStats.homeTeam.forwards[0].assists=1;},
  f=>{f.html=f.html.replace("TEST1, PLAYER</td><td>1</td><td></td><td>1","TEST1, PLAYER</td><td></td><td></td><td>1");},
  f=>{f.landing.summary.scoring[0].goals[0].assists.push({playerId:2});},
  f=>{f.game.awayTeam.score=2;},
  f=>{f.game.playerByGameStats.awayTeam.goalies[0].toi="59:00";},
 ]){const f=goalieBlankGoalFixture();change(f);a.throws(()=>P.parse(f.html,f.game,f.landing,f.expected));}
});

t("retained blank-goal assist proof reparses all source bytes without a provider request or goalie workload row",async()=>{
 for(const broken of [false,true]){
  const f=goalieBlankGoalFixture(),rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))};
  const events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T15:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
  if(broken)delete f.game.playerByGameStats.awayTeam.forwards[0].goals;
  const raw={event:Buffer.from(f.html),box:Buffer.from(JSON.stringify(f.game)),landing:Buffer.from(JSON.stringify(f.landing))},base="morning/nhl-power-play-history/v1/sources/"+eventId,k="morning/nhl-pp-workload-v1/games/"+eventId;
  const digests=Object.fromEntries(Object.entries(raw).map(([n,b])=>[n,require("node:crypto").createHash("sha256").update(b).digest("hex")]));
  const m=new Map(Object.entries(raw).map(([n,b])=>[base+"/"+n+"-"+digests[n],b]));
  m.set(base+"/receipt.json",Buffer.from(JSON.stringify({kind:"nhl_pp_history_raw_receipt_v1",gameId:eventId,startAt,clubs:["AAA","BBB"],observedAt:at,digests})));
  const arc={read:async key=>m.get(key)??null,putIfAbsent:async(key,b)=>{if(m.has(key))return false;m.set(key,Buffer.from(b));return true;}};
  const out=await C.prewarmRetained(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,store:async(a,key,b)=>{if(!await a.putIfAbsent(key,b))throw Error("duplicate")},client:async()=>{throw Error("unexpected_provider_call")}});
  a.equal(out.requests,0);a.equal(out.paidRequests,0);a.equal(out.readbackGames,broken?0:1);a.equal(m.has(k+"/receipt.json"),!broken);
  if(broken){
   a.deepEqual(out.invalidRetainedReasons,{nhl_pp_goal_identity_roster:1});
   a.deepEqual(out.invalidRetainedProofDetails,{goalie_blank_goal_box_credit_invalid:1});
   a.equal(m.has(k+"/attempts/"+at.slice(0,10)+".json"),false);
  }else{
   const rows=await C.read(arc,rp,events,"2026-12-21T10:00:00Z");
   a.equal(rows.length,36);a.equal(rows.some(x=>x.playerId==="501"),false);a.equal(rows.reduce((sum,x)=>sum+x.value,0),1);
   a.equal((await C.prewarmRetained(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,client:async()=>{throw Error("duplicate_provider_call")}})).readbackGames,0);
  }
 }
});

t("ordinary PP selection distinguishes retained marker, immutable daily claim and claim race without treating any as fresh readback",async()=>{
 const f=fixture(),ids=[eventId,"2026020568","2026020569"],prefix="morning/nhl-pp-workload-v1/games/";
 const claim=id=>prefix+id+"/attempts/"+at.slice(0,10)+".json";
 const m=new Map([[prefix+ids[0]+"/receipt.json",Buffer.from("{}")],[claim(ids[1]),Buffer.from("{}")]]);let races=0;
 const arc={read:async k=>m.get(k)??null,putIfAbsent:async k=>{a.equal(k,claim(ids[2]));races++;return false;}};
 const rp={packetSha256:h,readbackAt:at,rows:ids.flatMap((id,i)=>f.expected.roster.map(x=>({...x,eventId:id,startAt:new Date(Date.parse(startAt)-i*3600000).toISOString(),opponent:x.team==="AAA"?"BBB":"AAA"})))},events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T01:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
 const out=await C.collect(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,store:async()=>{throw Error("unexpected_write")},client:async()=>{throw Error("unexpected_source_call")}});
 a.equal(out.eligibleGames,3);a.equal(out.inspectedCandidates,3);a.equal(out.skippedExistingReceiptMarker,1);a.equal(out.skippedExistingDailyClaim,1);a.equal(out.claimConflicts,1);a.equal(out.newClaims,0);
 a.equal(out.historicalPreflightProbes,1);a.equal(out.readbackGames,0);a.equal(out.rows,0);a.equal(out.requests,0);a.equal(out.paidRequests,0);a.equal(races,1);a.equal(m.size,2);
});

function goalieBlankAssistFixture(){
 const f=goalieBlankGoalFixture();
 f.html=f.html.replace("KEEPER, GOALIE</td><td></td><td>1</td><td>1","KEEPER, GOALIE</td><td>1</td><td></td><td>1");
 f.html=f.html.replace("TEST1, PLAYER</td><td>1</td><td></td><td>1","TEST1, PLAYER</td><td></td><td></td><td></td>");
 Object.assign(f.game.playerByGameStats.awayTeam.forwards[0],{goals:0,points:0,powerPlayGoals:0});
 Object.assign(f.landing.summary.scoring[0].goals[0],{playerId:501,assists:[],strength:"pp"});
 return f;
}
t("an omitted goalie assist cell reconciles only with explicit positive equal goals and points plus all independent skater and final-credit proof",()=>{
 const f=goalieBlankAssistFixture(),rows=P.parse(f.html,f.game,f.landing,f.expected);
 a.equal(rows.length,36);a.equal(rows.some(x=>x.playerId==="501"),false);
 a.equal(rows.reduce((sum,x)=>sum+x.powerPlayPoints,0),0);
 for(const change of [
  q=>{q.html=q.html.replace("KEEPER, GOALIE</td><td>1</td><td></td><td>1","KEEPER, GOALIE</td><td>1</td><td></td><td></td>");},
  q=>{q.html=q.html.replace("KEEPER, GOALIE</td><td>1</td><td></td><td>1","KEEPER, GOALIE</td><td>1</td><td></td><td>2");},
  q=>{q.game.playerByGameStats.awayTeam.goalies[0].assists=1;},
  q=>{q.game.playerByGameStats.awayTeam.goalies[0].goals=null;},
  q=>{delete q.game.playerByGameStats.awayTeam.forwards[0].goals;},
  q=>{q.game.playerByGameStats.awayTeam.forwards[0].goals=1;},
  q=>{q.landing.summary.scoring[0].goals[0].assists=[{playerId:1}];},
  q=>{q.game.playerByGameStats.awayTeam.goalies[0].toi="59:00";},
  q=>{q.game.awayTeam.score=2;},
 ]){const q=goalieBlankAssistFixture();change(q);a.throws(()=>P.parse(q.html,q.game,q.landing,q.expected));}
});
t("goalie credit and clock failures identify the precise bounded missing or malformed field, never the raw value",()=>{
 const clockPrefix="60:00</td><td>1</td><td>60:00</td><td>02:00</td><td>00:00</td><td>58:00";
 const clockSuffix=f=>f.html.includes(clockPrefix);
 const cases=[
  ["goalie_blank_total_strength_mismatch",f=>{f.html=f.html.replace(clockPrefix,clockPrefix.replace(/^60:00/,"").replace("58:00","57:59"));}],
  ["goalie_summary_clock_pp_invalid",f=>{f.html=f.html.replace(clockPrefix,clockPrefix.replace("02:00","source-private-value"));}],
  ["goalie_summary_clock_sh_blank",f=>{f.html=f.html.replace(clockPrefix,clockPrefix.replace("00:00</td><td>58:00","</td><td>58:00"));}],
  ["goalie_summary_clock_ev_invalid",f=>{f.html=f.html.replace(clockPrefix,clockPrefix.replace("58:00","58:99"));}],
  ["goalie_box_clock_missing",f=>{delete f.game.playerByGameStats.awayTeam.goalies[0].toi;}],
  ["goalie_box_clock_invalid",f=>{f.game.playerByGameStats.awayTeam.goalies[0].toi="not-a-clock";}],
  ["goalie_summary_credit_blank_points",f=>{f.html=f.html.replace("KEEPER, GOALIE</td><td>0</td><td>1</td><td>1","KEEPER, GOALIE</td><td>0</td><td>1</td><td>");}],
  ["goalie_summary_credit_blank_multiple",f=>{f.html=f.html.replace("KEEPER, GOALIE</td><td>0</td><td>1</td><td>1","KEEPER, GOALIE</td><td>0</td><td></td><td>");}]
 ];
 const proof={},detail={};
 for(const [reason,mutate] of cases){const f=goalieAssistFixture();a.ok(clockSuffix(f));mutate(f);a.throws(()=>P.parse(f.html,f.game,f.landing,f.expected),e=>{a.equal(e.message,"nhl_pp_goal_identity_roster");a.equal(e.proofDetail,reason);P.countFailureDetail(detail,e,proof);return true;});}
 a.deepEqual(proof,Object.fromEntries(cases.map(([name])=>[name,1])));
 P.countFailureDetail(detail,{message:"nhl_pp_goal_identity_roster",failureDetail:"goal_assist_same_team_goalie_box",proofDetail:"goalie_summary_clock_pp_source-private-value"},proof);
 a.equal(Object.keys(proof).length,cases.length);
});

t("retained omitted goalie assist proof verifies all bytes and remains request-free without a goalie skater row",async()=>{
 for(const broken of [false,true]){
  const f=goalieBlankAssistFixture(),rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))};
  const events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T15:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
  if(broken)delete f.game.playerByGameStats.awayTeam.forwards[0].goals;
  const raw={event:Buffer.from(f.html),box:Buffer.from(JSON.stringify(f.game)),landing:Buffer.from(JSON.stringify(f.landing))},base="morning/nhl-power-play-history/v1/sources/"+eventId,k="morning/nhl-pp-workload-v1/games/"+eventId;
  const digests=Object.fromEntries(Object.entries(raw).map(([n,b])=>[n,require("node:crypto").createHash("sha256").update(b).digest("hex")]));
  const m=new Map(Object.entries(raw).map(([n,b])=>[base+"/"+n+"-"+digests[n],b]));
  m.set(base+"/receipt.json",Buffer.from(JSON.stringify({kind:"nhl_pp_history_raw_receipt_v1",gameId:eventId,startAt,clubs:["AAA","BBB"],observedAt:at,digests})));
  const arc={read:async key=>m.get(key)??null,putIfAbsent:async(key,b)=>{if(m.has(key))return false;m.set(key,Buffer.from(b));return true;}};
  const out=await C.prewarmRetained(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,store:async(a,key,b)=>{if(!await a.putIfAbsent(key,b))throw Error("duplicate")},client:async()=>{throw Error("unexpected_provider_call")}});
  a.equal(out.requests,0);a.equal(out.paidRequests,0);a.equal(out.readbackGames,broken?0:1);a.equal(m.has(k+"/receipt.json"),!broken);
  if(broken){
   a.deepEqual(out.invalidRetainedReasons,{nhl_pp_goal_identity_roster:1});
   a.deepEqual(out.invalidRetainedProofDetails,{goalie_blank_assist_box_credit_invalid:1});
   a.equal(m.has(k+"/attempts/"+at.slice(0,10)+".json"),false);
  }else{
   const rows=await C.read(arc,rp,events,"2026-12-21T10:00:00Z");
   a.equal(rows.length,36);a.equal(rows.some(x=>x.playerId==="501"),false);a.equal(rows.reduce((sum,x)=>sum+x.value,0),0);
   a.equal((await C.prewarmRetained(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,client:async()=>{throw Error("duplicate_provider_call")}})).readbackGames,0);
  }
 }
});

t("goalie scorer blank summary total requires all three explicit strength clocks to equal positive independent box TOI and all ordinary credits",()=>{
 const clockPrefix="60:00</td><td>1</td><td>60:00</td><td>02:00</td><td>00:00</td><td>58:00";
 const missingTotal=f=>{a.ok(f.html.includes(clockPrefix));f.html=f.html.replace(clockPrefix,clockPrefix.replace(/^60:00/,""));return f;};
 const explicit=()=>{const f=missingTotal(goalieBlankAssistFixture());f.html=f.html.replace("KEEPER, GOALIE</td><td>1</td><td></td><td>1","KEEPER, GOALIE</td><td>1</td><td>0</td><td>1");return f;};
 const e=explicit();a.equal(P.parse(e.html,e.game,e.landing,e.expected).length,36);
 delete e.game.playerByGameStats.awayTeam.forwards[0].points;
 a.throws(()=>P.parse(e.html,e.game,e.landing,e.expected),err=>err.proofDetail==="goalie_blank_total_box_credit_invalid");
 const f=missingTotal(goalieBlankAssistFixture()),rows=P.parse(f.html,f.game,f.landing,f.expected);
 a.equal(rows.length,36);a.equal(rows.some(x=>x.playerId==="501"),false);a.equal(rows.reduce((sum,x)=>sum+x.powerPlayPoints,0),0);
 for(const change of [
  q=>{q.game.playerByGameStats.awayTeam.goalies[0].toi="59:59";},
  q=>{delete q.game.playerByGameStats.awayTeam.goalies[0].toi;},
  q=>{q.game.playerByGameStats.awayTeam.goalies[0].toi="00:00";},
  q=>{q.html=q.html.replace("02:00</td><td>00:00</td><td>58:00","</td><td>00:00</td><td>58:00");},
  q=>{q.html=q.html.replace("02:00</td><td>00:00</td><td>58:00","02:00</td><td></td><td>58:00");},
  q=>{q.html=q.html.replace("02:00</td><td>00:00</td><td>58:00","02:00</td><td>00:00</td><td>");},
  q=>{q.html=q.html.replace("KEEPER, GOALIE","OTHER, GOALIE");},
  q=>{q.game.playerByGameStats.awayTeam.goalies[0].assists=1;},
  q=>{delete q.game.playerByGameStats.awayTeam.forwards[0].points;},
  q=>{q.game.awayTeam.score=2;}
 ]){const q=missingTotal(goalieBlankAssistFixture());change(q);a.throws(()=>P.parse(q.html,q.game,q.landing,q.expected));}
});

function assistingGoalieBlankTotalFixture({explicitGoal=false}={}){
 const f=goalieBlankGoalFixture();
 const clockPrefix="60:00</td><td>1</td><td>60:00</td><td>02:00</td><td>00:00</td><td>58:00";
 a.ok(f.html.includes(clockPrefix));f.html=f.html.replace(clockPrefix,clockPrefix.replace(/^60:00/,""));
 if(explicitGoal)f.html=f.html.replace("KEEPER, GOALIE</td><td></td><td>1</td><td>1","KEEPER, GOALIE</td><td>0</td><td>1</td><td>1");
 return f;
}
t("assisting goalie blank total is redundant only with exact explicit strength clocks and independently reconciled ordinary credits",()=>{
 for(const explicitGoal of [false,true]){
  const f=assistingGoalieBlankTotalFixture({explicitGoal}),r=P.parse(f.html,f.game,f.landing,f.expected);
  a.equal(r.length,36);a.equal(r.some(x=>x.playerId==="501"),false);a.equal(r.reduce((sum,x)=>sum+x.powerPlayPoints,0),1);
  for(const mutate of [
   q=>{q.game.playerByGameStats.awayTeam.goalies[0].toi="59:59"},
   q=>{delete q.game.playerByGameStats.awayTeam.goalies[0].toi},
   q=>{q.game.playerByGameStats.awayTeam.goalies[0].toi="00:00"},
   q=>{q.html=q.html.replace("02:00</td><td>00:00</td><td>58:00","02:00</td><td></td><td>58:00")},
   q=>{q.html=q.html.replace("02:00</td><td>00:00</td><td>58:00","02:00</td><td>00:00</td><td>57:59")},
   q=>{q.html=q.html.replace("KEEPER, GOALIE","OTHER, GOALIE")},
   q=>{q.game.playerByGameStats.awayTeam.goalies[0].goals=1},
   q=>{delete q.game.playerByGameStats.awayTeam.forwards[0].points},
   q=>{q.game.playerByGameStats.homeTeam.forwards[0].assists=1},
   q=>{q.landing.summary.scoring[0].goals[0].assists.push({playerId:2})},
   q=>{q.game.awayTeam.score=2}
  ]){const q=assistingGoalieBlankTotalFixture({explicitGoal});mutate(q);a.throws(()=>P.parse(q.html,q.game,q.landing,q.expected));}
 }
});
t("retained assisting goalie blank total proof remains request-free and fails closed on incomplete ordinary credits",async()=>{
 for(const broken of [false,true]){
  const f=assistingGoalieBlankTotalFixture({explicitGoal:true}),rp={packetSha256:h,readbackAt:at,rows:f.expected.roster.map(x=>({...x,eventId,startAt,opponent:x.team==="AAA"?"BBB":"AAA"}))};
  const events=[{sport:"NHL",observedAt:at,startAt:"2026-12-21T15:00:00Z",teams:[{code:"AAA"},{code:"CCC"}]}];
  if(broken)delete f.game.playerByGameStats.awayTeam.forwards[0].points;
  const raw={event:Buffer.from(f.html),box:Buffer.from(JSON.stringify(f.game)),landing:Buffer.from(JSON.stringify(f.landing))},base="morning/nhl-power-play-history/v1/sources/"+eventId,k="morning/nhl-pp-workload-v1/games/"+eventId;
  const digests=Object.fromEntries(Object.entries(raw).map(([n,b])=>[n,require("node:crypto").createHash("sha256").update(b).digest("hex")]));
  const m=new Map(Object.entries(raw).map(([n,b])=>[base+"/"+n+"-"+digests[n],b]));
  m.set(base+"/receipt.json",Buffer.from(JSON.stringify({kind:"nhl_pp_history_raw_receipt_v1",gameId:eventId,startAt,clubs:["AAA","BBB"],observedAt:at,digests})));
  const arc={read:async key=>m.get(key)??null,putIfAbsent:async(key,b)=>{if(m.has(key))return false;m.set(key,Buffer.from(b));return true;}};
  const out=await C.prewarmRetained(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,store:async(a,key,b)=>{if(!await a.putIfAbsent(key,b))throw Error("duplicate")},client:async()=>{throw Error("unexpected_provider_call")}});
  a.equal(out.requests,0);a.equal(out.paidRequests,0);a.equal(out.readbackGames,broken?0:1);a.equal(m.has(k+"/receipt.json"),!broken);
  if(broken){
   a.deepEqual(out.invalidRetainedProofDetails,{goalie_blank_total_box_credit_invalid:1});
   a.equal(m.has(k+"/attempts/"+at.slice(0,10)+".json"),false);
  }else{
   const rows=await C.read(arc,rp,events,"2026-12-21T10:00:00Z");
   a.equal(rows.length,36);a.equal(rows.some(x=>x.playerId==="501"),false);a.equal(rows.reduce((sum,x)=>sum+x.value,0),1);
   a.equal((await C.prewarmRetained(arc,rp,events,{clock:()=>at,protectedWindow:()=>false,client:async()=>{throw Error("duplicate_provider_call")}})).readbackGames,0);
  }
 }
});

t("unproved blank goalie total separates unavailable strength and independent clock failures without changing acceptance",()=>{
 const clocks="02:00</td><td>00:00</td><td>58:00";
 const cases=[
  ["goalie_blank_total_pp_blank",q=>{q.html=q.html.replace(clocks,clocks.replace("02:00",""));}],
  ["goalie_blank_total_sh_invalid",q=>{q.html=q.html.replace(clocks,clocks.replace("00:00","private-value"));}],
  ["goalie_blank_total_ev_blank",q=>{q.html=q.html.replace(clocks,clocks.replace("58:00",""));}],
  ["goalie_blank_total_box_clock_missing",q=>{delete q.game.playerByGameStats.awayTeam.goalies[0].toi;}],
  ["goalie_blank_total_box_clock_invalid",q=>{q.game.playerByGameStats.awayTeam.goalies[0].toi="invalid";}],
  ["goalie_blank_total_box_clock_zero",q=>{q.game.playerByGameStats.awayTeam.goalies[0].toi="00:00";}],
  ["goalie_blank_total_strength_zero",q=>{q.html=q.html.replace(clocks,"00:00</td><td>00:00</td><td>00:00");}],
  ["goalie_blank_total_strength_mismatch",q=>{q.html=q.html.replace(clocks,clocks.replace("58:00","57:59"));}]
 ];
 const factories=[
  ()=>assistingGoalieBlankTotalFixture({explicitGoal:true}),
  ()=>{const f=goalieBlankAssistFixture();const prefix="60:00</td><td>1</td><td>60:00</td><td>"+clocks;a.ok(f.html.includes(prefix));f.html=f.html.replace(prefix,prefix.replace(/^60:00/,""));return f;}
 ];
 const proof={},detail={};
 for(const make of factories){
  const good=make();a.equal(P.parse(good.html,good.game,good.landing,good.expected).length,36);
  for(const [expected,mutate] of cases){
   const f=make();a.ok(f.html.includes(clocks));mutate(f);
   a.throws(()=>P.parse(f.html,f.game,f.landing,f.expected),e=>{
    a.equal(e.message,"nhl_pp_goal_identity_roster");a.equal(e.proofDetail,expected);P.countFailureDetail(detail,e,proof);return true;
   });
  }
 }
 a.deepEqual(proof,Object.fromEntries(cases.map(([k])=>[k,2])));
 P.countFailureDetail(detail,{message:"nhl_pp_goal_identity_roster",failureDetail:"goal_assist_same_team_goalie_box",proofDetail:"goalie_blank_total_sh_private-value"},proof);
 a.equal(Object.keys(proof).length,cases.length);
});
