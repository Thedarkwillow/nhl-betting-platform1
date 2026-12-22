"use strict";
const test=require("node:test"),a=require("node:assert/strict");
const {attach,rankShadow}=require("../scripts/archived-all-tier-context.cjs");
const {candidate,historyIndex,ARCHIVED_REV}=require("../src/model-parity-context.cjs");
const at="2026-12-05T17:00:00Z",startAt="2026-12-06T18:00:00Z",digest="a".repeat(64);
const base={sport:"NFL",market:"rushing_yards",playerId:"p",eventId:"future",team:"WAS",opponent:"TEN",period:"full_game",line:20.5,startAt,estimatedOutcomeMass:{higher:.5,lower:.5,tie:0}};
const hist=Array.from({length:35},(_,i)=>({sport:"NFL",market:"rushing_yards",playerId:"p",eventId:"g"+i,officialFinal:true,value:i<7?30:10,opponent:i<7?"TEN":"NYG",startAt:new Date(Date.parse(at)-(i+1)*86400000).toISOString(),availableAt:new Date(Date.parse(at)-(i+1)*86400000+3600000).toISOString(),workload:{unit:"carries",value:i<5?14:10}}));
const board={sport:"NFL",date:"2026-12-05",observedAt:at};
const specialist={revision:"verified_team_workload_matchup_shadow_v1",packet:digest,researchOnly:true,approved:false,knownThrough:at,probability:{higher:.9,lower:.1,tie:0}};
test("all tiers get separate as-of context estimates; original mass and frozen API unchanged",async()=>{
 const offers=["standard","goblin","demon","native_variant"].map((tier,i)=>({...base,tier,offerId:String(i)}));
 const counts=await attach({},board,offers,[],hist,{prepareContext:async()=>({history:hist,teamMatchupShadow:()=>specialist})});
 a.equal(counts.eligible,4);a.equal(counts.features.teamMatchupShadow,4);a.equal(counts.features.headToHead,4);
 for(const o of offers){a.equal(o.archivedContextShadow.revision,ARCHIVED_REV);a.ok(o.archivedContextShadow.probability.higher>.5);a.deepEqual(o.estimatedOutcomeMass,base.estimatedOutcomeMass);a.equal(o.archivedContextShadow.prospectiveFreeze,false);}
 a.equal(candidate({...base,tier:"goblin",asOf:at,probability:base.estimatedOutcomeMass},historyIndex(hist,at),at),null);
});
test("late evidence excluded, verified out withheld, candidate ranks do not overwrite incumbent",async()=>{
 const rows=[{...base,tier:"goblin",offerId:"a",side:"Higher",rawOutcomeMass:.5},{...base,tier:"goblin",offerId:"b",side:"Higher",rawOutcomeMass:.5}];
 const counts=await attach({},board,rows,[],hist,{prepareContext:async()=>({history:hist,teamMatchupShadow:()=>({...specialist,knownThrough:"2026-12-05T18:00:00Z"}),availability:o=>o.offerId==="b"?{status:"out",reportedAt:at,receiptDigest:digest}:null})});
 a.equal(counts.eligible,1);a.equal(counts.withheld,1);a.equal(counts.features.teamMatchupShadow,undefined);
 rankShadow(rows);a.equal(rows[0].archivedContextRankWithinTier,1);a.equal(rows[1].archivedContextRankWithinTier,undefined);a.equal(rows[0].rawOutcomeMass,.5);
});
test("empty archive and unavailable adapters remain explicit",async()=>{
 a.equal((await attach({},board,[],[],hist)).eligible,0);
 const o={...base,tier:"standard"};const c=await attach({},board,[o],[],hist,{prepareContext:async()=>{throw Error("missing");}});
 a.equal(c.unavailable,1);a.equal(o.archivedContextShadow,undefined);
});

test("provider thresholds stay unclassified and late identity cannot enter the archive challenger",()=>{
 const {attachProviderThresholds}=require("../scripts/archived-all-tier-context.cjs");
 const r={sport:"NFL",market:"rushing_yards",period:"full_game",nativePlayerId:"p",nativeEventId:"future",team:"WAS",opponent:"TEN",statLine:20.5,startAt,shadowProbability:base.estimatedOutcomeMass,identityEvidenceAt:at,independentContext:{teamMatchup:specialist}};
 const rs=[r,{...r,identityEvidenceAfterCapture:true}];const counts=attachProviderThresholds(rs,hist,at);
 a.equal(counts.evaluated,1);a.equal(counts.laterIdentityExcluded,1);a.equal(r.archivedContextShadow.nativeTierVerified,false);a.equal(rs[1].archivedContextShadow,undefined);a.deepEqual(r.shadowProbability,base.estimatedOutcomeMass);
});
test("individual frozen component comparisons use same official final, preserve ties and reject late/reconstructed rows",()=>{
 const {evaluateComponents,REV}=require("../src/model-parity-context.cjs");
 const x={...base,tier:"standard",asOf:at,probability:base.estimatedOutcomeMass};
 const shadow=candidate({...x,teamMatchupShadow:specialist},historyIndex(hist,at),at);
 const graded={...x,baseline:x.probability,parityContextShadow:shadow,officialFinalAt:"2026-12-06T22:00:00Z",outcome:"higher"};
 const results=evaluateComponents([graded,graded,{...graded,eventId:"late",parityContextShadow:{...shadow,knownThrough:"2026-12-06T20:00:00Z"}},{...graded,eventId:"retrospective",parityContextShadow:{...shadow,revision:ARCHIVED_REV}}]);
 a.ok(results.some(z=>z.feature==="teamMatchupShadow"&&z.decisions===1&&z.scores.challenger.brier<z.scores.incumbent.brier));a.ok(results.every(z=>z.approved===false));
});
test("rushing weather from independently verified script packet enters the archived tier score",async()=>{
 const o={...base,tier:"goblin",offerId:"r"};
 const rush={revision:"nfl_rush_efficiency_forward_shadow_v1",knownThrough:at,receipts:[digest],approved:false,researchOnly:true,probability:{higher:.55,lower:.45,tie:0},
  weather:{packet:digest,knownThrough:at,issuedAt:"2026-12-05T16:00:00Z",probability:{higher:.75,lower:.25,tie:0}}};
 const count=await attach({},board,[o],[],hist,{prepareContext:async()=>({history:hist,rushEfficiencyShadow:()=>rush})});
 a.equal(count.features.rushEfficiencyShadow,1);a.equal(count.features.weatherShadow,1);a.equal(count.features.family_weather,1);
 a.deepEqual(o.estimatedOutcomeMass,base.estimatedOutcomeMass);
 const late={...base,tier:"standard",offerId:"late"};
 const c=await attach({},board,[late],[],hist,{prepareContext:async()=>({history:hist,rushEfficiencyShadow:()=>({...rush,weather:{...rush.weather,issuedAt:"2026-12-05T18:00:00Z"}})})});
 a.equal(c.features.weatherShadow,undefined);
});

const nbaAt="2026-12-22T19:00:00Z",nbaStart="2026-12-23T02:00:00Z",frame="propline_nba_tracking_zones_v1";
function trackingPacket(){
 const games=Array.from({length:35},(_,i)=>{
  const home=i<8?"ORL":"LAL",away=i>=8&&i<13?"WAS":"CHI";
  const rows=[[home,away],[away,home]].flatMap(([team,opponent],j)=>Array.from({length:5},(_,l)=>{
   const m=opponent==="WAS"?4:2,t=opponent==="WAS"?3:1;
   return {playerId:String(i<8&&j===0&&l===0?111:200+i*10+j*5+l),team,opponent,zones:[[5,m],[2,1],[2,1],[4,t],[2,1]],ft:2,points:2+(m+2)*2+(t+1)*3,threes:t+1};
  }));
  return {eventId:"00226"+String(i+1).padStart(5,"0"),startAt:new Date(Date.UTC(2026,10,i%28+2,18)).toISOString(),home,away,officialDigest:"a".repeat(64),independentDigest:"b".repeat(64),coordinateFrame:frame,starters:Object.fromEntries([home,away].map(t=>[t,rows.filter(r=>r.team===t).map(r=>r.playerId)])),rows};
 });
 return {kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:nbaAt,games};
}
function nbaOffer(market="points"){
 return {sport:"NBA",period:"full_game",market,team:"ORL",opponent:"WAS",playerId:"111",eventId:"22600999",startAt:nbaStart,line:16.5,tier:"goblin",offerId:"fixture",estimatedOutcomeMass:{higher:.5,lower:.5,tie:0}};
}
function nbaHist(market="points"){
 return Array.from({length:30},(_,i)=>({sport:"NBA",market,playerId:"111",eventId:String(22600100+i),officialFinal:true,value:i%2===0?19:15,opponent:i%5===0?"WAS":"CHI",startAt:new Date(Date.parse(nbaAt)-(i+2)*864e5).toISOString(),availableAt:new Date(Date.parse(nbaAt)-(i+1)*864e5).toISOString(),workload:{unit:"minutes",value:29}}));
}
const memoryArchive=()=>{const m=new Map();return {read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,Buffer.from(v));return true;}};};
test("real-shaped verified tracking frame is attached to the archived NBA tier context, not the frozen incumbent",async()=>{
 const P=require("../scripts/nba-shot-zone-paper.cjs"),archive=memoryArchive(),p=trackingPacket(),o=nbaOffer(),h=nbaHist();
 await P.persist(archive,p,()=>nbaAt,"propline");
 const evidence=await P.readPackets(archive,nbaAt),direct=P.prepareTracking(evidence,nbaAt)(o);a.ok(direct);
 a.equal(P.prepare(evidence,nbaAt)(o),null);
 const b={sport:"NBA",date:"2026-12-22",observedAt:nbaAt},counts=await attach(archive,b,[o],[],h);
 a.equal(counts.features.nbaTrackingShotZone,1);a.equal(counts.features.shotZoneShadow,1);
 const x=o.archivedContextShadow.verifiedSpecialists.find(v=>v.name==="shotZoneShadow");
 a.equal(x.revision,"nba_tracking_zone_reconciled_shadow_v1");a.equal(x.coordinateFrame,frame);a.deepEqual(x.neutralProbability,direct.neutralProbability);
 a.equal(o.archivedContextShadow.approved,false);a.equal(o.archivedContextShadow.liveRecommendationEligible,false);a.deepEqual(o.estimatedOutcomeMass,{higher:.5,lower:.5,tie:0});
 const incumbent=candidate({...o,tier:"standard",asOf:nbaAt,probability:o.estimatedOutcomeMass,shotZoneShadow:direct},historyIndex(h,nbaAt),nbaAt);
 a.equal(incumbent.verifiedSpecialists.some(v=>v.name==="shotZoneShadow"),false);
});
test("NBA archive keeps geometric and tracking frames separate and rejects invalid or unsupported tracking claims",async()=>{
 const P=require("../scripts/nba-shot-zone-paper.cjs"),archive=memoryArchive(),p=trackingPacket(),o=nbaOffer(),h=nbaHist();
 await P.persist(archive,{...p,games:p.games.map(g=>({...g,coordinateFrame:"geometric_shot_zones"}))},()=>nbaAt,"daily");
 await P.persist(archive,p,()=>nbaAt,"propline");
 const b={sport:"NBA",date:"2026-12-22",observedAt:nbaAt};
 const counts=await attach(archive,b,[o],[],h);
 a.equal(counts.features.nbaTrackingShotZone,1);a.equal(o.archivedContextShadow.verifiedSpecialists.filter(x=>x.name==="shotZoneShadow").length,1);
 const direct=P.prepareTracking(await P.readPackets(archive,nbaAt),nbaAt)(o);
 for(const v of [{...direct,coordinateFrame:"geometric_shot_zones"},{...direct,playerGames:7},{...direct,knownThrough:"2026-12-22T19:01:00Z"},{...direct,neutralProbability:null}]){
  const x=nbaOffer(),c=await attach({},b,[x],[],h,{prepareContext:async()=>({history:h,shotZoneShadow:()=>v})});
  a.equal(c.features.shotZoneShadow,undefined);a.ok(x.archivedContextShadow.missing.includes("market_specific_shot_zone"));
 }
 const composite=nbaOffer("pra"),ch=nbaHist("pra"),c=await attach({},b,[composite],[],ch,{prepareContext:async()=>({history:ch,shotZoneShadow:()=>direct})});
 a.equal(c.features.nbaTrackingShotZone,undefined);a.ok(composite.archivedContextShadow.missing.includes("market_specific_shot_zone"));
});
