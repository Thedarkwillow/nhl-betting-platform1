'use strict';
const {createHash}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const DIGEST='0026b5503334d22d9e314bd047b02fbc127f57cdb1721c247cc65d592070e626';
const PATH='research/pickfinder-public-nfl-v1/season/'+DIGEST+'.json';
const {parse}=require('../assets/independent-player-history.js');
function project(doc,digest){
 const captured=Date.parse(doc?.observedAt),games=new Map(),rows=[];
 if(!/^[a-f0-9]{64}$/.test(digest)||doc?.kind!=='nflverse_public_native_history_v1'||doc.season!==2026||
    !Number.isFinite(captured)||doc.attribution?.url!=='https://github.com/nflverse/nflverse-data'||doc.attribution?.licenseUrl!=='https://creativecommons.org/licenses/by/4.0/'||
    !Array.isArray(doc.games)||!Array.isArray(doc.playerRows))throw Error('Independent source lineage is not established.');
 for(const g of doc.games){
  if(!g||typeof g.gameId!=='string'||games.has(g.gameId))throw Error('Duplicate or absent native game identity.');
  if(g.completedScoreObserved===true&&g.season===doc.season&&Number.isFinite(Date.parse(g.startAt))&&Date.parse(g.startAt)<captured&&g.home!==g.away)games.set(g.gameId,g);
 }
 for(const x of doc.playerRows){
  const g=games.get(x?.gameId);
  if(!g||x.gameStartAt!==g.startAt||x.week!==g.week||!Number.isSafeInteger(x.stats?.attempts)||x.stats.attempts<1||
   !Number.isSafeInteger(x.stats?.passing_yards)||typeof x.playerId!=='string'||!/^[0-9]{2}-[0-9]{7}$/.test(x.playerId)||
   typeof x.name!=='string'||!x.name.trim())continue;
  const venue=x.team===g.home&&x.opponent===g.away?'home':x.team===g.away&&x.opponent===g.home?'away':null;
  if(!venue)continue;
  rows.push({sport:'NFL',playerId:x.playerId,player:x.name.trim(),market:'Passing yards',period:'Full game',
   eventId:g.gameId,season:String(doc.season),opponent:x.opponent,venue,eventAt:g.startAt,availableAt:doc.observedAt,
   status:'played',value:x.stats.passing_yards});
 }
 rows.sort((a,b)=>a.player.localeCompare(b.player)||a.playerId.localeCompare(b.playerId)||a.eventAt.localeCompare(b.eventAt));
 const result={kind:'independent_local_player_game_log_v1',source:'nflverse · 2026 archived games',sourceDigest:digest,
  observedAt:doc.observedAt,attribution:{source:'nflverse contributors',url:doc.attribution.url,licenseUrl:doc.attribution.licenseUrl,
   changes:'Filtered to completed games with recorded pass attempts and matching team, opponent and start. Projected to selected passing-yard fields.'},
  scope:'Played games with recorded pass attempts only. This is not a complete participation log.',rows};
 parse(result);
 return result;
}
function main(out){
 if(!out)throw Error('Provide a public staging output file.');
 const raw=fs.readFileSync(path.join(__dirname,'..',PATH));
 if(createHash('sha256').update(raw).digest('hex')!==DIGEST)throw Error('Independent source digest mismatch.');
 const p=project(JSON.parse(raw),DIGEST);
 fs.writeFileSync(out,JSON.stringify(p)+'\n',{flag:'wx'});
 console.log(JSON.stringify({games:new Set(p.rows.map(r=>r.eventId)).size,players:new Set(p.rows.map(r=>r.playerId)).size,typedPassingRows:p.rows.length,sourceDigest:p.sourceDigest,observedAt:p.observedAt}));
}
module.exports={project};
if(require.main===module)main(process.argv[2]);
