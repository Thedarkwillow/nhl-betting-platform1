'use strict';
const {estimate,revision}=require('../src/independent-form-context-challenger.cjs');
const {settings,priorOf,estimated}=require('../src/native-workload-matchup-challenger.cjs');
const {archive,statRows,incumbent}=require('./report-native-workload-matchup.cjs');
const {regularSeason}=require('./independent-court-ice-research.cjs');
const fs=require('node:fs');
const arms=['formHigher','formOpponentHigher'];
const clip=x=>Math.max(.0001,Math.min(.9999,x));
const init=()=>({n:0,brier:0,logLoss:0,correct:0});
function score(o,p,y){
 o.n++;o.brier+=(p-y)**2;o.logLoss-=Math.log(clip(y?p:1-p));
 o.correct+=Number((p>=.5?1:0)===y);
}
function evaluate(rows,sport,metric){
 const players=new Map(),buckets=new Map();
 for(const row of rows){
  if(!players.has(row.id))players.set(row.id,[]);
  players.get(row.id).push(row);
 }
 for(const target of rows){
  if(target.start<Date.parse('2026-07-01T00:00:00Z'))continue;
  const playerRows=players.get(target.id),p=priorOf(playerRows,target).filter(r=>r.team===target.team);
  if(p.length<settings[sport].minimum)continue;
  const base=incumbent(target,p,metric);
  if(!base||!Number.isFinite(base.projection))continue;
  const line=Math.max(0,Math.floor(base.projection))+.5,inc=base.higher(line);
  const pred=estimate({playerRows,target,metric,line,incumbentHigher:inc});
  if(!pred||!Number.isFinite(target.values[metric]))continue;
  const y=Number(target.values[metric]>line),empirical=estimated(p.slice(-30).map(x=>x.values[metric]),line);
  for(const arm of arms){
   if(pred[arm]===null)continue;
   if(!buckets.has(arm))buckets.set(arm,{events:new Set(),score:Object.fromEntries(['current','empirical','alwaysHigher','alwaysLower','candidate'].map(k=>[k,init()]))});
   const b=buckets.get(arm);b.events.add(target.event);
   for(const [k,value] of Object.entries({current:inc,empirical,alwaysHigher:1,alwaysLower:0,candidate:pred[arm]}))score(b.score[k],value,y);
  }
 }
 return Object.fromEntries(arms.map(arm=>{
  const b=buckets.get(arm);
  if(!b)return [arm,{decisions:0,events:0,metrics:null}];
  const n=b.score.current.n;
  return [arm,{decisions:n,events:b.events.size,metrics:Object.fromEntries(Object.entries(b.score).map(([k,s])=>[k,
   {brier:s.brier/n,logLoss:s.logLoss/n,hitRate:s.correct/n}]))}];
 }));
}
function replay(root){
 const coverage={};
 for(const sport of ['NBA','NHL','NFL']){
  const docs=archive(root,sport);
  const scoped=sport==='NFL'?docs:regularSeason(sport,docs);
  coverage[sport]={};
  for(const metric of settings[sport].markets){
   const data=statRows(sport,scoped,metric);
   coverage[sport][metric]=evaluate(data.rows,sport,metric);
  }
 }
 return {kind:'independent_form_context_replay_v1',revision,coverage,retrospective:true,prospective:false,
  lineBasis:'synthetic incumbent thresholds; not direct PrizePicks or Underdog lines',
  rawRowsPublished:0,paidRequests:0,modelApproved:false};
}
if(require.main===module){
 const output=JSON.stringify(replay(process.cwd()),null,2)+'\n';
 if(process.argv[2])fs.writeFileSync(process.argv[2],output,{flag:'wx'});else process.stdout.write(output);
}
module.exports={evaluate,replay};
