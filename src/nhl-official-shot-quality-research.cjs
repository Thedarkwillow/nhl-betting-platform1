"use strict";
// Prop Nexus own coordinate-based research, NOT a MoneyPuck/NST xG or danger label.
// Only official, final, box-reconciled play-by-play. No provider calls or live use.
const dt=Date.parse,finite=Number.isFinite,integer=x=>Number.isSafeInteger(x)&&x>=0;
const final=x=>["OFF","FINAL"].includes(x?.gameState);
const types=new Set(["goal","shot-on-goal","missed-shot","blocked-shot"]);
const hash=x=>/^[a-f0-9]{64}$/.test(x??"");
// Counts-only diagnostic for a row rejected by the existing exact skater
// identity gate. A goalie appearing in the official box is not admitted as a
// skater, nor does this diagnostic establish a valid goalie-shot total.
function playerIdentityError(box,teams,r,id,d,type,period){
 let reason;
 if(!integer(id)||id===0)reason="invalid_player_id";
 else if(!teams.has(d.eventOwnerTeamId))reason="owner_team_unverified";
 else if(r)reason="team_mismatch";
 else {
  const matches=[];
  for(const side of ["home","away"]){
   const goalies=box.playerByGameStats?.[side+"Team"]?.goalies;
   if(Array.isArray(goalies))for(const g of goalies)if(g?.playerId===id)matches.push(box[side+"Team"].id);
  }
  reason=matches.length>1?"goalie_box_ambiguous":matches.length===1?(matches[0]===d.eventOwnerTeamId?"same_team_goalie_box":"other_team_goalie_box"):"skater_missing";
 }
 return Error("shot_player_identity_"+(period==="SO"?"so_":"")+type.replaceAll("-","_")+"_"+reason);
}
function parse(box,pbp,{eventId,startAt,boxDigest,pbpDigest,readbackAt}){
 if(!hash(boxDigest)||!hash(pbpDigest)||!final(box)||!final(pbp)||String(box.id)!==String(eventId)||String(pbp.id)!==String(eventId)||dt(box.startTimeUTC)!==dt(startAt)||dt(pbp.startTimeUTC)!==dt(startAt)||!(dt(startAt)<dt(readbackAt))||!Array.isArray(pbp.plays)||!pbp.plays.length)throw Error("shot_game_identity");
 // A verified shootout is not a player goal or shot. Both final sources
 // must explicitly identify period 5; inconsistent final markers stay held.
 const shootoutMentioned=[box,pbp].some(x=>x.periodDescriptor?.periodType==="SO"||x.gameOutcome?.lastPeriodType==="SO");
 const shootout=shootoutMentioned&&[box,pbp].every(x=>x.periodDescriptor?.periodType==="SO"&&x.periodDescriptor?.number===5&&(x.gameOutcome?.lastPeriodType===undefined||x.gameOutcome.lastPeriodType==="SO"));
 if(shootoutMentioned&&!shootout)throw Error("shot_game_identity");
 const roster=new Map(),teams=new Map(),shots=[],events=new Set(),shootoutGoals=new Map();let missingCoordinates=0,missingBlockedShooter=0,shootoutAttempts=0;
 for(const side of ["home","away"]){const t=box[side+"Team"],v=pbp[side+"Team"],p=box.playerByGameStats?.[side+"Team"];
  if(!integer(t?.id)||t.id===0||t.id!==v?.id||t.abbrev!==v.abbrev||!integer(t.score)||t.score!==v.score||teams.has(t.id)||!Array.isArray(p?.forwards)||!Array.isArray(p?.defense))throw Error("shot_team_identity");
  teams.set(t.id,{id:t.id,code:t.abbrev,side,goals:t.score});
  const skaters=[...p.forwards,...p.defense];if(!skaters.length)throw Error("shot_roster_empty");
  for(const r of skaters){if(!integer(r.playerId)||r.playerId===0||roster.has(r.playerId)||!integer(r.sog)||!integer(r.goals))throw Error("shot_roster_stats");roster.set(r.playerId,{id:r.playerId,team:t.id,side,sog:r.sog,goals:r.goals,actualSog:0,actualGoals:0,blocked:0,missed:0,unblocked:0});}
 }
 for(const e of pbp.plays){if(!types.has(e.typeDescKey))continue;
  const period=e.periodDescriptor?.periodType,number=e.periodDescriptor?.number;
  if(!integer(e.eventId)||events.has(e.eventId)||period==="SO"&&!shootout||shootout&&(!Number.isSafeInteger(number)||number<1||number>5||period!==(number===5?"SO":number===4?"OT":"REG")))throw Error("shot_event_identity");events.add(e.eventId);
  const d=e.details??{},type=e.typeDescKey,goal=type==="goal",block=type==="blocked-shot",id=goal?d.scoringPlayerId:d.shootingPlayerId,r=roster.get(id);
  if(shootout&&period==="OT"&&goal)throw Error("shot_event_identity");
  if(shootout&&period==="SO"){
   if(block)throw Error("shot_event_identity");
   if(!r||d.eventOwnerTeamId!==r.team)throw playerIdentityError(box,teams,r,id,d,type,period);
   shootoutAttempts++;if(goal)shootoutGoals.set(r.team,(shootoutGoals.get(r.team)??0)+1);
   continue; // Never include shootout shots or goals in player totals/xG.
  }
  if(block&&!r){missingBlockedShooter++;continue;}
  if(!r||(!block&&d.eventOwnerTeamId!==r.team))throw playerIdentityError(box,teams,r,id,d,type,period);
  if(block){r.blocked++;continue;}
  r.unblocked++;if(goal){r.actualGoals++;r.actualSog++;}else if(type==="shot-on-goal")r.actualSog++;else r.missed++;
  const x=d.xCoord,y=d.yCoord,def=e.homeTeamDefendingSide;
  if(!finite(x)||!finite(y)||Math.abs(x)>100||Math.abs(y)>42.5||!["left","right"].includes(def)){missingCoordinates++;continue;}
  const sign=(r.side==="home"?def==="left":def==="right")?1:-1,dx=89-sign*x,distance=Math.hypot(dx,y),angle=Math.atan2(Math.abs(y),Math.max(0,dx))*180/Math.PI;
  // Explicit fixed geometric research definition. Not a standard vendor metric.
  const danger=dx>=0&&distance<=25&&angle<=45;
  shots.push({eventId:String(eventId),event:e.eventId,playerId:id,teamId:r.team,startAt,readbackAt,goal:goal?1:0,distance,angle,highDangerGeometry:danger,goalieId:integer(d.goalieInNetId)&&d.goalieInNetId>0?d.goalieInNetId:null});
 }
 // Preserve the exact player-total acceptance predicate. Report only the
 // fixed direction(s) of disagreement across the roster, not player IDs,
 // source values, or any inferred correction. Order is deterministic.
 const mismatch=[false,false,false,false];
 for(const p of roster.values()){
  if(p.actualSog<p.sog)mismatch[0]=true;
  if(p.actualSog>p.sog)mismatch[1]=true;
  if(p.actualGoals<p.goals)mismatch[2]=true;
  if(p.actualGoals>p.goals)mismatch[3]=true;
 }
 if(mismatch.some(Boolean))throw Error("shot_player_totals_"+["sog_below_box","sog_above_box","goals_below_box","goals_above_box"].filter((_,i)=>mismatch[i]).join("_"));
 const totals=[...teams.values()].map(t=>({t,playing:[...roster.values()].filter(r=>r.team===t.id).reduce((s,r)=>s+r.actualGoals,0)}));
 if(shootout){
  const winners=totals.filter(x=>x.t.goals===x.playing+1),losers=totals.filter(x=>x.t.goals===x.playing);
  if(!shootoutAttempts||totals.length!==2||totals[0].playing!==totals[1].playing||winners.length!==1||losers.length!==1||
    (shootoutGoals.get(winners[0].t.id)??0)<=(shootoutGoals.get(losers[0].t.id)??0))throw Error("shot_goal_totals");
 }else if(totals.some(x=>x.playing!==x.t.goals))throw Error("shot_goal_totals");
 // Preserve the original official score and legacy non-SO serialization.
 // The existing non-shootout team-matchup reader still excludes SO totals.
 return {kind:"nhl_official_shot_quality_research_v1",eventId:String(eventId),startAt,readbackAt,boxDigest,pbpDigest,missingCoordinates,missingBlockedShooter,completeCoordinates:missingCoordinates===0,completeAttempts:missingBlockedShooter===0,roster:[...roster.values()],teams:[...teams.values()],shots,...(shootout?{shootout:true}:{})};
}
const bucket=s=>JSON.stringify([Math.min(8,Math.floor(s.distance/15)),Math.min(3,Math.floor(s.angle/22.5))]);
function fit(games,asOf){
 const eligible=games.filter(g=>g.kind==="nhl_official_shot_quality_research_v1"&&hash(g.boxDigest)&&hash(g.pbpDigest)&&dt(g.startAt)<dt(g.readbackAt)&&dt(g.readbackAt)<dt(asOf));
 const unique=new Map(),conflicts=new Set();for(const g of eligible){const k=g.eventId,old=unique.get(k);if(old&&(old.boxDigest!==g.boxDigest||old.pbpDigest!==g.pbpDigest||dt(old.startAt)!==dt(g.startAt)))conflicts.add(k);else if(!old||dt(g.readbackAt)<dt(old.readbackAt))unique.set(k,g);}
 const cohort=[...unique.values()].filter(g=>!conflicts.has(g.eventId)&&g.completeCoordinates===true&&g.completeAttempts===true&&Array.isArray(g.shots)),dates=new Set(cohort.map(g=>new Date(dt(g.startAt)).toISOString().slice(0,10))),bins=new Map();let n=0,y=0;
 for(const g of cohort)for(const s of g.shots){if(s.goalieId===null||!finite(s.distance)||!finite(s.angle)||![0,1].includes(s.goal))continue;const k=bucket(s),b=bins.get(k)??{n:0,goals:0};b.n++;b.goals+=s.goal;bins.set(k,b);n++;y+=s.goal;}
 if(n<3000||cohort.length<30||dates.size<10||y===0||y===n)return null;
 const rate=y/n;return {asOf,events:new Set(cohort.map(g=>g.eventId)),n,rate,bins};
}
function score(game,trained){
 if(!trained||game.completeCoordinates!==true||game.completeAttempts!==true||trained.events.has(game.eventId)||!(dt(trained.asOf)<dt(game.startAt)))return null;
 return scoreShots(game,trained);
}
function scoreShots(game,trained){
 const by=new Map();let n=0,brier=0,baseline=0,excluded=0;
 for(const s of game.shots){if(s.goalieId===null){excluded++;continue;}const b=trained.bins.get(bucket(s))??{n:0,goals:0},p=(b.goals+30*trained.rate)/(b.n+30),a=by.get(s.playerId)??{playerId:s.playerId,teamId:s.teamId,qualifiedAttempts:0,xg:0,highDangerGeometry:0};a.qualifiedAttempts++;a.xg+=p;a.highDangerGeometry+=Number(s.highDangerGeometry);by.set(s.playerId,a);n++;brier+=(p-s.goal)**2;baseline+=(trained.rate-s.goal)**2;}
 if(!n)return null;
 return {eventId:game.eventId,n,excluded,brier:brier/n,baselineBrier:baseline/n,players:[...by.values()],scope:"coordinate-and-confirmed-goalie unblocked attempts only; not total official xG",researchOnly:true};
}
// Separate archive-date chronological replay. It proves only retrospective
// model behavior, NOT that the evidence was available before past games.
// No synthetic receipt clocks, no model weighting or public player-level export.
function retrospective(games,asOf,{onFullyScoredGame=null}={}){
 const unique=new Map(),conflicts=new Set();
 for(const g of games){
  if(g.kind!=="nhl_official_shot_quality_research_v1"||!hash(g.boxDigest)||!hash(g.pbpDigest)||!g.completeCoordinates||!g.completeAttempts||!Array.isArray(g.shots)||!(dt(g.startAt)<dt(g.readbackAt)&&dt(g.readbackAt)<dt(asOf)))continue;
  const old=unique.get(g.eventId);
  if(old&&(old.boxDigest!==g.boxDigest||old.pbpDigest!==g.pbpDigest||dt(old.startAt)!==dt(g.startAt)))conflicts.add(g.eventId);
  else if(!old||dt(g.readbackAt)<dt(old.readbackAt))unique.set(g.eventId,g);
 }
 const chronological=[...unique.values()].filter(g=>!conflicts.has(g.eventId)).sort((a,b)=>dt(a.startAt)-dt(b.startAt));
 const days=new Map();for(const g of chronological){const day=new Date(dt(g.startAt)).toISOString().slice(0,10);(days.get(day)??days.set(day,[]).get(day)).push(g);}
 const prior=[],out={researchOnly:true,prospective:false,modelApproved:false,sourceReadbackCutoff:asOf,eligibleGames:chronological.length,trainingMinimumGames:30,trainingMinimumShots:3000,testGames:0,testDays:0,testShots:0,excludedShots:0,brier:null,leagueRateBrier:null};
 let brier=0,baseline=0;
 for(const batch of days.values()){
  // Training dates precede the whole target UTC day. The model is fitted
  // at the real archive cutoff, not falsely stamped at an earlier day.
  const trained=fit(prior,asOf);let tested=false;
  if(trained)for(const g of batch){if(trained.events.has(g.eventId))continue;const scored=scoreShots(g,trained);if(!scored)continue;tested=true;out.testGames++;out.testShots+=scored.n;out.excludedShots+=scored.excluded;brier+=scored.brier*scored.n;baseline+=scored.baselineBrier*scored.n;
   // Only an internal current-cutoff research consumer receives full-game scores.
   // The default retrospective report remains aggregate-only and nonprospective.
   if(onFullyScoredGame&&scored.excluded===0&&scored.n===g.shots.length)onFullyScoredGame(g,scored);
  }
  if(tested)out.testDays++;
  prior.push(...batch);
 }
 if(out.testShots){out.brier=brier/out.testShots;out.leagueRateBrier=baseline/out.testShots;}
 return out;
}
module.exports={parse,fit,score,retrospective};

