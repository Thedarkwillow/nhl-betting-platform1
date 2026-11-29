(function(root){
'use strict';
const finite=Number.isFinite,clock=s=>typeof s==='string'&&s.endsWith('Z')?Date.parse(s):NaN;
const key=x=>JSON.stringify(x);
const average=a=>a.length?a.reduce((s,v)=>s+v,0)/a.length:null;
const median=a=>{if(!a.length)return null;const b=[...a].sort((x,y)=>x-y),i=Math.floor(b.length/2);return b.length%2?b[i]:(b[i-1]+b[i])/2;};
const frac=(a,b)=>b>0?a/b:null;
const grade=(value,line,side)=>value===line?'Push':(side==='higher'?value>line:value<line)?'Hit':'Miss';
const nflPeriods=['Full game','1st half','2nd half','1st quarter','2nd quarter','3rd quarter','4th quarter'];
const roles=['All','QB','RB','FB','WR','TE'];
const aliases={JAC:'JAX',LA:'LAR',WSH:'WAS',AZ:'ARI'};
function nflRows(packet,period){
 if(packet?.kind!=='independent_nfl_receptions_detail_v1'||packet.season!=='2026'||!/^[a-f0-9]{64}$/.test(packet.sourceDigest)||
   !finite(clock(packet.observedAt))||!nflPeriods.includes(period)||!Array.isArray(packet.teamRows)||!Array.isArray(packet.defenseRows))throw Error('Invalid NFL historical packet.');
 return {kind:'independent_local_player_game_log_v1',source:packet.source,observedAt:packet.observedAt,sourceDigest:packet.sourceDigest,
   scope:packet.caveat,rows:packet.teamRows.filter(t=>t[4]===period).flatMap(t=>{
    const teams=t[0].split('_').slice(-2);
    return t[9].map(p=>({sport:'NFL',playerId:p[0],player:p[1],market:'Receptions',period,eventId:t[0],season:packet.season,
      opponent:t[2],venue:(aliases[teams[1]]??teams[1])===t[1]?'home':'away',eventAt:t[3],availableAt:packet.observedAt,status:'played',value:p[4]}));
   })};
}
function usable(packet,period,before){return packet?.kind==='independent_nfl_receptions_detail_v1'&&nflPeriods.includes(period)&&clock(packet.observedAt)<clock(before);}
function defense(packet,{opponent,period,before,role='All'}){
 if(!usable(packet,period,before)||!roles.includes(role)||!opponent)return null;
 opponent=aliases[opponent]??opponent;
 const groups=new Map(),seen=new Set(),bad=new Set();
 for(const [event,defense,p,total,byRole] of packet.defenseRows){
  if(p!==period)continue;
  const k=key([defense,event]);if(seen.has(k))bad.add(defense);else seen.add(k);
  const n=role==='All'?total:byRole?.[role];
  if(!Number.isInteger(n)||n<0)continue; // missing game-role evidence is not zero
  const list=groups.get(defense)||[];list.push(n);groups.set(defense,list);
 }
 const all=[...groups].filter(([t,g])=>!bad.has(t)&&g.length>=5).map(([t,g])=>[t,average(g),g.length]);
 const own=all.find(x=>x[0]===opponent);
 const rank=own&&all.length===32?1+all.filter(x=>x[1]<own[1]-1e-9).length:null; // lower allowance is rank 1
 return {opponent,role,period,games:bad.has(opponent)?0:groups.get(opponent)?.length??0,
  average:own?.[1]??null,rank,teamsRankable:all.length,leagueMedian:all.length===32?median(all.map(x=>x[1])):null};
}
const bins=['behind','short','intermediate','deep'].flatMap(z=>['left','middle','right'].map(s=>z+'_'+s));
function receivingContext(packet,{playerId,opponent,period,before,team}){
 if(!usable(packet,period,before))return null;
 const all=packet.teamRows.filter(x=>x[4]===period).sort((a,b)=>clock(b[3])-clock(a[3]));
 team=team||all.find(x=>x[9].some(p=>p[0]===playerId))?.[1];
 if(!team)return null;
 const teamGames=all.filter(x=>x[1]===team),latest=teamGames.filter(x=>x[9].some(p=>p[0]===playerId)).slice(0,10);
 const fill=z=>Object.fromEntries(bins.map(k=>[k,[z[k+'t']??0,z[k+'r']??0]]));
 const sum=(a,f)=>a.reduce((x,v)=>x+f(v),0),own=latest.map(r=>r[9].find(p=>p[0]===playerId));
 const zoneCounts=series=>Object.fromEntries(bins.map(k=>[k,[sum(series,z=>fill(z)[k][0]),sum(series,z=>fill(z)[k][1])]]));
 const opposing=packet.defenseRows.filter(r=>r[1]===(aliases[opponent]??opponent)&&r[2]===period);
 const total=sum(teamGames,r=>r[7]),rzTotal=sum(teamGames,r=>r[8]),members=new Map();
 for(const r of teamGames) for(const p of r[9]){
  const m=members.get(p[0])||[p[1],0,0];m[1]+=p[3];m[2]+=p[5];members.set(p[0],m);
 }
 const pass=sum(teamGames,r=>r[5]),rush=sum(teamGames,r=>r[6]);
 const lPass=sum(all,r=>r[5]),lRush=sum(all,r=>r[6]);
 const playerZone=zoneCounts(own.map(p=>p[6])),oppZone=zoneCounts(opposing.map(d=>d[5]));
 const results=opposing.length?all.filter(r=>r[2]===(aliases[opponent]??opponent)).slice(0,6)
   .flatMap(r=>r[9].map(p=>({player:p[1],role:p[2],team:r[1],at:r[3],result:p[4],targets:p[3]}))):[];
 return {team,games:latest.length,seasonTeamGames:teamGames.length,role:own.find(p=>p[2])?.[2]??null,targetCount:sum(own,p=>p[3]),
  pass,rush,passRate:frac(pass,pass+rush),leaguePassRate:frac(lPass,lPass+lRush),targetsPerGame:average(own.map(p=>p[3])),
  receptionsPerGame:average(own.map(p=>p[4])),catchRate:frac(sum(own,p=>p[4]),sum(own,p=>p[3])),
  targetShare:frac(sum(own,p=>p[3]),sum(latest,r=>r[7])),redZoneShare:frac(sum(own,p=>p[5]),sum(latest,r=>r[8])),
  playerZone,oppZone,defenseTargets:sum(opposing,d=>d[6]??0)||sum(all.filter(r=>r[2]===(aliases[opponent]??opponent)),r=>r[7]),
  distribution:[...members.values()].filter(m=>m[1]).sort((a,b)=>b[1]-a[1]).map(([name,t,rz])=>({name,t,rz,share:frac(t,total),redZoneShare:frac(rz,rzTotal)})),
  results};
}
const segment=x=>[x.segment?.kind??null,x.segment?.name??null,x.segment?.mode??null];
const comparable=(a,b)=>a.sport===b.sport&&a.playerId===b.playerId&&a.market===b.market&&a.period===b.period&&key(segment(a))===key(segment(b));
const sameEvent=(a,b)=>comparable(a,b)&&a.eventId===b.eventId&&a.segment?.id===b.segment?.id;
const odds=x=>Number.isInteger(x)&&Math.abs(x)>=100&&Math.abs(x)<=1e6;
const implied=x=>x>0?100/(x+100):-x/(100-x);
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
function bookView(rows,history,scope,{before,side,book,variant,eventId,line}){
 const at=clock(before), market=rows.filter(r=>r&&comparable(r,scope)&&r.variant===variant&&r.book===book&&
   typeof r.eventId==='string'&&r.source&&hash(r.receipt)&&typeof r.line==='number'&&finite(r.line)&&
   clock(r.observedAt)<at&&clock(r.observedAt)<clock(r.eventAt)&&['higher','lower'].includes(r.side)&&odds(r.odds));
 const outcomes=history.map(h=>{
  if(h.status!=='played')return h;
  const prior=market.filter(r=>sameEvent(r,h)&&r.side===side&&clock(r.eventAt)===clock(h.eventAt)&&r.close===true);
  return prior.length===1?{...h,closeLine:prior[0].line,closeOdds:prior[0].odds,closeResult:grade(h.value,prior[0].line,side)}:h;
 });
 const movements=market.filter(r=>r.eventId===eventId&&r.segment?.id===scope.segment?.id&&r.side===side)
  .sort((a,b)=>clock(a.observedAt)-clock(b.observedAt));
 const exact=market.filter(r=>r.eventId===eventId&&r.segment?.id===scope.segment?.id&&r.line===line);
 const hs=exact.filter(r=>r.side==='higher').sort((a,b)=>clock(b.observedAt)-clock(a.observedAt));
 const ls=exact.filter(r=>r.side==='lower').sort((a,b)=>clock(b.observedAt)-clock(a.observedAt));
 const h=hs[0],l=ls[0];
 // Display-only reference, no push estimate/fair EV for whole-number lines.
 const sameReceipt=h&&l&&hs.filter(x=>x.observedAt===h.observedAt).length===1&&ls.filter(x=>x.observedAt===l.observedAt).length===1&&
  h.receipt===l.receipt&&h.source===l.source&&h.observedAt===l.observedAt&&h.eventAt===l.eventAt&&clock(h.eventAt)>at&&at-clock(h.observedAt)<=1800000;
 const fair=sameReceipt&&Math.abs(line%1)===0.5?{higher:implied(h.odds)/(implied(h.odds)+implied(l.odds)),overround:implied(h.odds)+implied(l.odds)-1}:null;
 return {outcomes,movements,fair};
}
function localRoleDefense(rows,scope,{opponent,before,season}){
 const asOf=clock(before),index=new Map();
 for(const r of rows){
  if(r.sport!==scope.sport||r.market!==scope.market||r.period!==scope.period||key(segment(r))!==key(segment(scope))||
   r.playerId===scope.playerId||r.status!=='played'||!r.role||!r.roleSource||!r.opponent||
   !(clock(r.eventAt)<clock(r.availableAt??r.finalAt)&&clock(r.availableAt??r.finalAt)<asOf)||
   (season&&r.season!==season))continue;
  const k=key([r.role,r.roleSource]),group=index.get(k)||{role:r.role+' · '+r.roleSource,target:[],other:[]};
  (r.opponent===opponent?group.target:group.other).push(r);index.set(k,group);
 }
 return [...index.values()].filter(x=>x.target.length).map(x=>{
  const ids=a=>new Set(a.map(r=>r.eventId)).size,games=ids(x.target),referenceGames=ids(x.other),enough=games>=5&&referenceGames>=20;
  return {role:x.role,period:scope.period,games,referenceGames,target:enough?average(x.target.map(r=>r.value)):null,
   reference:enough?average(x.other.map(r=>r.value)):null};
 });
}
const api={nflRows,localRoleDefense,defense,receivingContext,bookView,average,median,grade,nflPeriods,roles};
if(typeof module==='object'&&module.exports)module.exports=api;
if(root)root.independentPropDetail=api;
})(typeof window==='object'?window:null);
