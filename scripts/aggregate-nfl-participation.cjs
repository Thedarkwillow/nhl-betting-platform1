"use strict";
// Aggregates FTN Data via nflverse participation (CC BY-SA 4.0) into per-game offensive play counts per player and team.
// Input files live only in a temporary runner directory; output is a temporary, uncommitted intermediate. Nothing here is published.
const fs=require("node:fs");
const ATTRIBUTION="Participation data: FTN Data via nflverse, licensed CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/).";
function splitCsv(line){const out=[];let cur="",q=false;for(let i=0;i<line.length;i++){const c=line[i];
 if(q){if(c==='"'){if(line[i+1]==='"'){cur+='"';i++;}else q=false;}else cur+=c;}else if(c==='"')q=true;else if(c===","){out.push(cur);cur="";}else cur+=c;}
 out.push(cur);return out;}
function aggregate(text,games={}){
 const lines=text.split(/\r?\n/);const h=splitCsv(lines[0]),ix=n=>h.indexOf(n);
 const g=ix("nflverse_game_id"),t=ix("possession_team"),o=ix("offense_players"),pid=ix("play_id");
 if(g<0||t<0||o<0||pid<0)throw Error("participation_columns");
 let plays=0;
 for(let i=1;i<lines.length;i++){if(!lines[i])continue;const f=splitCsv(lines[i]);const game=f[g],team=f[t],players=(f[o]||"").split(";").filter(x=>/^00-\d{7}$/.test(x));
  if(!game||!team||players.length<9||players.length>11)continue;plays++;
  const G=games[game]??={teams:{},players:{}};G.teams[team]=(G.teams[team]??0)+1;
  for(const p of players){const P=G.players[p]??={team,snaps:0};P.snaps++;}}
 return {games,plays};
}
if(require.main===module){
 const [out,metaPath,...files]=process.argv.slice(2);let games={},plays=0,read=[];
 // Release metadata (GitHub release asset updated_at): the verified upload clock of the exact file version downloaded.
 const meta=JSON.parse(fs.readFileSync(metaPath,"utf8")),uploaded={};
 for(const f of files){if(!fs.existsSync(f))continue;const name=f.split("/").pop(),at=meta[name];
  if(!at||!Number.isFinite(Date.parse(at)))throw Error("missing_release_clock_"+name);
  const before=new Set(Object.keys(games));const r=aggregate(fs.readFileSync(f,"utf8"),games);games=r.games;plays+=r.plays;read.push(name);uploaded[name]=at;
  for(const g of Object.keys(games))if(!before.has(g))games[g].uploadedAt=at;}
 fs.writeFileSync(out,JSON.stringify({kind:"nfl_participation_snap_aggregate_v1",attribution:ATTRIBUTION,files:read,uploaded,plays,games}));
 console.log(JSON.stringify({files:read,uploaded,plays,games:Object.keys(games).length}));
}
module.exports={aggregate,splitCsv,ATTRIBUTION};
