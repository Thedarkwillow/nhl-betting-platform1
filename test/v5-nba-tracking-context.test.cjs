"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),T=require("../src/v5-nba-tracking-context.cjs"),A=require("../src/v5-multisport-context.cjs");
const day=(n,h=12)=>new Date(Date.UTC(2026,11,n,h)).toISOString(),digest="a".repeat(64);
test("normalize only documented actual tracking fields on independently reconciled players",()=>{
 const rows=new Map([["1",{tm:"BOS",side:"home",r:{minutes:30}}]]);
 const stat=(stat_type,stat_value,team_abbr="BOS")=>({stat_type,stat_value,team_abbr,player_id:"nba:1"});
 const v=T.extract([stat("touches",45),stat("potential_assists",11),stat("reb_chances",0),stat("time_of_possession",2.5),stat("usage_pct",.19),stat("pace",98),stat("possessions",55),stat("touches",45),stat("invented_x",99),stat("time_of_possession",50)],rows)[0];
 a.equal(v.metrics.touches,undefined);a.equal(v.metrics.time_of_possession,undefined);a.equal(v.metrics.potential_assists,11);a.equal(v.metrics.reb_chances,0);a.equal(v.metrics.invented_x,undefined);
 a.equal(T.extract([stat("touches",45,"LAL")],rows).length,0);
});
test("verified minutes and actual score intervals, no unobserved quarter minutes or blowout assumptions",()=>{
 const rows=new Map(),starters={home:[],away:[]};
 for(const side of ["home","away"])for(let j=0;j<5;j++){const id=String(rows.size+1);rows.set(id,{side,tm:side==="home"?"BOS":"LAL",r:{minutes:48}});starters[side].push("nba:"+id);}
 const plays=[];for(let p=1;p<=4;p++){plays.push({period:p,elapsed_seconds:(p-1)*720,score_home:p===4?80:0,score_away:p===4?55:0,on_court:starters});plays.push({period:p,elapsed_seconds:p*720,score_home:p===4?90:0,score_away:p===4?65:0,on_court:starters});}
 const play={on_court_verified:true,starters,plays},score={home_score:90,away_score:65};
 const computed=T.lateMinutes(play,rows,score);a.equal(computed.get("1").q4,720);a.equal(computed.get("1").blowout,720);a.equal(computed.get("1").all,2880);
 a.equal(T.lateMinutes({...play,on_court_verified:false},rows,score),null);
 a.equal(T.lateMinutes({...play,plays:plays.slice(0,-1)},rows,score),null);
 a.equal(T.lateMinutes(play,rows,{home_score:99,away_score:65}),null);
 rows.get("1").r.minutes=40;a.equal(T.lateMinutes(play,rows,score),null);
});
test("V5 actual historical tracking input uses exact archive, official outcomes and explicit teammate availability",()=>{
 const games=Array.from({length:12},(_,i)=>({eventId:String(i+1),startAt:day(i+1),home:"BOS",away:"LAL",coordinateFrame:T.FRAME,rows:[{playerId:"1",team:"BOS"},...(i<6?[{playerId:"2",team:"BOS"}]:[])],tracking:{statsDigest:digest,playsDigest:digest,roster:[{playerId:"1",team:"BOS",played:true},{playerId:"2",team:"BOS",played:i<6}],rows:[{playerId:"1",team:"BOS",minutes:30,metrics:{touches:i<6?30:60,usage_pct:i<6?.15:.28,potential_assists:i<6?6:14,reb_chances:12,time_of_possession:3,pace:100,possessions:55},q4Minutes:8,blowoutQ4Minutes:3}]}}));
 const packet={sha256:digest,observedAt:day(15),readbackAt:day(16),games};
 const prior=games.map((x,i)=>({sport:"NBA",market:"points",playerId:"1",eventId:x.eventId,startAt:x.startAt,availableAt:day(i+1,23),team:"BOS",opponent:"LAL",officialFinal:true,value:i+10}));
 const g={sport:"NBA",market:"points",playerId:"1",team:"BOS",opponent:"LAL",eventId:"99",asOf:day(17),startAt:day(17,20),line:16.5};
 const lookup=T.lookup([packet]),availability={at:day(16),availabilityIds:{teammatesOut:["2"]}};
 const x=A.inputs(g,{},A.historyIndex(prior),{nbaTracking:lookup,nbaAvailability:()=>availability});
 a.ok(Number.isFinite(x.nbaTrackingTouches));a.ok(Number.isFinite(x.nbaTrackingTimeOfPossession));a.ok(Number.isFinite(x.nbaTrackingFourthQuarterMinutes));a.ok(Number.isFinite(x.nbaTrackingUsageWithWithoutTeammates));
 a.equal(A.inputs(g,{},A.historyIndex(prior),{nbaTracking:lookup,nbaAvailability:()=>({...availability,at:day(18)})}).nbaTrackingUsageWithWithoutTeammates,undefined);
 a.deepEqual(lookup({...g,asOf:day(14)},prior),{});
 a.equal(T.lookup([{...packet,games:games.map(x=>({...x,tracking:undefined}))}])(g,prior).nbaTrackingTouches,undefined);
 const ass=lookup({...g,market:"assists",line:6.5},prior.map(x=>({...x,value:4})));
 a.ok(Number.isFinite(ass.nbaTrackingPotentialAssists));a.equal(ass.nbaTrackingReboundChances,undefined);
 const reb=lookup({...g,market:"rebounds",line:7.5},prior.map(x=>({...x,value:8})));
 a.ok(Number.isFinite(reb.nbaTrackingReboundChances));
});
test("tracking archive requires the actual normalized packet digest and receipt before scoring",async()=>{
 const {createHash}=require("node:crypto"),R=require("../scripts/v5-nba-tracking-archive.cjs");
 const rows=Array.from({length:10},(_,i)=>({playerId:String(i+1),team:i<5?"BOS":"LAL",opponent:i<5?"LAL":"BOS",zones:[[2,1],[0,0],[0,0],[0,0],[0,0]],ft:0,points:2,threes:0}));
 const g={eventId:"0022600123",startAt:day(19),home:"BOS",away:"LAL",coordinateFrame:T.FRAME,officialDigest:digest,independentDigest:digest,rows,starters:{BOS:rows.slice(0,5).map(x=>x.playerId),LAL:rows.slice(5).map(x=>x.playerId)},tracking:{statsDigest:digest,rows:[{playerId:"1",team:"BOS",minutes:30,metrics:{touches:45}}]}};
 const observedAt=day(20),readbackAt=day(20,13),body=Buffer.from(JSON.stringify({kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt,games:[g]})),hash=createHash("sha256").update(body).digest("hex"),k="morning/nba-shot-zone-paper-v1/2026-12-20/propline";
 const store=new Map([[k+"/receipt.json",Buffer.from(JSON.stringify({kind:"nba_shot_zone_paper_receipt_v1",readbackAt,sha256:hash}))],[k+"/"+hash+".json",body]]),archive={read:async k=>store.get(k)??null};
 a.equal((await R.load(archive,[{sport:"NBA"}],day(21))).diagnostics.trackingRows,1);
 a.equal((await R.load(archive,[{sport:"NBA"}],day(20,12))).diagnostics.trackingRows,0);
 store.set(k+"/"+hash+".json",Buffer.from("tampered"));a.equal((await R.load(archive,[{sport:"NBA"}],day(21))).diagnostics.unreadable,1);
});
