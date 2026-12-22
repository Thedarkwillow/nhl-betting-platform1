"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {build,boxRows,collect}=require("../scripts/build-nhl-position-packet.cjs");
const role=require("../scripts/morning-court-ice-role-shadow.cjs");
const at="2026-12-22T11:10:00.000Z";
function skaters(base,n=18){return Array.from({length:n},(_,i)=>({playerId:base+i,position:i<12?["C","L","R"][i%3]:"D",toi:"15:30",
 goals:0,assists:i%2,points:i%2,sog:2,hits:1,blockedShots:0}));}
function box(id,start,{home="BOS",away="TOR",n=18}={}){
 const s=skaters(1000+Number(id.slice(-3))*100,n),t=skaters(500000+Number(id.slice(-3))*100,18);
 return {raw:Buffer.from(JSON.stringify({id:Number(id),gameType:2,gameState:"OFF",startTimeUTC:start,homeTeam:{abbrev:home},awayTeam:{abbrev:away},
  playerByGameStats:{homeTeam:{forwards:s.slice(0,12),defense:s.slice(12)},awayTeam:{forwards:t.slice(0,12),defense:t.slice(12)}}}))};
}
test("official boxscores become a valid v2 NHL position packet with exact 18-skater sides",()=>{
 const {packet,diagnostics}=build([box("2026020100","2026-12-20T00:00:00Z"),box("2026020101","2026-12-21T00:00:00Z")],at);
 a.equal(packet.kind,"independent_court_ice_position_packet_v2");a.equal(packet.rows.length,72);
 a.equal(diagnostics.kept,2);a.equal(packet.sourceDigests.length,2);
 a.deepEqual(new Set(packet.rows.map(r=>r.position)),new Set(["C","LW","RW","D"]));
 a.equal(packet.rows[0].minutes,15.5);a.deepEqual(Object.keys(packet.rows[0].stats).sort(),["assists","blockedShots","goals","hits","points","sog"]);
 role.validate(packet);
});
test("incomplete, future, stale, duplicate or archive-contradicted games are dropped",()=>{
 const ok=box("2026020100","2026-12-20T00:00:00Z");
 a.equal(boxRows(JSON.parse(box("2026020102","2026-12-20T00:00:00Z",{n:17}).raw)),null);
 const preseason=JSON.parse(ok.raw);preseason.gameType=1;a.equal(boxRows(preseason),null);
 const live=JSON.parse(ok.raw);live.gameState="LIVE";a.equal(boxRows(live),null);
 const r=build([ok,ok,box("2026020103","2026-12-23T00:00:00Z"),box("2026020104","2026-09-01T00:00:00Z"),box("2026020102","2026-12-20T00:00:00Z",{n:17})],at);
 a.equal(r.diagnostics.kept,1);a.equal(r.diagnostics.outsideWindow,2);a.equal(r.diagnostics.incomplete,1);
 const archived={kind:"nhl_official_recent_final_stats_v1",games:[{event:{eventId:"2026020100"},rows:[{playerId:"11000",team:"BOS",stats:{sog:9}}]}]};
 a.throws(()=>build([ok],at,[archived]),/no_complete_nhl_games/);
 const agreeing={...archived,games:[{event:{eventId:"2026020100"},rows:[{playerId:"11000",team:"BOS",stats:{sog:2,goals:0}}]}]};
 a.equal(build([ok],at,[agreeing]).diagnostics.kept,1);
});
test("collect lists completed regular-season games from the daily score pages, then reads each boxscore once",async()=>{
 const urls=[];
 const fetcher=async u=>{urls.push(u);
  if(u.includes("/score/2026-12-21"))return Buffer.from(JSON.stringify({games:[{id:2026020100,gameType:2,gameState:"OFF"},{id:2026010001,gameType:1,gameState:"OFF"},{id:2026020101,gameType:2,gameState:"FUT"}]}));
  if(u.includes("/score/"))return Buffer.from(JSON.stringify({games:[]}));
  return box("2026020100","2026-12-21T00:00:00Z").raw;};
 const r=await collect(at,{days:2,fetcher});
 a.equal(r.games,1);a.equal(r.boxes.length,1);a.equal(urls.filter(u=>u.includes("boxscore")).length,1);
});
test("a built packet feeds the existing morning positionShadow end to end",async()=>{
 const T=["BOS","TOR","MTL","OTT","BUF","DET","TBL","FLA","NYR","NJD"],boxes=[];
 const side=ti=>Array.from({length:18},(_,k)=>({playerId:(ti+1)*1000+k,position:k<12?["C","L","R"][k%3]:"D",toi:"16:00",goals:0,assists:0,points:k%3,sog:1+(k+ti)%4,hits:1,blockedShots:0}));
 for(let i=0;i<60;i++){
  const h=i%10,w=(i+1+Math.floor(i/10))%10===h?(h+5)%10:(i+1+Math.floor(i/10))%10,s=side(h),t=side(w);
  boxes.push({raw:Buffer.from(JSON.stringify({id:2026020200+i,gameType:2,gameState:"OFF",startTimeUTC:new Date(Date.parse("2026-11-01T00:00:00Z")+i*86400000*0.8).toISOString(),
   homeTeam:{abbrev:T[h]},awayTeam:{abbrev:T[w]},playerByGameStats:{homeTeam:{forwards:s.slice(0,12),defense:s.slice(12)},awayTeam:{forwards:t.slice(0,12),defense:t.slice(12)}}}))});
 }
 const {packet}=build(boxes,at),map=new Map(),store={putIfAbsent:async(k,b)=>{if(map.has(k))return false;map.set(k,b);return true;},read:async(k,o)=>map.get(k)??(o?.missingOk?null:undefined)};
 const persisted=await role.persist(Buffer.from(JSON.stringify(packet)),store,()=>at);
 a.equal(persisted.status,"restricted_position_packet_readback_verified");
 const board="2026-12-22T14:00:00.000Z",read=await role.readPacket(store,"NHL",board);
 a.equal(read.rows.length,packet.rows.length);
 const start="2026-12-23T00:00:00Z",o={sport:"NHL",market:"sog",period:"full_game",line:2.5,playerId:"1000",team:"BOS",opponent:"TOR",eventId:"2026020999",startAt:start};
 const events=[{sport:"NHL",eventId:o.eventId,startAt:start,observedAt:"2026-12-22T12:00:00Z",teams:[{code:"BOS"},{code:"TOR"}],roster:[{playerId:"1000",team:"BOS",position:"C"}]}];
 const x=role.prepare(read,board,events)(o);
 a.equal(x?.revision,"nhl_exact_skater_position_shadow_v1");a.ok(x.priorAppearances>=8);
});
