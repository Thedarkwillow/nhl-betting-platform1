'use strict';
const {createHash}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const LEGACY_DIGEST='0026b5503334d22d9e314bd047b02fbc127f57cdb1721c247cc65d592070e626';
const HEALTH='data/pickfinder-public-nfl-history-health.json',NATIVE='research/pickfinder-public-nfl-v1/season';
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const clock=x=>typeof x==='string'&&/(?:Z|[+-]\d{2}:\d{2})$/.test(x)?Date.parse(x):NaN;
// Resolve one immutable checkout commit; never substitute a stale hardcoded
// archive or use the build time as the historical observation clock.
function readCurrent(root,at,ref='HEAD'){
 const git=(...args)=>execFileSync('git',args,{cwd:root,maxBuffer:35*1024*1024});
 const commit=git('rev-parse','--verify',ref+'^{commit}').toString().trim();
 const h=JSON.parse(git('show',commit+':'+HEALTH)),s=h.seasons?.['2026'],digest=s?.archiveDigest;
 if(h.kind!=='public_nfl_native_history_health_v1'||h.privateRepoUsed!==false||h.modelApproved!==false||s?.status!=='observed'||!hash(digest))throw Error('native_health_unverified');
 const raw=git('show',commit+':'+NATIVE+'/'+digest+'.json');
 if(createHash('sha256').update(raw).digest('hex')!==digest)throw Error('native_digest_mismatch');
 const doc=JSON.parse(raw),now=clock(at),generated=clock(h.generatedAt),observed=clock(doc.observedAt),fresh=t=>Number.isFinite(t)&&Number.isFinite(now)&&now>=t&&now-t<=48*3600000;
 if(!fresh(generated)||!fresh(observed)||observed>generated)throw Error('native_receipt_stale_or_future');
 if(doc.kind!=='nflverse_public_native_history_v1'||doc.season!==2026||doc.pregameRosterStatusVerified!==false||doc.originalPlatformSettlementVerified!==false)throw Error('native_receipt_scope');
 const {games,playerRows,rosters}=doc;
 if(![games,playerRows,rosters].every(Array.isArray))throw Error('native_receipt_schema');
 const ids=games.map(g=>g?.gameId);
 if(ids.some(id=>typeof id!=='string'||!/^2026_\d{1,2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(id))||new Set(ids).size!==ids.length)throw Error('native_game_identity');
 const finals=games.filter(g=>g.completedScoreObserved===true);
 if(games.some(g=>typeof g.completedScoreObserved!=='boolean'||g.season!==2026)||finals.some(g=>!Number.isFinite(clock(g.startAt))||clock(g.startAt)>=observed))throw Error('native_final_scope');
 for(const [k,count] of Object.entries({games:games.length,finalGames:finals.length,playerRows:playerRows.length,rosterIds:rosters.length})){
  if(!Number.isSafeInteger(s[k])||s[k]!==count||count<=0)throw Error('native_health_count_mismatch');
 }
 if(typeof s.completeHistoricalSeason!=='boolean'||doc.completeHistoricalSeason!==s.completeHistoricalSeason)throw Error('native_health_season_mismatch');
 return {doc,digest};
}
const {parse}=require('../assets/independent-player-history.js');
const markets = {
 passing: {label:'Passing yards', stat:'passing_yards', opportunity:['attempts'], sample:'pass attempt'},
 receiving: {label:'Receiving yards', stat:'receiving_yards', opportunity:['targets'], sample:'target'},
 rushing: {label:'Rushing yards', stat:'rushing_yards', opportunity:['carries'], sample:'carry'},
 kicking: {label:'Kicking points', stat:'kicking_points', opportunity:['fg_att','pat_att'], sample:'field-goal or extra-point attempt'}
};
function project(doc,digest,market='passing'){
 if(!Object.hasOwn(markets,market))throw Error('Unknown NFL market.');
 const {label,stat,opportunity,sample}=markets[market];
 const captured=Date.parse(doc?.observedAt),games=new Map(),rows=[];
 if(!/^[a-f0-9]{64}$/.test(digest)||doc?.kind!=='nflverse_public_native_history_v1'||doc.season!==2026||
    !Number.isFinite(captured)||doc.attribution?.url!=='https://github.com/nflverse/nflverse-data'||doc.attribution?.licenseUrl!=='https://creativecommons.org/licenses/by/4.0/'||
    !Array.isArray(doc.games)||!Array.isArray(doc.playerRows))throw Error('Independent source lineage is not established.');
 for(const g of doc.games){
  if(!g||typeof g.gameId!=='string'||games.has(g.gameId))throw Error('Duplicate or absent native game identity.');
  if(g.completedScoreObserved===true&&g.season===doc.season&&Number.isFinite(Date.parse(g.startAt))&&Date.parse(g.startAt)<captured&&g.home!==g.away)games.set(g.gameId,g);
 }
 for(const x of doc.playerRows){
  const g=games.get(x?.gameId);
  const stats=x?.stats;
  const value=market==='kicking'
   ? (['fg_att','fg_made','pat_att','pat_made'].every(k=>Number.isSafeInteger(stats?.[k])&&stats[k]>=0)&&
      stats.fg_made<=stats.fg_att&&stats.pat_made<=stats.pat_att?3*stats.fg_made+stats.pat_made:null)
   : stats?.[stat];
  if(!g||x.gameStartAt!==g.startAt||x.week!==g.week||!opportunity.some(field=>Number.isSafeInteger(x.stats?.[field])&&x.stats[field]>0)||
   !Number.isSafeInteger(value)||typeof x.playerId!=='string'||!/^[0-9]{2}-[0-9]{7}$/.test(x.playerId)||
   typeof x.name!=='string'||!x.name.trim())continue;
  const venue=x.team===g.home&&x.opponent===g.away?'home':x.team===g.away&&x.opponent===g.home?'away':null;
  if(!venue)continue;
  rows.push({sport:'NFL',playerId:x.playerId,player:x.name.trim(),market:label,period:'Full game',
   eventId:g.gameId,season:String(doc.season),opponent:x.opponent,venue,eventAt:g.startAt,availableAt:doc.observedAt,
   status:'played',value});
 }
 rows.sort((a,b)=>a.player.localeCompare(b.player)||a.playerId.localeCompare(b.playerId)||a.eventAt.localeCompare(b.eventAt));
 const result={kind:'independent_local_player_game_log_v1',source:'nflverse · 2026 archived games',sourceDigest:digest,
  observedAt:doc.observedAt,attribution:{source:'nflverse contributors',url:doc.attribution.url,licenseUrl:doc.attribution.licenseUrl,
   changes:'Selected '+label+' in completed games with a recorded '+sample+' and matching team, opponent and start.'},
  scope:'Only games with a recorded '+sample+' are included. Games without one are excluded.',rows};
 parse(result);
 return result;
}
// Existing current-market staging invokes this once for all four files from
// one immutable HEAD receipt. Legacy frozen paths and bytes never change.
function stageCurrent(root,dest,at){
 const {doc,digest}=readCurrent(root,at);
 const packets=Object.keys(markets).map(market=>{
  const packet={...project(doc,digest,market),publicationMode:'current_archive'};
  return {market,packet,file:path.join(dest,'independent-nfl-'+market+'-current-history.json')};
 });
 if(packets.some(p=>fs.existsSync(p.file)))throw Error('native_current_output_exists');
 const written=[];
 try{
  for(const p of packets){fs.writeFileSync(p.file,JSON.stringify(p.packet)+'\n',{flag:'wx'});written.push(p.file);}
 }catch(e){for(const file of written)fs.rmSync(file,{force:true});throw e;}
 return Object.fromEntries(packets.map(({market,packet})=>[market,{rows:packet.rows.length,games:new Set(packet.rows.map(r=>r.eventId)).size,players:new Set(packet.rows.map(r=>r.playerId)).size,observedAt:packet.observedAt,sourceDigest:digest}]));
}
function readFrozen(root){
 const raw=fs.readFileSync(path.join(root,NATIVE,LEGACY_DIGEST+'.json'));
 if(createHash('sha256').update(raw).digest('hex')!==LEGACY_DIGEST)throw Error('Independent source digest mismatch.');
 return {doc:JSON.parse(raw),digest:LEGACY_DIGEST};
}
function main(out,market='passing'){
 if(!out)throw Error('Provide a public staging output file.');
 const {doc,digest}=readFrozen(path.join(__dirname,'..'));
 const p=project(doc,digest,market);
 fs.writeFileSync(out,JSON.stringify(p)+'\n',{flag:'wx'});
 console.log(JSON.stringify({games:new Set(p.rows.map(r=>r.eventId)).size,players:new Set(p.rows.map(r=>r.playerId)).size,market,rows:p.rows.length,...(market==='passing'?{typedPassingRows:p.rows.length}:{}),sourceDigest:p.sourceDigest,observedAt:p.observedAt}));
}
module.exports={project,readCurrent,readFrozen,stageCurrent};
if(require.main===module)main(process.argv[2],process.argv[3]);
