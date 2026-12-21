"use strict";
const {fitPlatt,applyPlatt}=require("./public-prop-platt.cjs");
const {compareByGame}=require("../scripts/prospective-game-comparison.cjs");
const {pacificDay}=require("./forward-calibration-evidence.cjs");
const {createHash}=require("node:crypto");
const hash=x=>createHash("sha256").update(typeof x==="string"||Buffer.isBuffer(x)?x:JSON.stringify(x)).digest("hex");
const dt=x=>typeof x==="string"?Date.parse(x):NaN;
const {categories}=require("./morning-prop-market-history.cjs");
const parityContext=require("./model-parity-context.cjs");
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const integer=x=>Number.isSafeInteger(x);
const key=x=>JSON.stringify(x);
const prob=x=>finite(x)&&x>=0&&x<=1;
const MODEL="recent-weighted-appearance-v1";
const isSport=(s,m)=>Object.hasOwn(categories,s)&&categories[s].has(m);
const out=(x,l)=>x>l?"higher":x<l?"lower":"tie";
function lineCounts(rows,line){
 const counts={n:rows.length,higher:0,lower:0,tie:0};
 for(const r of rows)counts[out(r.value,line)]++;
 return counts;
}
function lineHistoryFeatures(ordered,line){
 return {kind:"pregame_current_threshold_history_v1",allAvailable:lineCounts(ordered,line),
  last5:lineCounts(ordered.slice(0,5),line),last10:lineCounts(ordered.slice(0,10),line),
  modelLast20:lineCounts(ordered.slice(0,20),line)};
}
function mass(counts,weighted=null,line){
 const q={higher:1,lower:1,tie:Number.isInteger(line)?.25:0};
 let w=q.higher+q.lower+q.tie;
 // The historical benchmark consumes the literal H/L/T feature counts.
 // The incumbent evaluates the same outcomes with unchanged recency weights.
 if(weighted===null){
  for(const k of ["higher","lower","tie"])q[k]+=counts[k];
  w+=counts.n;
 }else for(const [i,r] of weighted.entries()){
  const n=2**(-i/8);q[out(r.value,line)]+=n;w+=n;
 }
 return Object.fromEntries(Object.entries(q).map(([k,v])=>[k,v/w]));
}
const ALTERNATE_TIERS=new Set(["goblin","demon","native_variant"]);
function frame(offers,history,{clock,obs,sourceDigest,source,slot,date,trigger,revision,tierMode="standard"}){
 const alternate=tierMode==="alternate";
 if(!alternate&&tierMode!=="standard")throw Error("invalid_tier_mode");
 const t=dt(clock);
 if(!Number.isFinite(t)||!(dt(obs)<=t&&t-dt(obs)<=30*60000)||!/^\d{4}-\d\d-\d\d$/.test(date)||
  !["06","09"].includes(slot)||!/^[a-f0-9]{64}$/.test(sourceDigest)||!/^[a-f0-9]{40}$/.test(revision))throw Error("invalid_freeze_provenance");
 const byPlayer=new Map();
 for(const h of history){
  if(!isSport(h.sport,h.market)||(h.officialFinal!==undefined&&h.officialFinal!==true)||h.disposition==="verified_void"||!integer(h.value)||(h.value<0&&h.sport!=="NFL")||
    !(dt(h.startAt)<dt(h.availableAt)&&dt(h.availableAt)<=t))continue;
  const k=key([h.sport,h.market,h.playerId]),m=byPlayer.get(k)??new Map(),old=m.get(h.eventId);
  if(old===undefined)m.set(h.eventId,h);else if(old===null||old.value!==h.value||old.startAt!==h.startAt)m.set(h.eventId,null);
  byPlayer.set(k,m);
 }
 const seen=new Set(),states={},rows=[];
 const skip=k=>states[k]=(states[k]??0)+1;
 for(const r of offers){
  if(!isSport(r.sport,r.market)||!["PrizePicks","Underdog"].includes(r.platform)||(alternate?!ALTERNATE_TIERS.has(r.tier):r.tier!=="standard")||
   r.period!=="full_game"||![r.offerId,r.playerId,r.eventId,r.team,r.opponent].every(x=>typeof x==="string"&&x)||
   !finite(r.line)||!Number.isInteger(r.line*2)||r.team===r.opponent||!(dt(r.startAt)>t+900000)||
   !Array.isArray(r.sides)||new Set(r.sides).size!==r.sides.length||
   (alternate?r.sides.length<1||r.sides.length>2||!r.sides.every(x=>x==="Higher"||x==="Lower"):r.sides.length!==2||!r.sides.includes("Higher")||!r.sides.includes("Lower"))){
    skip("ineligible_offer_scope");continue;
  }
  const k=alternate?key([r.platform,r.sport,r.offerId]):key([r.platform,r.sport,r.market,r.playerId,r.eventId,r.line]);
  if(seen.has(k)){skip("duplicate_threshold");continue;}seen.add(k);
  const h=[...(byPlayer.get(key([r.sport,r.market,r.playerId]))?.values()??[])].filter(x=>x&&x.eventId!==r.eventId&&dt(x.startAt)<t)
   .sort((a,b)=>dt(b.startAt)-dt(a.startAt));
  const h20=h.slice(0,20);
  if(h20.length<7){skip("insufficient_prior_appearances");continue;}
  const lineHistory=lineHistoryFeatures(h,r.line);
  rows.push({...r,asOf:clock,slot,model:MODEL,probability:mass(lineHistory.modelLast20,h20,r.line),
   baseline:mass(lineHistory.modelLast20,null,r.line),priorAppearances:h20.length,lineHistory});
 }
 return {kind:"restricted_morning_paper_freeze_v1",clock,obs,sourceDigest,source,slot,date,trigger,revision,model:MODEL,
  rows,states,tierMode,modelCalibrated:false,appSettlementVerified:false};
}
function grade(f,finals,now){
 const t=dt(now),by=new Map();
 for(const v of finals){
  if(!isSport(v.sport,v.market)||v.officialFinal!==true||!(dt(v.availableAt)<=t)||
    (v.disposition!=="verified_void"&&!integer(v.value)))continue;
  const k=key([v.sport,v.market,v.eventId,v.playerId]),u=by.get(k);
  if(!by.has(k))by.set(k,v);
  else if(!u||key([u.value,u.disposition,u.startAt])!==key([v.value,v.disposition,v.startAt]))by.set(k,null);
  else if(dt(v.availableAt)<dt(u.availableAt))by.set(k,v);
 }
 const rows=f.rows.map(r=>{
  const final=by.get(key([r.sport,r.market,r.eventId,r.playerId]));
  if(!final||dt(final.startAt)!==dt(r.startAt)||!(dt(r.asOf)<dt(final.startAt)&&dt(final.startAt)<dt(final.availableAt)))
   return {...r,outcome:"pending"};
  if(final.disposition==="verified_void")return {...r,outcome:"void",officialFinalAt:final.availableAt};
  return {...r,outcome:out(final.value,r.line),officialFinalAt:final.availableAt,actual:final.value};
 });
 return rows;
}
function cohort(r){return key([r.platform,r.sport,r.market,r.period,r.tier,r.slot,r.model,Number.isInteger(r.line)?'integer':'half']);}
function organize(rows){
 const groups=new Map();
 for(const r of rows){
  if(!isSport(r.sport,r.market))continue;
  const k=cohort(r),a=groups.get(k)??new Map(),id=key([r.eventId,r.playerId,r.line]),old=a.get(id);
  if(!a.has(id)||r.outcome!=="pending"&&old?.outcome==="pending")a.set(id,r);
  else if(old&&r.outcome!=="pending"&&(old.outcome!==r.outcome||old.actual!==r.actual||key(old.probability)!==key(r.probability)))a.set(id,null);
  groups.set(k,a);
 }
 return new Map([...groups].map(([k,a])=>[k,[...a.values()].filter(Boolean).sort((a,b)=>dt(a.asOf)-dt(b.asOf)||a.eventId.localeCompare(b.eventId)||a.playerId.localeCompare(b.playerId)||a.line-b.line)]));
}
function trials(rows){
 return rows.filter(r=>["higher","lower"].includes(r.outcome)&&dt(r.asOf)<dt(r.startAt)&&dt(r.startAt)<dt(r.officialFinalAt)&&
  prob(r.probability?.higher)&&prob(r.probability?.lower)&&r.probability.higher+r.probability.lower>0&&
  prob(r.baseline?.higher)&&prob(r.baseline?.lower)&&r.baseline.higher+r.baseline.lower>0)
  .map(r=>({...r,gameId:r.eventId,slate:pacificDay(r.startAt),originalHigher:r.probability.higher/(r.probability.higher+r.probability.lower),
   benchmark:r.baseline.higher/(r.baseline.higher+r.baseline.lower),higherOutcome:Number(r.outcome==="higher"),
   originalSourceAt:r.asOf,originalFirstGitAt:r.asOf,gameStartsAt:r.startAt,tier:"Standard",
   originalOfferKey:key([r.eventId,r.playerId,r.line]),
   originalFirstGitVerified:true,sideUnchanged:true,officialStatVerified:true}));
}
// Legacy fit API names refer to first Git evidence. Only call this adapter
// for rows whose equivalent immutable pregame R2 proof was read back.
function fit(rows,now){
 const train=trials(rows.filter(r=>r.tier==="standard")).filter(r=>dt(r.officialFinalAt)<dt(now));
 const fit=fitPlatt(train,now);
 return fit?{...fit,fitAt:now,trainingDigest:hash(train.map(r=>[r.eventId,r.playerId,r.line,r.originalHigher,r.higherOutcome,r.officialFinalAt]))}:null;
}
function evaluate(rows,prior){
 const parityContextShadow=parityContext.evaluate(rows);
 const states=Object.fromEntries(["higher","lower","tie","void","pending"].map(k=>[k,rows.filter(r=>r.outcome===k).length]));
 const shadow=trials(rows).filter(r=>r.positionShadow?.revision===(r.market==="saves"&&r.sport==="NHL"?"nhl_confirmed_starter_saves_shadow_v1":
  ({NFL:"nfl_verified_position_workload_shadow_v1",NBA:"nba_exact_starter_position_shadow_v1",NHL:"nhl_exact_skater_position_shadow_v1"}[r.sport]))&&
  dt(r.positionShadow.knownThrough)<=dt(r.asOf)&&prob(r.positionShadow.probability?.higher)&&
  prob(r.positionShadow.probability?.lower)&&r.positionShadow.probability.higher+r.positionShadow.probability.lower>0);
 const paired=k=>compareByGame(shadow.map(r=>({gameId:r.gameId,outcome:r.higherOutcome,benchmark:r[k],
  candidate:r.positionShadow.probability.higher/(r.positionShadow.probability.higher+r.positionShadow.probability.lower)})));
 const positionShadow=shadow.length?{againstIncumbent:paired("originalHigher"),againstHitRate:paired("benchmark"),approved:false}:null;
 const shot=trials(rows).filter(r=>r.sport==="NBA"&&["points","threePointersMade"].includes(r.market)&&
  r.shotZoneShadow?.revision==="nba_box_reconciled_shot_zone_shadow_v1"&&dt(r.shotZoneShadow.knownThrough)<=dt(r.asOf)&&
  prob(r.shotZoneShadow.probability?.higher)&&prob(r.shotZoneShadow.probability?.lower)&&
  r.shotZoneShadow.probability.higher+r.shotZoneShadow.probability.lower>0);
 const shotCompare=k=>compareByGame(shot.map(r=>({gameId:r.gameId,outcome:r.higherOutcome,benchmark:r[k],
  candidate:r.shotZoneShadow.probability.higher/(r.shotZoneShadow.probability.higher+r.shotZoneShadow.probability.lower)})));
 const shotZoneShadow=shot.length?{againstIncumbent:shotCompare("originalHigher"),againstHitRate:shotCompare("benchmark"),approved:false}:null;
 const matchTrial=r=>r.teamMatchupShadow?.revision==="verified_team_workload_matchup_shadow_v1"&&
  dt(r.teamMatchupShadow.knownThrough)<=dt(r.asOf)&&/^[a-f0-9]{64}$/.test(r.teamMatchupShadow.packet??"")&&
  ["higher","tie","lower"].every(k=>prob(r.teamMatchupShadow.probability?.[k]))&&
  Math.abs(["higher","tie","lower"].reduce((a,k)=>a+r.teamMatchupShadow.probability[k],0)-1)<1e-9;
 const match=trials(rows).filter(r=>matchTrial(r)&&r.teamMatchupShadow.probability.higher+r.teamMatchupShadow.probability.lower>0);
 const matchCompare=k=>compareByGame(match.map(r=>({gameId:r.gameId,outcome:r.higherOutcome,benchmark:r[k],
  candidate:r.teamMatchupShadow.probability.higher/(r.teamMatchupShadow.probability.higher+r.teamMatchupShadow.probability.lower)})));
 const classes=["higher","tie","lower"], allMatch=rows.filter(r=>matchTrial(r)&&classes.includes(r.outcome)&&
  r.probability&&r.baseline&&classes.every(k=>prob(r.probability[k])&&prob(r.baseline[k]))&&
  dt(r.asOf)<dt(r.startAt)&&dt(r.startAt)<dt(r.officialFinalAt)),gameMatch=new Map();
 for(const r of allMatch){
  const rec=gameMatch.get(r.eventId)??{n:0,incumbent:0,benchmark:0,challenger:0};rec.n++;
  for(const [k,p] of [["incumbent",r.probability],["benchmark",r.baseline],["challenger",r.teamMatchupShadow.probability]])
   rec[k]+=classes.reduce((a,k)=>a+(p[k]-Number(k===r.outcome))**2,0);
  gameMatch.set(r.eventId,rec);
 }
 const matchOutcomes=allMatch.length?{rows:allMatch.length,games:gameMatch.size,ties:allMatch.filter(r=>r.outcome==="tie").length,
  eventWeightedBrier:Object.fromEntries(["incumbent","benchmark","challenger"].map(k=>[k,[...gameMatch.values()].reduce((a,g)=>a+g[k]/g.n,0)/gameMatch.size]))}:null;
 const teamMatchupShadow=match.length||allMatch.length?{againstIncumbent:match.length?matchCompare("originalHigher"):null,
  againstHitRate:match.length?matchCompare("benchmark"):null,allOutcomes:matchOutcomes,approved:false}:null;
 const goodMass=p=>p&&classes.every(k=>prob(p[k]))&&Math.abs(classes.reduce((a,k)=>a+p[k],0)-1)<1e-9;
 const decidedWeather=trials(rows).filter(r=>r.sport==="NFL"&&r.weatherShadow?.revision==="verified_nfl_kickoff_weather_shadow_v1"&&
  dt(r.weatherShadow.knownThrough)<=dt(r.asOf)&&/^[a-f0-9]{64}$/.test(r.weatherShadow.packet??"")&&
  r.weatherShadow.adjustment<1&&r.weatherShadow.adjustment>=.85&&goodMass(r.weatherShadow.probability));
 const conditional=p=>p.higher/(p.higher+p.lower),hasSides=p=>goodMass(p)&&(p.higher+p.lower)>0;
 // Report the new tracking defense against the same neutral shot
 // estimator, separately from geometric shots. Slice existing defensive
 // matchup diagnostics by sport, platform, tier, and market to avoid
 // pooling fundamentally different markets and line tiers.
 const track=trials(rows).filter(r=>{
  const x=r.trackingShotZoneShadow;
  return r.sport==="NBA"&&["points","threePointersMade"].includes(r.market)&&x?.revision==="nba_tracking_zone_reconciled_shadow_v1"&&x.coordinateFrame==="propline_nba_tracking_zones_v1"&&
   dt(x.knownThrough)<=dt(r.asOf)&&x.packets?.length&&x.packets.every(k=>/^[a-f0-9]{64}$/.test(k))&&hasSides(x.probability)&&hasSides(x.neutralProbability);
 });
 const slices=(rs,candidate,base)=>{
  const groups=new Map();for(const r of rs){const k=key([r.platform,r.sport,r.tier,r.market]);const a=groups.get(k)??[];a.push(r);groups.set(k,a);}
  return [...groups].map(([k,a])=>{const [platform,sport,tier,market]=JSON.parse(k),paired=compareByGame(a.map(r=>({gameId:r.gameId,candidate:candidate(r),benchmark:base(r),outcome:r.higherOutcome}))),slates=new Set(a.map(r=>r.slate)).size;
   const ample=slates>=10&&paired.decisionCount>=300&&paired.distinctGames>=30,positive=paired.delta.brier<0&&paired.delta.logLoss<0&&paired.uncertainty.brier?.[1]<0;
   return {platform,sport,tier,market,slates,paired,status:!ample?"insufficient_independent_sample":positive?"independent_review_required":"improvement_not_established",approved:false};});
 };
 const defensiveMatchupValidation={approved:false,teamMatchup:slices(match,r=>conditional(r.teamMatchupShadow.probability),r=>r.originalHigher),
  shotZoneTracking:slices(track,r=>conditional(r.trackingShotZoneShadow.probability),r=>conditional(r.trackingShotZoneShadow.neutralProbability))};
 const weather=decidedWeather.filter(r=>hasSides(r.weatherShadow.probability));
 const extra=weather.filter(r=>matchTrial(r)&&hasSides(r.teamMatchupShadow.probability)&&hasSides(r.weatherShadow.combinedProbability));
 const weatherCompare=(r,base,model)=>compareByGame(r.map(o=>({gameId:o.gameId,outcome:o.higherOutcome,benchmark:base(o),candidate:model(o)})));
 const wx=o=>conditional(o.weatherShadow.probability);
 const weatherShadow=weather.length?{againstIncumbent:weatherCompare(weather,o=>o.originalHigher,wx),againstHitRate:weatherCompare(weather,o=>o.benchmark,wx),
  withWorkloadAgainstWorkload:extra.length?weatherCompare(extra,o=>conditional(o.teamMatchupShadow.probability),o=>conditional(o.weatherShadow.combinedProbability)):null,approved:false}:null;
 const rr=rows.filter(r=>{
  const x=r.rushEfficiencyShadow;
  return r.sport==="NFL"&&["rushing_yards","rushing_attempts"].includes(r.market)&&
    x?.revision==="nfl_rush_efficiency_forward_shadow_v1"&&dt(x.knownThrough)<=dt(r.asOf)&&
    Array.isArray(x.receipts)&&x.receipts.length===2&&x.receipts.every(y=>/^[a-f0-9]{64}$/.test(y))&&hasSides(x.probability)&&hasSides(x.base);
 });
 const rDecided=trials(rr),wxTrial=o=>hasSides(o.rushEfficiencyShadow.weather?.probability)&&
  /^[a-f0-9]{64}$/.test(o.rushEfficiencyShadow.weather?.packet??"")&&dt(o.rushEfficiencyShadow.weather.knownThrough)<=dt(o.asOf);
 const rWx=rDecided.filter(wxTrial),rSevere=rWx.filter(r=>r.rushEfficiencyShadow.weather.severe===true);
 const rYpc=rDecided.filter(r=>r.market==="rushing_yards"),candidate=r=>conditional(r.rushEfficiencyShadow.probability);
 const weatherPair=a=>a.length?weatherCompare(a,candidate,o=>conditional(o.rushEfficiencyShadow.weather.probability)):null;
 const rushEfficiencyShadow=rr.length?{approved:false,observations:rr.length,ties:rr.filter(o=>o.outcome==="tie").length,
  severeForecastRows:rr.filter(o=>wxTrial(o)&&o.rushEfficiencyShadow.weather.severe===true).length,
  againstIncumbent:rDecided.length?weatherCompare(rDecided,o=>o.originalHigher,candidate):null,
  ypcAgainstHistoryOnly:rYpc.length?weatherCompare(rYpc,o=>conditional(o.rushEfficiencyShadow.base),candidate):null,
  weatherVolumeAgainstNoWeather:weatherPair(rWx),severeAgainstNoWeather:weatherPair(rSevere)}:null;
 const componentComparisons=parityContext.evaluateComponents(rows);
 if(!prior||rows.some(r=>ALTERNATE_TIERS.has(r.tier)))return {states,positionShadow,shotZoneShadow,teamMatchupShadow,weatherShadow,rushEfficiencyShadow,parityContextShadow,componentComparisons,defensiveMatchupValidation,status:rows.some(r=>ALTERNATE_TIERS.has(r.tier))?"alternate_statistical_diagnostics_only":"collecting_decided_training_sample"};
 const after=dt(prior.effectiveAt??prior.fitAt),pastGames=new Set(rows.filter(r=>dt(r.startAt)<=after).map(r=>r.eventId));
 const hold=trials(rows).filter(r=>dt(r.asOf)>after&&!pastGames.has(r.eventId)),dates=new Set(hold.map(r=>r.slate)).size;
 const predictions=hold.map(r=>({...r,corrected:applyPlatt(r.originalHigher,prior.coefficients)}));
 const compare=k=>compareByGame(predictions.map(r=>({gameId:r.gameId,candidate:r.corrected,benchmark:r[k],outcome:r.higherOutcome})));
 const raw=compare("originalHigher"),baseline=compare("benchmark");
 const bins={};
 for(const r of predictions)for(const [type,p] of [["raw",r.originalHigher],["corrected",r.corrected]]){
  const i=Math.min(9,Math.floor(p*10)),z=bins[type]??={},b=z[i]??={n:0,p:0,y:0};
  b.n++;b.p+=p;b.y+=r.higherOutcome;
 }
 const reliability=Object.fromEntries(Object.entries(bins).map(([k,v])=>[k,Object.entries(v).map(([i,b])=>({bucket:Number(i)/10,n:b.n,predicted:b.p/b.n,observed:b.y/b.n}))]));
 const graded=rows.filter(r=>["higher","lower","tie"].includes(r.outcome)&&dt(r.asOf)>after&&!pastGames.has(r.eventId)&&
  ["higher","lower","tie"].every(k=>prob(r.probability?.[k])&&prob(r.baseline?.[k])));
 const perGame=new Map(),modes=["higher","lower","tie"];
 const loss=(p,y)=>-Math.log(Math.max(1e-15,p[y])),brier=(p,y)=>modes.reduce((n,k)=>n+(p[k]-Number(k===y))**2,0);
 for(const r of graded){
  const tie=r.probability.tie, decided=1-tie;
  if(!(decided>0))continue;
  const q=applyPlatt(r.probability.higher/decided,prior.coefficients),p={higher:q*decided,lower:(1-q)*decided,tie};
  const g=perGame.get(r.eventId)??{n:0,rb:0,rl:0,cb:0,cl:0,hb:0,hl:0};
  g.n++;g.rb+=brier(r.probability,r.outcome);g.rl+=loss(r.probability,r.outcome);
  g.cb+=brier(p,r.outcome);g.cl+=loss(p,r.outcome);g.hb+=brier(r.baseline,r.outcome);g.hl+=loss(r.baseline,r.outcome);
  perGame.set(r.eventId,g);
 }
 const eq=k=>perGame.size?[...perGame.values()].reduce((n,g)=>n+g[k]/g.n,0)/perGame.size:null;
 const allOutcomes={rows:graded.length,games:perGame.size,ties:graded.filter(r=>r.outcome==="tie").length,
  raw:{brier:eq("rb"),logLoss:eq("rl")},corrected:{brier:eq("cb"),logLoss:eq("cl")},hitRate:{brier:eq("hb"),logLoss:eq("hl")},
  tieProbabilityCorrected:false};
 const ample=hold.length>=100&&raw.distinctGames>=30&&dates>=10;
 const improvements=[raw,baseline].every(r=>r.delta.brier<0&&r.delta.logLoss<0&&r.uncertainty.brier?.[1]<0);
 return {states,positionShadow,shotZoneShadow,teamMatchupShadow,weatherShadow,rushEfficiencyShadow,parityContextShadow,componentComparisons,defensiveMatchupValidation,status:ample?(improvements?"independent_review_required":"holdout_gate_not_met"):"collecting_later_holdout",
  fitAt:prior.fitAt,training:{decisions:prior.decisions,games:prior.games,slates:prior.slates},holdout:{decisions:hold.length,
   distinctGames:raw.distinctGames,dates,againstRaw:raw,againstHitRate:baseline,reliability,allOutcomes}};
}
module.exports={ALTERNATE_TIERS,hash,dt,MODEL,categories,isSport,frame,grade,organize,fit,evaluate,lineHistoryFeatures,mass};

