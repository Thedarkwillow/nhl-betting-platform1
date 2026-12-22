"use strict";
// Source readiness research contract only. Do not load or use FTN/participation data
// in a commercial V5 model without the documented share-alike/licence decision.
// Compare exact charted plays to complete independently reconciled final dropbacks.
const dt=Date.parse,hash=x=>/^[a-f0-9]{64}$/.test(x??""),count=x=>Number.isSafeInteger(x)&&x>=0&&x<=11;
const key=x=>JSON.stringify([x.gameId,x.playId]);
function evaluate({plays,chart,observedAt,asOf,sourceDigest,finalDigest,sourceRights}){
 if(sourceRights!=="isolated_research_authorized"||!hash(sourceDigest)||!hash(finalDigest)||!(dt(observedAt)<dt(asOf))||!Array.isArray(plays)||!Array.isArray(chart))return {status:"held_source_or_clock",researchOnly:true};
 const expected=new Map(),got=new Map(),conflicts=new Set();
 for(const p of plays){if(p.officialFinal!==true||p.dropback!==true||typeof p.gameId!=="string"||!Number.isSafeInteger(p.playId)||!p.defenseTeam||!(dt(p.finalAt)<dt(observedAt)))continue;const k=key(p);if(expected.has(k)){conflicts.add(k);continue;}expected.set(k,p);}
 for(const r of chart){const k=key(r);if(!expected.has(k))continue;if(got.has(k)){conflicts.add(k);continue;}got.set(k,r);}
 const groups=new Map();let invalid=0,missing=0;
 for(const [k,p] of expected){const group=JSON.stringify([p.gameId,p.defenseTeam]),g=groups.get(group)??{gameId:p.gameId,defenseTeam:p.defenseTeam,expected:0,charted:0,blitzPlays:0,passRushers:0,coverage:Object.create(null),coverageCharted:0};g.expected++;groups.set(group,g);const r=got.get(k);
  if(!r){missing++;continue;}
  if(conflicts.has(k)||!count(r.nBlitzers)||!count(r.nPassRushers)||r.nBlitzers>r.nPassRushers){invalid++;continue;}
  g.charted++;g.blitzPlays+=Number(r.nBlitzers>0);g.passRushers+=r.nPassRushers;
  // Only explicit charted coverage type, not guessed from personnel, sacks or rush count.
  if(typeof r.coverageType==="string"&&r.coverageType.trim()&&r.coverageType!=="unknown"){g.coverage[r.coverageType]=(g.coverage[r.coverageType]??0)+1;g.coverageCharted++;}
 }
 return {status:"source_contract_checked",researchOnly:true,expected:expected.size,invalid,missing,groups:[...groups.values()].map(g=>({...g,blitzRate:g.charted===g.expected?g.blitzPlays/g.expected:null,averageRushers:g.charted===g.expected?g.passRushers/g.expected:null,coverageRates:g.coverageCharted===g.expected?Object.fromEntries(Object.entries(g.coverage).map(([k,v])=>[k,v/g.expected])):null})),unavailable:["individual_routes_run","offensive_line_blocking_efficiency"]};
}
module.exports={evaluate};
