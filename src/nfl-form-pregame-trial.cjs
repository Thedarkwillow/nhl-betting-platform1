'use strict';
const {createHash}=require('node:crypto');
const {estimate,revision}=require('./independent-form-context-challenger.cjs');
const {priorOf}=require('./native-workload-matchup-challenger.cjs');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const time=x=>typeof x==='string'&&/Z$/.test(x)?Date.parse(x):NaN;
const arms=['current','form','formOpponent'];
const markets=new Set(['receiving_yards','receptions']);
const platforms=new Set(['PrizePicks','Underdog']);
function prepare({clock,offers,rows,current}){
 const at=time(clock);
 if(!Number.isFinite(at)||!Array.isArray(offers)||!Array.isArray(rows)||typeof current!=='function')throw Error('Invalid trial inputs');
 const eligible=[],blocked={},seen=new Set();
 const reject=k=>{blocked[k]=(blocked[k]||0)+1;};
 for(const o of offers){
  const start=time(o?.startAt), observed=time(o?.observedAt);
  if(!o||!platforms.has(o.platform)||!markets.has(o.metric)||o.period!=='full_game'||
    !['Higher','Lower'].includes(o.side)||!Number.isFinite(o.line)||o.line<0||o.line%1!==.5||
    ![o.offerId,o.eventId,o.playerId,o.team,o.opponent].every(v=>typeof v==='string'&&v.trim())||
    o.team===o.opponent||!Number.isInteger(o.season)||!Number.isInteger(o.week)||o.week<1||
    o.originalOfferVerified!==true||!digest(o.offerDigest)||!(observed<=at&&at-observed<=30*60000&&start-at>900000)){
   reject('missing_exact_fresh_pregame_offer');continue;
  }
  const key=JSON.stringify([o.platform,o.offerId,o.side]);
  if(seen.has(key))throw Error('Duplicate original offer and side');
  seen.add(key);
  const scope=x=>x&&x.eventId===o.eventId&&x.playerId===o.playerId&&x.team===o.team&&
    x.startAt===o.startAt&&digest(x.digest)&&time(x.observedAt)<at&&time(x.observedAt)>=at-6*3600000;
  if(!scope(o.availability)||o.availability.status!=='confirmed_active'||o.availability.independentlyVerified!==true){
   reject('missing_verified_game_day_availability');continue;
  }
  if(!scope(o.workload)||o.workload.independentlyVerified!==true||
     !Number.isFinite(o.workload.expectedRoutes)||o.workload.expectedRoutes<=0){
   reject('missing_verified_workload_input');continue;
  }
  const target={sport:'NFL',event:o.eventId,id:o.playerId,team:o.team,opponent:o.opponent,start,season:o.season,week:o.week};
  const playerRows=rows.filter(x=>x.id===target.id);
  const prior=priorOf(playerRows,target,at).filter(r=>r.knownAt<at);
  const probability=current(target,prior,o.metric,o.line);
  const p=estimate({target,playerRows,metric:o.metric,line:o.line,incumbentHigher:probability,asOf:at});
  if(!Number.isFinite(p?.formOpponentHigher)){reject('insufficient_matched_history_for_all_arms');continue;}
  const orient=v=>o.side==='Higher'?v:1-v;
  eligible.push({platform:o.platform,offerId:o.offerId,metric:o.metric,line:o.line,side:o.side,eventId:o.eventId,
    playerId:o.playerId,team:o.team,opponent:o.opponent,startAt:o.startAt,offerDigest:o.offerDigest,
    availabilityDigest:o.availability.digest,workloadDigest:o.workload.digest,historyDigests:p.sourceDigests,
    probabilities:{current:orient(probability),form:orient(p.formHigher),formOpponent:orient(p.formOpponentHigher)}});
 }
 return {kind:'nfl_form_pregame_trial_v1',clock,revision,eligible,blocked,modelApproved:false};
}
function grade(bytes,expectedDigest,finals){
 if(createHash('sha256').update(bytes).digest('hex')!==expectedDigest)throw Error('Commitment mismatch');
 const d=JSON.parse(bytes);
 if(d.kind!=='nfl_form_pregame_trial_v1'||!Array.isArray(d.eligible)||!Array.isArray(finals))throw Error('Invalid trial or finals');
 const result={receiving_yards:{decisions:0,pending:0},receptions:{decisions:0,pending:0}};
 for(const m of markets)for(const arm of arms)result[m][arm]={brier:0,logLoss:0};
 for(const x of d.eligible){
  if(!markets.has(x.metric)||!(time(x.startAt)-time(d.clock)>900000))throw Error('Invalid frozen scope');
  const out=result[x.metric], candidates=finals.filter(y=>y.eventId===x.eventId&&y.playerId===x.playerId&&y.team===x.team&&
    y.opponent===x.opponent&&y.startAt===x.startAt&&y.independentFinalVerified===true&&digest(y.digest)&&
    time(y.observedAt)>time(x.startAt)&&Number.isSafeInteger(y.stats?.[x.metric])&&y.stats[x.metric]>=0&&y.played===true);
  if(candidates.length!==1){out.pending++;continue;}
  const y=Number(x.side==='Higher'?candidates[0].stats[x.metric]>x.line:candidates[0].stats[x.metric]<x.line);
  out.decisions++;
  for(const k of arms){
   const p=x.probabilities[k];if(!Number.isFinite(p)||p<0||p>1)throw Error('Invalid frozen probability');
   out[k].brier+=(p-y)**2;out[k].logLoss-=Math.log(Math.max(.0001,y?p:1-p));
  }
 }
 for(const m of markets)for(const a of arms)for(const k of ['brier','logLoss'])
  result[m][a][k]=result[m].decisions?result[m][a][k]/result[m].decisions:null;
 return result;
}
module.exports={prepare,grade};
