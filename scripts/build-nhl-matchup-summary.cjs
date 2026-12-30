'use strict';
const fs=require('node:fs'),{createHash}=require('node:crypto');
const teams={1:'NJD',2:'NYI',3:'NYR',4:'PHI',5:'PIT',6:'BOS',7:'BUF',8:'MTL',9:'OTT',10:'TOR',12:'CAR',13:'FLA',14:'TBL',15:'WSH',16:'CHI',17:'DET',18:'NSH',19:'STL',20:'CGY',21:'COL',22:'EDM',23:'VAN',24:'ANA',25:'DAL',26:'LAK',28:'SJS',29:'CBJ',30:'MIN',52:'WPG',54:'VGK',55:'SEA',68:'UTA'};
const nhlTeamCodes=new Set(Object.values(teams));
function validNhlTeamRows(rows){
 if(!Array.isArray(rows)||rows.length!==nhlTeamCodes.size||
    rows.some(r=>!Array.isArray(r)||r.length!==8||!nhlTeamCodes.has(r[0])||
      !r.slice(1,6).every(n=>Number.isSafeInteger(n)&&n>=0)||r[1]<5||r[1]>82||
      !r.slice(6).every(n=>Number.isFinite(n)&&n>=0&&n<=100))||
    new Set(rows.map(r=>r[0])).size!==nhlTeamCodes.size)return false;
 const sum=i=>rows.reduce((n,r)=>n+r[i],0);
 return sum(1)%2===0&&sum(2)===sum(3)&&sum(4)===sum(5);
}
function parse(raw,observedAt){
 const d=JSON.parse(raw),seen=new Set();
 if(d?.total!==32||!Array.isArray(d.data)||d.data.length!==32||!Number.isFinite(Date.parse(observedAt)))throw Error('Incomplete NHL team summary');
 const rows=d.data.map(r=>{
  if(!r||typeof r!=="object"||Array.isArray(r))throw Error('Invalid NHL official team summary row');
  const id=r.teamId;
  const exactId=Number.isSafeInteger(id)&&id>0||typeof id==="string"&&/^[1-9]\d*$/.test(id)&&Number.isSafeInteger(Number(id));
  const a=exactId&&Object.hasOwn(teams,id)?teams[id]:null,g=r.gamesPlayed,fo=r.goalsFor,fa=r.goalsAgainst,sf=r.shotsForPerGame,sa=r.shotsAgainstPerGame;
  if(!a||seen.has(a)||r.seasonId!==20262027||(r.gameTypeId!==undefined&&r.gameTypeId!==2&&r.gameTypeId!=="2")||!Number.isInteger(g)||g<5||g>82||
    ![fo,fa].every(n=>Number.isSafeInteger(n)&&n>=0)||![sf,sa,r.goalsForPerGame,r.goalsAgainstPerGame].every(n=>Number.isFinite(n)&&n>=0)||
    Math.abs(r.goalsForPerGame-fo/g)>.001||Math.abs(r.goalsAgainstPerGame-fa/g)>.001||
    ![r.powerPlayPct,r.penaltyKillPct].every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw Error('Invalid NHL official team summary row');
  seen.add(a);
  return [a,g,fo,fa,Math.round(g*sf),Math.round(g*sa),100*r.powerPlayPct,100*(1-r.penaltyKillPct)];
 });
 const sum=i=>rows.reduce((n,r)=>n+r[i],0);
 if(sum(2)!==sum(3)||sum(4)!==sum(5)||sum(1)%2)throw Error('NHL team totals do not balance');
 return {kind:'nhl_official_matchup_summary_v1',source:'NHL Stats regular-season team summary',season:'2026–27',observedAt,
  digest:createHash('sha256').update(raw).digest('hex'),rows};
}
if(require.main===module){
 const d=parse(fs.readFileSync(process.argv[2]),new Date().toISOString());
 fs.writeFileSync(process.argv[3],JSON.stringify(d)+'\n',{flag:'wx'});
 console.log(JSON.stringify({teams:d.rows.length,games:d.rows.reduce((a,r)=>a+r[1],0)/2,paidRequests:0}));
}
module.exports={parse,validNhlTeamRows};
