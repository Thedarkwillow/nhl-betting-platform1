"use strict";
const test=require("node:test"),a=require("node:assert/strict"),H=require("../scripts/nhl-power-play-history.cjs"),A=require("../src/v5-multisport-context.cjs"),{build}=require("../src/v5-player-positions.cjs");
const at="2026-12-20T22:00:00Z",startAt="2026-12-19T17:00:00Z",id="2026020567";
function sources({shootout=false}={}){
 const teams=["BOS","NYR"],pd=shootout?{number:5,periodType:"SO"}:{number:3,periodType:"REG"},box={id:Number(id),startTimeUTC:startAt,gameDate:"2026-12-19",gameState:"OFF",periodDescriptor:pd,playerByGameStats:{}};
 let html="<html>Event Summary<p>Game 0567</p><p>Final</p><p>Saturday, December 19, 2026</p>";
 for(const [i,side] of ["away","home"].entries()){
  box[side+"Team"]={abbrev:teams[i],score:(shootout?1:0)+(i?0:1),placeName:{default:"Test"},commonName:{default:teams[i]}};
  const ps=box.playerByGameStats[side+"Team"]={forwards:[],defense:[]};
  html+='<tr><td colspan="3" rowspan="2" class="'+(i?"home":"visitor")+'sectionheading">Test '+teams[i]+"</td></tr><tr>"+["TOT","SHF","AVG","PP","SH","EV"].map(x=>"<td>"+x+"</td>").join("")+"</tr>";
  for(let j=1;j<=18;j++){const position=j<=12?"C":"D";
   ps[j<=12?"forwards":"defense"].push({playerId:(i+1)*100+j,sweaterNumber:j,name:{default:"P. Test"+j},position,toi:"20:00",powerPlayGoals:0});
   html+="<tr>"+[j,position,"TEST"+j+", PLAYER",0,"","",0,"","","20:00","20","01:00",j===1?"02:00":"00:00","00:00",j===1?"18:00":"20:00",...Array(10).fill("")].map(x=>"<td>"+x+"</td>").join("")+"</tr>";}
  html+="<tr><td>TEAM TOTALS</td></tr>";
 }
 const goal=(playerId,abbrev)=>({playerId,teamAbbrev:{default:abbrev},strength:"ev",assists:[]}),period=(number,periodType,goals)=>({periodDescriptor:{number,periodType},goals});
 const scoring=shootout?[period(1,"REG",[goal(102,"BOS"),goal(202,"NYR")]),period(2,"REG",[]),period(3,"REG",[]),period(4,"OT",[]),period(5,"SO",[goal(103,"BOS")])]:[period(1,"REG",[goal(102,"BOS")]),period(2,"REG",[]),period(3,"REG",[])];
 return {event:Buffer.from(html),box:Buffer.from(JSON.stringify(box)),landing:Buffer.from(JSON.stringify({...box,summary:{scoring}}))};
}
const memory=()=>{const m=new Map();return {m,read:async k=>m.get(k)??null,putIfAbsent:async(k,b)=>m.has(k)?false:(m.set(k,b),true)};};
const store=async(x,k,b)=>{await x.putIfAbsent(k,b);},finals=["BOS","NYR"].map((team,i)=>({sport:"NHL",market:"assists",playerId:String(i),eventId:id,startAt,availableAt:at,value:0,officialFinal:true,team,opponent:["NYR","BOS"][i]}));
const client=s=>async url=>new Response(url.endsWith("boxscore")?s.box:url.endsWith("landing")?s.landing:s.event);
const opts=(s,o={})=>({clock:()=>at,store,protectedWindow:()=>false,delayMs:0,client:client(s),...o});
test("a finished game is collected once and read back with its archive clock",async()=>{
 const x=memory(),games=H.targets(finals,at);a.deepEqual(games,[{eventId:id,startAt,clubs:["BOS","NYR"]}]);
 const r=await H.collect(x,games,opts(sources()));a.equal(r.stored,1);a.equal(r.requests,3);
 const again=await H.collect(x,games,opts(sources()));a.equal(again.already,1);a.equal(again.requests,0);
 const got=await H.load(x,finals,at);a.equal(got.counts.found,1);a.equal(got.counts.rows,36);
 a.deepEqual(got.players.get("101"),[{eventId:id,startAt,team:"BOS",pp:120,availableAt:at}]);
 a.equal((await H.load(x,finals,"2026-12-20T21:59:00Z")).counts.found,0);
});
test("a shootout game requires independent score reconciliation and an empty or absent fifth scoring bucket",()=>{
 const s=sources({shootout:true}),g=H.targets(finals,at)[0],landing=JSON.parse(s.landing);
 a.throws(()=>H.parseGame(s,g),/nhl_pp_shootout_fifth_bucket/);
 landing.summary.scoring[4].goals=[];const verified={...s,landing:Buffer.from(JSON.stringify(landing))};a.equal(H.parseGame(verified,g).length,36);
 const bad=JSON.parse(s.box);bad.awayTeam.score=4;a.throws(()=>H.parseGame({...verified,box:Buffer.from(JSON.stringify(bad))},g));
});
test("wrong clubs, protected windows, existing shift data and refusals store nothing",async()=>{
 const g=H.targets(finals,at),s=sources();
 a.throws(()=>H.parseGame(s,{...g[0],clubs:["BOS","TOR"]}),/team_mismatch/);
 a.equal((await H.collect(memory(),g,opts(s,{protectedWindow:()=>true}))).stoppedBy,"protected_window");
 const x=memory();x.m.set("morning/nhl-special-teams/v1/"+id+".json",Buffer.from("{}"));const r=await H.collect(x,g,opts(s));a.equal(r.specialTeams,1);a.equal(r.requests,0);
 const y=memory(),f=await H.collect(y,g,opts(s,{client:async()=>new Response("",{status:403})}));a.equal(f.stoppedBy,"http_403");a.equal(f.stored,0);
 a.equal((await H.collect(y,g,opts(s))).attemptedToday,1);
});
test("a rejected raw triple is retained with its digest and replayed without another provider call",async()=>{
 const x=memory(),g=H.targets(finals,at),s=sources({shootout:true});
 const first=await H.collect(x,g,opts(s));a.equal(first.stored,0);a.equal(first.requests,3);a.equal(first.failureDetails.shootout_fifth_goals_nonempty,1);
 const next=await H.collect(x,g,opts(s,{clock:()=>"2026-12-21T22:00:00Z",client:async()=>{throw Error("unexpected_provider_call");}}));
 a.equal(next.requests,0);a.equal(next.fromRetained,1);a.equal(next.failureDetails.shootout_fifth_goals_nonempty,1);
 const audit=await H.audit(x,g,{at:"2026-12-21T22:00:00Z"});a.equal(audit.rawRejected,1);a.equal(audit.failureDetails.shootout_fifth_goals_nonempty,1);a.equal(audit.requests,0);
});
test("a goalie credit rejection reports only its bounded proof reason in collection, replay and audit, and stays rejected",async()=>{
 // A home goalie assist whose official Event Summary assist cell holds text that is not a number.
 const g=H.targets(finals,at),s=sources(),box=JSON.parse(s.box),landing=JSON.parse(s.landing),detail="goal_assist_same_team_goalie_box";
 box.playerByGameStats.homeTeam.goalies=[{playerId:235,sweaterNumber:35,name:{default:"P. Goalie"},position:"G",toi:"60:00"}];
 landing.summary.scoring[0].goals[0]={playerId:202,teamAbbrev:{default:"NYR"},strength:"ev",assists:[{playerId:235}]};
 box.awayTeam.score=landing.awayTeam.score=0;box.homeTeam.score=landing.homeTeam.score=1;
 const cells=["35","G","GOALIE, PLAYER",0,"PRIVATE-VALUE","",0,"","","60:00","1","60:00","00:00","00:00","60:00",...Array(10).fill("")].map(x=>"<td>"+x+"</td>").join("");
 const html=s.event.toString("utf8"),i=html.lastIndexOf("<tr><td>TEAM TOTALS"),bad={event:Buffer.from(html.slice(0,i)+"<tr>"+cells+"</tr>"+html.slice(i)),box:Buffer.from(JSON.stringify(box)),landing:Buffer.from(JSON.stringify(landing))};
 let reason;a.throws(()=>H.parseGame(bad,g[0]),e=>{reason=e.proofDetail;return e.message==="nhl_pp_goal_identity_roster"&&e.failureDetail===detail;});a.match(reason,/^goalie_[a-z_]+$/);
 const x=memory(),first=await H.collect(x,g,opts(bad)),later="2026-12-21T22:00:00Z",keys=[...x.m.keys()].sort();
 const replay=await H.collect(x,g,opts(bad,{clock:()=>later,client:async()=>{throw Error("unexpected_provider_call");}})),v=await H.audit(x,g,{at:later});
 for(const r of [first,replay,v]){a.deepEqual(r.failures,{nhl_pp_goal_identity_roster:1});a.deepEqual(r.failureDetails,{[detail]:1});a.deepEqual(r.failureProofDetails,{[reason]:1});a.equal(JSON.stringify(r).includes("PRIVATE-VALUE"),false);}
 a.equal(first.stored+replay.stored,0);a.equal(replay.requests+v.requests,0);a.equal(v.rawRejected,1);a.deepEqual([...x.m.keys()].sort(),keys);a.equal(x.m.has(H.gameKey(id)),false);
});
test("audit replays the exact stored game and reports a tampered raw source without a provider request",async()=>{
 const x=memory(),g=H.targets(finals,at),s=sources();await H.collect(x,g,opts(s));
 const v=await H.audit(x,g,{at});a.equal(v.storedVerified,1);a.equal(v.requests,0);
 const key=[...x.m.keys()].find(k=>k.includes("/sources/")&&k.includes("/landing-"));x.m.set(key,Buffer.from("tampered"));
 const b=await H.audit(x,g,{at});a.equal(b.storedVerified,0);a.equal(b.storedHeld,1);a.equal(b.requests,0);
});
test("invalid retained receipt fails closed without repeating source requests",async()=>{
 const x=memory(),g=H.targets(finals,at),s=sources();x.m.set("morning/nhl-pp-workload-v1/games/"+id+"/receipt.json",Buffer.from("{}"));
 const r=await H.collect(x,g,opts(s,{client:async()=>{throw Error("unexpected_provider_call");}}));a.equal(r.requests,0);a.equal(r.stored,0);a.equal(r.failures.nhl_pp_history_retained_receipt,1);
});
test("a legacy stored row is not usable until exact proof is recorded at the actual validation clock",async()=>{
 const x=memory(),g=H.targets(finals,at);await H.collect(x,g,opts(sources()));
 const k=[...x.m.keys()].find(k=>k.includes("/strict-proof-v2/"));x.m.delete(k);
 a.equal((await H.load(x,finals,at)).counts.unverified,1);
 const later="2026-12-21T22:00:00Z",r=await H.audit(x,g,{at:later,persist:true,clock:()=>later,store});a.equal(r.storedVerified,1);a.equal(r.proofsWritten,1);
 a.equal((await H.load(x,finals,at)).counts.unverified,1);
 const read=await H.load(x,finals,later);a.equal(read.counts.rows,36);a.equal(read.players.get("101")[0].availableAt,later);
 a.equal((await H.audit(x,g,{at:later,persist:true,clock:()=>later,store})).proofsAlready,1);
});
test("the exact legacy nonempty shootout source is held rather than attached to V5 history",async()=>{
 const x=memory(),g=H.targets(finals,at),s=sources({shootout:true}),landing=JSON.parse(s.landing);landing.summary.scoring[4].goals=[];
 await H.collect(x,g,opts({...s,landing:Buffer.from(JSON.stringify(landing))}));
 const {createHash}=require("node:crypto"),digest=createHash("sha256").update(s.landing).digest("hex"),b=JSON.parse(x.m.get(H.gameKey(id)));b.digests.landing=digest;
 x.m.set(H.gameKey(id),Buffer.from(JSON.stringify(b)));x.m.set("morning/nhl-power-play-history/v1/sources/"+id+"/landing-"+digest,s.landing);
 a.equal((await H.load(x,finals,at)).counts.unverified,1);
 const v=await H.audit(x,g,{at,persist:true,clock:()=>at,store});a.equal(v.storedHeld,1);a.equal(v.proofsWritten,1);
 const got=await H.load(x,finals,at);a.equal(got.counts.held,1);a.equal(got.counts.rows,0);
});
test("V5 trend uses the player's power-play games from every market and the archive, at the offer's clock",()=>{
 const day=n=>new Date(Date.UTC(2026,10,1+n)).toISOString(),offer={sport:"NHL",market:"goals",playerId:"p",eventId:"next",team:"BOS",opponent:"NYR",line:.5,startAt:day(41),asOf:day(40)};
 const own=Array.from({length:8},(_,i)=>({sport:"NHL",market:"goals",playerId:"p",eventId:"e"+(12+i),startAt:day(12+i),availableAt:day(13+i),value:i%2,officialFinal:true,team:"BOS",opponent:"NYR"}));
 const pp=(f,known=n=>day(n+1))=>new Map([["p",Array.from({length:20},(_,i)=>({eventId:"e"+i,startAt:day(i),team:"BOS",pp:f(i),availableAt:known(i)}))]]);
 const idx=m=>A.historyIndex(own,{positions:build([],{powerPlay:m})}),get=(m,o={})=>A.inputs({...offer,...o},{},idx(m),{}).nhlPowerPlayWorkloadTrend;
 a.ok(get(pp(i=>i>=15?240:60))>get(pp(i=>i>=15?60:240)));
 a.equal(get(pp(()=>5)),undefined);a.equal(A.powerPlayReason(offer,idx(pp(()=>5))),"no_power_play_role");
 a.equal(get(pp(()=>100,()=>day(41))),undefined);a.equal(A.powerPlayReason(offer,idx(pp(()=>100,()=>day(41)))),"fewer_than_10_team_games");
 a.equal(get(pp(()=>100),{team:"TOR"}),undefined);a.equal(A.powerPlayReason({...offer,market:"hits"},idx(null)),null);
});
