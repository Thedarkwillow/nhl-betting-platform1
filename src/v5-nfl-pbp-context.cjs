"use strict";
// NFLverse public CC BY 4.0 play-by-play, exact verified final game identities;
// never charted routes, blitzes, pressures or projected game scores.
const dt=Date.parse,finite=Number.isFinite;
const {canonicalTeam}=require("./team-identity-registry.cjs");
const KIND="restricted_v5_nfl_pbp_opportunity_v1",SOURCE="https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_";
const team=x=>canonicalTeam("NFL",x),hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const REQUIRED=["game_id","play_id","posteam","defteam","play_type","pass_attempt","rush_attempt","receiver_player_id","rusher_player_id","passer_player_id","yardline_100","qtr","down","score_differential","qb_hit","sack","air_yards"];
const FIELDS=[...REQUIRED,"epa"];
// Narrow CSV parser: stream through one record at a time, including quoted
// comma/newline fields, and materialize only exact requested columns.
function parse(bytes,visit){
 let fields=[],header=null,wanted=null,index=0,quote=false,cell="",keep=true;
 const flush=()=>{if(keep)fields.push(cell);cell="";index++;keep=header===null||wanted.has(index);};
 const line=()=>{flush();
  if(header===null){header=fields;const resolved=FIELDS.map(k=>k==="game_id"&&!header.includes(k)?header.indexOf("nflverse_game_id"):header.indexOf(k));if(resolved.slice(0,REQUIRED.length).some(i=>i<0))throw Error("nfl_pbp_columns_missing");wanted=new Set(resolved.filter(i=>i>=0));header={resolved,ordered:[...wanted].sort((a,b)=>a-b)};}
  else{const m={};for(const [i,k] of FIELDS.entries()){const p=header.ordered.indexOf(header.resolved[i]);if(p>=0)m[k]=fields[p];}if(index>=Math.max(...header.resolved)+1)visit(m);}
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
 for(const r of finals)if(r.sport==="NFL"&&r.officialFinal===true&&r.disposition!=="verified_void"&&dt(r.startAt)<dt(r.availableAt)&&dt(r.availableAt)<=dt(at)&&team(r.team)&&team(r.opponent)){
  const id=String(r.eventId),t=team(r.team),o=team(r.opponent),g=games.get(id)??{eventId:id,startAt:r.startAt,teams:new Map(),seen:new Set()};
  if(g.startAt!==r.startAt)throw Error("nfl_pbp_final_clock_conflict");
  g.teams.set(t,o);games.set(id,g);
  if(["receiving_targets","rushing_attempts","passing_attempts"].includes(r.market)){const k=JSON.stringify([id,t,String(r.playerId),r.market]),old=reconcile.get(k);reconcile.set(k,old===undefined||old===r.value?r.value:null);}
 }
 const shells=new Map(),rows=new Map(),stats=()=>({targets:0,carries:0,attempts:0,redTargets:0,redCarries:0,airYards:0,airTargets:0,neutralPass:0,neutralRush:0,dropbacks:0,qbHits:0,hitObserved:0,sacks:0,goalTargets:0,goalCarries:0,targetLocationObserved:0,carryLocationObserved:0,scoreObserved:0,leadPass:0,leadRush:0,trailPass:0,trailRush:0,passEpa:0,passEpaN:0,rushEpa:0,rushEpaN:0});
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
  const yard=num(r.yardline_100),locationKnown=yard!==null&&yard>0&&yard<=100,red=locationKnown&&yard<=20,goal=locationKnown&&yard<=5,epa=num(r.epa),sd=num(r.score_differential),q=num(r.qtr),down=num(r.down),
   neutral=sd!==null&&Math.abs(sd)<=7&&q>=1&&q<=3&&down>=1&&down<=3;
  if(drop){a.dropbacks++;if(neutral)a.neutralPass++;
   const addDrop=p=>{if(num(r.qb_hit)!==null){p.hitObserved++;if(num(r.qb_hit)===1)p.qbHits++;}if(num(r.sack)===1)p.sacks++;if(epa!==null){p.passEpa+=epa;p.passEpaN++;}if(sd!==null){p.scoreObserved++;if(sd>7)p.leadPass++;if(sd< -7)p.trailPass++;}};
   addDrop(a);addPlayer(r.passer_player_id,p=>{p.dropbacks++;addDrop(p);if(attempt)p.attempts++;});}
  if(attempt){a.attempts++;if(r.receiver_player_id){a.targets++;if(red)a.redTargets++;if(goal)a.goalTargets++;if(locationKnown)a.targetLocationObserved++;addPlayer(r.receiver_player_id,p=>{p.targets++;if(red)p.redTargets++;if(goal)p.goalTargets++;if(locationKnown)p.targetLocationObserved++;const air=num(r.air_yards);if(air!==null){p.airYards+=air;p.airTargets++;}});}}
  if(carry){a.carries++;if(neutral)a.neutralRush++;
   const addCarry=p=>{if(red)p.redCarries++;if(goal)p.goalCarries++;if(locationKnown)p.carryLocationObserved++;if(epa!==null){p.rushEpa+=epa;p.rushEpaN++;}if(sd!==null){p.scoreObserved++;if(sd>7)p.leadRush++;if(sd< -7)p.trailRush++;}};
   addCarry(a);addPlayer(r.rusher_player_id,p=>{p.carries++;addCarry(p);});}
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
 const verifiedTotals=new Map(),conflicts=new Set();
 for(const [k,v] of reconcile){const [id,t,,market]=JSON.parse(k),q=JSON.stringify([id,t,market]);if(!finite(v)||v<0){conflicts.add(q);continue;}verifiedTotals.set(q,(verifiedTotals.get(q)??0)+v);}
 for(const k of conflicts)verifiedTotals.delete(k);
 const teams=[...shells.values()].filter(x=>shells.has(JSON.stringify([x.eventId,x.opponent]))&&x.dropbacks+x.carries>=20&&
  verifiedTotals.get(JSON.stringify([x.eventId,x.team,"passing_attempts"]))===x.attempts&&verifiedTotals.get(JSON.stringify([x.eventId,x.team,"rushing_attempts"]))===x.carries);
 return {accepted,teams:teams.map(x=>({...x,targetTotalVerified:verifiedTotals.get(JSON.stringify([x.eventId,x.team,"receiving_targets"]))===x.targets})),players};
}
function packetOK(x){return x?.kind===KIND&&hash(x.sourceDigest)&&x.source===SOURCE+x.season+".csv.gz"&&Number.isFinite(dt(x.observedAt))&&Array.isArray(x.teams)&&Array.isArray(x.players)&&x.players.length>0;}
const ratio=(a,b)=>b>0?a/b:null;
function lookup(packets){
 const memo=new WeakMap();const ordered=[...packets].sort((a,b)=>dt(b.readbackAt)-dt(a.readbackAt));
 return (g,rs)=>{
  if(g.sport!=="NFL"||!g.team||!g.opponent)return {};
  const packet=ordered.find(p=>packetOK(p)&&dt(p.observedAt)<=dt(p.readbackAt)&&dt(p.readbackAt)<=dt(g.asOf));if(!packet)return {};
  let ix=memo.get(packet);if(!ix){const players=new Map(),teams=new Map();for(const r of packet.players)(players.get(r.playerId)??players.set(r.playerId,[]).get(r.playerId)).push(r);for(const r of packet.teams)(teams.get(r.team)??teams.set(r.team,[]).get(r.team)).push(r);ix={players,teams,all:packet.teams};memo.set(packet,ix);}
  const t=team(g.team),op=team(g.opponent),prior=x=>dt(x.startAt)<dt(g.asOf)&&String(x.eventId)!==String(g.eventId),sort=(a,b)=>dt(b.startAt)-dt(a.startAt);
  const own=(ix.players.get(String(g.playerId))??[]).filter(x=>x.team===t&&prior(x)).sort(sort).slice(0,12),off=(ix.teams.get(t)??[]).filter(prior).sort(sort).slice(0,10);
  const def=ix.all.filter(x=>x.opponent===op&&prior(x)).sort(sort).slice(0,10),out={},market=g.market,
   unit=market.startsWith("receiving_")||market==="receptions"?"targets":market.startsWith("rushing_")?"carries":market.startsWith("passing_")||market==="interceptions_thrown"?"attempts":null;
  if(!unit||rs.length<8)return {};
  const dist=require("./v5-opportunity-research.cjs").distribution;
  const scale=(name,f)=>{if(finite(f)&&f>=0){const z=dist(rs.slice(0,20),g.line,r=>r.value*Math.max(.75,Math.min(1.25,1+.5*(f-1))),{minimum:8,decay:8});if(z)out[name]=z.higher;}};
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
   const rate=a=>a.every(x=>finite(x.hitObserved)&&x.hitObserved===x.dropbacks)?ratio(a.reduce((s,x)=>s+x.qbHits,0),a.reduce((s,x)=>s+x.hitObserved,0)):null,ref=rate(off),oprate=rate(def);
   if(ref>0&&oprate!==null)scale("nflObservedOpponentQbHitRate",Math.max(.5,2-oprate/ref));
  }
  // New fields require explicit recorded coverage; older archives and
  // incomplete feeds cannot manufacture zero rates from missing columns.
  const known=(xs,k)=>xs.every(x=>finite(x[k])),sum=(xs,k)=>xs.reduce((a,x)=>a+x[k],0);
  if(exact.length>=8&&market.endsWith("_touchdowns")&&unit!=="attempts"){
   const field=unit==="targets"?"goalTargets":"goalCarries",observed=unit==="targets"?"targetLocationObserved":"carryLocationObserved";
   const complete=exact.filter(x=>finite(x[field])&&x[observed]===x[unit]);
   if(complete.length>=8){const rate=xs=>ratio(sum(xs,field),sum(xs,unit)),ref=rate(complete),recent=rate(complete.slice(0,5));if(ref>0&&recent!==null)scale("nflObservedGoalLineOpportunity",recent/ref);}
  }
  if(unit!=="attempts"&&exact.length>=8&&!market.endsWith("_touchdowns")){
   const byEvent=new Map(off.map(x=>[String(x.eventId),x]));
   const paired=exact.map(x=>[x,byEvent.get(String(x.eventId))]).filter(([p,t])=>t&&p[unit]<=t[unit]&&t[unit]>0&&(unit!=="targets"||t.targetTotalVerified===true));
   const share=xs=>ratio(xs.reduce((s,[p])=>s+p[unit],0),xs.reduce((s,[,t])=>s+t[unit],0));
   if(paired.length>=8){const base=share(paired),recent=share(paired.slice(0,5));if(base>0&&recent!==null)scale(unit==="carries"?"nflObservedCarryShare":"nflObservedTargetShare",recent/base);}
  }
  if(off.length>=8&&def.length>=5){
   // Historical score-state play mix, not a forecast of a particular score.
   const q=xs=>{if(!known(xs,"scoreObserved")||!known(xs,"leadPass")||!known(xs,"trailPass")||!known(xs,"leadRush")||!known(xs,"trailRush"))return null;
    const n=sum(xs,"scoreObserved"),plays=sum(xs,"dropbacks")+sum(xs,"carries");if(n<40||n!==plays)return null;
    const pass=sum(xs,"leadPass")+sum(xs,"trailPass"),rush=sum(xs,"leadRush")+sum(xs,"trailRush");return pass+rush>=20?ratio(pass,pass+rush):null;};
   const ref=q(off),recent=q(off.slice(0,5)),opp=q(def);
   if(ref>0&&ref<1&&recent!==null&&opp!==null){const projected=(recent+opp)/2;scale("nflObservedNonNeutralPlayMix",unit==="carries"?(1-projected)/(1-ref):projected/ref);}
  }
  if(["passing_yards","rushing_yards"].includes(market)&&off.length>=5&&def.length>=5){
   const pass=market==="passing_yards",field=pass?"passEpa":"rushEpa",count=field+"N",plays=pass?"dropbacks":"carries";
   const rate=xs=>known(xs,field)&&known(xs,count)&&sum(xs,count)>=40&&sum(xs,count)>=.95*sum(xs,plays)?ratio(sum(xs,field),sum(xs,count)):null;
   const ref=rate(off),op=rate(def);
   // Signed EPA cannot be divided by a near-zero or negative baseline.
   if(finite(ref)&&finite(op))scale(pass?"nflObservedOpponentPassEpa":"nflObservedOpponentRushEpa",1+Math.max(-.25,Math.min(.25,.15*(op-ref))));
  }
  return out;
 };
}
module.exports={KIND,SOURCE,aggregate,parse,packetOK,lookup};
