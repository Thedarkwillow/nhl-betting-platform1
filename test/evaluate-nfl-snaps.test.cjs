"use strict";
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),cp=require("node:child_process");
const {evaluateSnaps,ATTRIBUTION}=require("../scripts/evaluate-nfl-snaps.cjs");
test("aggregator counts plays per player-game and ignores plays without offense players",()=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),"part-")),f=path.join(d,"p.csv"),o=path.join(d,"o.json");
 fs.writeFileSync(f,'nflverse_game_id,play_id,offense_players\n2024_01_A_B,1,"p1;p2"\n2024_01_A_B,2,"p1"\n2024_01_A_B,3,\n');
 cp.execFileSync("python3",["-I","scripts/nflverse-participation-snaps.py",o,f],{cwd:path.join(__dirname,"..")});
 const j=JSON.parse(fs.readFileSync(o,"utf8"));assert.deepEqual(j.rows,[["2024_01_A_B","p1",2],["2024_01_A_B","p2",1]]);assert.equal(j.games,1);
});
test("tiny samples are insufficient_data, attribution is always present, and no player rows are emitted",()=>{
 const r=evaluateSnaps({rows:[["2024_01_A_B","p1",50]]},new Map([["2024_01_A_B","2024-09-08T17:00:00Z"]]));
 assert.equal(r.results.allOffensivePlayers.primary.status,"insufficient_data");assert.equal(r.attribution,ATTRIBUTION);assert.match(ATTRIBUTION,/CC-BY-SA 4\.0/);assert.match(ATTRIBUTION,/FTN Data/);
 assert.ok(!JSON.stringify(r).includes("p1"));assert.equal(r.productionPromoted,false);
});
test("the licensed dataset is not stored in the repository",()=>{
 const tracked=cp.execFileSync("git",["ls-files"],{cwd:path.join(__dirname,".."),maxBuffer:256*1024*1024}).toString().split("\n");
 assert.ok(!tracked.some(f=>/participation/i.test(f)&&/\.(csv|parquet|rds)$/.test(f)));
});
