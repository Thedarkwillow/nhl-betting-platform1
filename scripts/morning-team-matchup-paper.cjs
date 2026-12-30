"use strict";
const {archiveFrom,immutable,sha}=require("./morning-board-identity-join.cjs");
const {scaleMass}=require("../src/morning-prop-market-history.cjs");
const {validNhlTeamRows}=require("./build-nhl-matchup-summary.cjs");
const {execFile}=require("node:child_process"),run=require("node:util").promisify(execFile);
const REV="verified_team_workload_matchup_shadow_v1",dt=Date.parse,now=()=>new Date().toISOString();
const H=3600000,D=24*H,club=t=>/^[A-Z]{2,4}$/.test(t??""),digest=x=>/^[a-f0-9]{64}$/.test(x??"");
const read=x=>JSON.parse(x.toString()),bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),n=x=>Number.isSafeInteger(x)&&x>=0;
const site="https://thedarkwillow.github.io/nhl-betting-platform1/data/";
const files={NFL:["team-matchup-desk","independent-nfl-receptions-detail"],NBA:["nba-matchup-scoring"],NHL:["nhl-matchup-summary"]};
const alias={LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"},canonical=t=>alias[t]??t;
const Z=["behind","short","intermediate","deep"].flatMap(x=>["left","middle","right"].map(y=>x+"_"+y));
const known=(d,at)=>Number.isFinite(dt(d?.observedAt))&&dt(d.observedAt)<=dt(at)&&dt(at)-dt(d.observedAt)<=48*H;
const sum=(a,f)=>a.reduce((t,r)=>t+f(r),0),ratio=(x,y)=>y>0?x/y:null;
const matchId=x=>/^\d{2}-\d{7}$/.test(x??"");
function zones(d,attempts,successes){
 if(!d||typeof d!=="object"||Array.isArray(d))throw Error("invalid_zones");
 const z=Z.map(k=>[d[k+"t"]??0,d[k+"r"]??0]);
 if(!z.flat().every(n)||z.some(([t,c])=>c>t)||sum(z,x=>x[0])>attempts||sum(z,x=>x[1])>successes)throw Error("invalid_zones");
 return z;
}
function standings(s,d,at){
 const nba=s==="NBA", len=nba?4:8, count=nba?30:32,
 expected=nba?"nba_standings_scoring_v1":"nhl_official_matchup_summary_v1";
 if(d?.kind!==expected||d.season!=="2026–27"||!digest(d.digest)||!known(d,at)||!Array.isArray(d.rows)||d.rows.length!==count||
  (!nba&&!validNhlTeamRows(d.rows))||new Set(d.rows.map(r=>r[0])).size!==count||d.rows.some(r=>r.length!==len||!club(r[0])||!r.slice(1,nba?4:6).every(n)||r[1]<5||
   (!nba&&!r.slice(6).every(x=>Number.isFinite(x)&&x>=0&&x<=100)))||
  sum(d.rows,r=>r[2])!==sum(d.rows,r=>r[3])||(!nba&&sum(d.rows,r=>r[4])!==sum(d.rows,r=>r[5])))throw Error("invalid_or_stale_team_summary");
 return {teamRows:d.rows,sourceAt:d.observedAt};
}
function football(t,p,at){
 const s=t?.kind==="team_matchup_desk_v1"&&t.sports?.NFL;
 if(!s||s.season!=="2026"||p?.kind!=="independent_nfl_receptions_detail_v1"||p.season!=="2026"||
  !known(p,at)||!digest(p.sourceDigest)||!Array.isArray(s.events)||!Array.isArray(p.teamRows))throw Error("invalid_or_stale_nfl_packets");
 const ids=new Set(),teamGames=[];
 for(const [id,start,sides,available] of s.events){
  if(ids.has(id)||!/^2026_\d{2}_[A-Z]{2,4}_[A-Z]{2,4}$/.test(id)||!(dt(start)<dt(available)&&dt(available)<=dt(at))||
   sides?.length!==2||sides[0][0]===sides[1][0]||sides.some(([c,v])=>!club(c)||v?.length!==2||!v.every(n)))throw Error("invalid_team_event");
  ids.add(id);teamGames.push([id,start,sides,available]);
 }
 if(!teamGames.length||dt(at)-Math.max(...teamGames.map(r=>dt(r[1])))>21*D)throw Error("stale_nfl_team_event");
 const players=[],seen=new Set();
 for(const r of p.teamRows.filter(x=>x[4]==="Full game")){
  const [id,team,opp,start,,pass,run,targets,redTargets,rc,extra]=r;
  const pair=id.split("_").slice(-2).map(canonical);
  const token=id+"|"+team;
  if(seen.has(token)||!(dt(start)<dt(p.observedAt))||team===opp||pair.length!==2||
   !pair.includes(team)||!pair.includes(opp)||![pass,run,targets,redTargets].every(n)||redTargets>targets||!Array.isArray(rc))
   throw Error("invalid_nfl_usage");
  seen.add(token);
  const rec=rc.map(([pid,,role,t,c,red,data])=>{
   if(!matchId(pid)||![t,c,red].every(n)||c>t||red>t)throw Error("invalid_receiver");
   return [pid,role,t,c,red,zones(data,t,c)];
  });
  const qb=Array.isArray(extra?.passers)?extra.passers.map(([pid,,a])=>{
   if(!matchId(pid)||!n(a.n)||!n(a.c)||a.c>a.n)throw Error("invalid_passer");
   return [pid,a.n,a.c,zones(a,a.n,a.c)];
  }):null;
  const rush=Array.isArray(extra?.rushers)?extra.rushers.map(([pid,,a])=>{
   if(!matchId(pid)||!n(a.n)||!n(a.rz)||a.rz>a.n)throw Error("invalid_rusher");
   return [pid,a.n,a.rz];
  }):null;
  if([rec,qb,rush].some(a=>a&&new Set(a.map(x=>x[0])).size!==a.length)||
     sum(rec,x=>x[2])!==targets||sum(rec,x=>x[4])!==redTargets)throw Error("invalid_team_denom");
  players.push({id,team,opp,start,pass,run,targets,redTargets,rec,qb,rush});
 }
 if(new Set(players.map(p=>p.team)).size!==32||!players.some(p=>p.qb)&&!players.some(p=>p.rush))throw Error("insufficient_nfl_packet");
 return {teamGames,players,sourceAt:p.observedAt};
}
function normalized(s,docs,at){
 return s==="NFL"?football(...docs,at):standings(s,docs[0],at);
}
const base=(sport,at)=>"morning/team-workload-matchup-v1/"+at.slice(0,10)+"/"+sport;
async function archivePacket(a,s,raw,clock=now){
 const t=clock(),k=base(s,t),b=bytes({kind:"restricted_team_workload_matchup_v1",sport:s,observedAt:t,
  sources:raw.map(sha),data:normalized(s,raw.map(read),t)}),key=sha(b);
 await immutable(a,k+"/"+key+".json",b);
 const readbackAt=clock();
 if(!(dt(readbackAt)>=dt(t)))throw Error("invalid_matchup_clock");
 await immutable(a,k+"/receipt.json",bytes({kind:"team_workload_matchup_receipt_v1",key,readbackAt}));
 return {status:"matchup_input_readback_verified",sourceFiles:raw.length,readbackAt,sha256:key,
  teams:s==="NFL"?new Set(read(b).data.players.map(p=>p.team)).size:read(b).data.teamRows.length,
  teamGames:s==="NFL"?read(b).data.teamGames.length:sum(read(b).data.teamRows,x=>x[1])/2};
}
async function readPacket(a,s,at){
 for(let i=0;i<3;i++){
  const day=new Date(dt(at)-i*D).toISOString(),k=base(s,day),b=await a.read(k+"/receipt.json",{missingOk:true});
  if(!b)continue;
  const r=read(b);
  if(r.kind!=="team_workload_matchup_receipt_v1"||!digest(r.key)||!Number.isFinite(dt(r.readbackAt)))throw Error("invalid_matchup_receipt");
  if(dt(r.readbackAt)>dt(at))continue;
  const raw=await a.read(k+"/"+r.key+".json");
  if(!raw||sha(raw)!==r.key)throw Error("matchup_digest_mismatch");
  const p=read(raw);
  if(p.kind!=="restricted_team_workload_matchup_v1"||p.sport!==s||p.sources?.length!==files[s].length||!p.sources.every(digest)||
   p.observedAt.slice(0,10)!==day.slice(0,10)||!(dt(p.data?.sourceAt)<=dt(p.observedAt)&&dt(p.observedAt)<=dt(r.readbackAt)))throw Error("invalid_matchup_scope");
  if(dt(at)-dt(p.data.sourceAt)>48*H)continue;
  if(s==="NHL"&&!validNhlTeamRows(p.data.teamRows))throw Error("invalid_or_stale_team_summary");
  return {...p,readbackAt:r.readbackAt,receipt:r.key};
 }
 return null;
}
const bounded=(x,low,high)=>Math.max(low,Math.min(high,x));
const GROUP={
 passing_attempts:["QB",0],passing_completions:["QB",0],passing_yards:["QB",0],passing_touchdowns:["QB",0],
 receiving_targets:["REC",0],receptions:["REC",0],receiving_yards:["REC",0],receiving_touchdowns:["REC",0],
 rushing_attempts:["RUN",1],rushing_yards:["RUN",1],rushing_touchdowns:["RUN",1]
};
function playerInput(games,league,o,kind){
 const own=games.filter(x=>x.team===o.team),selected=[];
 for(const x of own){
  const player=kind==="REC"?x.rec.find(r=>r[0]===o.playerId&&["WR","TE"].includes(r[1])):
   (kind==="QB"?x.qb:x.rush)?.find(r=>r[0]===o.playerId);
  if(!player)continue;
  selected.push(kind==="REC"?[player[2],x.targets,player[4],x.redTargets,player[5]]:
   kind==="QB"?[player[1],sum(x.qb,r=>r[1]),0,0,player[3]]:
   [player[1],sum(x.rush,r=>r[1]),player[2],sum(x.rush,r=>r[2]),null]);
 }
 if(selected.length<5)return null;
 const long=selected.slice(0,12),recent=long.slice(0,4),opportunities=sum(long,r=>r[0]);
 if(opportunities<15||sum(long,r=>r[1])<20)return null;
 const share=ratio(opportunities,sum(long,r=>r[1])),recentShare=ratio(sum(recent,r=>r[0]),sum(recent,r=>r[1]));
 if(share===null||share<=0||recentShare===null)return null;
 let factor=bounded(1+.5*(recentShare/share-1),.90,1.10);
 const redShare=ratio(sum(long,r=>r[2]),sum(long,r=>r[3])),redRecent=ratio(sum(recent,r=>r[2]),sum(recent,r=>r[3]));
 if(o.market.endsWith("touchdowns")&&redShare>0&&redRecent!==null&&sum(long,r=>r[3])>=12)
  factor*=bounded(1+.35*(redRecent/redShare-1),.92,1.08);
 const passRate=ratio(sum(own,g=>g.pass),sum(own,g=>g.pass+g.run)),leagueRate=ratio(sum(league,g=>g.pass),sum(league,g=>g.pass+g.run));
 if(passRate!==null&&leagueRate>0&&leagueRate<1){
  const rel=kind==="RUN"?(1-passRate)/(1-leagueRate):passRate/leagueRate;
  factor*=bounded(1+.2*(rel-1),.95,1.05);
 }
 const ownZ=Z.map((_,i)=>sum(long,r=>r[4]?.[i]?.[0]??0)),covered=sum(ownZ,x=>x);
 const opponents=league.filter(x=>x.opp===o.opponent),rest=league.filter(x=>x.opp!==o.opponent);
 let useZones=0,zoneSum=0,zoneWeight=0;
 if(kind!=="RUN"&&!o.market.endsWith("attempts")&&o.market!=="receiving_targets"&&covered>=15&&opponents.length>=5&&rest.length>=24){
  for(let i=0;i<Z.length;i++){
   const count=(a,j)=>sum(a,x=>sum(x.rec,r=>r[5][i][j]));
   const oa=count(opponents,0),la=count(rest,0);
   if(ownZ[i]<3||oa<8||la<30)continue;
   const ref=count(rest,1)/la;
   if(ref<=0)continue;
   const allowed=(count(opponents,1)+24*ref)/(oa+24);
   zoneSum+=ownZ[i]*(allowed/ref-1);zoneWeight+=ownZ[i];useZones++;
  }
 }
 if(zoneWeight)factor*=bounded(1+.5*zoneSum/covered,.93,1.07);
 return {factor,context:{playerGames:selected.length,opportunities,share,recentShare,redShare,redRecent,
  passRate,leaguePassRate:leagueRate,zoneAttempts:covered,zonesCompared:useZones,defenseZoneGames:opponents.length}};
}
function prepare(packet,at,hist){
 if(!packet||!digest(packet.receipt)||!(dt(packet.data.sourceAt)<=dt(packet.observedAt)&&dt(packet.observedAt)<=dt(packet.readbackAt)&&dt(packet.readbackAt)<=dt(at)))return ()=>null;
 const data=packet.data,timestamp=dt(at),index=new Map();
 for(const h of hist)if(h.sport===packet.sport&&h.officialFinal===true&&Number.isSafeInteger(h.value)&&
  dt(h.startAt)<dt(h.availableAt)&&dt(h.availableAt)<=timestamp){
  const k=JSON.stringify([h.playerId,h.market]),rows=index.get(k)??new Map(),prior=rows.get(h.eventId);
  if(!rows.has(h.eventId))rows.set(h.eventId,h);
  else if(!prior||prior.value!==h.value||prior.startAt!==h.startAt)rows.set(h.eventId,null);
  index.set(k,rows);
 }
 return o=>{
  if(o.sport!==packet.sport||o.period!=="full_game"||!(dt(o.startAt)>timestamp)||!Number.isFinite(o.line))return null;
  if(o.sport==="NFL")o={...o,team:canonical(o.team),opponent:canonical(o.opponent)};
  let offense,defense,ref, ownGames,oppGames,work=null, idx;
  if(o.sport==="NBA"||o.sport==="NHL"){
   const goalie=o.sport==="NHL"&&o.market==="saves";
   if(goalie&&o.positionShadow?.revision!=="nhl_confirmed_starter_saves_shadow_v1")return null;
   idx=o.sport==="NBA"?({points:2}[o.market]):({goals:2,assists:2,points:2,sog:4,saves:4}[o.market]);
   if(!idx)return null;
   const own=data.teamRows.find(r=>r[0]===o.team),opp=data.teamRows.find(r=>r[0]===o.opponent);
   if(!own||!opp)return null;
   ownGames=own[1];oppGames=opp[1];offense=goalie?opp[idx]/oppGames:own[idx]/ownGames;defense=goalie?own[idx+1]/ownGames:opp[idx+1]/oppGames;
   ref=sum(data.teamRows,r=>r[idx])/sum(data.teamRows,r=>r[1]);
  }else{
   const market=GROUP[o.market];if(!market)return null;
   const [role,i]=market, past=data.teamGames.filter(r=>r[0]!==o.eventId&&dt(r[1])<timestamp&&dt(r[3])<=timestamp);
   const sides=past.flatMap(([,start,[a,b]])=>[[a[0],b[0],a[1][i],start],[b[0],a[0],b[1][i],start]]);
   const own=sides.filter(r=>r[0]===o.team),opp=sides.filter(r=>r[1]===o.opponent);
   ownGames=own.length;oppGames=opp.length;if(ownGames<5||oppGames<5||past.length<32)return null;
   offense=sum(own,r=>r[2])/ownGames;defense=sum(opp,r=>r[2])/oppGames;ref=sum(sides,r=>r[2])/sides.length;
   const games=data.players.filter(r=>r.id!==o.eventId&&dt(r.start)<timestamp).sort((a,b)=>dt(b.start)-dt(a.start));
   work=playerInput(games,games,o,role);if(!work)return null;
  }
  if(![offense,defense,ref].every(x=>Number.isFinite(x)&&x>0))return null;
  const teamFactor=bounded(1+.18*(offense/ref-1)+.32*(defense/ref-1),.92,1.08);
  const factor=bounded(teamFactor*(work?.factor??1),.87,1.13);
  const prior=[...(index.get(JSON.stringify([o.playerId,o.market]))?.values()??[])].filter(r=>r&&r.eventId!==o.eventId)
   .sort((a,b)=>dt(b.startAt)-dt(a.startAt)).slice(0,20);
  if(prior.length<7)return null;
  return {revision:REV,knownThrough:packet.readbackAt,packet:packet.receipt,researchOnly:true,approved:false,modelGames:prior.length,
   team:{ownGames,oppGames,offense,defense,league:ref,weight:teamFactor},...(work?{workload:work.context}:{}),
   scale:factor,probability:scaleMass(prior,o.line,factor)};
 };
}
async function fetcher(name){
 const {stdout}=await run("curl",["-fsS","--max-time","25","--max-filesize","4400000",site+name+".json"],{encoding:"buffer",maxBuffer:4500000});
 return stdout;
}
// Keep the established status/admission contract; classify only safe failure
// stages and numeric curl status. Never log response bodies, URLs or stderr.
function failure(stage,e){
 const m=typeof e?.message==="string"?e.message:"";
 const status=/^(invalid_|stale_|insufficient_)[a-z_]+$/.test(m)?m:"matchup_packet_unavailable";
 if(stage==="receipt_lookup")return {status,reason:"archive_receipt_lookup_failed"};
 if(stage==="source_fetch"){
  const code=Number.isInteger(e?.code)?e.code:null;
  if(code===22){
   const stderr=typeof e.stderr==="string"?e.stderr:Buffer.isBuffer(e.stderr)?e.stderr.toString("utf8"):"";
   const hit=/^curl: \(22\) The requested URL returned error: ([45]\d\d)\s*$/m.exec(stderr);
   return {status,reason:"source_http_rejected",...(hit?{httpStatus:Number(hit[1])}:{})};
  }
  return {status,reason:code===28?"source_timeout":code===63?"source_size_limit":"source_transport_failed"};
 }
 if(e instanceof SyntaxError)return {status,reason:"source_json_invalid"};
 if(m==="immutable_readback_mismatch")return {status,reason:"archive_readback_mismatch"};
 return {status,reason:status==="matchup_packet_unavailable"?"archive_or_packet_failed":"packet_validation_rejected"};
}
async function collect(a,{clock=now,fetch=fetcher}={}){
 return Promise.all(Object.keys(files).map(async sport=>{
  let stage="receipt_lookup";
  try{
   if(await a.read(base(sport,clock())+"/receipt.json",{missingOk:true}))return {sport,status:"existing_matchup_packet"};
   stage="source_fetch";
   const raw=await Promise.all(files[sport].map(fetch));
   stage="packet_validation_archive";
   return {sport,...await archivePacket(a,sport,raw,clock)};
  }catch(e){return {sport,...failure(stage,e)};}
 }));
}
if(require.main===module)(async()=>{
 const results=await collect(archiveFrom(process.env));
 console.log(JSON.stringify({results,rawRowsPublished:0,paidRequests:0}));
 if(!results.some(r=>["matchup_input_readback_verified","existing_matchup_packet"].includes(r.status)))process.exitCode=1;
})().catch(()=>{console.error("Matchup evidence unavailable");process.exitCode=1;});
module.exports={REV,normalized,archivePacket,readPacket,prepare,collect};
