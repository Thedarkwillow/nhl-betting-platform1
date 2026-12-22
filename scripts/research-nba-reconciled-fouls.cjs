"use strict";
// Read already-authorized ESPN PF evidence reconciled to official NBA final identities.
// No new source calls. Official box confirms identity/points/minutes, NOT the PF value.
const {createHash}=require("node:crypto"),dt=Date.parse;
const sha=b=>createHash("sha256").update(b).digest("hex"),buf=x=>Buffer.from(JSON.stringify(x)+"\n"),base="morning/nba-espn-history-v1",outBase="morning/nba-espn-foul-research-v1";
const count=x=>Number.isSafeInteger(x)&&x>=0,hash=x=>/^[a-f0-9]{64}$/.test(x??"");
function minutes(x){
 // Official archived boxes use numeric minute totals, including fractional
 // minutes. Do not coerce null/booleans/ambiguous strings into a measured value.
 if(typeof x==="number")return Number.isFinite(x)&&x>=0?x:null;
 const m=/^(\d+):(\d{2})$/.exec(String(x??""));return m&&+m[2]<60?+m[1]+ +m[2]/60:/^\d+$/.test(String(x??""))?+x:null;
}
function reconcile(d,t,asOf){
 if(d.kind!=="nba_espn_reconciled_game_v1"||String(d.gameId)!==String(t.gameId)||dt(d.startAt)!==dt(t.startAt)||!(dt(d.startAt)<dt(d.observedAt)&&dt(d.observedAt)<dt(asOf))||!hash(d.responseSha256)||d.home!==t.home||d.away!==t.away||!Array.isArray(d.players)||t.doc?.kind!=="nba_official_web_final_history_v1"||!Array.isArray(t.doc.rows))throw Error("foul_game_identity");
 const rows=[],seen=new Set(),off=t.doc.rows.filter(x=>x.appeared===true);
 for(const side of ["home","away"]){
  const team=t[side],ps=d.players.filter(x=>x.team===team),os=off.filter(x=>x.team===team&&x.home===(side==="home"));
  if(!ps.length||ps.length!==os.length||d.teams?.[side]?.team!==team)throw Error("foul_roster");
  let pf=0,pts=0;
  for(const p of ps){const id=String(p.playerId),matches=os.filter(x=>String(x.playerId)===id),o=matches[0],m=minutes(o?.minutes);
   if(!/^\d+$/.test(id)||seen.has(id)||matches.length!==1||!count(p.pf)||!count(p.pts)||p.pts!==o.points||!count(p.tpm)||p.tpm!==o.threePointersMade||!Number.isFinite(p.minutes)||!(p.minutes>0)||m===null||Math.abs(m-p.minutes)>1)throw Error("foul_player_identity");
   seen.add(id);pf+=p.pf;pts+=p.pts;
   rows.push({playerId:id,team,minutes:p.minutes,personalFouls:p.pf,foulsDrawn:null,eventId:String(t.gameId),startAt:t.startAt,observedAt:d.observedAt});
  }
  if(pf!==d.teams[side].pf||pts!==d.teams[side].pts||pts!==os.reduce((n,p)=>n+p.points,0))throw Error("foul_box_totals");
 }
 if(rows.length!==d.players.length||rows.length!==off.length)throw Error("foul_roster");
 return rows;
}
async function run(a,events,{clock=()=>new Date().toISOString(),targets,store,protectedWindow,maxGames=60}={}){
 targets??=()=>require("./collect-nba-espn-history.cjs").targets(require("node:path").join(__dirname,".."));
 store??=require("./morning-board-identity-join.cjs").immutable;protectedWindow??=require("./challenger-pregame-snapshot.cjs").protectedWindow;
 const at=clock(),report={status:"source_attempts_completed",candidateGames:0,readbackGames:0,playerGames:0,playersWithFiveGames:0,missingArchive:0,invalid:{},requests:0,paidRequests:0};
 if(protectedWindow(dt(at)))return {...report,status:"protected_window_skip"};
 const teams=new Set(events.filter(e=>e.sport==="NBA"&&dt(e.startAt)>dt(at)+900000).flatMap(e=>e.teams.map(t=>t.code)));
 const rows=[],sources=[],seen=new Set();
 const ts=targets().filter(t=>/^\d+$/.test(String(t.gameId))&&(teams.has(t.home)||teams.has(t.away))&&dt(t.startAt)<dt(at)&&dt(t.startAt)>dt(at)-45*86400000).sort((a,b)=>dt(b.startAt)-dt(a.startAt));
 for(const t of ts){
  if(report.candidateGames>=maxGames||protectedWindow(dt(clock())))break;if(seen.has(t.gameId))continue;seen.add(t.gameId);report.candidateGames++;
  try{const m=await a.read(base+"/done/"+t.gameId+".json",{missingOk:true});if(!m){report.missingArchive++;continue;}const marker=JSON.parse(m);
   if(String(marker.gameId)!==String(t.gameId)||typeof marker.key!=="string"||!marker.key.startsWith(base+"/games/"+t.startAt.slice(0,7)+"/"+t.gameId+"-"))throw Error("foul_marker");
   const raw=await a.read(marker.key,{missingOk:true});if(!raw||!marker.key.endsWith("-"+sha(raw).slice(0,16)+".json"))throw Error("foul_digest");
   const d=JSON.parse(raw),rr=reconcile(d,t,at);if(marker.players!==rr.length)throw Error("foul_marker_roster");
   sources.push({eventId:String(t.gameId),espnDocSha256:sha(raw),officialDocSha256:sha(buf(t.doc))});rows.push(...rr.filter(x=>teams.has(x.team)));report.readbackGames++;
  }catch(e){const k=/^[a-z_]+$/.test(e.message)?e.message:"foul_archive_invalid";report.invalid[k]=(report.invalid[k]??0)+1;}
 }
 report.playerGames=rows.length;const groups=new Map();
 for(const r of rows){const k=JSON.stringify([r.playerId,r.team]);(groups.get(k)??groups.set(k,[]).get(k)).push(r);}
 const rates=[];for(const rs of groups.values()){
  rs.sort((a,b)=>dt(b.startAt)-dt(a.startAt));const q=rs.slice(0,20);if(q.length<5)continue;const mins=q.reduce((n,x)=>n+x.minutes,0);
  rates.push({playerId:q[0].playerId,team:q[0].team,games:q.length,minutes:mins,personalFoulsPer36:36*q.reduce((n,x)=>n+x.personalFouls,0)/mins,foulsDrawnPer36:null,eventIds:q.map(x=>x.eventId)});
 }
 report.playersWithFiveGames=rates.length;
 if(!rates.length||protectedWindow(dt(clock())))return report;
 const raw=buf({kind:"restricted_nba_espn_foul_research_v1",asOf:at,source:"ESPN observed personal fouls, official NBA final identity and box totals reconciled; PF not independently repeated",researchOnly:true,sources,rates}),digest=sha(raw),key=outBase+"/"+at.slice(0,10)+"/"+digest+".json";
 await store(a,key,raw);if(!raw.equals(Buffer.from(await a.read(key))))throw Error("foul_readback");return {...report,status:"research_receipt_readback_verified",digest,readbackAt:clock()};
}
module.exports={reconcile,run};
