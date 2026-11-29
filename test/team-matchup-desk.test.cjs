"use strict";
const t=require('node:test'),a=require('node:assert/strict');
const {compare,football}=require('../assets/team-matchup-desk.js');
const at='2026-11-29T20:00:00Z',start='2026-11-19T20:00:00Z',observed='2026-11-20T20:00:00Z';
t('opposite allowances, immutable cutoff, tied rank and common opponents',()=>{
 const series=Array.from({length:5},(_,i)=>['g'+i,start,[['AAA',[6]],['CCC',[1]]],observed]);
 const doc={kind:'team_matchup_desk_v1',sports:{NFL:{season:'2026–27',n:3,metrics:{goals:'Skater goals'},
  events:[...series,...series.map(([id,...v])=>[id+'x',v[0],[['BBB',[4]],['CCC',[2]]],v[2]]),
   ['future-receipt',start,[['AAA',[999]],['BBB',[999]]],'2026-11-30T20:00:00Z']]}}};
 const r=compare(doc,'NFL','AAA','BBB',at);
 a.equal(r.rows[0].a.average,6);a.equal(r.rows[0].b.average,2);a.equal(r.rows[0].b.rank,2);a.equal(r.events,10);
 a.equal(r.common[0].opponent,'CCC');a.equal(compare(doc,'NFL','AAA','AAA',at),null);
 doc.sports.NFL.n=32;a.equal(compare(doc,'NFL','AAA','BBB',at).rows[0].a.rank,null);
});
t('NFL shares use different denominators and leave unknown depth uncharted',()=>{
 const p={kind:'independent_nfl_receptions_detail_v1',sourceDigest:'a'.repeat(64),observedAt:observed,season:'2026',
 teamRows:[
 ['g','BAL','HOU',start,'Full game',25,28,20,5,[['w','Wideout','WR',9,5,3,{short_rightt:4,short_rightr:2}]],
 {passers:[['q','Quarterback',{n:21,c:14,short_rightt:10,short_rightr:6}]],rushers:[['r','Runner',{n:17,rz:3}],['q','Quarterback',{n:5,rz:1}]]}],
 ['g2','BAL','CIN',start,'Full game',20,20,10,0,[],null]],
 defenseRows:[['g','HOU','Full game',8,null,{short_rightt:10,short_rightr:5}]]};
 const q=football(p,{team:'BAL',opponent:'HOU',id:'q',mode:'QB',at});
 a.equal(q.rushGames,1);a.equal(q.distr.find(x=>x.id==='r').rs,17/22);a.equal(q.distr.find(x=>x.id==='r').rrs,.75);
 a.equal(q.distr.find(x=>x.id==='w').ts,.3);a.equal(q.charted,10);a.equal(q.opportunities,21);
 a.equal(q.zones.find(x=>x.zone==='short_right').dRate,.5);a.equal(q.zones.find(x=>x.zone==='short_right').rank,null);
 a.equal(football(p,{team:'BAL',opponent:'HOU',id:'w',at}).charted,4);
 a.equal(football(p,{team:'BAL',at:start}),null);
});
t('NBA scoring rank uses only a current complete standings snapshot',()=>{
 const {parse}=require('../scripts/build-nba-matchup-scoring.cjs');
 const names='ATL BOS BKN CHA CHI CLE DAL DEN DET GSW HOU IND LAC LAL MEM MIA MIL MIN NOP NYK OKC ORL PHI PHX POR SAC SAS TOR UTA WAS'.split(' ');
 const source={season:{year:2027},children:[{standings:{entries:names.map((abbreviation,i)=>({team:{abbreviation},
 stats:Object.entries({wins:5,losses:5,pointsFor:1000+i*10,pointsAgainst:1290-i*10,avgPointsFor:100+i,avgPointsAgainst:129-i}).map(([name,value])=>({name,value}))}))}}]};
 const p=parse(JSON.stringify(source),'2026-11-29T18:00:00Z');
 const d={kind:'team_matchup_desk_v1',sports:{NBA:{season:'2026–27',n:30,metrics:{points:'Points'},
 events:[['g',start,[['ATL',[80]],['BOS',[79]]],observed]]}}};
 a.equal(compare(d,'NBA','ATL','BOS',at,p).rows[0].a.rank,30);
 a.equal(compare(d,'NBA','ATL','BOS',at,p).rows[0].b.rank,29);
 a.equal(compare(d,'NBA','ATL','BOS','2026-12-02T20:00:00Z',p).rows[0].a.rank,null);
 source.children[0].standings.entries.pop();a.throws(()=>parse(JSON.stringify(source),at),/Incomplete/);
});
t('NHL refuses partial skater totals and uses league-balanced full-team data',()=>{
 const {parse}=require('../scripts/build-nhl-matchup-summary.cjs');
 const ids=[1,2,3,4,5,6,7,8,9,10,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,28,29,30,52,54,55,68];
 const d={total:32,data:ids.map((teamId,i)=>({teamId,seasonId:20262027,gamesPlayed:10,
  goalsFor:30,goalsAgainst:30,goalsForPerGame:3,goalsAgainstPerGame:3,
  shotsForPerGame:20+i,shotsAgainstPerGame:51-i,powerPlayPct:.2,penaltyKillPct:.8}))};
 const p=parse(JSON.stringify(d),'2026-11-29T18:00:00Z');
 const m=compare({},'NHL','NJD','NYI',at,null,p);
 a.equal(m.rows[1].a.average,20);a.equal(m.rows[1].b.average,50);a.equal(m.rows[1].b.rank,31);
 a.equal(compare({},'NHL','NJD','NYI',at),null);
 d.data[0].shotsForPerGame=1;a.throws(()=>parse(JSON.stringify(d),observed),/balance/);
});
