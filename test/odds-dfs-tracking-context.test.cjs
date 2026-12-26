"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {attach}=require("../scripts/odds-dfs-context-features.cjs");
const S=require("../scripts/nba-shot-zone-paper.cjs");
const at="2026-12-25T22:00:00Z",seen="2026-12-24T18:00:00Z",tip="2026-12-26T02:00:00Z",digest="a".repeat(64);
function packet(tracking=true,count=35,offset=0){
 const games=Array.from({length:count},(_,i)=>{
  const home=i<8?"ORL":"LAL",away=i>=8&&i<13?"WAS":"CHI";
  const rows=[[home,away],[away,home]].flatMap(([team,opponent],j)=>Array.from({length:5},(_,l)=>{
   const m=opponent==="WAS"?4:2,t=opponent==="WAS"?3:1;
   return {playerId:String(i<8&&j===0&&l===0?111:200+(offset+i)*10+j*5+l),team,opponent,
    zones:[[5,m],[2,1],[2,1],[4,t],[2,1]],ft:2,points:2+(m+2)*2+(t+1)*3,threes:t+1};
  }));
  return {eventId:"00226"+String(offset+i+1).padStart(5,"0"),startAt:new Date(Date.UTC(2026,10,i+1,18)).toISOString(),home,away,
   officialDigest:digest,independentDigest:"b".repeat(64),rows,...(tracking?{coordinateFrame:"propline_nba_tracking_zones_v1",starters:Object.fromEntries([home,away].map(t=>[t,rows.filter(r=>r.team===t).map(r=>r.playerId)]))}:{})};
 });
 return {kind:"nba_box_reconciled_shot_zone_packet_v1",observedAt:seen,games};
}
function mem(){const m=new Map();return {read:async k=>m.get(k)??null,putIfAbsent:async(k,v)=>!m.has(k)&&!!m.set(k,v)};}
const board={sport:"NBA",date:"2026-12-25",observedAt:at};
const row=(market="points",line=14.5,extra={})=>({sport:"NBA",period:"full_game",market,team:"ORL",opponent:"WAS",nativePlayerId:"111",nativeEventId:"22600052",startAt:tip,line,statLine:line,statScale:1,identityEvidenceAt:seen,identityEvidenceAfterCapture:false,...extra});
test("secondary Odds threshold coverage uses the same separately verified tracking zone specialist as native archival research",async()=>{
 const archive=mem();await S.persist(archive,packet(),()=>seen,"propline");
 const rows=[row(),row("threePointersMade",2.5),row("pra",23.5),row("points",14.5,{identityEvidenceAfterCapture:true}),row("points",14.5,{period:"q1"})];
 const c=await attach(archive,board,rows,[],[]);
 a.equal(c.shotZone,3);a.equal(c.nbaTrackingShotZone,3);a.equal(c.nbaGeometricShotZone,0);
 for(const r of rows.slice(0,3))a.equal(r.independentContext.shotZone.revision,"nba_tracking_zone_reconciled_shadow_v1");
 a.equal(rows[0].independentContext.shotZone.playerGames,8);
 a.equal(rows[0].independentContext.shotZone.opponentGames,5);
 a.ok(rows[0].independentContext.shotZone.referenceGames>=20);
 a.equal(rows[0].independentContext.shotZone.contextOnly,false);a.ok(rows[0].independentContext.shotZone.probability);a.ok(rows[0].independentContext.shotZone.neutralProbability);
 a.equal(rows[2].independentContext.shotZone.contextOnly,true);
 a.equal(rows[2].independentContext.shotZone.probability,undefined);a.equal(rows[2].independentContext.shotZone.neutralProbability,undefined);
 a.equal(rows[3].independentContext.shotZone,null);a.equal(rows[4].independentContext.shotZone,null);
 a.equal(c.shotDiagnostics.trackingGames,35);a.equal(c.positiveParticipation,0);
});
test("tracking and geometric games cannot be pooled to meet minimum; independent geometric fallback remains valid",async()=>{
 const archive=mem();await S.persist(archive,packet(true,17),()=>seen,"propline");await S.persist(archive,packet(false,35,100),()=>seen,"daily");
 const rows=[row()];const c=await attach(archive,board,rows,[],[]);
 a.equal(c.nbaTrackingShotZone,0);a.equal(c.nbaGeometricShotZone,1);
 a.equal(rows[0].independentContext.shotZone.revision,S.REV);
 const partial=mem();await S.persist(partial,packet(true,17),()=>seen,"propline");await S.persist(partial,packet(false,18,100),()=>seen,"daily");
 const r=[row()];const q=await attach(partial,board,r,[],[]);a.equal(q.shotZone,0);a.equal(q.shotDiagnostics.trackingGames,17);a.equal(q.shotDiagnostics.geometricGames,18);
 a.equal(r[0].independentContext.shotZone,null);
});
test("later receipt cannot be attached to earlier board",async()=>{
 const archive=mem();await S.persist(archive,packet(),()=>"2026-12-26T01:00:00Z","propline");
 const rows=[row()];const q=await attach(archive,board,rows,[],[]);a.equal(q.shotZone,0);a.equal(rows[0].independentContext.shotZone,null);
});
test("two-pointer detail falls back to independently qualified geometric two-point zones when tracking contains only three-point evidence",async()=>{
 const archive=mem(),p=packet();
 for(const g of p.games)for(const r of g.rows){r.zones=r.zones.map((z,i)=>i<3?[0,0]:z);r.points=r.ft+3*r.threes;}
 await S.persist(archive,p,()=>seen,"propline");await S.persist(archive,packet(false,35,100),()=>seen,"daily");
 const rows=[row("twoPointersAttempted",7.5)];const c=await attach(archive,board,rows,[],[]);
 a.equal(c.shotZone,1);a.equal(c.nbaGeometricShotZone,1);a.equal(rows[0].independentContext.shotZone.revision,S.REV);
 a.ok(rows[0].independentContext.shotZone.zones.every(z=>!["corner3","other3"].includes(z.zone)));
 a.equal(rows[0].independentContext.shotZone.probability,undefined);
});
