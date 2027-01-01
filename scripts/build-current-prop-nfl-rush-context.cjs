"use strict";
const fs=require("node:fs"), path=require("node:path"),{createHash}=require("node:crypto");
const ROOT=path.resolve(__dirname,"..");
const postseason=require("../src/nfl-postseason.cjs");
const DIR="research/pickfinder-public-nfl-v1/season";
const hash=x=>createHash("sha256").update(x).digest("hex");
const {NFL_STATS,nflScope}=require("../assets/current-prop-research.js");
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
// An NFL season is named after the year it starts in and its regular season ends in January, so from January to July the
// active season is last year's. A calendar year used here dropped the unfinished season from every reader on January 1.
function nflSeason(at){
 const t=Date.parse(at);if(!Number.isFinite(t))throw Error("Invalid NFL season clock.");
 const [y,m]=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit"}).format(t).split("-").map(Number);
 return m>=8?y:y-1;
}
// cache (optional Map): parsed files keyed by path, size and mtime, for callers that read the same seasons repeatedly
// at different cutoffs. Selection by cutoff below is unchanged; cached docs must be treated as read-only.
function readDocs(root,years,{notAfter=null,allowMissing=false,cache=null}={}){
 if(notAfter!==null&&!iso(notAfter))throw Error("Invalid archive cutoff.");
 const dir=path.join(root,DIR),m=new Map(),active=Math.min(years.at(-1),nflSeason(notAfter??new Date().toISOString()));
 for(const item of fs.readdirSync(dir)){
  if(!/^[a-f0-9]{64}\.json$/.test(item))continue;
  const file=path.join(dir,item),st=cache?fs.statSync(file):null,ck=cache?[file,st.size,st.mtimeMs].join("|"):null;
  let d=cache?.get(ck);
  if(d===undefined){const b=fs.readFileSync(file);d=hash(b)===item.slice(0,64)?JSON.parse(b):null;cache?.set(ck,d);}
  if(d===null)continue;if(!years.includes(d.season)||!accept(d,d.season)||(notAfter!==null&&Date.parse(d.observedAt)>Date.parse(notAfter)))continue;
  const older=d.season<active;
  if(older&&d.completeHistoricalSeason!==true)continue;
  if(!m.has(d.season)||Date.parse(d.observedAt)>Date.parse(m.get(d.season).doc.observedAt))
   m.set(d.season,{doc:d,digest:item.slice(0,64)});
 }
 if(!allowMissing&&years.some(y=>!m.has(y)))throw Error("One or more NFL archive seasons are unavailable.");
 // Playoff games live in their own archive and join the season they belong to. A caller that needs regular-season games
 // only can drop them with isPostseasonEvent() (src/nfl-postseason.cjs).
 return years.flatMap(y=>m.has(y)?[postseason.merge(m.get(y),postseason.read(root,y,{notAfter,cache}))]:[]);
}
function project(items,seasons,market="rushing_yards",marketFormat=false){
 const scope=nflScope({sport:"NFL",market,period:"full_game"});
 if(!scope)throw Error("Unsupported NFL source market.");
 const [field,work,unit,role]=NFL_STATS[market], fields=work.split("+");
 const nn=x=>number(x)&&x>=0;
 const opportunities=s=>fields.every(k=>nn(s?.[k]))?fields.reduce((n,k)=>n+s[k],0):null;
 const value=s=>field==="kicking_points"?
   (nn(s?.fg_made)&&nn(s?.pat_made)?3*s.fg_made+s.pat_made:null):s?.[field];
 const workloadMetric="recorded_"+work.replaceAll("+","_plus_");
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
    const s=x.stats, op=opportunities(s), v0=value(s);
    const bounded=["completions","receptions","fg_made","pat_made","passing_interceptions","passing_tds","receiving_tds","rushing_tds"].includes(field);
    if(duplicates.has(k)||op===null||!number(v0)||(!field.endsWith("_yards")&&v0<0)||
        (op===0&&v0!==0)||(bounded&&v0>op)||
        (field==="kicking_points"&&(s.fg_made>s.fg_att||s.pat_made>s.pat_att))){blocked.add(x.team);continue;}
    if(op===0)continue;
    const event={...scope,source,playerId:x.playerId,season:String(y),eventId:gameId,opponent:x.opponent,eventAt:x.gameStartAt,
     availableAt:at,status:"played",value:v0,workload:{metric:workloadMetric,value:op,unit}};
    history.push(event);
    const k2=JSON.stringify([gameId,x.team]),v=totals.get(k2)??{team:x.team,event,carries:0,yards:0};
    v.carries+=op;v.yards+=v0;totals.set(k2,v);
   }
   if(twoSides.size!==2)continue;
   for(const t of [scheduled.home,scheduled.away]){
    const v=totals.get(JSON.stringify([gameId,t]));
    if(!v||blocked.has(t)||v.carries<=0)continue;
    const x=v.event;
    defense.push({...scope,source,defense:x.opponent,role,season:x.season,eventId:x.eventId,
     eventAt:x.eventAt,availableAt:at,allowed:v.yards,opportunities:v.carries,opportunityUnit:unit});
   }
  }
  sources.push({season:y,digest:item.digest,availableAt:at});
 }
 return {kind:marketFormat?"current_prop_nfl_market_context_v1":"current_prop_nfl_rush_context_v1",...(marketFormat?{market}:{}),seasons:{completed:seasons.slice(0,3).map(String),active:String(seasons[3])},
   history,defense,sources,historyDenominator:"Positive recorded "+unit+" player-games only. Zero-opportunity appearances and DNP are not certified.",
   defenseDenominator:"Opposing team game aggregates from present player rows in "+role+" only. Not position-specific and not official team totals.",
   attribution:{publisher:"nflverse contributors",sourceUrl:"https://github.com/nflverse/nflverse-data",license:"CC BY 4.0",
    licenseUrl:"https://creativecommons.org/licenses/by/4.0/",changes:"Selected NFL regular-season player game facts and derived market cohort opponent aggregates"}};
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
module.exports={readDocs,project,ROOT,nflSeason};
