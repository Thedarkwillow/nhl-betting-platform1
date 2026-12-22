"use strict";
const {sha}=require("./morning-board-identity-join.cjs");
const {KIND,confirm}=require("../src/official-lineup-confirmation.cjs");
const {scaleMass}=require("../src/morning-prop-market-history.cjs");
const dt=Date.parse,digest=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const time=x=>typeof x==="string"&&x.endsWith("Z")&&Number.isFinite(dt(x));
const event=x=>typeof x==="string"&&/^\d{4}02\d{4}$/.test(x);
const player=x=>typeof x==="string"&&/^\d{1,12}$/.test(x);
const team=x=>typeof x==="string"&&/^[A-Z]{2,3}$/.test(x);
const pair=x=>team(x.team)&&team(x.opponent)&&x.team!==x.opponent;
const goodClock=(x,t)=>time(x.startAt)&&time(x.availableAt)&&dt(x.availableAt)<=t&&dt(x.startAt)<dt(x.availableAt);
const validN=x=>Number.isSafeInteger(x)&&x>=0&&x<=125;
const official=x=>x?.official===true&&digest(x.sourceSha256);
// holds counts why each NHL saves offer got no forecast (counts only, never a forecast input).
function prepare(d,asOf,events){
 const empty=reason=>{const holds={};return {history:[],holds,prediction:o=>{
  if(o?.sport==="NHL"&&o.market==="saves")holds[reason]=(holds[reason]??0)+1;return null;}};};
 if(!d)return empty("no_goalie_evidence_as_of_board");
 if(!time(asOf)||d?.kind!=="restricted_nhl_goalie_paper_evidence_v1"||
  !time(d.readbackAt)||dt(d.readbackAt)>dt(asOf)||!Array.isArray(d.starts)||!Array.isArray(d.finals)||!Array.isArray(d.teamShots))
  return empty("goalie_evidence_not_valid_as_of_board");
 const t=dt(asOf);
 const confirmations=d.starts.filter(x=>official(x)&&time(x.observedAt)).map(x=>({
  ...x,kind:KIND,sport:"NHL",role:"starting_goalie",retainedAt:d.readbackAt,
  immutableReadbackVerified:true,explicitOfficialEventClaimVerified:true
 }));
 const unique=(rows,key)=>{const m=new Map();for(const x of rows){const k=key(x);m.set(k,m.has(k)?null:x);}
  return [...m.values()].filter(Boolean);};
 const finals=unique(d.finals,x=>JSON.stringify([x.eventId,x.team])).filter(x=>
  official(x)&&event(x.eventId)&&player(x.playerId)&&pair(x)&&goodClock(x,t)&&x.started===true&&
  validN(x.saves)&&validN(x.shotsAgainst)&&x.saves<=x.shotsAgainst&&x.shotsAgainst>0);
 const shots=unique(d.teamShots,x=>JSON.stringify([x.eventId,x.team])).filter(x=>
  official(x)&&event(x.eventId)&&pair(x)&&goodClock(x,t)&&validN(x.shotsOnGoal)&&x.shotsOnGoal>0);
 const history=finals.map(x=>({sport:"NHL",market:"saves",playerId:x.playerId,eventId:x.eventId,value:x.saves,
  startAt:x.startAt,availableAt:x.availableAt,officialFinal:true}));
 const holds={},hold=k=>{holds[k]=(holds[k]??0)+1;return null;};
 function prediction(o){
  if(o.sport!=="NHL"||o.market!=="saves")return null;
  if(o.period!=="full_game"||!Number.isFinite(o.line)||!(dt(o.startAt)>t+900000))return hold("offer_not_full_game_pregame");
  const sched=events.filter(e=>e.sport==="NHL"&&e.eventId===o.eventId&&dt(e.startAt)===dt(o.startAt)&&
   time(e.observedAt)&&dt(e.observedAt)<=t&&e.teams?.some(x=>x.code===o.team)&&e.teams?.some(x=>x.code===o.opponent));
  if(sched.length!==1||sched[0].roster.filter(p=>p.playerId===o.playerId&&p.team===o.team&&p.position==="G").length!==1)
   return hold("goalie_not_on_verified_roster");
  const starter=confirm(o,confirmations,asOf);
  if(!starter.confirmed)return hold("official_starter_not_confirmed");
  const season=o.eventId.slice(0,4),recent=a=>a.filter(x=>x.eventId!==o.eventId&&x.eventId.startsWith(season)&&
    t-dt(x.startAt)<=60*86400000).sort((x,y)=>dt(y.startAt)-dt(x.startAt));
  const own=recent(finals.filter(x=>x.playerId===o.playerId&&x.team===o.team)).slice(0,20);
  const opp=recent(shots.filter(x=>x.team===o.opponent)).slice(0,10);
  if(own.length<8)return hold("insufficient_goalie_starts");
  if(opp.length<5)return hold("insufficient_opponent_games");
  const ave=(a,f)=>a.reduce((s,x)=>s+x[f],0)/a.length,p=ave(own,"shotsAgainst"),q=ave(opp,"shotsOnGoal");
  const f=Math.max(.8,Math.min(1.2,1+(q/p-1)*opp.length/(opp.length+12)));
  return {revision:"nhl_confirmed_starter_saves_shadow_v1",knownThrough:asOf,researchOnly:true,approved:false,
   confirmedStarter:true,starterSourceSha256:starter.sourceSha256,goalieStarts:own.length,opponentGames:opp.length,
   averageShotsFaced:p,opponentAverageShotsFor:q,probability:scaleMass(own.map(x=>({value:x.saves})),o.line,f)};
 }
 return {history,holds,prediction};
}
async function readGoalie(archive,asOf,events){
 const key="morning/goalie-saves-paper-v1/"+asOf.slice(0,10);
 const receipt=await archive.read(key+"/receipt.json",{missingOk:true});
 if(!receipt)return prepare(null,asOf,events);
 const p=JSON.parse(receipt);
 if(p.kind!=="restricted_nhl_goalie_paper_receipt_v1"||!time(p.readbackAt)||!digest(p.sha256)||dt(p.readbackAt)>dt(asOf))
  return prepare(null,asOf,events);
 const raw=await archive.read(key+"/"+p.sha256+".json");
 if(sha(raw)!==p.sha256)throw Error("goalie_packet_digest_mismatch");
 const d=JSON.parse(raw);
 return prepare({...d,readbackAt:p.readbackAt},asOf,events);
}
module.exports={prepare,readGoalie};
