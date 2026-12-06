"use strict";
// Fixture equivalents of the real-archive checks in underdog-identity-market-research.test.cjs. They run in the
// public checkout (no restricted data) and prove the loaders accept only well-formed, internally consistent archives.
const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),zlib=require("node:zlib");
const {loadSchedule,loadRoster}=require("../scripts/probe-underdogapi-coverage.cjs");
const write=(root,rel,body)=>{const f=path.join(root,rel);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,body);};
const gz=x=>zlib.gzipSync(JSON.stringify(x));
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),"archive-fixture-"));
function nflSchedule(root,{games=272,records=games,declared=games,datasetOk=true}={}){
 const rows=Array.from({length:games},(_,i)=>({gameId:"g"+i}));
 write(root,"outputs/nfl/history/2026/schedule.json.gz",gz({sport:"NFL",dataset:"schedule",retrospectivePlayerStatsNotPregameLines:datasetOk,recordCount:records,rows,collectedAt:"2026-11-01T00:00:00Z"}));
 write(root,"outputs/nfl/history/manifest.json",JSON.stringify({datasets:[{season:2026,dataset:"schedule",status:"saved",path:"outputs/nfl/history/2026/schedule.json.gz",records:declared}]}));
}
test("NHL schedule loader requires the official source and a complete flag",()=>{
 const root=tmp(),p="outputs/official-nhl/season-schedules/2026-27.json";
 write(root,p,JSON.stringify({source:"Official NHL Web API",complete:true,generatedAt:"2026-10-01T00:00:00Z",games:[{id:1}]}));
 const ok=loadSchedule("NHL",root);assert.equal(ok.complete,true);assert.equal(ok.games.length,1);
 write(root,p,JSON.stringify({source:"Other",complete:true,generatedAt:"x",games:[{id:1}]}));assert.equal(loadSchedule("NHL",root).complete,false);
 write(root,p,JSON.stringify({source:"Official NHL Web API",complete:false,generatedAt:"x",games:[{id:1}]}));assert.equal(loadSchedule("NHL",root).complete,false);
 assert.equal(loadSchedule("NHL",tmp()),null,"missing archive returns null, never an invented schedule");
});
test("NFL schedule loader validates record counts, manifest agreement and a full 272-game season",()=>{
 let r=tmp();nflSchedule(r);assert.equal(loadSchedule("NFL",r).complete,true);
 r=tmp();nflSchedule(r,{games:200});assert.equal(loadSchedule("NFL",r).complete,false,"fewer than 272 games is incomplete");
 r=tmp();nflSchedule(r,{records:271});assert.equal(loadSchedule("NFL",r).complete,false,"recordCount mismatch");
 r=tmp();nflSchedule(r,{declared:271});assert.equal(loadSchedule("NFL",r).complete,false,"manifest count mismatch");
 r=tmp();nflSchedule(r,{datasetOk:false});assert.equal(loadSchedule("NFL",r).complete,false,"must be flagged retrospective");
 assert.equal(loadSchedule("NFL",tmp()),null);
});
function nflRoster(root,{rows=1200,source="nflverse.load_rosters_weekly",declared,collectedAt="2026-11-20T00:00:00Z"}={}){
 const list=Array.from({length:rows},(_,i)=>({full_name:"Player "+i,team:"SF",gsis_id:"00-"+i,season:2026,week:12}));
 write(root,"outputs/nfl/history/2026/weekly_rosters.json.gz",gz({sport:"NFL",dataset:"weekly_rosters",retrospectivePlayerStatsNotPregameLines:true,recordCount:rows,rows:list,source,collectedAt}));
 write(root,"outputs/nfl/history/manifest.json",JSON.stringify({collectedAt:"2026-12-01T00:00:00Z",datasets:[{season:2026,dataset:"weekly_rosters",status:"saved",path:"outputs/nfl/history/2026/weekly_rosters.json.gz",records:declared??rows}]}));
}
test("NFL roster loader keeps the original archive clock and flags the result archive-only",()=>{
 const r=tmp();nflRoster(r);const a=loadRoster("NFL",r);
 assert.equal(a.archiveOnly,true);assert.equal(a.observedAt,"2026-11-20T00:00:00Z","original collectedAt, not the later core refresh");
 assert.ok(a.rows.length>1000);assert.ok(a.rows.some(x=>x.name&&x.team&&x.playerId&&x.week));
});
test("NFL roster loader rejects wrong source, manifest disagreement and missing clocks",()=>{
 let r=tmp();nflRoster(r,{source:"other"});assert.equal(loadRoster("NFL",r),null);
 r=tmp();nflRoster(r,{declared:5});assert.equal(loadRoster("NFL",r),null);
 r=tmp();nflRoster(r,{collectedAt:"not-a-date"});
 const m=JSON.parse(fs.readFileSync(path.join(r,"outputs/nfl/history/manifest.json"),"utf8"));delete m.collectedAt;write(r,"outputs/nfl/history/manifest.json",JSON.stringify(m));
 assert.equal(loadRoster("NFL",r),null,"no valid observation clock means no roster");
 assert.equal(loadRoster("NFL",tmp()),null);
});
