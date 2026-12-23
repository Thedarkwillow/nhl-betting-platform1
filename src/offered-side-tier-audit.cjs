"use strict";
// Descriptive research only: PrizePicks alternates counted under the tier of the side that was actually offered.
// The board labels a two-sided alternate with its Higher side's tier, so the Lower side of a Demon line is a Goblin
// pick. src/model-qualification.cjs keys slices by the board label, which leaves those Lower sides out of every
// slice's offeredLean. This audit counts them separately. It never changes a snapshot, a slice or a gate, and it
// never assumes a side. Evidence "snapshot_and_grade" means the archived snapshot row and its grade state the same sides
// and side tiers. Snapshots before 2026-12-21 did not archive sides; those rows count apart as "frozen_offer_only", from
// the explicit sides and side tiers the grade retains from the frozen pregame offer. The two are never pooled.
const Q=require("./model-qualification.cjs");
const dt=Date.parse,MODELS=["v1","v2","v3","v4"],SPORTS=["NBA","NHL","NFL"],TIERS=["goblin","demon"],SIDES=["Higher","Lower"];
const valid=p=>Number.isFinite(p)&&p>=0&&p<=1,revision=x=>/^[a-f0-9]{16}$/.test(x??"");
const r4=v=>Math.round(v*1e4)/1e4,r5=v=>Math.round(v*1e5)/1e5;
const bump=(o,k,n=1)=>{o[k]=(o[k]??0)+n;};
const text=x=>JSON.stringify([x.platform,x.sport,x.tier,x.market,x.line,dt(x.startAt)]);
const list=v=>Array.isArray(v)&&v.length&&new Set(v).size===v.length&&v.every(s=>SIDES.includes(s))?[...v].sort():null;
// Tier of each offered side as the snapshot archived it, or the reason it cannot be used.
function archivedSides(x){
 const sides=list(x.offeredSides);if(!sides)return {reason:"snapshotSidesInvalid"};
 const tiers=x.offeredSideTiers??{};
 // The board label belongs to the Higher side; anything else is contradictory metadata.
 if(!sides.every(s=>TIERS.includes(tiers[s]))||sides.includes("Higher")&&tiers.Higher!==x.tier)return {reason:"snapshotSideTierInvalid"};
 return {sides,tiers};
}
// The grade keeps the frozen offer's own metadata. A Lower side needs an explicit tier there: the snapshot writer
// falls back to the board label when the frozen offer had none, and that fallback is not evidence.
function sideConflict(own,r){
 const sides=list(r.sides);
 if(!sides||JSON.stringify(sides)!==JSON.stringify(own.sides))return "gradeSidesMismatch";
 if(sides.includes("Lower")&&!TIERS.includes(r.sideTiers?.Lower))return "gradeLowerTierMissing";
 return sides.every(s=>(r.sideTiers?.[s]??r.tier)===own.tiers[s])?null:"gradeSideTierMismatch";
}
// Sides of a frozen offer whose snapshot predates side archiving. Only explicit tiers count for a Lower side.
function frozenOfferSides(x,r){
 const sides=list(r.sides);if(!sides)return {reason:"frozenOfferSidesMissing"};
 if(sides.includes("Lower")&&!TIERS.includes(r.sideTiers?.Lower))return {reason:"gradeLowerTierMissing"};
 const tiers=Object.fromEntries(sides.map(s=>[s,r.sideTiers?.[s]??r.tier]));
 return sides.includes("Higher")&&tiers.Higher!==x.tier?{reason:"gradeSideTierMismatch"}:{sides,tiers};
}
function audit(snapshots,grades){
 const index=Q.indexGrades(grades),offers=new Map(),frozen=new Map(),excluded={};
 for(const s of snapshots)for(const x of s.rows??[]){
  if(x.secondarySource===true||x.platform!=="PrizePicks"||!SPORTS.includes(x.sport)||!TIERS.includes(x.tier)||!x.market||x.offerId==null||!Number.isFinite(x.line))continue;
  if(!MODELS.some(m=>valid(x.pHigher?.[m])))continue; // near-game V5 rescores carry only their own label
  if(!(dt(x.asOf)<=dt(s.readbackAt)&&dt(s.readbackAt)<dt(x.startAt)-900000)){bump(excluded,"lateArchive");continue;}
  const revisions=MODELS.map(m=>s.revisions?.[m]);
  if(!revisions.every(revision)||!MODELS.every(m=>valid(x.pHigher[m]))){bump(excluded,"incompleteModels");continue;}
  // One probability per frozen revision and exact offer clock, wherever it was archived.
  const key=JSON.stringify([Q.gradeJoinKey(x),revisions]),same=JSON.stringify([text(x),MODELS.map(m=>x.pHigher[m])]),f=frozen.get(key);
  if(!f)frozen.set(key,{same});else if(f.same!==same)f.conflict=true;
  // Earliest appearance of each exact line; later captures of the same offer are not new observations.
  const id=JSON.stringify([revisions,x.sport,x.market,x.offerId,x.line,dt(x.startAt)]),old=offers.get(id),at=dt(x.asOf),readback=dt(s.readbackAt);
  if(!old||at<old.at||at===old.at&&readback<old.readback)offers.set(id,{x,key,revisions,at,readback});
 }
 const groups=new Map(),totals={offers:offers.size,offersWithSideEvidence:0,frozenOfferOnly:0,offerSides:0,decidedOffers:0,decidedOfferSides:0},games=new Set();
 for(const {x,key,revisions} of offers.values()){
  if(frozen.get(key).conflict){bump(excluded,"forecastConflict");continue;}
  const legacy=x.offeredSides===undefined;let own=legacy?null:archivedSides(x);if(own?.reason){bump(excluded,own.reason);continue;}
  const v=index.get(Q.gradeJoinKey(x));
  let reason=!v?"missingGrade":v.conflict?"gradeConflict":Q.gradeIdentityReason(x,v.row);
  if(legacy){ // without a matching grade there is no side evidence at all
   if(reason){bump(excluded,"sidesNotArchived_"+reason);continue;}
   own=frozenOfferSides(x,v.row);if(own.reason){bump(excluded,own.reason);continue;}
  }
  if(!reason){const conflict=sideConflict(own,v.row);if(conflict){bump(excluded,conflict);continue;}reason=Q.gradeOutcomeReason(x,v.row);}
  const h=reason?null:Q.baselineOf(x,v.row);if(!reason&&!valid(h))reason="missingBaseline";
  totals.offersWithSideEvidence++;if(legacy)totals.frozenOfferOnly++;if(!reason){totals.decidedOffers++;games.add(JSON.stringify([x.sport,v.row.eventId]));}
  for(const side of own.sides){
   const gk=JSON.stringify([revisions,x.sport,own.tiers[side],side,x.market,legacy?"frozen_offer_only":"snapshot_and_grade"]),g=groups.get(gk)??groups.set(gk,{boardTiers:{},offerSides:0,undecided:{},rows:[]}).get(gk);
   totals.offerSides++;g.offerSides++;bump(g.boardTiers,x.tier);
   if(reason){bump(g.undecided,reason);continue;}
   totals.decidedOfferSides++;
   const won=v.row.outcome===side.toLowerCase()?1:0,own1=p=>side==="Higher"?p:1-p;
   g.rows.push({won,h:own1(h),ps:MODELS.map(m=>own1(x.pHigher[m])),slate:Q.pacificSlate(x.startAt),game:String(v.row.eventId)});
  }
 }
 // Brier and picks are on the offered side. "picked" is the part of the same rows where the model gives that side over 50%.
 const score=(rows,p)=>{const picked=rows.filter(r=>p(r)>.5),hits=picked.reduce((n,r)=>n+r.won,0);
  return {meanProbability:r4(rows.reduce((n,r)=>n+p(r),0)/rows.length),brier:r5(rows.reduce((n,r)=>n+(p(r)-r.won)**2,0)/rows.length),
   picked:picked.length,pickedHits:hits,pickedHitRate:picked.length?r4(hits/picked.length):null};};
 const out=[...groups].map(([gk,g])=>{
  const [revisions,sport,tier,side,market,evidence]=JSON.parse(gk),rows=g.rows,won=rows.reduce((n,r)=>n+r.won,0),slates=new Set(rows.map(r=>r.slate)).size;
  const enough=rows.length>=Q.GATES.rows&&slates>=Q.GATES.slates;
  return {sport,market,tier,side:side.toLowerCase(),evidence,boardTiers:g.boardTiers,revisions:Object.fromEntries(MODELS.map((m,i)=>[m,revisions[i]])),
   offerSides:g.offerSides,undecided:g.undecided,decided:rows.length,games:new Set(rows.map(r=>r.game)).size,slates,won,sideHitRate:rows.length?r4(won/rows.length):null,
   metrics:rows.length?{historical:score(rows,r=>r.h),...Object.fromEntries(MODELS.map((m,i)=>{
    const d=enough?Q.clusteredDiff(rows.map(r=>({p:r.ps[i],h:r.h,y:r.won,slate:r.slate}))):null;
    return [m,{...score(rows,r=>r.ps[i]),brierDiffVsHistorical:d?{mean:r5(d.mean),ci95:d.ci95.map(r5)}:null}];}))}:null};
 }).sort((a,b)=>b.decided-a.decided||a.sport.localeCompare(b.sport)||a.market.localeCompare(b.market)||a.tier.localeCompare(b.tier)||a.side.localeCompare(b.side)||a.evidence.localeCompare(b.evidence));
 return {kind:"public_offered_side_tier_audit_v1",researchOnly:true,modelApproved:false,
  rule:"PrizePicks Goblin and Demon offers under the tier of the side actually offered. Uses only sides and side tiers archived with the pregame snapshot that match the graded offer; rows from snapshots that did not archive sides are separate groups (frozen_offer_only) using the explicit sides kept with the frozen offer; missing or conflicting metadata is excluded and counted. Earliest appearance per exact line. The two sides of one offer settle together and are not independent observations. Not part of qualification.",
  totals:{...totals,decidedGames:games.size},excluded,groups:out};
}
module.exports={audit};
