"use strict";
const fs=require("node:fs"), path=require("node:path"),{createHash}=require("node:crypto");
const ROOT=path.resolve(__dirname,"..");
const DIR="research/pickfinder-public-nfl-v1/season";
const hash=x=>createHash("sha256").update(x).digest("hex");
const scope={sport:"NFL",market:"rushing_yards",period:"full_game",rulesId:"nfl_full_rush_yards_v1"};
const number=Number.isSafeInteger;
const iso=t=>typeof t==="string"&&t.endsWith("Z")&&Number.isFinite(Date.parse(t));
const code=t=>typeof t==="string"&&/^[A-Z]{2,3}$/.test(t);
const player=t=>typeof t==="string"&&/^\d{2}-\d{7}$/.test(t);
const source="nflverse public NFL player game stats (CC BY 4.0)";
function accept(d,y){
 return d?.kind==="nflverse_public_native_history_v1"&&d.season===y&&
 d.attribution?.url==="https://github.com/nflverse/nflverse-data"&&
 d.attribution?.licenseUrl==="https://creativecommons.org/licenses/by/4.0/"&&
 iso(d.observedAt)&&Array.isArray(d.games)&&Array.isArray(d.playerRows);
}
function readDocs(root,years){
 const dir=path.join(root,DIR),m=new Map();
 for(const item of fs.readdirSync(dir)){
  if(!/^[a-f0-9]{64}\.json$/.test(item))continue;
  const b=fs.readFileSync(path.join(dir,item));if(hash(b)!==item.slice(0,64))continue;
  const d=JSON.parse(b);if(!years.includes(d.season)||!accept(d,d.season))continue;
  const older=d.season!==years.at(-1);
  if(older&&d.completeHistoricalSeason!==true)continue;
  if(!m.has(d.season)||Date.parse(d.observedAt)>Date.parse(m.get(d.season).doc.observedAt))
   m.set(d.season,{doc:d,digest:item.slice(0,64)});
 }
 if(years.some(y=>!m.has(y)))throw Error("One or more NFL archive seasons are unavailable.");
 return years.map(y=>m.get(y));
}
function project(items,seasons){
 const history=[],defense=[],sources=[];
 for(const item of items){
  const d=item.doc,y=d?.season,at=d?.observedAt;
  if(!accept(d,y)||!/^[a-f0-9]{64}$/.test(item.digest))throw Error("Invalid source season.");
  const g=new Map(),seen=new Set(),duplicates=new Set(),byGame=new Map(), totals=new Map();
  for(const x of d.games){
   if(!x||typeof x.gameId!=="string"||g.has(x.gameId))throw Error("Duplicate NFL event.");
   g.set(x.gameId,x);
  }
  for(const x of d.playerRows){
   const game=g.get(x?.gameId);
   if(!game||game.completedScoreObserved!==true||game.season!==y||!iso(game.startAt)||
     Date.parse(game.startAt)>=Date.parse(at)||x.gameStartAt!==game.startAt||!player(x.playerId)||
     !code(x.team)||!code(x.opponent)||x.team===x.opponent||
     !((x.team===game.home&&x.opponent===game.away)||(x.team===game.away&&x.opponent===game.home)))continue;
   const k=JSON.stringify([x.gameId,x.playerId]);
   if(seen.has(k)){duplicates.add(k);continue;}
   seen.add(k);
   if(!byGame.has(x.gameId))byGame.set(x.gameId,[]);
   byGame.get(x.gameId).push({row:x,key:k});
  }
  for(const [gameId,rr] of byGame){
   const scheduled=g.get(gameId),twoSides=new Set(rr.map(x=>x.row.team)), blocked=new Set();
   for(const {row:x,key:k} of rr){
    const s=x.stats;
    if(duplicates.has(k)||!number(s?.carries)||s.carries<0||
     !number(s?.rushing_yards)||(s.carries===0&&s.rushing_yards!==0)){blocked.add(x.team);continue;}
    if(s.carries===0)continue;
    const event={...scope,source,playerId:x.playerId,season:String(y),eventId:gameId,opponent:x.opponent,eventAt:x.gameStartAt,
     availableAt:at,status:"played",value:s.rushing_yards,workload:{metric:"recorded_carries",value:s.carries,unit:"carry"}};
    history.push(event);
    const k2=JSON.stringify([gameId,x.team]),v=totals.get(k2)??{team:x.team,event,carries:0,yards:0};
    v.carries+=s.carries;v.yards+=s.rushing_yards;totals.set(k2,v);
   }
   if(twoSides.size!==2)continue;
   for(const t of [scheduled.home,scheduled.away]){
    const v=totals.get(JSON.stringify([gameId,t]));
    if(!v||blocked.has(t)||v.carries<=0)continue;
    const x=v.event;
    defense.push({...scope,source,defense:x.opponent,role:"all_rushers",season:x.season,eventId:x.eventId,
     eventAt:x.eventAt,availableAt:at,allowed:v.yards,opportunities:v.carries,opportunityUnit:"carry"});
   }
  }
  sources.push({season:y,digest:item.digest,availableAt:at});
 }
 return {kind:"current_prop_nfl_rush_context_v1",seasons:{completed:seasons.slice(0,3).map(String),active:String(seasons[3])},
   history,defense,sources,historyDenominator:"Player-game rows with positive recorded carries only. DNP and zero-carry games not certified.",
   defenseDenominator:"Recorded team-game rushing yards and carries from present player rows; all rushers including QBs, not RB-specific or official team rush totals.",
   attribution:{publisher:"nflverse contributors",sourceUrl:"https://github.com/nflverse/nflverse-data",license:"CC BY 4.0",
    licenseUrl:"https://creativecommons.org/licenses/by/4.0/",changes:"Selected regular-season NFL rushing yard and carry facts, derived game and opponent aggregates"}};
}
function main(target){
 if(!target)throw Error("Provide an output path.");
 const active=2026,years=[2023,2024,2025,active];
 const write=project(readDocs(ROOT,years),years);
 fs.writeFileSync(target,JSON.stringify(write)+"\n",{flag:"wx"});
 console.log(JSON.stringify({historyRows:write.history.length,defenseRows:write.defense.length,sources:write.sources,
  paidRequests:0,originalOfferVerification:false}));
}
if(require.main===module)main(process.argv[2]);
module.exports={readDocs,project};
