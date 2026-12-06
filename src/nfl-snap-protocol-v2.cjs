"use strict";
// Pre-registered protocol v2 for the NFL snap-window comparison, written 2026-12-06 UTC before any 2026-season participation data
// exists (the nflverse 2026 participation release returned HTTP 404 that day). Seasons 2023-2025 are DEVELOPMENT ONLY: they were
// already scored in protocol v1, so no result on them can be presented as untouched evidence. The only eligible untouched
// evaluation data is regular-season games of 2026 or later, scored once, after the candidate and all settings are frozen.
const PROTOCOL=Object.freeze({
 id:"nfl-snap-window-v2",registeredAt:"2026-12-06T00:00:00Z",
 development:Object.freeze({seasons:Object.freeze([2023,2024,2025]),note:"v1 holdout is burned; used only for selection"}),
 untouched:Object.freeze({minSeason:2026,minGames:60,minPlayerGames:1500,minDistinctPlayers:300,scoredOnce:true}),
 candidates:Object.freeze([3,5,8,10,20]),baseline:20,metric:"mean absolute error of offensive snaps",
 comparison:"paired player-clustered bootstrap, Bonferroni across candidates",promotion:"none from retrospective data; independent prospective evidence required",
 licensing:"FTN Data via nflverse, CC-BY-SA 4.0; aggregate metrics only; no per-player or per-play rows published"
});
function assertUntouched(rows){
 if(!Array.isArray(rows)||!rows.length)throw Error("untouched_evaluation_empty");
 for(const r of rows)if(!Number.isInteger(r.season)||r.season<PROTOCOL.untouched.minSeason)throw Error("evaluation_data_not_untouched");
 const games=new Set(rows.map(r=>r.gameId)),players=new Set(rows.map(r=>r.playerId));
 const u=PROTOCOL.untouched;
 if(games.size<u.minGames||rows.length<u.minPlayerGames||players.size<u.minDistinctPlayers)return {eligible:false,reason:"insufficient_untouched_data",games:games.size,rows:rows.length,players:players.size};
 return {eligible:true,games:games.size,rows:rows.length,players:players.size};
}
function assertDevelopment(rows){for(const r of rows)if(!PROTOCOL.development.seasons.includes(r.season))throw Error("development_data_out_of_scope");return true;}
module.exports={PROTOCOL,assertUntouched,assertDevelopment};
