'use strict';
const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const labels={
 NBA:{points:'Points',rebounds:'Rebounds',assists:'Assists',threePointersMade:'Three-pointers made',steals:'Steals',blocks:'Blocks',turnovers:'Turnovers',pointsReboundsAssists:'Points + rebounds + assists',pointsRebounds:'Points + rebounds',pointsAssists:'Points + assists',reboundsAssists:'Rebounds + assists'},
 NHL:{sog:'Shots on goal',points:'Points',goals:'Goals',assists:'Assists',hits:'Hits',blockedShots:'Blocked shots'}
};
const origins={NBA:'NBA official final box scores',NHL:'NHL official game finals'};
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,100}$/.test(x);
function packet({sport,metric,player,rows,clock}){
 if(!Object.hasOwn(labels,sport)||!Object.hasOwn(labels[sport],metric)||!id(player)||
    !Array.isArray(rows)||!Number.isFinite(Date.parse(clock)))throw Error('Provide a supported exact market and official player ID.');
 const results=[], events=new Set(),digests=new Set(),cutoff=Date.parse(clock);
 for(const r of rows){
  if(r.sport!==sport||r.id!==player)continue;
  if(!id(r.event)||!id(r.opponent)||!Number.isSafeInteger(r.values?.[metric])||r.values[metric]<0||
     !Number.isFinite(r.start)||!Number.isFinite(r.knownAt)||r.start>=r.knownAt||r.knownAt>=cutoff||
     !/^[a-f0-9]{64}$/.test(r.archiveDigest??''))throw Error('Invalid provenance or clock in matching history.');
  if(events.has(r.event))throw Error('Duplicate player-event in matching history.');
  events.add(r.event);digests.add(r.archiveDigest);
  const start=new Date(r.start), year=start.getUTCFullYear()-(start.getUTCMonth()<6?1:0);
  results.push({sport,playerId:player,player:sport+' player '+player,market:labels[sport][metric],period:'Full game',
   eventId:r.event,season:year+'-'+(year+1),opponent:r.opponent,venue:'unknown',eventAt:start.toISOString(),
   availableAt:new Date(r.knownAt).toISOString(),status:'played',value:r.values[metric]});
 }
 if(!results.length||results.length>5000)throw Error('No exportable historical records, or packet exceeds the browser row limit.');
 results.sort((a,b)=>a.eventAt.localeCompare(b.eventAt)||a.eventId.localeCompare(b.eventId));
 const archiveDigests=[...digests].sort();
 const sourceDigest=createHash('sha256').update(JSON.stringify(archiveDigests)).digest('hex');
 return {kind:'independent_local_player_game_log_v1',source:origins[sport],archiveDigests,sourceDigest,
  scope:'Regular-season archived appearances only; no DNP, venue, live status, original offers or model approval.',rows:results};
}
function main(args){
 const [sport,metric,player,file]=args;
 if(args.length!==4||!Object.hasOwn(labels,sport)||!Object.hasOwn(labels[sport],metric)||!id(player))
  throw Error('Usage: node scripts/export-local-court-ice-history.cjs NBA|NHL <metric> <official-player-id> <new-output-file>');
 const root=fs.realpathSync(path.join(__dirname,'..')), parent=fs.realpathSync(path.dirname(path.resolve(file)));
 if(parent===root||parent.startsWith(root+path.sep))throw Error('Choose a local output directory outside the repository.');
 const {archive,statRows}=require('./report-native-workload-matchup.cjs');
 const {regularSeason}=require('./independent-court-ice-research.cjs');
 const clock=new Date().toISOString();
 const history=statRows(sport,regularSeason(sport,archive(root,sport,Date.parse(clock))),metric);
 const data=packet({sport,metric,player,rows:history.rows,clock});
 fs.writeFileSync(path.join(parent,path.basename(file)),JSON.stringify(data)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify({sport,metric,records:data.rows.length,excludedConflictingEvents:history.conflicts,rawRowsPublished:0}));
}
if(require.main===module)try{main(process.argv.slice(2));}catch(e){console.error(e.message);process.exitCode=1;}
module.exports={packet};
