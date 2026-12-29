"use strict";
// Dota 2 per-map kill model with matchup context, rolling origin by date (each date predicted from earlier dates only).
//  base     : player's exponentially weighted kills per map (half-life 10 maps), shrunk to the league with 4 pseudo-maps;
//  context  : base x opponent factor (kills the opponent team concedes per player-map vs league, 50 pseudo player-maps)
//             x expected-duration factor (both teams' recent map durations vs league; half-weighted) x role factor
//             (player's modal lane role kill rate vs league, 200 pseudo-rows). All are known before the draft.
//  postDraft: context x hero factor (hero kills per map vs league, 40 pseudo-maps). The hero is only known after the
//             draft, so this is a diagnostic and never a pregame forecast.
// Baselines: recent-10 average and league average. Proxy thresholds (recent floor + 0.5) only; not offered lines.
const m=require("./esports-kill-model.cjs");
const HALF=10,PRIOR=4,MIN_PRIOR=5;
function rowsOf(docs){
 const out=[],seen=new Set();
 for(const d of docs){if(d?.kind!=="opendota_pro_match_v1"||!Array.isArray(d.players)||!Number.isSafeInteger(d.durationSeconds))continue;
  for(const p of d.players){if(!Number.isSafeInteger(p?.accountId)||!Number.isSafeInteger(p.kills))continue;const k=p.accountId+"|"+d.matchId;if(seen.has(k))continue;seen.add(k);
   out.push({player:p.accountId,gameId:d.matchId,date:String(d.startTime).slice(0,10),kills:p.kills,team:p.teamId,opp:p.opponentTeamId,hero:p.heroId,role:p.laneRole??null,dur:d.durationSeconds/60});}}
 return out.sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:a.gameId-b.gameId);
}
const shrunk=(s,n,k,L)=>(s+k*L)/(n+k);
function backtest(docs,{warmupShare=0.3,seed=11}={}){
 const rows=rowsOf(docs),dates=[...new Set(rows.map(r=>r.date))],warmDate=dates[Math.floor(dates.length*warmupShare)];
 const hist=new Map(),conc=new Map(),hero=new Map(),role=new Map(),teamDur=new Map();let lk=0,ln=0,ld=0,lm=0;
 const names=["model","context","postDraft","recentAverage","leagueAverage"],preds=Object.fromEntries(names.map(n=>[n,[]])),alphas=Object.fromEntries(names.map(n=>[n,m.makeAlpha()]));
 const factors={opp:[],dur:[],role:[],hero:[]};let skipped=0;
 const add=(map,k,v)=>{const x=map.get(k)??map.set(k,[0,0]).get(k);x[0]+=v;x[1]++;};
 for(let i=0;i<rows.length;){
  const d=rows[i].date;let j=i;while(j<rows.length&&rows[j].date===d)j++;const day=rows.slice(i,j);
  if(warmDate&&d>=warmDate&&ln>0){const L=lk/ln,LD=ld/lm;
   for(const r of day){const h=hist.get(r.player)??[];if(h.length<MIN_PRIOR){skipped++;continue;}
    let num=0,den=0;for(let q=h.length-1,w=1;q>=0;q--,w*=2**(-1/HALF)){num+=w*h[q].kills;den+=w;}
    const base=(num+PRIOR*L)/(den+PRIOR);
    const oc=conc.get(r.opp),oppF=oc?shrunk(oc[0],oc[1],50,L)/L:1;
    const td=[teamDur.get(r.team),teamDur.get(r.opp)].filter(Boolean).map(x=>x.slice(-10)),dm=td.length?td.flat().reduce((s,x)=>s+x,0)/td.flat().length:LD,durF=0.5+0.5*dm/LD;
    const roles=h.map(x=>x.role).filter(x=>x!==null),modal=roles.length?[...roles.reduce((M,x)=>M.set(x,(M.get(x)??0)+1),new Map())].sort((a,b)=>b[1]-a[1])[0][0]:null;
    const rr=modal!==null?role.get(modal):null,roleF=rr?shrunk(rr[0],rr[1],200,L)/L:1;
    // The player's own history already carries his usual role, so only the part of the role effect his short history
    // has not absorbed is applied: (roleF)^(PRIOR/(den+PRIOR)).
    const ctx=base*oppF*durF*roleF**(PRIOR/(den+PRIOR));
    const hh=hero.get(r.hero),heroF=hh?shrunk(hh[0],hh[1],40,L)/L:1;
    factors.opp.push(oppF);factors.dur.push(durF);factors.role.push(roleF);factors.hero.push(heroF);
    const last=h.slice(-10),recent=last.reduce((s,x)=>s+x.kills,0)/last.length,row={matchId:r.gameId,y:r.kills,line:Math.floor(recent)+0.5};
    for(const [n,mu] of [["model",base],["context",ctx],["postDraft",ctx*heroF],["recentAverage",recent],["leagueAverage",L]]){const mm=Math.max(0.05,mu),a=alphas[n].get();preds[n].push({...row,mu:mm,alpha:a});alphas[n].add(r.kills,mm);}}}
  for(const r of day){(hist.get(r.player)??hist.set(r.player,[]).get(r.player)).push(r);add(conc,r.opp,r.kills);add(hero,r.hero,r.kills);if(r.role!==null)add(role,r.role,r.kills);lk+=r.kills;ln++;}
  for(const g of new Set(day.map(r=>r.gameId))){const r=day.find(x=>x.gameId===g);for(const t of [r.team,r.opp])(teamDur.get(t)??teamDur.set(t,[]).get(t)).push(r.dur);ld+=r.dur;lm++;}
  i=j;
 }
 // Loop, not Math.min(...a): spreading more than about 120,000 values overflows the call stack.
 const spread=a=>{if(!a.length)return null;let lo=a[0],hi=a[0];for(const x of a){if(x<lo)lo=x;if(x>hi)hi=x;}return {min:Math.round(lo*1000)/1000,max:Math.round(hi*1000)/1000};};
 const gain=(a,b)=>m.bootstrapGain({model:preds[a],recentAverage:preds[b]},seed);
 return {sport:"DOTA2",scope:"per map",maps:new Set(rows.map(r=>r.gameId)).size,playerMaps:rows.length,players:hist.size,dates:dates.length,skippedInsufficientHistory:skipped,
  models:Object.fromEntries(names.map(n=>[n,m.metrics(preds[n])])),contextVsBase:gain("context","model"),contextVsRecent:gain("context","recentAverage"),postDraftVsContext:gain("postDraft","context"),
  factorRanges:Object.fromEntries(Object.entries(factors).map(([k,v])=>[k,spread(v)])),
  labels:{context:"pregame-valid: opponent, expected duration, role",postDraft:"diagnostic only: uses the drafted hero, unknown before the draft",thresholds:"proxy lines (recent floor + 0.5), not offered lines"}};
}
module.exports={rowsOf,backtest};
