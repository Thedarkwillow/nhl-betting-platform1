"use strict";
// Exact original event and roster join. All inputs come from independently
// verified point-in-time archive readers; no new board/API credit use.
const M=require("../src/lineup-conditioned-research.cjs");
const dt=Date.parse,H=3600000,digest=x=>/^[a-f0-9]{64}$/.test(x??"");
const team=(s,t)=>s==="NFL"?({LA:"LAR",JAC:"JAX",WSH:"WAS",AZ:"ARI"}[t]??t):t;
function bind({board,events,statusFn,previewPackets=[],previewLookup,roleEvidence={claims:[]},publishedFive=[],goalieClaims=[],providerClaims=[]}){
 const at=board.observedAt,sport=board.sport,byEvent=new Map();
 for(const e of events??[]){
  if(e.sport!==sport||!e.eventId||!(dt(e.observedAt)<=dt(at)&&dt(e.startAt)>dt(at)+900000)||e.teams?.length!==2||!Array.isArray(e.roster))continue;
  const id=String(e.eventId);if(byEvent.has(id)){byEvent.set(id,null);continue;}
  byEvent.set(id,e);
 }
 const by=new Map();
 for(const [id,e] of byEvent){
  if(!e)continue;
  const ts=e.teams.map(t=>team(sport,t.code)),rows=[];
  if(ts.length!==2||ts[0]===ts[1])continue;
  for(const p of e.roster){
   const tm=team(sport,p.team),playerId=String(p.playerId),opp=ts.find(x=>x!==tm);
   if(!ts.includes(tm)||!p.playerId||e.roster.filter(x=>String(x.playerId)===playerId).length!==1)continue;
   const base={eventId:id,startAt:e.startAt,team:tm,playerId,position:p.position??null};
   const o={sport,eventId:e.eventId,playerId:p.playerId,team:p.team,opponent:e.teams.find(x=>team(sport,x.code)===opp)?.code,startAt:e.startAt};
   if(sport==="NHL"){
    for(const q of goalieClaims)if(q.eventId===id&&q.team===tm&&q.playerId===playerId&&q.opponent===opp&&dt(q.startAt)===dt(e.startAt))rows.push({...base,kind:"confirmed_goalie",reportedAt:q.reportedAt,retainedAt:q.retainedAt,digest:q.digest});
    const q=previewLookup?.(previewPackets,o,at);
    if(q&&digest(q.receiptDigest)&&["injured","scratched"].includes(q.status))rows.push({...base,kind:"out",reportedAt:q.knownAt,retainedAt:q.knownAt,digest:q.receiptDigest});
    if(q&&digest(q.receiptDigest)&&/^(F[1-4]|D[1-3]|G[12])$/.test(q.projectedRole??""))rows.push({...base,kind:"nhl_projected_role",role:q.projectedRole,reportedAt:q.knownAt,retainedAt:q.knownAt,digest:q.receiptDigest});
   }else{
    const q=statusFn?.(o);
    if(q&&digest(q.receiptDigest)){
     const kind=String(q.status).toLowerCase(),reportedAt=q.reportedAt??q.reportPublishedAt;
     if(["out","doubtful","questionable","available"].includes(kind)){
      // statusFn already checks digest-readback at the original quote clock.
      // NFL adapter supplies publication, not the receipt time; conservatively
      // use the original cutoff rather than backdate the readback.
      rows.push({...base,kind,reportedAt,retainedAt:q.availableAt??at,digest:q.receiptDigest});
     }
    }
   }
   if(sport==="NBA"){
    const candidates=publishedFive.filter(q=>q.eventId===id&&q.team===tm&&dt(q.startAt)===dt(e.startAt)&&digest(q.digest)&&dt(q.reportedAt)<=dt(q.retainedAt)&&dt(q.retainedAt)<=dt(at));
    const latest=Math.max(-Infinity,...candidates.map(q=>dt(q.retainedAt))),five=candidates.filter(q=>dt(q.retainedAt)===latest);
    if(five.length===5&&new Set(five.map(q=>q.playerId)).size===5&&new Set(five.map(q=>q.digest)).size===1){
     const own=five.some(q=>q.playerId===playerId),q=five[0];
     rows.push({...base,kind:own?"nba_published_starter":"nba_not_listed_starter",role:own?"starter":"nonstarter",reportedAt:q.reportedAt,retainedAt:q.retainedAt,digest:q.digest});
    }
   }
   // Independent provider lineups are secondary context, not proof of participation.
   for(const q of providerClaims){
    if(q.sport!==sport||q.eventId!==id||q.team!==tm||q.playerId!==playerId||dt(q.startAt)!==dt(e.startAt)||
       !(q.providerStatus==="confirmed"||q.providerStatus==="reported"&&["out","doubtful","questionable"].includes(q.kind)&&["current_team_injury_report","nba_official_game_injury_report"].includes(q.reportScope))||!digest(q.digest)||!(dt(q.reportedAt)<=dt(q.retainedAt)&&dt(q.retainedAt)<=dt(at)&&dt(at)-dt(q.retainedAt)<=75*60000))continue;
    const allowed=sport==="NBA"?["out","doubtful","questionable","available","nba_published_starter","nba_not_listed_starter"]:sport==="NHL"?["out","doubtful","questionable","available","confirmed_goalie"]:["out","doubtful","questionable","available","announced_qb","announced_starter"];
    if(!allowed.includes(q.kind)||q.kind==="announced_qb"&&String(p.position).toUpperCase()!=="QB"||q.kind==="confirmed_goalie"&&String(p.position).toUpperCase()!=="G")continue;
    const claim={...base,kind:q.kind,role:q.role??null,reportedAt:q.reportedAt,retainedAt:q.retainedAt,digest:q.digest,source:q.source==="DunkAPI"?"DunkAPI":"PropLine",reportScope:q.reportScope??null,positivePregameRosterVerified:q.positivePregameRosterVerified===true,positiveParticipationVerified:false};
    if(q.kind==="available"&&!claim.positivePregameRosterVerified)continue;
    rows.push(claim);
    if(claim.positivePregameRosterVerified&&q.kind!=="available"&&q.kind!=="out")rows.push({...claim,kind:"available",role:null});
   }
   if(sport==="NFL")for(const q of roleEvidence.claims??[]){
    if(q.eventId!==id||q.playerId!==playerId||q.team!==tm||q.opponent!==opp||dt(q.startAt)!==dt(e.startAt)||
      !digest(q.packetDigest)||!(dt(q.publishedAt)<=dt(q.observedAt)&&dt(q.observedAt)<=dt(q.retainedAt)&&dt(q.retainedAt)<=dt(at)))continue;
    if(q.kind==="announced_qb"&&String(p.position).toUpperCase()!=="QB")continue;
    const kind={reported_out:"out",announced_qb:"announced_qb",announced_starter:"announced_starter",explicit_active:"available"}[q.kind];
    if(kind)rows.push({...base,kind,reportedAt:q.publishedAt,retainedAt:q.retainedAt,digest:q.packetDigest});
   }
  }
  by.set(id,rows);
 }
 return o=>{
  const e=byEvent.get(String(o.eventId)),ts=e?.teams?.map(x=>team(sport,x.code))??[];
  if(!e||dt(e.startAt)!==dt(o.startAt)||!ts.includes(team(sport,o.team))||!ts.includes(team(sport,o.opponent))||
    team(sport,o.team)===team(sport,o.opponent)||e.roster.filter(p=>String(p.playerId)===String(o.playerId)&&team(sport,p.team)===team(sport,o.team)).length!==1)return [];
  return by.get(String(o.eventId))??[];
 };
}
function roll(summary,x,o){
 summary.evaluated++;summary.states[x.status]=(summary.states[x.status]??0)+1;
 const tier=summary.byTier[o.tier]??={evaluated:0,scored:0,changed:0};tier.evaluated++;
 if(x.status==="scored"){summary.scored++;tier.scored++;if(x.changed){summary.changed++;tier.changed++;}
  if(x.positionRole)summary.positionRoleScores++;if(x.lineUnitRole)summary.lineUnitScores++;if(x.goalieRole)summary.goalieRoleScores++;if(x.snapOwn||x.snapOpponent||x.snapRole||x.snapOpponentRole)summary.nflSnapScores++;if(x.injury)summary.injuryScores++;if(x.qb)summary.qbScores++;if(x.opponentInjury)summary.opponentScores++;
  if(x.injury?.joint)summary.jointScores++;
  summary.maxDelta=Math.max(summary.maxDelta,...["higher","lower","tie"].map(k=>Math.abs(x.probability[k]-x.baseline[k])));
 }
}
function empty(){return {revision:M.REV,researchOnly:true,approved:false,calibrated:false,evaluated:0,scored:0,changed:0,injuryScores:0,positionRoleScores:0,lineUnitScores:0,goalieRoleScores:0,nflSnapScores:0,qbScores:0,opponentScores:0,jointScores:0,maxDelta:0,states:{},byTier:{}};}
function attach(board,offers,history,inputs,{allowEarlierBaseline=false}={}){
 const summary=empty(),at=board.observedAt,lookup=inputs?.lineupClaims;
 if(typeof lookup!=="function"){summary.states.no_source_reader=offers.length;return summary;}
 const inputsByEvent=new Map(),teams=new Set(),players=new Set(),markets=new Set();
 for(const o of offers){
  const k=JSON.stringify([String(o.eventId),String(o.playerId),o.team,o.opponent,o.startAt]);
  if(!inputsByEvent.has(k))inputsByEvent.set(k,lookup(o));
  const claims=inputsByEvent.get(k);
  if(claims.some(x=>["out","announced_qb","announced_starter","nba_published_starter","nba_not_listed_starter","nhl_projected_role","confirmed_goalie","doubtful","questionable"].includes(x.kind))){
   teams.add(team(board.sport,o.team));teams.add(team(board.sport,o.opponent));
   claims.forEach(x=>players.add(String(x.playerId)));markets.add(o.market);
  }
 }
 // Avoid duplicating a full history index for a board with no visible current
 // report. Include other-team rows for the reported players to detect trades.
 const sport=board.sport,presenceMarket=sport==="NBA"?"points":sport==="NHL"?"sog":"passing_attempts";
 markets.add(presenceMarket);markets.add("__lineup_presence");
 const bounded=teams.size?[...history,...(inputs.lineupPresenceRows??[]),...(inputs.lineupMarketRows??[])].filter(r=>markets.has(r.market)&&(teams.has(team(sport,r.team))||players.has(String(r.playerId))||sport==="NFL"&&r.market==="passing_attempts")):[];
 const ix=M.index(bounded,at,sport,{qbRows:inputs.qbRows??[],nflDocs:teams.size?inputs.nflDocs??[]:[],nbaHistoryRoles:inputs.nbaHistoryRoles??[],nhlHistoryRoles:inputs.nhlHistoryRoles??[],nflSnapPacket:inputs.nflSnapPacket??null,goalieHistory:inputs.goalieHistory??[]});
 for(const o of offers){
  const claims=inputsByEvent.get(JSON.stringify([String(o.eventId),String(o.playerId),o.team,o.opponent,o.startAt])),actionable=claims.some(x=>["out","announced_qb","announced_starter","nba_published_starter","nba_not_listed_starter","nhl_projected_role","confirmed_goalie","doubtful","questionable"].includes(x.kind));
  const x=actionable?M.evaluate(ix,o,claims,at,{allowEarlierBaseline}):{revision:M.REV,knownThrough:at,status:"no_supported_current_condition",researchOnly:true,calibrated:false,approved:false};
  o.lineupConditionedShadow=x;roll(summary,x,o);
 }
 return summary;
}
module.exports={bind,attach,empty,roll};
