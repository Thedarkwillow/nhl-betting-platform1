const {test}=require('node:test'),a=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{execFileSync}=require('node:child_process'),{createHash}=require('node:crypto');
const {readCurrent,readFrozen,project,stageCurrent}=require('../scripts/build-public-nfl-passing-research.cjs');
const at='2026-12-24T05:00:00Z';
function fixture(fn){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'native-market-'));
 try{
 const git=(...v)=>execFileSync('git',v,{cwd:dir,stdio:['ignore','pipe','pipe']});
 git('init','-q');const commit=()=>{git('add','.');git('-c','user.name=fixture','-c','user.email=fixture@test.invalid','commit','-qm','receipt');};
 const game={gameId:'2026_16_KC_NE',season:2026,completedScoreObserved:true,startAt:'2026-12-20T22:00:00Z',home:'KC',away:'NE',week:16};
 const native={kind:'nflverse_public_native_history_v1',season:2026,observedAt:'2026-12-24T04:20:00Z',pregameRosterStatusVerified:false,originalPlatformSettlementVerified:false,completeHistoricalSeason:false,attribution:{url:'https://github.com/nflverse/nflverse-data',licenseUrl:'https://creativecommons.org/licenses/by/4.0/'},games:[game],playerRows:[{gameId:game.gameId,gameStartAt:game.startAt,week:16,team:'KC',opponent:'NE',playerId:'00-1234567',name:'Fixture Player',stats:{attempts:1,passing_yards:17,targets:1,receiving_yards:8,carries:1,rushing_yards:3,fg_att:1,fg_made:1,pat_att:2,pat_made:1}}],rosters:[{}]};
 const health={kind:'public_nfl_native_history_health_v1',generatedAt:'2026-12-24T04:24:00Z',privateRepoUsed:false,modelApproved:false,seasons:{2026:{status:'observed',games:1,finalGames:1,playerRows:1,rosterIds:1,completeHistoricalSeason:false}}};
 const hp=path.join(dir,'data/pickfinder-public-nfl-history-health.json'),folder=path.join(dir,'research/pickfinder-public-nfl-v1/season');fs.mkdirSync(folder,{recursive:true});fs.mkdirSync(path.dirname(hp),{recursive:true});
 const save=()=>{const raw=JSON.stringify(native),digest=createHash('sha256').update(raw).digest('hex'),p=path.join(folder,digest+'.json');health.seasons[2026].archiveDigest=digest;fs.writeFileSync(p,raw);fs.writeFileSync(hp,JSON.stringify(health));commit();return {p,digest};};
 fn({dir,git,commit,native,health,hp,save});
 }finally{fs.rmSync(dir,{force:true,recursive:true});}
}
test('current immutable receipt supplies all four historical outputs with original availability clock',()=>fixture(({dir,native,save})=>{
 const {digest}=save(),r=readCurrent(dir,at);a.equal(r.digest,digest);for(const [market,value] of Object.entries({passing:17,receiving:8,rushing:3,kicking:4})){const p=project(r.doc,r.digest,market);a.equal(p.rows.length,1);a.equal(p.rows[0].value,value);a.equal(p.rows[0].availableAt,native.observedAt);a.equal(p.sourceDigest,digest);}
}));
test('uncommitted pointer ignored, committed tampering rejected',()=>fixture(({dir,save,hp,health,commit})=>{
 const {p,digest}=save();health.seasons[2026].archiveDigest='a'.repeat(64);fs.writeFileSync(hp,JSON.stringify(health));a.equal(readCurrent(dir,at).digest,digest);
 health.seasons[2026].archiveDigest=digest;fs.writeFileSync(hp,JSON.stringify(health));fs.appendFileSync(p,' ');commit();a.throws(()=>readCurrent(dir,at),/digest/);
}));
for(const [label,mutate,error] of [
 ['pending',({health})=>health.seasons[2026].status='pending',/health_unverified/],
 ['stale',({native})=>native.observedAt='2026-12-01T00:00:00Z',/stale_or_future/],
 ['future',({health})=>health.generatedAt='2026-12-25T00:00:00Z',/stale_or_future/],
 ['later than pointer',({native})=>native.observedAt='2026-12-24T04:25:00Z',/stale_or_future/],
 ['count mismatch',({health})=>health.seasons[2026].playerRows=2,/count_mismatch/],
 ['wrong scope',({native})=>native.pregameRosterStatusVerified=true,/receipt_scope/],
 ['duplicate game',({native})=>native.games.push(native.games[0]),/game_identity/],
 ['future final',({native})=>native.games[0].startAt='2026-12-25T00:00:00Z',/final_scope/],
]) test(label+' fails closed',()=>fixture(f=>{mutate(f);f.save();a.throws(()=>readCurrent(f.dir,at),error);}));
test('frozen mode never substitutes a current receipt for a missing archived digest',()=>fixture(({dir,save})=>{
 save();a.throws(()=>readFrozen(dir),/ENOENT/);const p=path.join(dir,'research/pickfinder-public-nfl-v1/season/0026b5503334d22d9e314bd047b02fbc127f57cdb1721c247cc65d592070e626.json');fs.writeFileSync(p,'{}');a.throws(()=>readFrozen(dir),/digest mismatch/);
}));

test('all four current files use one digest and never overwrite legacy frozen path',()=>fixture(({dir,save,native})=>{
 const {digest}=save(),dest=path.join(dir,'site');fs.mkdirSync(dest);
 const frozen=path.join(dest,'independent-nfl-passing-history.json');fs.writeFileSync(frozen,'original frozen bytes');
 const result=stageCurrent(dir,dest,at);a.deepEqual(Object.keys(result),['passing','receiving','rushing','kicking']);
 const {nflHistoryPath,verifyNflHistory}=require('../assets/independent-player-history.js');
 for(const market of Object.keys(result)){
  const name=nflHistoryPath(market,false).split('/').at(-1),p=JSON.parse(fs.readFileSync(path.join(dest,name)));
  a.equal(result[market].sourceDigest,digest);a.equal(p.observedAt,native.observedAt);
  a.equal(verifyNflHistory(p,market,{now:at}).rows.length,1);
 }
 a.equal(fs.readFileSync(frozen,'utf8'),'original frozen bytes');
 a.throws(()=>stageCurrent(dir,dest,at),/output_exists/);
}));
test('stale or mismatched receipt writes no current history files',()=>fixture(({dir,save,health})=>{
 health.generatedAt='2026-12-01T00:00:00Z';save();
 const dest=path.join(dir,'site');fs.mkdirSync(dest);
 a.throws(()=>stageCurrent(dir,dest,at),/stale_or_future/);a.deepEqual(fs.readdirSync(dest),[]);
}));
test('current UI and frozen screenshot use mutually distinct paths and receipt policies',()=>fixture(({dir,save})=>{
 const {digest}=save(),{doc}=readCurrent(dir,at);
 const p=project(doc,digest,'passing'),current={...p,publicationMode:'current_archive'};
 const {nflHistoryPath,verifyNflHistory}=require('../assets/independent-player-history.js');
 a.equal(nflHistoryPath('passing',true),'./data/independent-nfl-passing-history.json');
 a.equal(nflHistoryPath('passing',false),'./data/independent-nfl-passing-current-history.json');
 a.throws(()=>nflHistoryPath('../bad',false),/Unknown/);
 const trial={clock:at,sourceDigests:[digest]};
 a.equal(verifyNflHistory(p,'passing',{trial}).rows.length,1);
 a.equal(verifyNflHistory(current,'passing',{now:at}).rows.length,1);
 a.throws(()=>verifyNflHistory(current,'passing',{trial}),/Matching pregame/);
 a.throws(()=>verifyNflHistory(p,'passing',{now:at}),/stale/);
 a.throws(()=>verifyNflHistory(current,'passing',{now:'2026-12-27T00:00:00Z'}),/stale/);
 a.throws(()=>verifyNflHistory(current,'passing',{now:'2026-12-24T04:00:00Z'}),/stale/);
 a.throws(()=>verifyNflHistory(p,'passing',{trial:{...trial,clock:p.observedAt}}),/Matching pregame/);
 a.throws(()=>verifyNflHistory(p,'passing',{trial:{...trial,sourceDigests:['b'.repeat(64)]}}),/Matching pregame/);
 a.throws(()=>verifyNflHistory(current,'rushing',{now:at}),/source validation/);
}));
