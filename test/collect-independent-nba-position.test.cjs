"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {derive}=require("../scripts/collect-independent-nba-position.cjs");
const {validate}=require("../scripts/morning-court-ice-role-shadow.cjs");
function fixture(){
 const id="0022600123",startAt="2026-11-27T02:00:00Z",at="2026-11-29T04:00:00Z",roles=["PG","SG","SF","PF","C"],rows=[],players=[],competitors=[],g={gameId:id,gameStatus:3,gameStatusText:"Final",gameTimeUTC:startAt};
 for(const [i,team] of ["BOS","NYK"].entries()){
  const opponent=i?"BOS":"NYK",home=i===0,official=[],athletes=[];
  for(const [j,pos] of roles.entries()){
   const personId=100+i*10+j,firstName="Player",familyName=String(personId),stats={points:10,rebounds:3,assists:2,threePointersMade:1,steals:1,blocks:0,turnovers:2};
   rows.push({playerId:personId,team,opponent,home,minutes:30,appeared:true,identityVerified:true,officialGameFinalVerified:true,...stats});
   official.push({personId,firstName,familyName,starter:"1",position:j<2?"G":j<4?"F":"C",statistics:{...stats,reboundsTotal:3,minutes:"30:00"}});
   athletes.push({starter:true,athlete:{displayName:firstName+" "+familyName,position:{abbreviation:pos}},stats:["10","3","2","1-2","1","0","2"]});
  }
  g[home?"homeTeam":"awayTeam"]={teamTricode:team,score:50,players:official};
  players.push({team:{abbreviation:team},statistics:[{labels:["PTS","REB","AST","3PT","STL","BLK","TO"],athletes}]});
  competitors.push({homeAway:home?"home":"away",team:{abbreviation:team},score:"50"});
 }
 const target={id,home:"BOS",away:"NYK",doc:{startAt,rows}};
 const ext={header:{id:"40123",competitions:[{date:startAt,status:{type:{completed:true}},competitors}]},boxscore:{players}};
 const page=()=>Buffer.from('<script id="__NEXT_DATA__">'+JSON.stringify({props:{pageProps:{game:g}}})+'</script>');
 const secondary=()=>Buffer.from(JSON.stringify(ext));
 return {target,g,ext,at,page,secondary};
}
test("accept only independently reconciled complete exact NBA position cohorts",()=>{
 const f=fixture(),rows=derive(f.target,f.page(),f.secondary(),"40123",f.at);
 a.equal(rows.length,10);a.equal(rows[0].position,"PG");a.equal(rows[0].stats.pra,15);
 a.equal(validate({kind:"independent_court_ice_position_packet_v2",sport:"NBA",observedAt:f.at,sourceDigests:["a".repeat(64)],rows}).rows.length,10);
 f.ext.boxscore.players[0].statistics[0].athletes[0].athlete.position.abbreviation="G";
 a.throws(()=>derive(f.target,f.page(),f.secondary(),"40123",f.at),/starter_exact_position_missing/);
});
test("reject disagreement in role or retained final results",()=>{
 const f=fixture();f.g.homeTeam.players[0].position="F";
 a.throws(()=>derive(f.target,f.page(),f.secondary(),"40123",f.at),/starter_position_disagreement/);
 f.g.homeTeam.players[0].position="G";f.target.doc.rows[0].rebounds=99;
 a.throws(()=>derive(f.target,f.page(),f.secondary(),"40123",f.at),/starter_stats_disagreement/);
});

test("production NBA position collection does not probe the official page that denied access",async()=>{
 const {collect}=require("../scripts/collect-independent-nba-position.cjs");
 const archive={read:async()=>{throw Error("must not read or request")}};
 for(let i=0;i<2;i++){const r=await collect(archive);a.equal(r.status,"official_page_access_denied");a.equal(r.sourceRequests,0);a.equal(r.paidRequests,0);}
});
