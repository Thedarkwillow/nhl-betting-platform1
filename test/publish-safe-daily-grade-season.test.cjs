"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{spawnSync}=require("node:child_process");
const script=path.resolve(__dirname,"../scripts/publish-safe-daily-grade.cjs");
// A synthetic private checkout that only holds the 2026 season, like the real one in January 2027.
function run(t,day,games){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"daily-grade-")),priv=path.join(root,"private"),pub=path.join(root,"public");
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const put=(p,x)=>{const f=path.join(priv,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,x);};
 put("src/nhl-frozen-baseline-challenge.cjs","exports.rowValid=()=>true;");
 put("scripts/build-nfl-partner-board-research.cjs",`exports.dataset=(y,type)=>{if(y!==2026||type!=="schedule")throw Error("no such dataset "+y);return ${JSON.stringify(games)};};`);
 put("outputs/player-stats/"+day+".json",JSON.stringify({requestedDate:day,source:"NHL public API",sourceSchemaVersion:5,scheduledGames:1,completedGames:1,collectedGames:1,errors:[],fetchedAt:day+"T23:00:00Z",players:[{gameId:1,playerId:1}]}));
 put("outputs/research/registry/nhl-precommitted-ledger-latest.json",JSON.stringify({kind:"private_immutable_source_linked_nhl_selected_predictions",builtAt:day+"T23:30:00Z",records:[]}));
 const r=spawnSync(process.execPath,[script,priv,pub,day],{encoding:"utf8"}),out=path.join(pub,"data","daily-grade-"+day+".json");
 return {status:r.status,log:r.stdout+r.stderr,nfl:fs.existsSync(out)?JSON.parse(fs.readFileSync(out,"utf8")).nfl:null};
}
const schedule=[{game_id:"2026_17_BAL_CIN",gameday:"2026-12-31",home_score:20,away_score:17},{game_id:"2026_17_BUF_NYJ",gameday:"2027-01-03",home_score:27,away_score:10}];
test("January NFL games are read from the season that started last year",t=>{
 const r=run(t,"2027-01-03",schedule);
 assert.equal(r.status,0,r.log);assert.equal(r.nfl.scheduledGames,1);assert.equal(r.nfl.finalGames,1);
});
test("a January day without NFL games does not stop the public report",t=>{
 const r=run(t,"2027-01-01",schedule);
 assert.equal(r.status,0,r.log);assert.equal(r.nfl.status,"no_games_on_archived_schedule");
});
test("December games still use the same season",t=>{
 const r=run(t,"2026-12-31",schedule);
 assert.equal(r.status,0,r.log);assert.equal(r.nfl.scheduledGames,1);
});
