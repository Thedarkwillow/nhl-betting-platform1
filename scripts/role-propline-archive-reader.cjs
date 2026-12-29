"use strict";
// Read and verify existing restricted primary and independent NBA fallback archives. Never calls an external API.
const {createHash}=require("node:crypto"),dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex"),valid=x=>/^[a-f0-9]{64}$/.test(x??"");
const Q=15*60000,prefix="morning/propline-lineups-v1/",slot=(s,t)=>prefix+s+"/"+new Date(Math.floor(dt(t)/Q)*Q).toISOString().slice(0,16).replace("T","/").replace(":","/");
const keys={NBA:"basketball_nba",NHL:"hockey_nhl",NFL:"football_nfl"};
const endpoint=s=>"https://api.prop-line.com/v1/sports/"+keys[s]+"/lineups";
// Counts-only caller-owned diagnostics; absence, cutoff and corrupt receipt
// remain distinct without logging player IDs, raw errors or changing acceptance.
function laneDiagnostics(d,lane){
 const count=(k,n=1)=>{if(d)d["propLine"+lane+k]=(d["propLine"+lane+k]??0)+n;};
 const read=async(a,k,opt)=>{try{return await a.read(k,opt);}catch(e){count("ArchiveReadFailed");throw e;}};
 const parse=(raw,stage)=>{try{return JSON.parse(raw);}catch(e){count(stage+"Invalid");throw e;}};
 const receipt=(r,kind,at)=>{
  // A present but malformed header is a corrupt newer snapshot, not an
  // absent source. Never revive an earlier lineup or injury via fallback.
  if(!r||r.kind!==kind||!valid(r.digest)||!Number.isFinite(dt(r.retainedAt))){count("ReceiptInvalid");throw Error("propline_"+lane.toLowerCase()+"_receipt_invalid");}
  if(dt(r.retainedAt)>dt(at)){count("ReceiptLate");return false;}
  if(dt(at)-dt(r.retainedAt)>75*60000){count("ReceiptStale");return false;}
  return dt(r.retainedAt)<=dt(at)&&dt(at)-dt(r.retainedAt)<=75*60000;
 };
 return {count,read,parse,receipt};
}
// Preserve the exact admission predicates while attributing each excluded
// primary claim to one first failing stage. Expected lineup rows separately
// remain eligible only for the existing detached NBA projection path.
function admitsRow(x,p,r,sport,at,lane,count){
 const reject=k=>{count("Row"+k);return false;};
 if(x.sport!==sport)return reject("SportMismatch");
 if(x.providerStatus!==(lane==="Lineup"?"confirmed":"reported"))return reject("StatusExcluded");
 if(!(lane==="Lineup"?["out","available","nba_published_starter","nba_not_listed_starter","announced_qb","announced_starter","confirmed_goalie"]:["out","doubtful","questionable"]).includes(x.kind))return reject("KindExcluded");
 if(lane==="Injury"&&!["current_team_injury_report","nba_official_game_injury_report"].includes(x.reportScope))return reject("ScopeExcluded");
 if(!(x.identityDigests?.length>=2&&x.identityDigests.every(valid)&&new Set(x.identityDigests).size>=2))return reject("IdentityUnverified");
 if(sport==="NFL"&&!valid(x.nflIdentityDigest))return reject("NFLIdentityUnverified");
 if(x.observedAt!==p.observedAt)return reject("ObservationMismatch");
 if(!(dt(x.reportedAt)<=dt(x.observedAt)))return reject("ReportClockUnverified");
 const game=dt(x.startAt);
 if(!Number.isFinite(game))return reject("GameClockInvalid");
 if(!(dt(r.retainedAt)<game-900000))return reject("ReceiptCutoff");
 if(!(dt(at)<game-900000))return reject("AsOfCutoff");
 return true;
}
async function readLineups(a,sport,at,{diagnostics=null,projectedRows=null}={}){
 const {count,read,parse,receipt}=laneDiagnostics(diagnostics,"Lineup");
 // Most recent verified packet, including empty snapshots: never revive an
 // earlier confirmed starter when the source's newer snapshot removes them.
 // One bounded boundary slot: the claim may precede the quarter-hour while
 // the actual source observation and readback occur in the next slot.
 // All normal limits remain unchanged; the extra slot must prove both clocks.
 for(let i=0;i<=6;i++){
  const k=slot(sport,new Date(dt(at)-i*Q).toISOString()),rb=await read(a,k+"/receipt.json",{missingOk:true});if(!rb){count("ReceiptMissing");continue;}
  const r=parse(rb,"Receipt");if(!receipt(r,"restricted_propline_lineup_receipt_v1",at))continue;
  const b=await read(a,k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest){count("PacketDigestInvalid");throw Error("propline_digest");}
  const p=parse(b,"Packet");if(p.kind!=="restricted_propline_lineups_v1"||p.sport!==sport||p.sourceUrl!==endpoint(sport)||!valid(p.sourceDigest)||p.positiveParticipationVerified!==false||!Array.isArray(p.rows)||!(dt(p.observedAt)<=dt(r.retainedAt))){count("PacketContractInvalid");throw Error("propline_contract");}
  if(i===6&&dt(at)-dt(p.observedAt)>75*60000){count("ReceiptStale");continue;}
  const raw=await read(a,k+"/raw-"+p.sourceDigest+".json",{missingOk:true});if(!raw||sha(raw)!==p.sourceDigest){count("RawDigestInvalid");throw Error("propline_raw_digest");}
  count("ReceiptVerified");count("SourceRows",p.rows.length);
  count("ExpectedRows",p.rows.filter(x=>x?.providerStatus==="expected").length);
  count("ConfirmedRows",p.rows.filter(x=>x?.providerStatus==="confirmed").length);
  const rows=p.rows.filter(x=>admitsRow(x,p,r,sport,at,"Lineup",count)).map(x=>({...x,retainedAt:r.retainedAt,digest:r.digest}));
  // The expected starter rows are independent, projected-only evidence.
  // Do not append them to the actionable/confirmed lineup or injury claims.
  if(sport==="NBA"&&projectedRows){
   const pRows=p.rows.filter(x=>x?.sport==="NBA"&&x.providerStatus==="expected"&&x.providerRole==="starter"&&x.kind===null&&x.role===null&&x.positivePregameRosterVerified===false&&x.positiveParticipationVerified===false&&
    x.identityDigests?.length>=2&&x.identityDigests.every(valid)&&new Set(x.identityDigests).size>=2&&x.observedAt===p.observedAt&&dt(x.reportedAt)<=dt(x.observedAt)&&dt(r.retainedAt)<dt(x.startAt)-900000&&dt(at)<dt(x.startAt)-900000);
   projectedRows.push(...pRows.map(x=>({...x,retainedAt:r.retainedAt,digest:r.digest})));
  }
  count("AdmittedRows",rows.length);
  count("ExplicitPregameRosterRows",rows.filter(x=>x.positivePregameRosterVerified===true).length);
  return rows;
 }
 return [];
}
async function readInjuries(a,sport,at,{diagnostics=null}={}){
 const {count,read,parse,receipt}=laneDiagnostics(diagnostics,"Injury");
 // One bounded boundary slot: the claim may precede the quarter-hour while
 // the actual source observation and readback occur in the next slot.
 // All normal limits remain unchanged; the extra slot must prove both clocks.
 for(let i=0;i<=6;i++){
  const k=slot(sport,new Date(dt(at)-i*Q).toISOString()).replace("propline-lineups-v1","propline-injuries-v1");
  const rb=await read(a,k+"/receipt.json",{missingOk:true});if(!rb){count("ReceiptMissing");continue;}
  const r=parse(rb,"Receipt");if(!receipt(r,"restricted_propline_injury_receipt_v1",at))continue;
  const b=await read(a,k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest){count("PacketDigestInvalid");throw Error("propline_injury_digest");}
  const p=parse(b,"Packet");if(p.kind!=="restricted_propline_injuries_v1"||p.sport!==sport||p.sourceUrl!==endpoint(sport).replace("/lineups","/injuries")||!valid(p.sourceDigest)||p.positiveParticipationVerified!==false||!Array.isArray(p.rows)||!(dt(p.observedAt)<=dt(r.retainedAt))){count("PacketContractInvalid");throw Error("propline_injury_contract");}
  if(i===6&&dt(at)-dt(p.observedAt)>75*60000){count("ReceiptStale");continue;}
  const raw=await read(a,k+"/raw-"+p.sourceDigest+".json",{missingOk:true});if(!raw||sha(raw)!==p.sourceDigest){count("RawDigestInvalid");throw Error("propline_injury_raw_digest");}
  count("ReceiptVerified");count("SourceRows",p.rows.length);
  const rows=p.rows.filter(x=>admitsRow(x,p,r,sport,at,"Injury",count)).map(x=>({...x,retainedAt:r.retainedAt,digest:r.digest}));
  count("AdmittedRows",rows.length);
  count("OfficialGameRows",rows.filter(x=>x.reportScope==="nba_official_game_injury_report").length);
  return rows;
 }
 return [];
}
async function read(a,sport,at,{diagnostics=null,projectedRows=null}={}){
 // Independent adverse reports must not disappear when the lineup archive is
 // unreadable. Never use a corrupt lineup or recover by reviving older lineups.
 // Injury verification still fails closed for the combined read, so an invalid
 // injury packet cannot leave unsupported positive lineup evidence behind.
 const projections=projectedRows?[]:null;let primaryReadFailed=false;
 const [lineups,injuries]=await Promise.all([
  readLineups(a,sport,at,{diagnostics,projectedRows:projections}).catch(()=>{primaryReadFailed=true;laneDiagnostics(diagnostics,"Lineup").count("ReadFailed");console.warn("propline_lineup_archive_read_failed");return [];}),
  readInjuries(a,sport,at,{diagnostics}).catch(e=>{laneDiagnostics(diagnostics,"Injury").count("ReadFailed");if(diagnostics)diagnostics.propLineCombinedWithheld=1;throw e;})
 ]);
 if(projectedRows)projectedRows.push(...projections);
 let backup=[];
 if(sport==="NBA"&&!primaryReadFailed){
  // Backup is independently verified, and can fill only whole missing teams.
  // Existing primary injury evidence survives and is never overridden.
  try{const B=require("./dunk-nba-lineup-backup.cjs");backup=B.fallback([...lineups,...injuries],await B.read(a,at));}
  catch{if(diagnostics)diagnostics.dunkLineupReadFailed=1;}
  if(diagnostics)diagnostics.dunkLineupAdmittedRows=backup.length;
 }
 return [...lineups,...backup,...injuries];
}
module.exports={read,readInjuries,readPrimaryLineups:readLineups};
