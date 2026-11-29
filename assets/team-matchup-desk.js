(function(root){
'use strict';
const dt=Date.parse,arr=x=>Array.isArray(x)?x:[];
const sum=(a,f)=>a.reduce((s,x)=>s+f(x),0),rate=(a,b)=>b>0?a/b:null;
const bins=['behind','short','intermediate','deep'].flatMap(d=>['left','middle','right'].map(w=>d+'_'+w));
const past=(a,t)=>dt(t[1])<dt(t[3])&&dt(t[3])<=dt(a);
function nhlSummary(d,a,b,at){
 if(d?.kind!=='nhl_official_matchup_summary_v1'||!/^[a-f0-9]{64}$/.test(d.digest??'')||
    !(dt(d.observedAt)<=dt(at)&&dt(at)-dt(d.observedAt)<48*3600000)||d.rows?.length!==32||a===b)return null;
 const selected=[a,b].map(t=>d.rows.find(r=>r[0]===t));if(selected.some(r=>!r))return null;
 const metrics=[['Goals',2,true],['Shots on goal',4,true],['Power play % / opponent PP % allowed',6,false]];
 const rows=metrics.map(([label,i,total])=>{
  const avg=(r,j)=>total?r[j]/r[1]:r[j];
  const cell=(r,j,def)=>{const x=avg(r,j);return {games:r[1],average:x,
   rank:1+d.rows.filter(q=>def?avg(q,j)<x:avg(q,j)>x).length};};
  return {label,eligible:32,a:cell(selected[0],i,false),b:cell(selected[1],i+1,true)};
 });
 return {otherSource:d.source,season:d.season,events:d.rows.reduce((a,r)=>a+r[1],0)/2,n:32,rows,common:[]};
}
function compare(doc,sport,a,b,at,scoring,nhl){
 if(sport==='NHL')return nhlSummary(nhl,a,b,at);
 const d=doc?.kind==='team_matchup_desk_v1'&&doc.sports?.[sport];
 if(!d||a===b)return null;
 const events=arr(d.events).filter(e=>past(at,e));
 const tables={}; const counts={};
 const add=(t,k,side,n)=>((tables[t]??={})[k]??={off:[],def:[]})[side].push(n);
 for(const [,,[[t,p],[u,q]]] of events){
  counts[t]=(counts[t]??0)+1;counts[u]=(counts[u]??0)+1;
  Object.keys(d.metrics).forEach((k,i)=>{add(t,k,'off',p[i]);add(t,k,'def',q[i]);add(u,k,'off',q[i]);add(u,k,'def',p[i]);});
 }
 if(!counts[a]||!counts[b])return null;
 const rows=Object.entries(d.metrics).map(([k,label])=>{
  const eligible=Object.entries(tables).filter(([,v])=>v[k].off.length>=5);
  const complete=eligible.length===d.n;
  const cell=(t,side)=>{
   const v=tables[t][k][side],average=rate(sum(v,x=>x),v.length);
   return {games:v.length,average,rank:complete?1+eligible.filter(([,x])=>
    side==='off'?sum(x[k][side],y=>y)/x[k][side].length>average:sum(x[k][side],y=>y)/x[k][side].length<average).length:null};
  };
  return {label,a:cell(a,'off'),b:cell(b,'def'),eligible:eligible.length};
 });
 const nbaRows=arr(scoring?.rows);
 const when=dt(scoring?.observedAt),now=dt(at),unique=new Set(nbaRows.map(r=>r[0]));
 if(sport==='NBA'&&scoring?.kind==='nba_standings_scoring_v1'&&scoring.season===d.season&&
   /^[a-f0-9]{64}$/.test(scoring.digest??'')&&when<=now&&now-when<48*3600000&&nbaRows.length===30&&unique.size===30&&
   nbaRows.every(r=>r.length===4&&r[1]>=5&&r.slice(1).every(n=>Number.isSafeInteger(n)&&n>=0))&&unique.has(a)&&unique.has(b)){
  const score=(team,i)=>{
   const r=nbaRows.find(x=>x[0]===team),average=r[i]/r[1];
   return {games:r[1],average,rank:1+nbaRows.filter(x=>i===2?x[i]/x[1]>average:x[i]/x[1]<average).length};
  };
  rows[0]={label:'Points (ESPN standings)',a:score(a,2),b:score(b,3),eligible:30};
 }
 const games=t=>events.flatMap(([id,start,sides])=>{
  const i=sides.findIndex(([x])=>x===t);return i<0?[]:[{id,start,opp:sides[1-i][0],own:sides[i][1][0],against:sides[1-i][1][0]}];
 });
 const ag=games(a),bg=games(b);
 const common=[...new Set(ag.map(g=>g.opp))].filter(o=>o!==b&&o!==a&&bg.some(g=>g.opp===o))
  .sort().map(o=>({opponent:o,a:ag.filter(g=>g.opp===o),b:bg.filter(g=>g.opp===o)}));
 return {rows,common,season:d.season,events:events.length,counts,n:d.n,commonMetric:Object.values(d.metrics)[0]};
}
function football(p,{team,opponent,id,mode,at}){
 if(p?.kind!=='independent_nfl_receptions_detail_v1'||!/^[a-f0-9]{64}$/.test(p.sourceDigest??'')||!(dt(p.observedAt)<=dt(at)))return null;
 const full=arr(p.teamRows).filter(r=>r[4]==='Full game'&&dt(r[3])<dt(p.observedAt)),own=full.filter(r=>r[1]===team);
 if(!own.length)return null;
 const rush=own.filter(r=>Array.isArray(r[10]?.rushers)),members=new Map();
 const acc=(pid,n)=>{if(!members.has(pid))members.set(pid,{id:pid,name:n,t:0,tr:0,r:0,rr:0});return members.get(pid);};
 own.forEach(r=>r[9].forEach(([pid,n,,t,,tr])=>{const a=acc(pid,n);a.t+=t;a.tr+=tr;}));
 rush.forEach(r=>r[10].rushers.forEach(([pid,n,x])=>{const a=acc(pid,n);a.r+=x.n;a.rr+=x.rz;}));
 const dist=[...members.values()].filter(x=>x.t||x.r);
 const tn=sum(own,r=>r[7]),tr=sum(own,r=>r[8]),rn=sum(dist,x=>x.r),rr=sum(dist,x=>x.rr);
 const distr=dist.map(x=>({...x,ts:rate(x.t,tn),trs:rate(x.tr,tr),rs:rate(x.r,rn),rrs:rate(x.rr,rr)})).sort((a,b)=>b.t+b.r-a.t-a.r);
 const pass=mode==='QB',player=pass?own.flatMap(r=>arr(r[10]?.passers).filter(a=>a[0]===id).map(a=>[a[2].n,a[2]])):
  own.flatMap(r=>arr(r[9]).filter(a=>a[0]===id&&['WR','TE'].includes(a[2])).map(a=>[a[3],a[6]]));
 const defense=arr(p.defenseRows).filter(r=>r[2]==='Full game');
 const zones=bins.map(z=>{
  const t=sum(player,x=>x[1][z+'t']??0),c=sum(player,x=>x[1][z+'r']??0),allowed=new Map();
  for(const r of defense){
   const a=allowed.get(r[1])??[0,0];a[0]+=r[5]?.[z+'t']??0;a[1]+=r[5]?.[z+'r']??0;allowed.set(r[1],a);
  }
  const eligible=[...allowed.values()].filter(a=>a[0]>=10),d=allowed.get(opponent)??[0,0],dRate=rate(d[1],d[0]);
  return {zone:z,t,c,share:rate(t,sum(player,x=>x[0])),d,dRate,rank:eligible.length===32&&d[0]>=10?
    1+eligible.filter(x=>x[1]/x[0]<dRate).length:null};
 });
 const pcount=sum(own,r=>r[5]),rcount=sum(own,r=>r[6]),leaguePass=rate(sum(full,r=>r[5]),sum(full,r=>r[5]+r[6]));
 return {distr,zones,season:p.season,clock:p.observedAt,teamGames:own.length,rushGames:rush.length,playerGames:player.length,
  opportunities:sum(player,x=>x[0]),charted:sum(zones,z=>z.t),pcount,rcount,passRate:rate(pcount,pcount+rcount),leaguePass};
}
const api={compare,football};if(typeof module==='object')module.exports=api;
if(!root)return;
const box=root.document.querySelector('[data-team-matchup-desk]');if(!box)return;
const $=q=>box.querySelector(q),sport=$('[name=team-sport]'),lhs=$('[name=team-left]'),rhs=$('[name=team-right]'),
 mode=$('[name=team-chart]'),person=$('[name=team-player]'),shares=$('[name=team-shares]'),note=$('[data-matchup-note]');
const f=x=>Number.isFinite(x)?x.toFixed(1):'—',pct=x=>Number.isFinite(x)?f(100*x)+'%':'—';
function options(sel,entries,previous){sel.replaceChildren(...entries.map(([v,n])=>new Option(n,v)));if(entries.some(e=>e[0]===previous))sel.value=previous;}
function table(q,rows){const t=$(q);t.hidden=!rows.length;t.tBodies[0].replaceChildren(...rows.map(values=>{
 const tr=root.document.createElement('tr');for(const v of values){const td=root.document.createElement('td');td.textContent=String(v??'—');tr.append(td);}return tr;
}));}
const load=async name=>{const r=await root.fetch('./data/'+name+'.json',{cache:'no-cache'});if(!r.ok)throw Error();return r.json();};
let doc,pbp,scoring,nhl,busy=false;
function render(){
 const a=lhs.value,b=rhs.value,s=sport.value,at=new Date().toISOString(),d=compare(doc,s,a,b,at,scoring,nhl);
 note.textContent=d?d.season+' regular season · '+(d.otherSource??'reviewed archives only')+' · '+d.events+' finals across the league. Rank 1 means highest offense or lowest allowance. Ranks require five games for every team.':'No verified team comparison for this selection.';
 table('[data-team-ranks]',d?.rows.map(r=>[r.label,f(r.a.average),r.a.rank,r.a.games,f(r.b.average),r.b.rank,r.b.games,r.eligible+'/'+d.n])??[]);
 const listing=a=>a.map(g=>g.start.slice(0,10)+' · '+g.own+'–'+g.against).join(' / ');
 $('[data-common-heading]').textContent=d?.commonMetric?'Common opponents · '+d.commonMetric:'Common opponents';
 table('[data-team-common]',d?.common.map(r=>[r.opponent,listing(r.a),listing(r.b)])??[]);
 const nfl=$('[data-nfl-workload]');nfl.hidden=s!=='NFL';if(nfl.hidden)return;
 const people=new Map();
 for(const x of arr(pbp?.teamRows).filter(r=>r[1]===a&&r[4]==='Full game')){
  for(const p of mode.value==='QB'?arr(x[10]?.passers):x[9].filter(p=>['WR','TE'].includes(p[2])))people.set(p[0],p[1]);
 }
 options(person,[...people].sort((x,y)=>x[1].localeCompare(y[1])),person.value);
 const u=football(pbp,{team:a,opponent:b,id:person.value,mode:mode.value,at});
 $('[data-team-nfl-note]').textContent=u?a+' · '+u.teamGames+' archived team games · pass/dropback '+pct(u.passRate)+' ('+u.pcount+
  ') · designed rush '+pct(u.passRate===null?null:1-u.passRate)+' ('+u.rcount+') · league covered-sample pass rate '+pct(u.leaguePass)+
  ' · '+u.rushGames+' games with reconciled official carries. Chart covers '+u.charted+'/'+u.opportunities+' opportunities in '+u.playerGames+' player games.':'Historical NFL play-by-play unavailable.';
 const cols={targets:['t','ts'],redTargets:['tr','trs'],rush:['r','rs'],redRush:['rr','rrs']}[shares.value]??['t','ts'];
 table('[data-team-share]',u?.distr.filter(p=>p[cols[0]]>0).sort((a,b)=>b[cols[0]]-a[cols[0]]).map(p=>[p.name,p[cols[0]],pct(p[cols[1]])])??[]);
 const shown=u?.playerGames?u.zones:[];
 const depths=['Behind line','0–9 yards','10–19 yards','20+ yards'];
 table('[data-team-zone-grid]',shown.length?depths.map((name,i)=>[name,...shown.slice(i*3,i*3+3).map(z=>pct(z.share)+' · '+(z.rank===null?'unranked':'#'+z.rank))]).reverse():[]);
 table('[data-team-zones]',u?.playerGames?u.zones.map(z=>[z.zone.replaceAll('_',' '),z.t,pct(z.share),pct(rate(z.c,z.t)),z.d[0],pct(z.dRate),z.rank]):[]);
}
function choose(){
 const available=sport.value==='NHL'?arr(nhl?.rows).map(r=>r[0]):arr(doc?.sports?.[sport.value]?.events).flatMap(e=>e[2].map(x=>x[0]));
 const teams=[...new Set(available)].sort().map(t=>[t,t]);
 options(lhs,teams,lhs.value);options(rhs,teams,rhs.value);if(lhs.value===rhs.value&&teams.length>1)rhs.selectedIndex=1;
 render();
}
sport.addEventListener('change',choose);for(const el of [lhs,rhs,mode,person,shares])el.addEventListener('change',render);
$('[data-team-swap]').addEventListener('click',()=>{const a=lhs.value;lhs.value=rhs.value;rhs.value=a;render();});
box.addEventListener('toggle',async()=>{if(!box.open||doc||busy)return;
 busy=true;
 const [r,p,n,h]=await Promise.allSettled([load('team-matchup-desk'),load('independent-nfl-receptions-detail'),load('nba-matchup-scoring'),load('nhl-matchup-summary')]);
 doc=r.status==='fulfilled'?r.value:null;pbp=p.status==='fulfilled'?p.value:null;scoring=n.status==='fulfilled'?n.value:null;nhl=h.status==='fulfilled'?h.value:null;busy=false;choose();
});
})(typeof window==='object'?window:null);
