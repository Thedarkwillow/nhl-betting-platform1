'use strict';
// The offer input and frozen forecasts stay with the researcher. Publish only a commitment.
const fs = require('node:fs');
const crypto = require('node:crypto');
const {project} = require('./build-public-nfl-passing-research.cjs');
const {statRows, incumbent} = require('./report-native-workload-matchup.cjs');
const {priorOf, forecast} = require('../src/native-workload-matchup-challenger.cjs');
const {compareByGame} = require('./prospective-game-comparison.cjs');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function archive(file, digest, knownAt) {
  const bytes = fs.readFileSync(file);
  if (sha(bytes) !== digest) throw Error('Archive digest mismatch.');
  const doc = JSON.parse(bytes);
  if (!Number.isFinite(Date.parse(doc.observedAt)) || !(Date.parse(knownAt) >= Date.parse(doc.observedAt))) throw Error('Invalid archive availability.');
  return {...doc, __archiveDigest:digest, __archiveKnownAt:Date.parse(knownAt)};
}

function freeze(input, docs, clock) {
  const at = Date.parse(clock);
  if (!Number.isFinite(at) || !docs.length || docs.some(d => !(d.__archiveKnownAt <= at))) throw Error('Invalid freeze clock.');
  const doc = docs.find(d => d.season === input.season);
  if (!doc || !Array.isArray(input.offers) || !input.offers.length) throw Error('Missing season or offers.');
  const data = statRows('NFL', docs);
  const packets = new Map(), seen = new Set();
  const rows = input.offers.map(o => {
    const {market, playerId, gameId, line, side} = o;
    if (!['receiving','rushing','passing','kicking'].includes(market) || !(line>=0) || line%1!==0.5 ||
        !['Higher','Lower'].includes(side)) throw Error('Invalid offer scope.');
    const key = JSON.stringify([gameId,playerId,market,line,side]);
    if (seen.has(key)) throw Error('Duplicate offer.');
    seen.add(key);
    const games = doc.games.filter(g => g.gameId === gameId);
    const g = games[0];
    if (games.length!==1 || g.completedScoreObserved || !(Date.parse(g.startAt)>at+900000)) throw Error('Game already started or ambiguous.');
    const roster = doc.rosters.filter(r => r.gsisId===playerId && r.week===g.week && r.season===g.season && [g.home,g.away].includes(r.team));
    if (roster.length!==1) throw Error('Unresolved pregame player identity.');
    const {team,name} = roster[0];
    const opponent = g.home===team ? g.away : g.home;
    if (!packets.has(market)) packets.set(market,project(doc,doc.__archiveDigest,market));
    const history = packets.get(market).rows.filter(x=>x.playerId===playerId && Date.parse(x.availableAt)<=at && Date.parse(x.eventAt)<at);
    const samples = history.map(x=>x.value);
    const row = {gameId,playerId,name,team,opponent,startAt:g.startAt,market,line,side,
      source:input.source,operatorVerified:false,historyGames:samples.length,
      hits:samples.filter(v=>side==='Higher'?v>line:v<line).length,sampleScope:packets.get(market).scope,
      injuryStatus:null,expectedPlayingTime:null,exactTwoSidedPrice:null};
    if (market!=='receiving') return {...row,abstention:'no_registered_arm_for_market'};
    const target = {sport:'NFL',season:g.season,week:g.week,event:gameId,id:playerId,team,opponent,start:Date.parse(g.startAt)};
    const playerRows = data.rows.filter(r=>r.id===playerId);
    const before = priorOf(playerRows,target,at);
    const baseline = incumbent(target,before,'receiving_yards');
    if (!baseline) return {...row,abstention:'baseline_history_insufficient'};
    const pair = forecast({target,playerRows,leagueSides:data.sides,metric:'receiving_yards',line,
      incumbentHigher:baseline.higher(line),asOf:at});
    if (!Number.isFinite(pair?.workloadDefense)) return {...row,abstention:'workload_defense_evidence_insufficient'};
    const orient = p=>side==='Higher'?p:1-p;
    return {...row,baseline:orient(pair.incumbent),challenger:orient(pair.workloadDefense),
      priorGames:pair.priorGames,opponentGames:pair.defensiveGames,revision:pair.revision};
  });
  return {kind:'independent_nfl_screenshot_trial_v1',clock,sourceDigests:docs.map(d=>d.__archiveDigest),
    modelApproved:false,rows};
}

function grade(bytes, commitment, later) {
  if (sha(bytes)!==commitment) throw Error('Frozen bytes differ from commitment.');
  if (later.kind !== 'nflverse_public_native_history_v1' || later.attribution?.url !== 'https://github.com/nflverse/nflverse-data' ||
      later.attribution?.licenseUrl !== 'https://creativecommons.org/licenses/by/4.0/' || !(later.__archiveKnownAt >= Date.parse(later.observedAt))) throw Error('Unverified independent final-stat source.');
  const trial=JSON.parse(bytes), rows=[], pending=[];
  if(trial.kind!=='independent_nfl_screenshot_trial_v1' || trial.sourceDigests.includes(later.__archiveDigest)) throw Error('Require a later result archive.');
  for (const p of trial.rows.filter(r=>Number.isFinite(r.baseline)&&Number.isFinite(r.challenger))) {
    if (!(Date.parse(trial.clock)+900000<Date.parse(p.startAt))) throw Error('Invalid pregame freeze.');
    const games=later.games.filter(g=>g.gameId===p.gameId && g.completedScoreObserved===true &&
      g.startAt===p.startAt && [g.home,g.away].includes(p.team) && [g.home,g.away].includes(p.opponent));
    const facts=later.playerRows.filter(x=>x.gameId===p.gameId&&x.playerId===p.playerId&&x.team===p.team&&
      x.opponent===p.opponent&&x.gameStartAt===p.startAt);
    const value=facts[0]?.stats?.receiving_yards;
    if (games.length!==1||facts.length!==1||!Number.isSafeInteger(value)||!(facts[0].stats.targets>0)||
        !(Date.parse(later.observedAt)>Date.parse(p.startAt))) {pending.push(p.gameId);continue;}
    rows.push({gameId:p.gameId,benchmark:p.baseline,candidate:p.challenger,outcome:Number(p.side==='Higher'?value>p.line:value<p.line)});
  }
  return {pending:pending.length,scope:'Independent stat comparison conditional on a recorded target',...compareByGame(rows)};
}
module.exports={archive,freeze,grade,sha};
if(require.main===module){
  const [mode,configPath,out]=process.argv.slice(2);
  const config=JSON.parse(fs.readFileSync(configPath));
  const read=s=>archive(s.file,s.digest,s.knownAt);
  let result;
  if(mode==='freeze') result=freeze(config,config.archives.map(read),new Date().toISOString());
  else if(mode==='grade') result=grade(fs.readFileSync(config.freeze),config.commitment,read(config.result));
  else throw Error('Specify freeze or grade.');
  const bytes=JSON.stringify(result,null,2)+'\n';
  fs.writeFileSync(out,bytes,{flag:'wx',mode:0o600});
  console.log(JSON.stringify({sha256:sha(bytes),rows:result.rows?.length,paired:result.rows?.filter(x=>x.baseline!==undefined).length,decisions:result.decisionCount}));
}
