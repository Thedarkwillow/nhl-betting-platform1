"use strict";
const {createHash}=require("node:crypto"),C=require("../src/propline-consensus.cjs"),dt=Date.parse,sha=b=>createHash("sha256").update(b).digest("hex"),hash=x=>/^[a-f0-9]{64}$/.test(x??"");
const Q=15*60000;
const path=(s,t)=>"morning/propline-sportsbook-odds-v1/"+s+"/"+new Date(Math.floor(dt(t)/Q)*Q).toISOString().slice(0,16).replace("T","/").replace(":","/");
async function read(a,sport,at){
 for(let i=0;i<3;i++){
  const k=path(sport,new Date(dt(at)-i*Q).toISOString()),rb=await a.read(k+"/receipt.json",{missingOk:true});if(!rb)continue;
  const r=JSON.parse(rb);if(r.kind!=="restricted_propline_sportsbook_odds_receipt_v1"||!hash(r.digest)||!(dt(r.retainedAt)<=dt(at)&&dt(at)-dt(r.retainedAt)<=30*60000))continue;
  const b=await a.read(k+"/"+r.digest+".json");if(!b||sha(b)!==r.digest)throw Error("consensus_packet_digest");
  const p=JSON.parse(b);if(p.kind!=="restricted_propline_sportsbook_odds_v1"||p.sport!==sport||p.sourceUrl!==C.endpoint(sport)||!hash(p.sourceDigest)||p.sourceRights!=="internal_modeling_only"||!Array.isArray(p.rows)||!(dt(p.observedAt)<=dt(r.retainedAt)))throw Error("consensus_packet_contract");
  const raw=await a.read(k+"/raw-"+p.sourceDigest+".json");if(!raw||sha(raw)!==p.sourceDigest)throw Error("consensus_raw_digest");
  return p.rows.filter(x=>x.sport===sport&&C.BOOKS.includes(x.book)&&Object.values(C.MARKET[sport]).includes(x.market)&&x.identityDigests?.length>=2&&x.identityDigests.every(hash)&&new Set(x.identityDigests).size>=2&&(sport!=="NFL"||hash(x.nflIdentityDigest))&&[x.higherDecimal,x.lowerDecimal].every(v=>Number.isFinite(v)&&v>1)&&dt(x.sourceUpdatedAt)<=dt(p.observedAt)&&dt(at)-dt(x.sourceUpdatedAt)<=30*60000&&dt(at)<dt(x.startAt)-900000).map(x=>({...x,digest:r.digest,retainedAt:r.retainedAt}));
 }
 return [];
}
module.exports={read,path};
