"use strict";
const fs=require("node:fs"),{archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {courtIce,scaleMass}=require("../src/morning-prop-market-history.cjs");
const settings={
 NBA:{market:"points",roles:["PG","SG","SF","PF","C"],unit:"starter_minute",revision:"nba_exact_starter_position_shadow_v1"},
 NHL:{market:"sog",roles:["C","LW","RW","D"],unit:"skater_minute_all_strengths",revision:"nhl_exact_skater_position_shadow_v1"}
};
const key=(...a)=>JSON.stringify(a),dt=Date.parse;
const safeId=x=>typeof x==="string"&&/^[0-9]{1,16}$/.test(x);
const team=x=>typeof x==="string"&&/^[A-Z]{2,3}$/.test(x);
const time=x=>typeof x==="string"&&x.endsWith("Z")&&Number.isFinite(dt(x));
const digest=x=>typeof x==="string"&&/^[\da-f]{64}$/.test(x);
const add=(m,k,x)=>{const a=m.get(k)??[];a.push(x);m.set(k,a);};
const flags={researchOnly:true,approved:false,exactRankVerified:false};
const pos=(sport,x)=>sport==="NHL"?({L:"LW",R:"RW",LW:"LW",RW:"RW",C:"C",D:"D"}[x]??null):settings.NBA.roles.includes(x)?x:null;
const base=(sport,date,version)=>"morning/position-shadow-v"+version+"/"+sport+"/"+date;
const marketStats=(d,r)=>d.kind.endsWith("_v1")?{[settings[d.sport].market]:r.value}:r.stats;
function validate(d){
 const c=settings[d?.sport];
 if(!c||!["independent_court_ice_position_packet_v1","independent_court_ice_position_packet_v2"].includes(d.kind)||!time(d.observedAt)||
    !Array.isArray(d.sourceDigests)||!d.sourceDigests.length||!d.sourceDigests.every(digest)||
    !Array.isArray(d.rows)||!d.rows.length||d.rows.length>40000)throw Error("invalid_position_packet");
 const unique=new Set(),sides=new Map(), games=new Map();
 for(const r of d.rows){
  const k=key(r.eventId,r.playerId),g=key(r.startAt,[r.team,r.opponent].sort()),values=Object.entries(marketStats(d,r)??{});
  if(!values.length||values.some(([m,v])=>!courtIce[d.sport].has(m)||!Number.isSafeInteger(v)||v<0))
   throw Error("invalid_position_stats");
  if(d.sport==="NBA"&&d.kind.endsWith("_v2"))for(const [m,parts] of Object.entries({pra:["points","rebounds","assists"],pr:["points","rebounds"],pa:["points","assists"],ra:["rebounds","assists"]})){
   if(Object.hasOwn(r.stats,m)&&(!parts.every(x=>Number.isSafeInteger(r.stats[x]))||r.stats[m]!==parts.reduce((n,k)=>n+r.stats[k],0)))
    throw Error("invalid_same_game_nba_sum");
  }
  if(![r.eventId,r.playerId].every(safeId)||!time(r.startAt)||!(dt(r.startAt)<dt(d.observedAt))||
     !(d.sport==="NHL"?/^\d{4}02\d{4}$/.test(r.eventId):/^002\d{7}$/.test(r.eventId))||
     !team(r.team)||!team(r.opponent)||r.team===r.opponent||!c.roles.includes(r.position)||
     !Number.isFinite(r.minutes)||r.minutes<=0||r.minutes>75||
     unique.has(k)||games.has(r.eventId)&&games.get(r.eventId)!==g)throw Error("invalid_position_row");
  unique.add(k);games.set(r.eventId,g);add(sides,key(r.eventId,r.team),r);
 }
 if([...sides.values()].some(a=>a.length!==(d.sport==="NHL"?18:5)||
    d.sport==="NBA"&&new Set(a.map(r=>r.position)).size!==5))throw Error("incomplete_position_side");
 return d;
}
async function persist(raw,archive,clock=()=>new Date().toISOString()){
 if(!Buffer.isBuffer(raw)||raw.length>12000000)throw Error("invalid_position_packet_bytes");
 const d=validate(JSON.parse(raw)),date=d.observedAt.slice(0,10),k=base(d.sport,date,d.kind.at(-1)),h=sha(raw),receiptKey=k+"/receipt.json";
 const existing=await archive.read(receiptKey,{missingOk:true});
 if(existing)return {sport:d.sport,status:"daily_position_packet_already_retained",paidRequests:0,rawRowsPublished:0};
 await immutable(archive,k+"/"+h+".json",raw);
 const readbackAt=clock();
 if(!time(readbackAt)||dt(readbackAt)<dt(d.observedAt))throw Error("invalid_archive_readback_clock");
 const proof={kind:"restricted_position_packet_receipt_v1",sport:d.sport,day:date,sha256:h,rows:d.rows.length,readbackAt};
 await immutable(archive,receiptKey,Buffer.from(JSON.stringify(proof)+"\n"));
 return {status:"restricted_position_packet_readback_verified",...proof,markets:[...new Set(d.rows.flatMap(r=>Object.keys(marketStats(d,r))))].sort(),
  games:new Set(d.rows.map(x=>x.eventId)).size,rawRowsPublished:0,paidRequests:0};
}
async function readPacket(archive,sport,at,{diagnostics=null}={}){
 // Count-only diagnostics; do not relax acceptance or fall back on corrupt
 // retained evidence. Late receipts still cannot supply a historical cutoff.
 const count=k=>{if(diagnostics)diagnostics[k]=(diagnostics[k]??0)+1;};
 const read=async(k,opt)=>{try{return await archive.read(k,opt);}catch(e){count("rolePacketArchiveReadFailed");throw e;}};
 if(!settings[sport]||!time(at)){count("rolePacketInvalidScope");return null;}
 for(let i=0;i<=7;i++)for(const version of ["2","1"]){
  const date=new Date(dt(at)-86400000*i).toISOString().slice(0,10),k=base(sport,date,version);
  const raw=await read(k+"/receipt.json",{missingOk:true});
  if(!raw){count("rolePacketReceiptMissing");continue;}
  let p;try{p=JSON.parse(raw);}catch(e){count("rolePacketReceiptInvalid");throw e;}
  if(!p||p.kind!=="restricted_position_packet_receipt_v1"||p.sport!==sport||p.day!==date||!digest(p.sha256)){
   count("rolePacketReceiptInvalid");throw Error("bad_position_receipt");
  }
  if(!time(p.readbackAt)){count("rolePacketReceiptClockInvalid");throw Error("bad_position_receipt");}
  if(dt(p.readbackAt)>dt(at)){count("rolePacketReceiptLate");continue;}
  const b=await read(k+"/"+p.sha256+".json",{missingOk:true});
  if(!b){count("rolePacketPayloadMissing");throw Error("missing_position_packet");}
  if(sha(b)!==p.sha256){count("rolePacketDigestInvalid");throw Error("bad_position_packet_digest");}
  let d;
  try{d=validate(JSON.parse(b));}catch(e){count("rolePacketPayloadInvalid");throw e;}
  if(d.rows.length!==p.rows||!d.kind.endsWith("_v"+version)||d.sport!==sport||d.observedAt.slice(0,10)!==date||dt(d.observedAt)>dt(p.readbackAt)){
   count("rolePacketBindingInvalid");throw Error("bad_position_packet_binding");
  }
  count("rolePacketVerified");
  return {...d,readbackAt:p.readbackAt,packetSha256:p.sha256};
 }
 return null;
}
function prepare(d,at,events){
 if(!d)return ()=>null;
 validate(d);
 if(!time(at)||!time(d.readbackAt)||dt(d.observedAt)>dt(d.readbackAt)||dt(d.readbackAt)>dt(at)||!digest(d.packetSha256))return ()=>null;
 const c=settings[d.sport],byPlayer=new Map(),byRole=new Map(),sides=new Map();
 // Never fit a current-opponent modifier from a previous season or stale research cohort.
 const startYear=Number(at.slice(0,4))-(Number(at.slice(5,7))<8?1:0);
 const inSeason=d.sport==="NHL"?startYear:startYear%100;
 for(const r of d.rows){
  const season=Number(r.eventId.slice(d.sport==="NHL"?0:3,d.sport==="NHL"?4:5));
  if(season!==inSeason||dt(at)-dt(r.startAt)>60*86400000)continue;
  add(sides,key(r.eventId,r.team),r);
 }
 for(const side of sides.values())for(const market of courtIce[d.sport]){
  if(!side.every(r=>Number.isSafeInteger(marketStats(d,r)[market])))continue;
  for(const r of side){const sample={...r,value:marketStats(d,r)[market]};
   add(byPlayer,key(market,r.playerId,r.team,r.position),sample);add(byRole,key(market,r.position),sample);}
 }
 const rate=a=>a.reduce((s,r)=>s+r.value,0)/a.reduce((s,r)=>s+r.minutes,0);
 const distinct=a=>new Set(a.map(r=>r.eventId)).size;
 return o=>{
  if(o.sport!==d.sport||o.period!=="full_game"||!courtIce[d.sport].has(o.market)||!Number.isFinite(o.line)||!(dt(o.startAt)>dt(at)))return null;
  const matches=events.filter(e=>e.sport===o.sport&&e.eventId===o.eventId&&dt(e.startAt)===dt(o.startAt)&&
    time(e.observedAt)&&dt(e.observedAt)<=dt(at)&&e.teams?.some(t=>t.code===o.team)&&e.teams?.some(t=>t.code===o.opponent));
  const roster=matches.length===1?matches[0].roster.filter(p=>p.playerId===o.playerId&&p.team===o.team):[];
  const position=roster.length===1?pos(o.sport,roster[0].position):null;
  if(!position)return null;
  const actualPrior=r=>r.eventId!==o.eventId&&dt(r.startAt)<dt(at);
  const own=(byPlayer.get(key(o.market,o.playerId,o.team,position))??[]).filter(actualPrior)
    .sort((a,b)=>dt(b.startAt)-dt(a.startAt)||a.eventId.localeCompare(b.eventId)).slice(0,20);
  if(own.length<8)return null;
  const peer=(byRole.get(key(o.market,position))??[]).filter(r=>actualPrior(r)&&r.playerId!==o.playerId);
  const opp=peer.filter(r=>r.opponent===o.opponent), ref=peer.filter(r=>r.opponent!==o.opponent);
  const n=distinct(opp),nr=distinct(ref);
  if(n<5||nr<20||new Set(ref.map(r=>r.opponent)).size<8||!(rate(ref)>0))return null;
  const factor=Math.max(.8,Math.min(1.2,1+(rate(opp)/rate(ref)-1)*n/(n+12)));
  const counts={higher:1,lower:1,tie:Number.isInteger(o.line)?.25:0};
  own.forEach((r,i)=>{
   const v=Math.round(r.value*factor);
   counts[v>o.line?"higher":v<o.line?"lower":"tie"]+=2**(-i/8);
  });
  const total=Object.values(counts).reduce((a,b)=>a+b,0);
  return {revision:c.revision,...flags,position,knownThrough:at,packetSha256:d.packetSha256,packetReadbackAt:d.readbackAt,
   opportunityUnit:c.unit,opponentGames:n,referenceGames:nr,opponentAllowedPerMinute:rate(opp),referencePerMinute:rate(ref),
   positionFactor:factor,priorAppearances:own.length,averageRecentMinutes:own.slice(0,5).reduce((s,r)=>s+r.minutes,0)/5,
   probability:o.market===c.market?Object.fromEntries(Object.entries(counts).map(([k,v])=>[k,v/total])):scaleMass(own,o.line,factor)};
 };
}
if(require.main===module)(async()=>console.log(JSON.stringify(await persist(fs.readFileSync(process.argv[2]),archiveFrom(process.env)))))()
 .catch(()=>{console.error("Position evidence archive rejected.");process.exitCode=1;});
module.exports={validate,persist,readPacket,prepare};
