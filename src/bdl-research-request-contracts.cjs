"use strict";
// Documentation-backed read-only request contracts. These functions do not fetch.
const origins="https://api.balldontlie.io";
const esports=Object.freeze({CS2:"cs",VALORANT:"valorant",DOTA2:"dota",LOL:"lol"});
const year=x=>Number.isInteger(x)&&x>=2023&&x<=2026;
const id=x=>Number.isSafeInteger(x)&&x>0;
const day=x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString().slice(0,10)===x&&x>="2023-01-01"&&x<="2026-12-31";
function build(kind,{sport,season,date,gameId,matchId,mapId,cursor=null}={}){
 const params=new URLSearchParams();let path,auth="key",paged=true;
 if(kind==="schedule"&&["NHL","NFL"].includes(sport)&&year(season)){path="/"+sport.toLowerCase()+"/v1/games";params.append("seasons[]",String(season));}
 else if(kind==="nhl_periods"&&sport==="NHL"&&year(season)){path="/nhl/v1/player_period_stats";params.set("season",String(season));params.set("postseason","false");}
 else if(kind==="nfl_snaps"&&sport==="NFL"&&year(season)){path="/nfl/v1/snap_counts";params.append("seasons[]",String(season));params.set("season_type","2");}
 else if(kind==="nfl_stats"&&sport==="NFL"&&id(gameId)){path="/nfl/v1/stats";params.append("game_ids[]",String(gameId));}
 else if(esports[sport]&&kind==="matches"&&day(date)){path="/"+esports[sport]+"/v1/matches";params.append("dates[]",date);}
 else if(esports[sport]&&kind==="maps"&&id(matchId)){path="/"+esports[sport]+"/v1/match_maps";params.set("match_id",String(matchId));}
 else if(esports[sport]&&kind==="map_stats"&&id(mapId)){path="/"+esports[sport]+"/v1/player_match_map_stats";params.set("match_map_id",String(mapId));}
 else if(kind==="stories_games"&&["NBA","NHL","NFL","MLB","WNBA"].includes(sport)&&day(date)){path="/stories/"+sport.toLowerCase()+"/games";params.set("date",date);params.set("timezone","America/Los_Angeles");auth="bearer";paged=false;}
 else if(kind==="lab_factors"&&["NBA","NHL","NFL","MLB"].includes(sport)){path="/lab/v1/factors";params.set("sport",sport.toLowerCase());auth="bearer";paged=false;}
 else if(["nba_opening_props","nba_current_props"].includes(kind)&&sport==="NBA"&&id(gameId)){path="/nba/v2/odds/player_props"+(kind==="nba_opening_props"?"/opening":"");params.set("game_id",String(gameId));paged=false;}
 else throw Error("unsupported_scope");
 if(cursor!==null&&(!paged||!id(cursor)))throw Error("invalid_cursor");
 if(paged){params.set("per_page","100");if(cursor!==null)params.set("cursor",String(cursor));}
 return {method:"GET",url:origins+path+"?"+params.toString(),auth,paged,scope:{kind,sport,season:season??null,date:date??null,gameId:gameId??null,matchId:matchId??null,mapId:mapId??null},requiresLiveEntitlement:true};
}
function historyPlan(){
 return {kind:"bdl_priority_history_plan_v1",seasons:[2023,2024,2025,2026],traditional:[...Array.from({length:4},(_,i)=>2026-i).flatMap(season=>[build("schedule",{sport:"NHL",season}),build("nhl_periods",{sport:"NHL",season}),build("schedule",{sport:"NFL",season}),build("nfl_snaps",{sport:"NFL",season})])],esports:Object.keys(esports).map(sport=>({sport,from:"2023-01-01",through:"2026-12-01",nextStages:["matches","maps","map_stats"],requiresFinalMapVerification:true})),cod:"unsupported_provider",requestsSent:0};
}
module.exports={build,historyPlan};
