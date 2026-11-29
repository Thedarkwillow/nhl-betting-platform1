'use strict';
const fs = require('node:fs');
const {matchupInputs,nativeRows}=require('../src/independent-matchup-inputs.cjs');
const {archive,statRows} = require('./report-native-workload-matchup.cjs');
const {settings,supplementalMarkets,forecast,priorOf,estimated} = require('../src/native-workload-matchup-challenger.cjs');

function regularSeason(sport, docs) {
  if (sport==='NBA') return docs.filter(d=>String(d.gameId).padStart(10,'0').startsWith('002'));
  return docs.map(d=>({...d,games:(d.games||[]).filter(g=>/^\d{4}02\d{4}$/.test(g.event?.eventId))}));
}
function research(root, offers=[], clock=new Date().toISOString()) {
  const asOf=Date.parse(clock);
  if (!Number.isFinite(asOf)||!Array.isArray(offers)) throw Error('Invalid research clock or offers');
  const coverage={}, scopes=new Map();
  for(const sport of ['NBA','NHL']){
    const docs=regularSeason(sport,archive(root,sport,asOf));
    coverage[sport]={};
    for(const metric of [...settings[sport].markets,...supplementalMarkets[sport]]){
      const data=statRows(sport,docs,metric);
      scopes.set(sport+'|'+metric,data);
      coverage[sport][metric]={games:data.gameCount,players:new Set(data.rows.map(r=>r.id)).size,
        appearances:data.rows.length,conflictingEvents:data.conflicts,incompleteEvents:data.invalid};
    }
  }
  const projections=offers.map(o=>{
    if (!o || typeof o!=='object') return {status:'invalid_or_late_scope'};
    const data=scopes.get(o.sport+'|'+o.metric), start=Date.parse(o.startAt);
    if(!data||o.period!=='full_game'||o.seasonType!=='regular'||!Number.isFinite(start)||start-asOf<=900000||!o.eventId||!o.playerId||!o.team||!o.opponent||
       o.team===o.opponent||!Number.isFinite(o.line)||o.line<0||o.line%1!==.5||!['Higher','Lower'].includes(o.side)||
       !Number.isFinite(Date.parse(o.observedAt))||Date.parse(o.observedAt)>asOf)
      return {status:'invalid_or_late_scope'};
    const target={sport:o.sport,event:String(o.eventId),id:String(o.playerId),team:o.team,opponent:o.opponent,start};
    const rows=data.rows.filter(r=>r.id===target.id && r.team===target.team);
    const prior=priorOf(rows,target,asOf).slice(-30);
    if(prior.length<settings[o.sport].minimum)return {status:'insufficient_prior_games',priorGames:prior.length};
    const higher=estimated(prior.map(r=>r.values[o.metric]),o.line);
    const p=forecast({target,playerRows:rows,leagueSides:data.sides,metric:o.metric,line:o.line,incumbentHigher:higher,asOf});
    if(p?.workloadDefense==null)return {status:'insufficient_workload_or_opponent_history'};
    const identityNamespace=o.sport==='NBA'?'nba:official':'nhl:official';
    const matchup=matchupInputs({target:{...target,metric:o.metric,period:o.period,line:o.line,identityNamespace},
      rows:nativeRows(rows,o.metric,identityNamespace),asOf});
    const orient=v=>o.side==='Higher'?v:1-v;
    return {status:'research_only',scope:o,empiricalBaseline:orient(higher),workloadDefense:orient(p.workloadDefense),
      matchup,priorGames:p.priorGames,opponentGames:p.defensiveGames,sourceDigests:p.sourceDigests,latestArchiveKnownAt:p.latestArchiveKnownAt};
  });
  return {kind:'independent_court_ice_context_v1',clock,coverage,projections,
    inputScope:'User-supplied full-game regular-season scenarios; current availability and original offer identity unverified',modelApproved:false};
}
module.exports={research,regularSeason};
if(require.main===module){
 const result=research(process.cwd(),process.argv[2]?JSON.parse(fs.readFileSync(process.argv[2])):[]);
 const json=JSON.stringify(result,null,2)+'\n';
 if(process.argv[3])fs.writeFileSync(process.argv[3],json,{flag:'wx',mode:0o600});
 else if(result.projections.length)throw Error('Supply a local output file for private scenarios');
 else process.stdout.write(json);
}
