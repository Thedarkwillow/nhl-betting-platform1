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

const nhAt="2026-12-27T15:00:00Z",nhStart="2026-12-28T01:00:00Z";
const nhOffer={sport:"NHL",period:"full_game",market:"sog",playerId:"123",eventId:"2026020999",team:"BOS",opponent:"TOR",startAt:nhStart,line:2.5,tier:"goblin",offerId:"nhfixture",estimatedOutcomeMass:{higher:.5,lower:.5,tie:0}};
const nhKnown=[{sport:"NHL",eventId:nhOffer.eventId,startAt:nhStart,observedAt:"2026-12-27T13:00:00Z",teams:[{code:"BOS",homeAway:"home"},{code:"TOR",homeAway:"away"}],roster:[{playerId:"123",team:"BOS"}],identityProofs:[digest,"b".repeat(64)]}];
const nhHistory=Array.from({length:8},(_,i)=>({sport:"NHL",market:"sog",playerId:"123",eventId:"202602"+String(300+i).padStart(4,"0"),officialFinal:true,value:2+i%3,startAt:new Date(Date.parse(nhAt)-(i+2)*864e5).toISOString(),availableAt:new Date(Date.parse(nhAt)-(i+1)*864e5).toISOString()}));
async function retainTeamProfile(archive,{hour,offset=0,own=5,ref=20}){
 const {createHash}=require("node:crypto"),root="morning/nhl-official-shot-quality-v1/research/",asOf=`2026-12-27T${hour}:00:00Z`,readbackAt=`2026-12-27T${hour}:01:00Z`,indexAt=`2026-12-27T${hour}:02:00Z`;
 const teamMatchupGames=Array.from({length:own+ref},(_,i)=>({
  eventId:"202602"+String(offset+i+1).padStart(4,"0"),
  teams:(i<own?[1,2]:[3,4]).map((teamId,j)=>({teamId,goals:2+j,sog:20+teamId+j}))
 }));
 const sources=teamMatchupGames.map((g,i)=>({eventId:g.eventId,teams:g.teams.map(t=>t.teamId),startAt:new Date(Date.parse(nhAt)-(i+2)*864e5).toISOString(),availableAt:new Date(Date.parse(nhAt)-(i+1)*864e5).toISOString(),boxDigest:digest,pbpDigest:digest,ppDigest:digest}));
 const p={kind:"restricted_nhl_shot_quality_prior_profiles_v1",asOf,researchOnly:true,modelApproved:false,teams:["BOS","TOR","NYR","CHI"].map((team,i)=>({team,teamId:i+1})),sources,profiles:[],defense:[],teamMatchupGames};
 const b=Buffer.from(JSON.stringify(p)),hash=createHash("sha256").update(b).digest("hex"),key=root+"2026-12-27/"+hash+".json";
 await archive.putIfAbsent(key,b);
 await archive.putIfAbsent(key.replace(/\.json$/,"-receipt.json"),Buffer.from(JSON.stringify({kind:"restricted_nhl_shot_quality_prior_profiles_receipt_v1",digest:hash,asOf,readbackAt})));
 await archive.putIfAbsent(root+"index/2026-12-27/"+hour+".json",Buffer.from(JSON.stringify({kind:"restricted_nhl_shot_quality_profile_index_v1",digest:hash,asOf,readbackAt,indexAt})));
 return hash;
}
test("NHL archived matchup uses an earlier intact verified sample when newest scope lacks adequate games",async()=>{
 const {prepare}=require("../scripts/archived-all-tier-context.cjs"),P=require("../scripts/audit-nhl-shot-quality-context.cjs"),archive=memoryArchive(),board={sport:"NHL",observedAt:nhAt,date:"2026-12-27"};
 const old=await retainTeamProfile(archive,{hour:"13"}),newest=await retainTeamProfile(archive,{hour:"14",own:4});
 a.equal((await P.readProfiles(archive,nhAt)).digest,newest);
 a.deepEqual((await P.readProfiles(archive,nhAt,{maxPackets:3})).map(p=>p.digest),[newest,old]);
 const ctx=await prepare(archive,board,[nhOffer],nhKnown,nhHistory);
 const result=ctx.teamMatchupShadow(nhOffer);
 a.equal(result?.packet,old);a.equal(result.ownGames,5);a.equal(result.opponentGames,5);a.equal(result.referenceGames,20);a.equal(result.modelGames,8);a.equal(result.approved,false);a.equal(result.researchOnly,true);
 a.equal(ctx.teamMatchupShadow({...nhOffer,market:"assists"}),null);
 a.equal(ctx.teamMatchupShadow({...nhOffer,playerId:"999"}),null);
 const row={...nhOffer};const count=await attach(archive,board,[row],nhKnown,nhHistory);
 a.equal(count.features.nhlReconciledTeamMatchup,1);a.deepEqual(row.estimatedOutcomeMass,nhOffer.estimatedOutcomeMass);a.equal(row.archivedContextShadow.approved,false);
});
test("NHL fallback chooses newest complete sample, excludes late evidence and never pools disjoint partial packets",async()=>{
 const {prepare}=require("../scripts/archived-all-tier-context.cjs"),board={sport:"NHL",observedAt:nhAt,date:"2026-12-27"};
 const archive=memoryArchive();
 await retainTeamProfile(archive,{hour:"13",offset:50});
 const latest=await retainTeamProfile(archive,{hour:"14"});
 await retainTeamProfile(archive,{hour:"15",offset:100});
 const ctx=await prepare(archive,board,[nhOffer],nhKnown,nhHistory);
 a.equal(ctx.teamMatchupShadow(nhOffer)?.packet,latest);
 const split=memoryArchive();await retainTeamProfile(split,{hour:"13",own:3,offset:50});await retainTeamProfile(split,{hour:"14",own:3});
 const none=await prepare(split,board,[nhOffer],nhKnown,nhHistory);
 a.equal(none.teamMatchupShadow(nhOffer),null);
});
test("a corrupt older NHL fallback packet fails closed instead of admitting an unverified sample",async()=>{
 const {prepare}=require("../scripts/archived-all-tier-context.cjs"),archive=memoryArchive(),board={sport:"NHL",observedAt:nhAt,date:"2026-12-27"};
 const older=await retainTeamProfile(archive,{hour:"13"});
 await retainTeamProfile(archive,{hour:"14",own:4});
 const verifiedRead=archive.read;
 archive.read=async k=>k.endsWith("/"+older+".json")?Buffer.from("tampered"):verifiedRead(k);
 const ctx=await prepare(archive,board,[nhOffer],nhKnown,nhHistory);
 a.equal(ctx.teamMatchupShadow(nhOffer)??null,null);
});

test("NHL fallback counts exact market/tier denominators and reasons per inspected packet",async()=>{
 const archive=memoryArchive(),board={sport:"NHL",observedAt:nhAt,date:"2026-12-27"};
 await retainTeamProfile(archive,{hour:"13"});await retainTeamProfile(archive,{hour:"14",own:4});
 const rows=[{...nhOffer},{...nhOffer,offerId:"other",playerId:"999",tier:"standard"},{...nhOffer,market:"assists",offerId:"unsupported"}];
 const c=await attach(archive,board,rows,nhKnown,nhHistory),d=c.nhlTeamFallback;
 a.equal(d.profileRead,"verified_packets");a.equal(d.packets,2);
 a.equal(d.offers,2);a.equal(d.matched,1);a.equal(d.unmatched,1);a.equal(d.attempts,4);
 a.deepEqual(d.reasons,{own_sample_insufficient:1,event_roster_unverified:2});
 a.deepEqual(d.byTierMarket,{"goblin/sog":{offers:1,matched:1,unmatched:0},"standard/sog":{offers:1,matched:0,unmatched:1}});
 a.ok(!JSON.stringify(d).includes("999"));
});
test("NHL fallback preserves eligible denominator when no verified profiles exist",async()=>{
 const board={sport:"NHL",observedAt:nhAt,date:"2026-12-27"},rows=[{...nhOffer},{...nhOffer,market:"assists"}];
 const c=await attach(memoryArchive(),board,rows,nhKnown,nhHistory);
 a.equal(c.nhlTeamFallback.profileRead,"no_verified_packets");
 a.equal(c.nhlTeamFallback.offers,1);a.equal(c.nhlTeamFallback.unmatched,1);a.equal(c.nhlTeamFallback.attempts,0);
});
test("NHL fallback reason callback does not alter exact preparation admission",async()=>{
 const archive=memoryArchive(),P=require("../scripts/audit-nhl-shot-quality-context.cjs"),T=require("../src/nhl-reconciled-team-matchup.cjs");await retainTeamProfile(archive,{hour:"14"});
 const p=await P.readProfiles(archive,nhAt),reasons=[],check=T.prepare(p,nhAt,nhHistory,nhKnown,x=>reasons.push(x));
 a.deepEqual(check(nhOffer),T.prepare(p,nhAt,nhHistory,nhKnown)(nhOffer));
 a.equal(check({...nhOffer,team:"UNK"}),null);
 a.equal(check({...nhOffer,playerId:"999"}),null);
 a.deepEqual(reasons,["team_unmatched","event_roster_unverified"]);
 const r=[],none=T.prepare(p,nhAt,[],nhKnown,x=>r.push(x));
 a.equal(none(nhOffer),null);a.deepEqual(r,["player_sample_insufficient"]);
});
test("NHL fallback retains an unmatched denominator for read or unexpected evaluation failure",async t=>{
 const archive=memoryArchive(),board={sport:"NHL",observedAt:nhAt,date:"2026-12-27"};
 const digest=await retainTeamProfile(archive,{hour:"14"}),orig=archive.read;
 archive.read=async k=>k.endsWith("/"+digest+".json")?Buffer.from("corrupt"):orig(k);
 const c=await attach(archive,board,[{...nhOffer}],nhKnown,nhHistory);
 a.equal(c.nhlTeamFallback.profileRead,"profile_read_unverified");a.equal(c.nhlTeamFallback.offers,1);a.equal(c.nhlTeamFallback.unmatched,1);
 archive.read=orig;
 const T=require("../src/nhl-reconciled-team-matchup.cjs");
 t.mock.method(T,"prepare",()=>()=>{throw Error("unexpected_private_detail");});
 const d=await attach(archive,board,[{...nhOffer}],nhKnown,nhHistory);
 a.equal(d.nhlTeamFallback.offers,1);a.equal(d.nhlTeamFallback.unmatched,1);a.equal(d.nhlTeamFallback.attempts,1);
 a.deepEqual(d.nhlTeamFallback.reasons,{packet_evaluation_unverified:1});a.equal(d.features.nhlReconciledTeamMatchup,undefined);
});

test("archived official availability distinguishes no timely packet, exact adverse match, and corrupt packet without relaxing holds",async()=>{
 const arc=memoryArchive(),row={...base,tier:"goblin",offerId:"availability-fixture"};
 let c=await attach(arc,board,[{...row}],[],hist);
 a.deepEqual(c.officialAvailability,{read:"no_timely_verified_packets",packets:0,lookups:1,dispositions:{no_exact_status:1}});
 const raw=Buffer.from(JSON.stringify({kind:"restricted_nfl_official_pregame_status_v1",missingIsActive:false,lineupsConfirmed:false,
  sources:[{url:"https://www.nfl.com/news/nfl-week-13-injury-report-2026-season",sha256:digest,capturedAt:at}],
  rows:[{eventId:row.eventId,playerId:row.playerId,team:row.team,startAt:row.startAt,status:"out",reportedAt:at}]}));
 const hash=require("node:crypto").createHash("sha256").update(raw).digest("hex"),k="morning/nfl-official-availability-v1/"+board.date+"/5/";
 await arc.putIfAbsent(k+hash+".json",raw);
 await arc.putIfAbsent(k+"receipt.json",Buffer.from(JSON.stringify({kind:"nfl_official_availability_archive_receipt_v1",sha256:hash,readbackAt:at})));
 c=await attach(arc,board,[{...row},{...row,playerId:"nonmatching"}],[],hist);
 a.equal(c.withheld,1);
 a.deepEqual(c.officialAvailability,{read:"verified_packets",packets:1,lookups:2,dispositions:{exact_adverse_status:1,no_exact_status:1},unmatchedNfl:{player_not_in_report:1}});
 const read=arc.read;
 arc.read=async key=>key===k+hash+".json"?Buffer.from("tampered"):read(key);
 c=await attach(arc,board,[{...row}],[],hist);
 a.deepEqual(c.officialAvailability,{read:"packet_read_unverified",failure:"bad_status_digest",packets:0,lookups:1,dispositions:{no_exact_status:1}});
 a.equal(c.withheld,0); // existing archive-only behavior; no positive participation inferred
 a.ok(c.missing.positive_pregame_participation);
 arc.read=async key=>{if(key===k+"receipt.json")throw Error("unexpected_private_detail");return read(key);};
 c=await attach(arc,board,[{...row}],[],hist);
 a.equal(c.officialAvailability.failure,"unclassified_read_failure");
 a.ok(!JSON.stringify(c.officialAvailability).includes("unexpected_private_detail"));
});

test("NHL preview diagnostics distinguish projections, exact adverse, event-only and unavailable without promoting participation",async t=>{
 const P=require("../scripts/collect-independent-nhl-preview.cjs");
 t.mock.method(P,"read",async()=>[{}]);
 t.mock.method(P,"lookup",(_packets,o)=>o.offerId==="projected"?{projectedRole:"F1",positiveParticipationVerified:false}:o.offerId==="out"?{status:"scratched",knownAt:nhAt,receiptDigest:digest}:o.offerId==="eventOnly"?{status:null,projectedRole:null}:o.offerId==="error"?(()=>{throw Error("private_detail");})():null);
 const rows=["projected","out","eventOnly","missing","error"].map(offerId=>({...nhOffer,offerId}));
 const c=await attach(memoryArchive(),{sport:"NHL",observedAt:nhAt,date:"2026-12-27"},rows,nhKnown,nhHistory);
 a.equal(c.withheld,1);
 a.deepEqual(c.officialAvailability,{read:"verified_packets",packets:1,lookups:5,dispositions:{projected_role_only:1,exact_adverse_status:1,event_only_no_player_status:1,no_exact_status:1,lookup_unverified:1}});
 a.equal(c.missing.positive_pregame_participation,4);
 a.ok(!JSON.stringify(c.officialAvailability).includes("private_detail"));
});

test("verified NFL receipt but no exact status exposes the first failed event, clock, team, player, status or publication stage",async()=>{
 const arc=memoryArchive(),row={...base,tier:"standard",offerId:"good"};
 const differently=(offerId,patch={})=>({...row,offerId,eventId:offerId,...patch});
 const offers=[row,...["event_absent","clock","team","player","status","publication","conflict"].map(k=>differently(k))];
 const status=(o,patch={})=>({eventId:o.eventId,playerId:o.playerId,team:o.team,startAt:o.startAt,status:"out",reportedAt:at,...patch});
 const rows=[status(offers[0]),status(offers[2],{startAt:"2026-12-06T18:01:00Z"}),
  status(offers[3],{team:"TEN"}),status(offers[4],{playerId:"other"}),status(offers[5],{status:"available"}),
  status(offers[6],{reportedAt:"2026-12-05T17:01:00Z"}),status(offers[7]),status(offers[7],{status:"doubtful"})];
 const raw=Buffer.from(JSON.stringify({kind:"restricted_nfl_official_pregame_status_v1",missingIsActive:false,lineupsConfirmed:false,
  sources:[{url:"https://www.nfl.com/news/nfl-week-13-injury-report-2026-season",sha256:digest,capturedAt:at}],rows}));
 const hash=require("node:crypto").createHash("sha256").update(raw).digest("hex"),k="morning/nfl-official-availability-v1/"+board.date+"/5/";
 await arc.putIfAbsent(k+hash+".json",raw);
 await arc.putIfAbsent(k+"receipt.json",Buffer.from(JSON.stringify({kind:"nfl_official_availability_archive_receipt_v1",sha256:hash,readbackAt:at})));
 const c=await attach(arc,board,offers,[],hist);
 a.equal(c.withheld,1);
 a.deepEqual(c.officialAvailability.dispositions,{exact_adverse_status:1,no_exact_status:7});
 a.deepEqual(c.officialAvailability.unmatchedNfl,{event_not_in_report:1,event_clock_unmatched:1,team_not_in_report:1,player_not_in_report:1,adverse_status_not_in_report:1,report_clock_unverified:1,eligible_status_unresolved:1});
 a.equal(c.missing.positive_pregame_participation,7);
 a.ok(offers.every(o=>o.archivedContextShadow?.availability?.positiveParticipationVerified!==true));
 a.ok(!JSON.stringify(c.officialAvailability).includes("event_absent"));
});
