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
test("short-rest candidate requires a completed team game before the actual offer cutoff, not an inferred absence",()=>{
 const hist=rows("NBA","points","minutes","BOS","LAL"),offer={...g,asOf:day(19),startAt:day(19,13)};
 const idx=A.historyIndex(hist),rs=O.prior(offer,idx);
 a.ok(Number.isFinite(O.shortRest(offer,idx,rs)));
 a.equal(O.shortRest({...offer,asOf:day(18,22)},idx,rs),null);
 a.equal(O.shortRest({...offer,startAt:day(20,21)},idx,rs),null);
 const profile=A.profile(offer,idx);a.ok(profile.p10<=profile.p25&&profile.p25<=profile.median&&profile.median<=profile.p75&&profile.p75<=profile.p90);
 a.ok(profile.lineSensitivityLowerOnePoint>=profile.lineSensitivityLowerHalfPoint);
 a.ok(profile.lineSensitivityHigherOnePoint>=profile.lineSensitivityHigherHalfPoint);
});
test("NFL actual EPA and goal-line presence are read only from explicit source columns",()=>{
 const p=P.aggregate(Buffer.from([header+",epa",lines[1].replace(",10,2,1,0,",",3,2,1,0,")+",-0.42",lines[2]+",0.21",lines[3].replace(",15,2,1,0,",",2,2,1,0,")+",0.8"].join("\n")),finals,day(20));
 const receiver=p.players.find(x=>x.playerId===id),passer=p.players.find(x=>x.playerId===qb),runner=p.players.find(x=>x.playerId===other);
 a.equal(receiver.goalTargets,1);a.equal(receiver.targetLocationObserved,2);a.equal(passer.passEpaN,2);a.equal(passer.passEpa,-.21);
 a.equal(runner.goalCarries,1);a.equal(runner.rushEpa,.8);
 const old=P.aggregate(Buffer.from(lines.join("\n")),finals,day(20));
 a.equal(old.players.find(x=>x.playerId===qb).passEpaN,0);
});
test("NFL share and EPA candidates require reconciled explicit denominators, prior receipt and complete observations",()=>{
 const off=Array.from({length:10},(_,i)=>({eventId:"off"+i,startAt:day(i+1),team:"KC",opponent:"DEN",targets:30,carries:30,attempts:30,dropbacks:32,passEpa:-6,passEpaN:32,rushEpa:3,rushEpaN:30,scoreObserved:62,leadPass:10,leadRush:6,trailPass:6,trailRush:8,neutralPass:12,neutralRush:10,qbHits:4,targetTotalVerified:true}));
 const def=off.map((x,i)=>({...x,eventId:"def"+i,team:"NYJ",opponent:"BUF",passEpa:12,rushEpa:10}));
 const ps=off.map((x,i)=>({eventId:x.eventId,startAt:x.startAt,team:x.team,playerId:id,targets:i>=5?15:7,carries:i>=5?18:10,reconciled:{targets:true,carries:true},targetLocationObserved:i>=5?15:7,goalTargets:i>=5?3:1,carryLocationObserved:i>=5?18:10,goalCarries:i>=5?4:0}));
 const packet={kind:P.KIND,source:P.SOURCE+"2026.csv.gz",season:2026,sourceDigest:"a".repeat(64),observedAt:day(17),readbackAt:day(18),teams:[...off,...def],players:ps};
 const offer={...g,sport:"NFL",team:"KC",opponent:"BUF",playerId:id,market:"rushing_yards",line:34.5};
 const rs=Array.from({length:12},(_,i)=>({value:30+i}));
 const get=P.lookup([packet]),x=get(offer,rs);
 a.ok(Number.isFinite(x.nflObservedCarryShare));a.ok(Number.isFinite(x.nflObservedOpponentRushEpa));a.ok(Number.isFinite(x.nflObservedNonNeutralPlayMix));
 a.ok(Number.isFinite(get({...offer,market:"receiving_yards"},rs).nflObservedTargetShare));
 a.ok(Number.isFinite(get({...offer,market:"rushing_touchdowns",line:.5},rs.map((_,i)=>({value:i%2}))).nflObservedGoalLineOpportunity));
 const unverified=P.lookup([{...packet,teams:packet.teams.map(t=>({...t,targetTotalVerified:false,rushEpaN:0}))}]);
 a.equal(unverified({...offer,market:"receiving_yards"},rs).nflObservedTargetShare,undefined);
 a.equal(unverified(offer,rs).nflObservedOpponentRushEpa,undefined);
 a.deepEqual(get({...offer,asOf:day(17)},rs),{});
});
test("same-game correlation uses exact prior paired outcomes, not fabricated independent multi-pick probabilities",()=>{
 const one=rows("NBA","points","minutes","BOS","LAL"),two=one.map(r=>({...r,playerId:"q"}));
 const aOffer={...g,line:12.5},bOffer={...g,playerId:"q",line:12.5};
 const ix=A.historyIndex([...one,...two]);
 const pair=O.pairDependence(aOffer,bOffer,ix);a.ok(pair.n>=12);a.ok(pair.joint[3]>pair.independent[3]);a.ok(Math.abs(pair.joint.reduce((s,x)=>s+x,0)-1)<1e-9);
 a.equal(O.pairDependence(aOffer,{...bOffer,eventId:"different"},ix),null);
 a.equal(O.pairDependence(aOffer,bOffer,A.historyIndex([...one,...two.map(r=>({...r,availableAt:day(21)}))])),null);
 const report=O.correlationReport([{g:aOffer,y:1},{g:bOffer,y:1}],ix),summary=report.bySport[JSON.stringify(["NBA","PrizePicks","standard"])];
 a.equal(summary.matched,1);a.ok(Number.isFinite(summary.jointBrier));a.equal(report.approved,false);
});
test("defense by position uses only listings known by the offer clock and skips markets that are their own workload",()=>{
 const {build}=require("../src/v5-player-positions.cjs"),hist=[];
 // 40 games; LAL allows guards twice the league rate per minute.
 for(let i=0;i<40;i++)for(let p=0;p<6;p++)hist.push({sport:"NBA",market:"points",team:"BOS",opponent:i%2?"LAL":"NYK",playerId:"g"+p,eventId:"e"+i,
  startAt:new Date(Date.parse(day(1))-(40-i)*864e5).toISOString(),availableAt:new Date(Date.parse(day(1))-(40-i)*864e5+36e5*9).toISOString(),officialFinal:true,workload:{unit:"minutes",value:30},value:i%2?20:10});
 const listings=at=>Array.from({length:6},(_,p)=>({sport:"NBA",playerId:"g"+p,position:"SG",knownAt:at})),offer={...g,playerId:"g0",line:11.5};
 const value=(o,at)=>A.inputs(o,{},A.historyIndex(hist,{positions:build(listings(at))})).positionSpecificOpportunityDefense;
 a.ok(Number.isFinite(value(offer,day(10))));
 a.ok(value(offer,day(10))>value({...offer,opponent:"NYK"},day(10)));
 a.equal(value(offer,day(21)),undefined);
 a.equal(A.inputs(offer,{},A.historyIndex(hist)).positionSpecificOpportunityDefense,undefined);
 // Whole-game factor: same direction, also without a measured workload; reference finals fill missing games only.
 const whole=(o,rows,extra)=>A.inputs(o,{},A.historyIndex(rows,{positions:build(listings(day(10)),extra)})).positionGameDefense;
 a.ok(whole(offer,hist)>whole({...offer,opponent:"NYK"},hist));
 const bare=hist.map(r=>({...r,workload:null}));a.ok(Number.isFinite(whole(offer,bare)));
 const own=hist.filter(r=>r.playerId==="g0").slice(-9);a.equal(whole(offer,own),undefined);
 a.ok(Number.isFinite(whole(offer,own,{referenceRows:hist})));
 a.equal(A.positionDefenseReason({...offer,playerId:"g0"},A.historyIndex(own,{positions:build([])})),"position_not_listed");
});
test("NHL power-play trend needs ten verified splits known by the clock and a real power-play role",()=>{
 const hist=(recent,old,at=day(19))=>rows("NHL","points","ice_minutes","BOS","NYR").map((r,i)=>({...r,special:{ev:900,pk:0,pp:i>=13?recent:old,availableAt:at}}));
 const offer={...g,sport:"NHL",team:"BOS",opponent:"NYR",line:9.5},get=(h,o={})=>A.inputs({...offer,...o},{},A.historyIndex(h),{nhl:{features:()=>null}}).nhlPowerPlayWorkloadTrend;
 a.ok(get(hist(240,60))>get(hist(60,240)));
 a.equal(get(hist(5,5)),undefined);a.equal(get(hist(240,60,day(21))),undefined);
 a.equal(get(hist(240,60).map((r,i)=>i<10?{...r,special:undefined}:r)),undefined);
});
test("kicking points use field goal and extra point attempts of the same verified game, at weight zero until validated",()=>{
 const make=(player,team,n,edit=x=>x)=>Array.from({length:n},(_,i)=>{const fga=1+i%3,fgm=i%4?fga:fga-1,pata=i%5,patm=pata;
  const base={sport:"NFL",team,opponent:"BUF",playerId:player,eventId:"k"+player+i,startAt:new Date(Date.UTC(2026,8,1+i*4)).toISOString(),availableAt:new Date(Date.UTC(2026,8,2+i*4)).toISOString(),officialFinal:true};
  return edit([["fg_attempts",fga,"fg_att",fga],["fg_made",fgm,"fg_att",fga],["pat_attempts",pata,"pat_att",pata],["pat_made",patm,"pat_att",pata],["kicking_points",3*fgm+patm,null,null]].map(([market,value,unit,w])=>({...base,market,value,workload:unit?{unit,value:w}:null})),i);}).flat();
 const league=Array.from({length:8},(_,i)=>make("q"+i,"MIA",14)).flat(),offer={...g,sport:"NFL",market:"kicking_points",playerId:"p",team:"KC",opponent:"BUF",line:7.5};
 const run=(rows,o=offer)=>{const idx=A.historyIndex(rows);return {p:O.kickingProjection(o,idx,O.prior(o,idx)),x:A.inputs(o,{},idx)};};
 const own=make("p","KC",12),full=run([...league,...own]);
 a.equal(full.p.rows,12);a.equal(full.x.kickingRecordedOpportunity,full.p.probability);a.ok(full.p.probability>0&&full.p.probability<1);
 a.ok(run([...league,...own],{...offer,line:4.5}).p.probability>full.p.probability);
 a.equal(full.x.projectedRecordedOpportunity,undefined);
 // Too little league or own evidence, another team, or another market gives nothing.
 a.equal(run(own).p,null);a.equal(run([...league,...make("p","KC",7)]).p,null);a.equal(run([...league,...own],{...offer,team:"DEN"}).p,null);
 a.equal(run([...league,...own],{...offer,market:"fg_made"}).x.kickingRecordedOpportunity,undefined);
 // A missing, late or contradictory count removes that game only.
 for(const bad of [rs=>rs.filter(r=>r.market!=="pat_attempts"),rs=>rs.map(r=>r.market==="fg_attempts"?{...r,availableAt:day(1)}:r),rs=>rs.map(r=>r.market==="kicking_points"?{...r,value:r.value+1}:r),rs=>rs.map(r=>r.market==="pat_made"?{...r,value:r.value+9}:r)])
  a.equal(run([...league,...make("p","KC",12,(rs,i)=>i===5?bad(rs):rs)]).p.rows,11);
 // Results known after the offer change nothing, for the kicker or the league average.
 const late=make("p","KC",12).concat(make("z","MIA",30)).map(r=>({...r,eventId:"late"+r.eventId,startAt:day(19),availableAt:day(21)}));
 a.deepEqual(run([...league,...own,...late]).p,full.p);
 const V=A.fit([],"x",Infinity);a.equal(A.apply(.5,offer,full.x,V),.5);
});
