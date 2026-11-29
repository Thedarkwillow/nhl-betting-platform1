"use strict";
const test=require("node:test"),a=require("node:assert/strict"),{review:m,reconcile}=require("../scripts/retain-official-goalie-paper.cjs");
const at="2026-11-29T19:30:00.000Z",b=x=>Buffer.from(JSON.stringify(x));
const future={id:m.eventId,gameType:2,gameDate:"2026-11-29",startTimeUTC:m.startAt,gameState:"FUT",homeTeam:{abbrev:"BOS"},awayTeam:{id:23,abbrev:"VAN"}};
const aFinal={...future,id:2026020123,gameDate:"2026-11-12",startTimeUTC:"2026-11-12T22:00:00Z",gameState:"OFF",awayTeam:{abbrev:"DET"}};
const bFinal={...aFinal,id:2026020124,homeTeam:{abbrev:"OTT"},awayTeam:{id:23,abbrev:"VAN"}};
function docs(){
 const g={gameId:aFinal.id,gameDate:aFinal.gameDate,homeRoad:"H",opponentTeamAbbrev:"DET",playerId:m.goalieId,teamAbbrev:"BOS",
  gamesPlayed:1,gamesStarted:1,saves:24,shotsAgainst:26};
 return {home:b({games:[future,aFinal]}),away:b({games:[future,bFinal]}),club:Buffer.from(m.phrase),
  roster:b({goalies:[{id:m.goalieId,firstName:{default:m.goalieFirst},lastName:{default:m.goalieLast}}]}),
  goalies:b({total:1,data:[g]}),
  shots:b({total:1,data:[{gameId:bFinal.id,gameDate:bFinal.gameDate,teamId:23,homeRoad:"R",opponentTeamAbbrev:"OTT",gamesPlayed:1,shotsForPerGame:32}]})};
}
test("requires club announcement, matching roster and independent scheduled event, plus actual prior starts",()=>{
 const v=docs(),x=reconcile(v,at);
 a.equal(x.starts.length,1);a.equal(x.finals[0].saves,24);a.equal(x.teamShots[0].shotsOnGoal,32);
 a.equal(x.starts[0].observedAt,at);
 a.throws(()=>reconcile({...v,club:Buffer.from("projected")},at),/pregame/);
 a.throws(()=>reconcile(v,m.startAt),/pregame/);
 const g=JSON.parse(v.goalies);g.data[0].gamesStarted=0;
 a.throws(()=>reconcile({...v,goalies:b(g)},at),/goalie_history/);
});
