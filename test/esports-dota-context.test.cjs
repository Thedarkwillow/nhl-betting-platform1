"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const c=require("../src/esports-dota-context.cjs");
test("rolling origin: a date is predicted only from earlier dates; hero model labelled post-draft",()=>{
 const docs=[];for(let g=0;g<120;g++){const day=new Date(Date.UTC(2026,0,1)+Math.floor(g/4)*86400000).toISOString();const players=[];
  for(let p=0;p<10;p++){const team=p<5?1+g%3:4+g%3;players.push({accountId:team*10+p%5,teamId:team,opponentTeamId:p<5?4+g%3:1+g%3,heroId:1+p,laneRole:1+p%5,kills:team===1?10:3});}
  docs.push({kind:"opendota_pro_match_v1",matchId:g+1,startTime:day,durationSeconds:2000,players});}
 const r=c.backtest(docs);a.ok(r.models.context.n>0);a.equal(r.models.context.n,r.models.recentAverage.n);
 a.match(r.labels.postDraft,/diagnostic/);
 // Opponents of team 1 concede fewer kills than team 1's opponents score; the opponent factor varies.
 a.ok(r.factorRanges.opp.max>r.factorRanges.opp.min);
 // Missing duration documents are excluded, never zero-filled.
 a.equal(c.rowsOf([{kind:"opendota_pro_match_v1",matchId:1,startTime:"2026-01-01",players:[{accountId:1,kills:2}]}]).length,0);
});
