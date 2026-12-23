"use strict";
// Read and verify existing restricted PropLine lineup archives only. Never calls external API.
const {createHash}=require("node:crypto"),dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex"),valid=x=>/^[a-f0-9]{64}$/.test(x??"");
const Q=15*60000,prefix="morning/propline-lineups-v1/",slot=(s,t)=>prefix+s+"/"+new Date(Math.floor(dt(t)/Q)*Q).toISOString().slice(0,16).replace("T","/").replace(":","/");
const keys={NBA:"basketball_nba",NHL:"hockey_nhl",NFL:"football_nfl"};
const endpoint=s=>"https://api.prop-line.com/v1/sports/"+keys[s]+"/lineups";
async function readLineups(a,sport,at){
 // Most recent verified packet, including empty snapshots: never revive an
 // earlier confirmed starter when the source's newer snapshot removes them.
 for(let i=0;i<6;i++){
  const k=slot(sport,new Date(dt(at)-i*Q).toISOString()),rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;
  const r=JSON.parse(rb);if(r.kind!=="restricted_propline_lineup_receipt_v1"||!valid(r.digest)||!(dt(r.retainedAt)<=dt(at)&&dt(at)-dt(r.retainedAt)<=75*60000))continue;
  const b=await a.read(k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest)throw Error("propline_digest");
  const p=JSON.parse(b);if(p.kind!=="restricted_propline_lineups_v1"||p.sport!==sport||p.sourceUrl!==endpoint(sport)||!valid(p.sourceDigest)||p.positiveParticipationVerified!==false||!Array.isArray(p.rows)||!(dt(p.observedAt)<=dt(r.retainedAt)))throw Error("propline_contract");
  const raw=await a.read(k+"/raw-"+p.sourceDigest+".json",{missingOk:true});if(!raw||sha(raw)!==p.sourceDigest)throw Error("propline_raw_digest");
  return p.rows.filter(x=>x.sport===sport&&x.providerStatus==="confirmed"&&["out","available","nba_published_starter","nba_not_listed_starter","announced_qb","announced_starter","confirmed_goalie"].includes(x.kind)&&x.identityDigests?.length>=2&&x.identityDigests.every(valid)&&new Set(x.identityDigests).size>=2&&(sport!=="NFL"||valid(x.nflIdentityDigest))&&x.observedAt===p.observedAt&&dt(x.reportedAt)<=dt(x.observedAt)&&dt(r.retainedAt)<dt(x.startAt)-900000&&dt(at)<dt(x.startAt)-900000).map(x=>({...x,retainedAt:r.retainedAt,digest:r.digest}));
 }
 return [];
}
async function readInjuries(a,sport,at){
 for(let i=0;i<6;i++){
  const k=slot(sport,new Date(dt(at)-i*Q).toISOString()).replace("propline-lineups-v1","propline-injuries-v1");
  const rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;
  const r=JSON.parse(rb);if(r.kind!=="restricted_propline_injury_receipt_v1"||!valid(r.digest)||!(dt(r.retainedAt)<=dt(at)&&dt(at)-dt(r.retainedAt)<=75*60000))continue;
  const b=await a.read(k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest)throw Error("propline_injury_digest");
  const p=JSON.parse(b);if(p.kind!=="restricted_propline_injuries_v1"||p.sport!==sport||p.sourceUrl!==endpoint(sport).replace("/lineups","/injuries")||!valid(p.sourceDigest)||p.positiveParticipationVerified!==false||!Array.isArray(p.rows)||!(dt(p.observedAt)<=dt(r.retainedAt)))throw Error("propline_injury_contract");
  const raw=await a.read(k+"/raw-"+p.sourceDigest+".json",{missingOk:true});if(!raw||sha(raw)!==p.sourceDigest)throw Error("propline_injury_raw_digest");
  return p.rows.filter(x=>x.sport===sport&&x.providerStatus==="reported"&&["out","doubtful","questionable"].includes(x.kind)&&["current_team_injury_report","nba_official_game_injury_report"].includes(x.reportScope)&&x.identityDigests?.length>=2&&x.identityDigests.every(valid)&&new Set(x.identityDigests).size>=2&&(sport!=="NFL"||valid(x.nflIdentityDigest))&&x.observedAt===p.observedAt&&dt(x.reportedAt)<=dt(x.observedAt)&&dt(r.retainedAt)<dt(x.startAt)-900000&&dt(at)<dt(x.startAt)-900000).map(x=>({...x,retainedAt:r.retainedAt,digest:r.digest}));
 }
 return [];
}
async function read(a,sport,at){
 // Independent adverse reports must not disappear when the lineup archive is
 // unreadable. Never use a corrupt lineup or recover by reviving older lineups.
 // Injury verification still fails closed for the combined read, so an invalid
 // injury packet cannot leave unsupported positive lineup evidence behind.
 const [lineups,injuries]=await Promise.all([
  readLineups(a,sport,at).catch(()=>{console.warn("propline_lineup_archive_read_failed");return [];}),
  readInjuries(a,sport,at)
 ]);
 return [...lineups,...injuries];
}
module.exports={read,readInjuries};

