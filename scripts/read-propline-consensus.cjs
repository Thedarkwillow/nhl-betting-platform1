"use strict";
const {createHash}=require("node:crypto"),C=require("../src/propline-consensus.cjs"),dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex"),hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const Q=15*60000;
const path=(s,t)=>"morning/propline-sportsbook-odds-v1/"+s+"/"+new Date(Math.floor(dt(t)/Q)*Q).toISOString().slice(0,16).replace("T","/").replace(":","/");
// Probe the corresponding claimed quarter-hour lineup slot, or the immediately
// preceding slot if the current receipt is absent or was retained after the
// cutoff. Collection is sequential and may cross a claim boundary. Both clocks
// still must be within 15 minutes; invalid or empty current evidence never
// falls back. Read only retained bytes; expected lineups prove no participation.
async function readLineupEvidence(a,oddsSlot,at){
 const m=/^morning\/propline-sportsbook-odds-v1\/NBA\/(\d{4}-\d\d-\d\d)\/(\d\d)\/(\d\d)$/.exec(oddsSlot);
 if(!m||!Number.isFinite(dt(at)))return null;
 const slotAt=dt(m[1]+"T"+m[2]+":"+m[3]+":00Z");
 if(!Number.isFinite(slotAt)||path("NBA",new Date(slotAt).toISOString())!==oddsSlot)return null;
 try{
  for(let i=0;i<=1;i++){
   const k=path("NBA",new Date(slotAt-i*Q).toISOString()).replace("/propline-sportsbook-odds-v1/","/propline-lineups-v1/");
   const rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;
   const receipt=JSON.parse(rb);
   if(!receipt||receipt.kind!=="restricted_propline_lineup_receipt_v1"||typeof receipt.digest!=="string"||!hash(receipt.digest)||typeof receipt.retainedAt!=="string"||!Number.isFinite(dt(receipt.retainedAt)))return null;
   if(dt(receipt.retainedAt)>dt(at))continue;
   if(dt(at)-dt(receipt.retainedAt)>Q)return null;
   const b=await a.read(k+"/"+receipt.digest+".json",{missingOk:true});if(!b||sha(b)!==receipt.digest)return null;
   const packet=JSON.parse(b);
   if(packet.kind!=="restricted_propline_lineups_v1"||packet.sport!=="NBA"||packet.sourceUrl!=="https://api.prop-line.com/v1/sports/basketball_nba/lineups"||packet.sourceRights!=="internal_modeling_only"||packet.positiveParticipationVerified!==false||
    !hash(packet.sourceDigest)||!Array.isArray(packet.rows)||!(dt(packet.observedAt)<=dt(receipt.retainedAt)&&dt(at)-dt(packet.observedAt)<=Q))return null;
   const raw=await a.read(k+"/raw-"+packet.sourceDigest+".json",{missingOk:true});if(!raw||sha(raw)!==packet.sourceDigest)return null;
   return {receipt,packet,raw:JSON.parse(raw)};
  }
 }catch{return null;}
 return null;
}
async function read(a,sport,at,{count=()=>{}}={}){
 // Claims start before the provider response. Probe one preceding slot
 // for a cross-boundary response, without extending the 30-minute
 // source-update, observation (boundary only) or receipt age.
 for(let i=0;i<=3;i++){
  const k=path(sport,new Date(dt(at)-i*Q).toISOString()),rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb){count("slot_missing");continue;}count("slot_retained");
  const r=JSON.parse(rb);
  // A retained but malformed header is not an absent slot. Its contents
  // cannot prove that an older quote remained current or that it was late.
  if(!r||r.kind!=="restricted_propline_sportsbook_odds_receipt_v1"||typeof r.digest!=="string"||!hash(r.digest)){count("receipt_contract_invalid");throw Error("consensus_receipt_contract");}
  if(typeof r.retainedAt!=="string"||!Number.isFinite(dt(r.retainedAt))||!Number.isFinite(dt(at))){count("receipt_clock_invalid");throw Error("consensus_receipt_clock");}
  if(dt(r.retainedAt)>dt(at)){count("receipt_after_cutoff");continue;}
  if(dt(at)-dt(r.retainedAt)>30*60000){count("receipt_stale");continue;}
  const b=await a.read(k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest){count("packet_digest_invalid");throw Error("consensus_packet_digest");}
  const p=JSON.parse(b);if(p.kind!=="restricted_propline_sportsbook_odds_v1"||p.sport!==sport||p.sourceUrl!==C.endpoint(sport)||!hash(p.sourceDigest)||p.sourceRights!=="internal_modeling_only"||!Array.isArray(p.rows)||!(dt(p.observedAt)<=dt(r.retainedAt))){count("packet_contract_invalid");throw Error("consensus_packet_contract");}
  if(i===3&&dt(at)-dt(p.observedAt)>30*60000){count("receipt_stale");continue;}
  const raw=await a.read(k+"/raw-"+p.sourceDigest+".json");if(!raw||sha(raw)!==p.sourceDigest){count("raw_digest_invalid");throw Error("consensus_raw_digest");}
  count("packet_verified");
  let bridgeEvidence=null,rawEvents=null;const bridgeByIdentity=new Map();
  if(p.rows.some(x=>x?.providerClockBridge!=null)){
   bridgeEvidence=await readLineupEvidence(a,k,p.observedAt);
   try{const d=JSON.parse(raw);if(Array.isArray(d))rawEvents=d;}catch{}
  }
  return p.rows.filter(x=>{
   if(x?.providerClockBridge!=null){
    const identity=JSON.stringify([x.eventId,x.startAt,x.providerEventId,x.team,x.identityDigests]);
    if(!bridgeByIdentity.has(identity)){
     const source=rawEvents?.filter(g=>g?.id===x.providerEventId);
     bridgeByIdentity.set(identity,sport==="NBA"&&source?.length===1?C.nbaClockBridge(source[0],x,bridgeEvidence,p.observedAt):null);
    }
    const expected=bridgeByIdentity.get(identity);
    if(!expected||JSON.stringify(expected)!==JSON.stringify(x.providerClockBridge)){count("row_nba_lineup_clock_bridge_unverified");return false;}
    count("row_nba_lineup_clock_bridge_verified");
   }
   if(!(x.sport===sport&&C.BOOKS.includes(x.book)&&Object.values(C.MARKET[sport]).includes(x.market))){count("row_sport_book_market");return false;}
   if(!(x.identityDigests?.length>=2&&x.identityDigests.every(hash)&&new Set(x.identityDigests).size>=2&&(sport!=="NFL"||hash(x.nflIdentityDigest)))){count("row_identity_unverified");return false;}
   if(![x.higherDecimal,x.lowerDecimal].every(v=>Number.isFinite(v)&&v>1)){count("row_two_sided_price_unverified");return false;}
   if(!(dt(x.sourceUpdatedAt)<=dt(p.observedAt))){count("row_source_clock_invalid");return false;}
   if(!(dt(at)-dt(x.sourceUpdatedAt)<=30*60000)){count("row_quote_stale");return false;}
   if(!(dt(at)<dt(x.startAt)-900000)){count("row_pregame_clock_unverified");return false;}
   count("rows_retained");return true;
  }).map(x=>({...x,digest:r.digest,retainedAt:r.retainedAt}));
 }
 return [];
}
module.exports={read,path,readLineupEvidence};

