"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{gzipSync}=require("node:zlib");
const A=require("../src/v5-multisport-context.cjs"),O=require("../src/v5-opportunity-research.cjs"),P=require("../src/v5-nfl-pbp-context.cjs"),R=require("../scripts/v5-nfl-pbp-archive.cjs");
const day=(n,h=12)=>new Date(Date.UTC(2026,11,n,h)).toISOString();
const g={platform:"PrizePicks",sport:"NBA",tier:"standard",market:"points",playerId:"p",eventId:"new",asOf:day(20),startAt:day(20,21),line:12.5,team:"BOS",opponent:"LAL"};
function rows(sport,market,unit,team,opponent){return Array.from({length:18},(_,i)=>({sport,market,team,opponent,playerId:"p",eventId:"g"+i,startAt:day(i+1),availableAt:day(i+1,23),officialFinal:true,workload:{unit,value:10+i},value:i%2?10+i:3+i}));}
test("real opportunity inputs and dispersion profile apply to three sports without hidden source substitution",()=>{
 for(const [sport,market,unit,team,opponent] of [["NBA","points","minutes","BOS","LAL"],["NHL","sog","ice_minutes","BOS","NYR"],["NFL","rushing_yards","carries","KC","BUF"]]){
  const offer={...g,sport,market,team,opponent};
  const hist=rows(sport,market,unit,team,opponent),idx=A.historyIndex(hist),x=A.inputs(offer,{},idx);
  a.ok(Number.isFinite(x.projectedRecordedOpportunity));a.ok(Number.isFinite(x.recentWeightedEmpirical));a.ok(Number.isFinite(x.robustDispersion));
  a.equal(x.positionSpecificOpportunityDefense,undefined);
  const p=A.profile(offer,idx);a.equal(p.rows,18);a.ok(p.standardDeviation>0);a.ok(p.effectiveRows<p.rows);a.ok(p.lineSensitivityHalfPoint>=0);
  const unsafe=[...hist,{...hist[0],eventId:"future",startAt:day(19),availableAt:day(21),value:999}];
  a.deepEqual(A.profile(offer,A.historyIndex(unsafe)),p);
 }
});
test("conservative context cutoff and market-specific NBA/NHL factors; missing tracking is not synthesized",()=>{
 const idx=A.historyIndex(rows("NBA","points","minutes","BOS","LAL"));
 let checked=false;const ctx={nba:{features(id,op,t,asOf){checked=true;a.equal(t,asOf);a.ok(t<=Date.parse(g.asOf));return {paceRatio:1.2,usageTrend:1.1,zoneEff:1.05};}}};
 const v=A.inputs(g,{},idx,ctx);a.ok(checked);a.ok(Number.isFinite(v.nbaReconciledPace));a.ok(Number.isFinite(v.nbaReconciledUsageTrend));a.equal(v.nbaTrackingTouches,undefined);
});
const header="game_id,play_id,posteam,defteam,play_type,pass_attempt,rush_attempt,receiver_player_id,rusher_player_id,passer_player_id,yardline_100,qtr,down,score_differential,qb_hit,sack,air_yards,desc";
const id="00-0000001",qb="00-0000002",other="00-0000003",ev="2026_15_KC_BUF";
const lines=[header,ev+',1,KC,BUF,pass,1,0,'+id+',,'+qb+',10,2,1,0,1,0,8,"quoted, text"',ev+',2,KC,BUF,pass,1,0,'+id+',,'+qb+',55,2,2,0,0,0,17,desc',ev+',3,BUF,KC,run,0,1,,'+other+',,15,2,1,0,0,0,,desc',ev+',4,KC,BUF,no_play,1,0,'+id+',,'+qb+',1,2,1,0,0,0,1,desc'];
const finals=[{sport:"NFL",eventId:ev,market:"receiving_targets",value:2,playerId:id,team:"KC",opponent:"BUF"},{sport:"NFL",eventId:ev,market:"passing_attempts",value:2,playerId:qb,team:"KC",opponent:"BUF"},{sport:"NFL",eventId:ev,market:"rushing_attempts",value:1,playerId:other,team:"BUF",opponent:"KC"}].map(x=>({...x,startAt:day(15),availableAt:day(16),officialFinal:true}));
test("NFL play-by-play extracts actual red-zone targets, carries, air yards and hits, rejects no-plays and mismatched official counts",()=>{
 const p=P.aggregate(Buffer.from(lines.join("\n")),finals,day(20));
 a.equal(p.accepted,3);const r=p.players.find(x=>x.playerId===id);a.equal(r.targets,2);a.equal(r.redTargets,1);a.equal(r.airYards,25);a.equal(r.reconciled.targets,true);a.equal(p.players.find(x=>x.playerId===qb).qbHits,1);
 a.equal(P.aggregate(Buffer.from(lines.join("\n")),finals.map(x=>x.playerId===id?{...x,value:3}:x),day(20)).players.some(x=>x.playerId===id),false);
 a.throws(()=>P.aggregate(Buffer.from([...lines,lines[1]].join("\n")),finals,day(20)),/duplicate/);
});
test("free source captures exact immutable digest once, not during protected windows or after offer clock",async()=>{
 const b=new Map(),archive={read:async k=>b.get(k)??null,putIfAbsent:async(k,v)=>{if(b.has(k))return false;b.set(k,v);return true;}};
 const t=Date.parse(day(20)),raw=gzipSync(Buffer.from(lines.join("\n")));let requests=0;
 const options={now:()=>t,client:async()=>{requests++;return {ok:true,headers:{get:()=>null},arrayBuffer:async()=>raw};},history:()=>finals,events:[{sport:"NFL",startAt:day(21)}],protect:()=>false};
 a.equal((await R.capture(archive,{...options,protect:()=>true})).status,"protected_window_skip");a.equal(requests,0);
 const r=await R.capture(archive,options);a.equal(r.status,"nfl_pbp_readback_verified");a.equal(r.playerGameRows,3);a.equal(r.paidRequests,0);
 a.equal((await R.capture(archive,options)).status,"already_readback_verified");a.equal(requests,1);
 const packets=await R.load(archive,[{...g,sport:"NFL",asOf:day(21)}]);a.equal(packets.diagnostics.packets,1);
 a.deepEqual(packets.forOffer({...g,sport:"NFL",asOf:day(19)},[]),{});
});
