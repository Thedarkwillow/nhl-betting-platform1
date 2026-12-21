"use strict";
// NFLverse public CC BY 4.0 play-by-play, exact verified final game identities;
// never charted routes, blitzes, pressures or projected game scores.
const dt=Date.parse,finite=Number.isFinite,DAY=86400000;
const {canonicalTeam}=require("./team-identity-registry.cjs");
const KIND="restricted_v5_nfl_pbp_opportunity_v1",SOURCE="https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_";
const team=x=>canonicalTeam("NFL",x),hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const FIELDS=["game_id","play_id","posteam","defteam","play_type","pass_attempt","rush_attempt","receiver_player_id","rusher_player_id","passer_player_id","yardline_100","qtr","down","score_differential","qb_hit","sack","air_yards"];
// Narrow CSV parser: stream through one record at a time, including quoted
// comma/newline fields, and materialize only exact requested columns.
function parse(bytes,visit){
 let fields=[],header=null,wanted=null,index=0,quote=false,cell="",keep=true;
 const flush=()=>{if(keep)fields.push(cell);cell="";index++;keep=header===null||wanted.has(index);};
 const line=()=>{flush();
  if(header===null){header=fields;const resolved=FIELDS.map(k=>k==="game_id"&&!header.includes(k)?header.indexOf("nflverse_game_id"):header.indexOf(k));if(resolved.some(i=>i<0))throw Error("nfl_pbp_columns_missing");wanted=new Set(resolved);header={resolved,ordered:[...wanted].sort((a,b)=>a-b)};}
  else{const m={};for(const [i,k] of FIELDS.entries()){const p=header.ordered.indexOf(header.resolved[i]);m[k]=fields[p];}if(index>=Math.max(...header.resolved)+1)visit(m);}
  fields=[];index=0;cell="";keep=header===null||wanted.has(0);
 };
 for(let i=bytes[0]===239&&bytes[1]===187&&bytes[2]===191?3:0;i<bytes.length;i++){
  const c=bytes[i];
  if(c===34){if(quote&&bytes[i+1]===34){if(keep)cell+='"';i++;}else quote=!quote;continue;}
  if(!quote&&(c===44||c===10)){if(c===44)flush();else line();continue;}
  if(c===13&&!quote)continue;
  if(keep)cell+=String.fromCharCode(c);
 }
 if(quote)throw Error("nfl_pbp_invalid_csv");if(index||cell)line();
}
const num=x=>x!==""&&x!=null&&finite(Number(x))?Number(x):null;
function aggregate(bytes,finals,at){
 const games=new Map(),reconcile=new Map();
 for(const r of finals)if(r.sport==="NFL"&&r.officialFinal===true&&dt(r.startAt)<dt(r.availableAt)&&dt(r.availableAt)<=dt(at)&&team(r.team)&&team(r.opponent)){
  const id=String(r.eventId),t=team(r.team),o=team(r.opponent),g=games.get(id)??{eventId:id,startAt:r.startAt,teams:new Map(),players:new Map(),seen:new Set()};
  if(g.startAt!==r.startAt)throw Error("nfl_pbp_final_clock_conflict");
  g.teams.set(t,o);games.set(id,g);
  if(["receiving_targets","rushing_attempts","passing_attempts"].includes(r.market)){const k=JSON.stringify([id,t,String(r.playerId),r.market]),old=reconcile.get(k);reconcile.set(k,old===undefined||old===r.value?r.value:null);}
 }
 const shells=new Map(),rows=new Map(),stats=()=>({targets:0,carries:0,attempts:0,redTargets:0,redCarries:0,airYards:0,airTargets:0,neutralPass:0,neutralRush:0,dropbacks:0,qbHits:0});
 let accepted=0;
 parse(bytes,r=>{
  const g=games.get(r.game_id),t=team(r.posteam),o=team(r.defteam);
  if(!g||!t||g.teams.get(t)!==o||g.teams.get(o)!==t||!r.play_id||!["pass","run"].includes(r.play_type))return;
  if(g.seen.has(r.play_id))throw Error("nfl_pbp_duplicate_play");g.seen.add(r.play_id);
  const attempt=r.play_type==="pass"&&num(r.pass_attempt)===1,carry=r.play_type==="run"&&num(r.rush_attempt)===1,drop=r.play_type==="pass"&&(attempt||num(r.sack)===1);
  if(!attempt&&!carry&&!drop)return;
  const k=JSON.stringify([g.eventId,t]),a=shells.get(k)??{eventId:g.eventId,startAt:g.startAt,team:t,opponent:o,...stats()};
  shells.set(k,a);accepted++;
  const addPlayer=(id,fn)=>{if(!id||!/^\d{2}-\d{7}$/.test(id))return;const pkey=JSON.stringify([g.eventId,t,id]);const p=rows.get(pkey)??{eventId:g.eventId,startAt:g.startAt,team:t,playerId:id,...stats()};fn(p);rows.set(pkey,p);};
  const red=num(r.yardline_100)>0&&num(r.yardline_100)<=20,sd=num(r.score_differential),q=num(r.qtr),down=num(r.down),
   neutral=sd!==null&&Math.abs(sd)<=7&&q>=1&&q<=3&&down>=1&&down<=3;
  if(drop){a.dropbacks++;if(num(r.qb_hit)===1)a.qbHits++;if(neutral)a.neutralPass++;addPlayer(r.passer_player_id,p=>{p.dropbacks++;if(num(r.qb_hit)===1)p.qbHits++;if(attempt)p.attempts++;});}
  if(attempt){a.attempts++;if(r.receiver_player_id){a.targets++;if(red)a.redTargets++;addPlayer(r.receiver_player_id,p=>{p.targets++;if(red)p.redTargets++;const air=num(r.air_yards);if(air!==null){p.airYards+=air;p.airTargets++;}});}}
  if(carry){a.carries++;if(neutral)a.neutralRush++;if(red)a.redCarries++;addPlayer(r.rusher_player_id,p=>{p.carries++;if(red)p.redCarries++;});}
 });
 // No inferred zero opportunity or participation. Use exact box-reconciled
 // player-market counts; remove any disagreements from the derived feature.
 const players=[];
 for(const r of rows.values()){
  const reconciled={};
  for(const [m,k] of [["receiving_targets","targets"],["rushing_attempts","carries"],["passing_attempts","attempts"]]){
   const v=reconcile.get(JSON.stringify([r.eventId,r.team,r.playerId,m]));if(finite(v)&&v===r[k]&&v>0)reconciled[k]=true;
  }
  if(Object.keys(reconciled).length)players.push({...r,reconciled});
 }
 // Source team features require both sides and multiple recorded plays.
 const verifiedTotals=new Map();
 for(const [k,v] of reconcile){if(!finite(v))continue;const [id,t,,market]=JSON.parse(k),q=JSON.stringify([id,t,market]);verifiedTotals.set(q,(verifiedTotals.get(q)??0)+v);}
 const teams=[...shells.values()].filter(x=>shells.has(JSON.stringify([x.eventId,x.opponent]))&&x.dropbacks+x.carries>=20&&
  verifiedTotals.get(JSON.stringify([x.eventId,x.team,"passing_attempts"]))===x.attempts&&verifiedTotals.get(JSON.stringify([x.eventId,x.team,"rushing_attempts"]))===x.carries);
 return {accepted,teams,players};
}
function packetOK(x){return x?.kind===KIND&&hash(x.sourceDigest)&&x.source===SOURCE+x.season+".csv.gz"&&Number.isFinite(dt(x.observedAt))&&Array.isArray(x.teams)&&Array.isArray(x.players)&&x.players.length>0;}
const mean=a=>a.reduce((s,v)=>s+v,0)/a.length,ratio=(a,b)=>b>0?a/b:null;
function lookup(packets){
 const memo=new WeakMap();
 return (g,rs)=>{
  if(g.sport!=="NFL"||!g.team||!g.opponent)return {};
  const packet=packets.find(p=>packetOK(p)&&dt(p.observedAt)<=dt(p.readbackAt)&&dt(p.readbackAt)<=dt(g.asOf));if(!packet)return {};
  let ix=memo.get(packet);if(!ix){const players=new Map(),teams=new Map();for(const r of packet.players)(players.get(r.playerId)??players.set(r.playerId,[]).get(r.playerId)).push(r);for(const r of packet.teams)(teams.get(r.team)??teams.set(r.team,[]).get(r.team)).push(r);ix={players,teams,all:packet.teams};memo.set(packet,ix);}
  const t=team(g.team),op=team(g.opponent),prior=x=>dt(x.startAt)<dt(g.asOf)&&String(x.eventId)!==String(g.eventId),sort=(a,b)=>dt(b.startAt)-dt(a.startAt);
  const own=(ix.players.get(String(g.playerId))??[]).filter(x=>x.team===t&&prior(x)).sort(sort).slice(0,12),off=(ix.teams.get(t)??[]).filter(prior).sort(sort).slice(0,10);
  const def=ix.all.filter(x=>x.opponent===op&&prior(x)).sort(sort).slice(0,10),out={},market=g.market,
   unit=market.startsWith("receiving_")||market==="receptions"?"targets":market.startsWith("rushing_")?"carries":market.startsWith("passing_")||market==="interceptions_thrown"?"attempts":null;
  if(!unit||rs.length<8)return {};
  const dist=require("./v5-opportunity-research.cjs").distribution;
  const scale=(name,f)=>{if(finite(f)&&f>0){const z=dist(rs.slice(0,20),g.line,r=>r.value*Math.max(.75,Math.min(1.25,1+.5*(f-1))),{minimum:8,decay:8});if(z)out[name]=z.higher;}};
  const exact=own.filter(x=>x.reconciled?.[unit]);
  if(exact.length>=8&&market.endsWith("_touchdowns")&&unit!=="attempts"){
   const red=unit==="targets"?"redTargets":"redCarries",rate=a=>ratio(a.reduce((s,x)=>s+x[red],0),a.reduce((s,x)=>s+x[unit],0));
   const ref=rate(exact),r=rate(exact.slice(0,5));if(ref>0&&r!==null)scale("nflObservedRedZoneOpportunity",r/ref);
  }
  if(exact.length>=8&&market==="receiving_yards"){
   const air=a=>ratio(a.reduce((s,x)=>s+x.airYards,0),a.reduce((s,x)=>s+x.airTargets,0)),ref=air(exact),r=air(exact.slice(0,5));if(ref>0&&r!==null)scale("nflObservedAirYardsTrend",r/ref);
  }
  if(off.length>=8&&def.length>=5){
   const pass=a=>ratio(a.reduce((s,x)=>s+x.neutralPass,0),a.reduce((s,x)=>s+x.neutralPass+x.neutralRush,0)),p=pass(off),recent=pass(off.slice(0,5)),opp=pass(def);
   if(p>0&&p<1&&recent!==null&&opp!==null){const projected=(recent+opp)/2;scale("nflObservedNeutralPassRunTrend",unit==="carries"?(1-projected)/(1-p):projected/p);}
  }
  if(unit==="attempts"&&def.length>=5&&off.length>=5&&market!=="interceptions_thrown"&&market!=="passing_attempts"){
   const rate=a=>ratio(a.reduce((s,x)=>s+x.qbHits,0),a.reduce((s,x)=>s+x.dropbacks,0)),ref=rate(off),oprate=rate(def);
   if(ref>0&&oprate!==null)scale("nflObservedOpponentQbHitRate",Math.max(.5,2-oprate/ref));
  }
  return out;
 };
}
module.exports={KIND,SOURCE,aggregate,parse,packetOK,lookup};
