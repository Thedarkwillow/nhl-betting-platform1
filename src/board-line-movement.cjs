"use strict";
// Per-prop line history for the published derived board. Standard props only (one standard line per player, market,
// game and side), carried forward from the previously published report. Never invents an observation: a step is
// recorded only when the same prop was published earlier with a different line.
const dt=Date.parse;
const key=r=>JSON.stringify([r.sport,r.platform,r.player,r.market,r.tier,r.side,r.gameStartAt]);
function withMovement(rows,previous){
 const prev=new Map();for(const r of previous??[])if(r?.tier==="standard"&&Number.isFinite(r.line)&&Number.isFinite(dt(r.observedAt)))prev.set(key(r),r);
 return rows.map(r=>{
  if(r.tier!=="standard")return r;
  const p=prev.get(key(r));if(!p||!(dt(p.observedAt)<dt(r.observedAt)))return r;
  const first=p.lineMovement?{line:p.lineMovement.firstLine,at:p.lineMovement.firstSeenAt}:{line:p.line,at:p.observedAt};
  const last=p.line!==r.line?{line:p.line,at:p.observedAt}:p.lineMovement?{line:p.lineMovement.previousLine,at:p.lineMovement.previousSeenAt}:null;
  if(!last)return r;
  return {...r,lineMovement:{firstLine:first.line,firstSeenAt:first.at,previousLine:last.line,previousSeenAt:last.at}};
 });
}
function validMovement(m,row){
 return !!m&&typeof m==="object"&&Object.keys(m).sort().join(",")==="firstLine,firstSeenAt,previousLine,previousSeenAt"&&row.tier==="standard"&&
  Number.isFinite(m.firstLine)&&Number.isFinite(m.previousLine)&&dt(m.firstSeenAt)<=dt(m.previousSeenAt)&&dt(m.previousSeenAt)<dt(row.observedAt)&&
  (m.firstLine!==row.line||m.previousLine!==row.line);
}
module.exports={withMovement,validMovement};
