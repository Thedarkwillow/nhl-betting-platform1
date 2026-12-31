"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{createHash}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {readDocs,nflSeason}=require("../scripts/build-current-prop-nfl-rush-context.cjs"),{history}=require("../scripts/morning-paper-research.cjs");
function archive(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"nfl-season-")),dir=path.join(root,"research/pickfinder-public-nfl-v1/season");fs.mkdirSync(dir,{recursive:true});
 const add=(season,observedAt,startAt,complete)=>{
  const gameId=season+"_16_BUF_KC",doc={kind:"nflverse_public_native_history_v1",season,observedAt,attribution:{url:"https://github.com/nflverse/nflverse-data",licenseUrl:"https://creativecommons.org/licenses/by/4.0/"},completeHistoricalSeason:complete,
   games:[{gameId,season,week:16,home:"KC",away:"BUF",startAt,completedScoreObserved:true}],playerRows:[{gameId,playerId:"00-0000001",team:"KC",opponent:"BUF",week:16,gameStartAt:startAt,stats:{carries:10,rushing_yards:50}}]};
  const raw=JSON.stringify(doc);fs.writeFileSync(path.join(dir,createHash("sha256").update(raw).digest("hex")+".json"),raw);};
 add(2023,"2026-11-01T00:00:00Z","2023-12-24T18:00:00Z",true);add(2024,"2026-11-01T00:00:00Z","2024-12-22T18:00:00Z",true);
 add(2025,"2026-11-01T00:00:00Z","2025-12-21T18:00:00Z",true);add(2026,"2026-12-29T00:00:00Z","2026-12-27T18:00:00Z",false);
 execFileSync("git",["init","-q"],{cwd:root});execFileSync("git",["-c","user.name=t","-c","user.email=t@t","commit","-q","--allow-empty","-m","x"],{cwd:root});
 return root;
}
test("an NFL season keeps its starting year through July, on the Pacific calendar",()=>{
 a.equal(nflSeason("2026-12-31T20:00:00Z"),2026);a.equal(nflSeason("2027-01-01T07:59:00Z"),2026);a.equal(nflSeason("2027-01-10T20:00:00Z"),2026);
 a.equal(nflSeason("2027-07-31T20:00:00Z"),2026);a.equal(nflSeason("2027-08-01T20:00:00Z"),2027);a.throws(()=>nflSeason("bad"),/season clock/);
});
test("forecast and grading history is the same on both sides of New Year",()=>{
 const root=archive();try{
  const before=history(root,"2027-01-01T07:59:00Z",{sport:"NFL",context:true}),after=history(root,"2027-01-01T08:01:00Z",{sport:"NFL",context:true});
  a.deepEqual([...new Set(before.map(r=>r.season))].sort(),[2023,2024,2025,2026]);a.deepEqual(after,before);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test("readers that still ask by calendar year keep the unfinished season, and an unfinished older season stays out",()=>{
 const root=archive();try{
  const years=(ys,at)=>readDocs(root,ys,{notAfter:at,allowMissing:true}).map(x=>x.doc.season);
  a.deepEqual(years([2026,2027],"2027-01-02T00:00:00Z"),[2026]);a.deepEqual(years([2025,2026],"2026-12-30T00:00:00Z"),[2025,2026]);
  a.deepEqual(years([2026,2027],"2027-09-02T00:00:00Z"),[]);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
