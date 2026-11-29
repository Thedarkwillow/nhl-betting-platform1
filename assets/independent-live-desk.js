(function(root){
'use strict';
const feeds={NBA:'basketball/nba',NHL:'hockey/nhl',NFL:'football/nfl'};
const platforms=new Set(['PrizePicks','Underdog']);
const atom=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=100;
const ts=x=>typeof x==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?Z$/.test(x)&&Number.isFinite(Date.parse(x))&&
 new Date(Date.parse(x)).toISOString().slice(0,16)===x.slice(0,16)?Date.parse(x):NaN;
const team=x=>typeof x==='string'&&/^[A-Z0-9]{2,5}$/.test(x);
const pac=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit'});
const toDay=(x,next=false)=>{const d=pac.format(new Date(x));return (next?new Date(Date.parse(d+'T00:00:00Z')+86400000).toISOString().slice(0,10):d).replaceAll('-','');};
const sourceBlocked=x=>/pick\s*finder|\boutlier(?:\.bet)?\b/i.test(x);
function games(doc,day){
 if(!Array.isArray(doc?.events)||doc.events.length>150)throw Error('Event source schema unavailable.');
 const out=[],seen=new Set();
 for(const e of doc.events){
  if(!e||typeof e.id!=='string'||!/^[0-9]{1,16}$/.test(e.id)||seen.has(e.id)||!Number.isFinite(ts(e.date))||
     !Array.isArray(e.competitions)||e.competitions.length!==1)throw Error('Event scope unavailable.');
  seen.add(e.id);
  if(toDay(ts(e.date))!==day)continue;
  const c=e.competitions[0],a=c.competitors;
  if(!Array.isArray(a)||a.length!==2||!a.every(x=>x&&team(x.team?.abbreviation)&&['home','away'].includes(x.homeAway))||
     a[0].homeAway===a[1].homeAway||a[0].team.abbreviation===a[1].team.abbreviation)throw Error('Event teams unavailable.');
  const t=e.status?.type??c.status?.type,state=t?.state;
  const unsettled=/postpon|cancel|suspend|delay/i.test(t?.name??'');
  out.push({id:e.id,startAt:new Date(ts(e.date)).toISOString(),away:a.find(x=>x.homeAway==='away').team.abbreviation,
   home:a.find(x=>x.homeAway==='home').team.abbreviation,
   state:unsettled?'Schedule changed':state==='pre'?'Scheduled':state==='in'?'In progress':state==='post'&&t?.completed===true?'Final':'Unknown'});
 }
 return out.sort((a,b)=>ts(a.startAt)-ts(b.startAt));
}
function reports(doc,event,now=Date.now()){
 if(!event||doc?.header?.id!==event.id||!Array.isArray(doc.injuries)||doc.injuries.length>2)
  throw Error('No matching injury report for that event.');
 const clubs=new Set(),rows=[];
 for(const club of doc.injuries){
  const tag=club?.team?.abbreviation;
  if(![event.home,event.away].includes(tag)||clubs.has(tag)||!Array.isArray(club.injuries)||club.injuries.length>100)
   throw Error('Injury report teams do not match the event.');
  clubs.add(tag);
  for(const row of club.injuries){
   const athlete=row?.athlete?.displayName??row?.athlete?.fullName;
   if(!atom(athlete)||!atom(row?.status))continue;
   const t=ts(row.date);
   const clockStatus=!Number.isFinite(t)||t>now||t>=ts(event.startAt)?'Report time unverified':now-t>24*3600000?'Older than 24 hours':'Reported within 24 hours';
   rows.push({team:tag,athlete,status:row.status,sourceAt:clockStatus==='Report time unverified'?null:row.date,clockStatus});
  }
 }
 return rows;
}
const allowedSport=new Set([...Object.keys(feeds),'CS2','VALORANT','DOTA2','LOL','COD']);
const stableKey=x=>JSON.stringify([x.platform,x.source,x.sport,x.eventId,x.offerId,x.playerId,x.market,x.period,x.variant,x.side,x.startAt]);
function history(doc,now=Date.now()){
 if(doc?.kind!=='independent_local_line_history_v1'||!Array.isArray(doc.rows)||!doc.rows.length||doc.rows.length>3000)
  throw Error('Use the documented local line-history JSON format.');
 const groups=new Map(),seen=new Set();
 for(const x of doc.rows){
  if(!x||!platforms.has(x.platform)||!allowedSport.has(x.sport)||!['Higher','Lower'].includes(x.side)||
     ![x.source,x.eventId,x.offerId,x.playerId,x.player,x.market,x.period,x.variant].every(atom)||sourceBlocked(x.source)||
     !Number.isFinite(ts(x.startAt))||!Number.isFinite(ts(x.observedAt))||ts(x.observedAt)>=ts(x.startAt)||ts(x.observedAt)>now||
     typeof x.line!=='number'||!Number.isFinite(x.line)||x.line<0||x.line>1e6)
   throw Error('Invalid offer scope, threshold, or pregame observation clock.');
  const k=stableKey(x), key=JSON.stringify([k,ts(x.observedAt)]);
  if(seen.has(key))throw Error('Duplicate observation clock for the same offer scope.');
  seen.add(key);
  if(!groups.has(k))groups.set(k,[]);
  const {platform,source,sport,eventId,offerId,playerId,player,market,period,variant,side,startAt,observedAt,line}=x;
  groups.get(k).push({platform,source,sport,eventId,offerId,playerId,player,market,period,variant,side,startAt,observedAt,line});
 }
 return [...groups.values()].map(rows=>{
  rows.sort((a,b)=>ts(a.observedAt)-ts(b.observedAt));
  return {first:rows[0],last:rows.at(-1),changes:rows.reduce((n,x,i)=>n+Number(i>0&&x.line!==rows[i-1].line),0),
   timeline:rows.map((x,i)=>({observedAt:x.observedAt,line:x.line,change:i?x.line-rows[i-1].line:null}))};
 }).sort((a,b)=>ts(b.last.observedAt)-ts(a.last.observedAt));
}
const api={history,games,toDay,reports};
if(typeof module==='object'&&module.exports)module.exports=api;
const d=root?.document,box=d?.getElementById('rp-live-desk');
if(!box)return;
const get=q=>box.querySelector(q);
const select=get('[data-event-sport]'),datePick=get('[data-event-day]'),report=get('[data-event-status]'),table=get('[data-event-table]');
const uiTime=new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',dateStyle:'medium',timeStyle:'short'});
const fmt=x=>uiTime.format(new Date(x));
function render(table,rows){
 const body=table.tBodies[0];body.replaceChildren();
 for(const row of rows){
  const tr=d.createElement('tr');
  row.forEach((x,i)=>{const td=d.createElement(i?'td':'th');if(!i)td.scope='row';td.textContent=String(x);tr.append(td);});
  body.append(tr);
 }
 table.hidden=!rows.length;
}
const gamePick=get('[data-context-game]'),injuryTable=get('[data-event-injury-table]'),injuryState=get('[data-event-injury-status]');
let currentGames=[],injuryRevision=0;
const details=new Map();
async function matchReport(){
 const n=++injuryRevision,ev=currentGames.find(x=>x.id===gamePick.value),sport=select.value;
 render(injuryTable,[]);
 injuryState.textContent=ev?'Checking the matchup report…':'Select a scheduled game to check reported injuries.';
 if(!ev||!Object.hasOwn(feeds,sport))return;
 try{
  const endpoint='https://site.api.espn.com/apis/site/v2/sports/'+feeds[sport]+'/summary?event='+ev.id;
  let packet=details.get(endpoint);
  if(!packet||Date.now()-packet.at>=300000){
   const r=await root.fetch(endpoint,{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw Error();
   packet={doc:await r.json(),at:Date.now()};details.set(endpoint,packet);
  }
  if(n!==injuryRevision)return;
  const rows=reports(packet.doc,ev);
  render(injuryTable,rows.map(x=>[x.team,x.athlete,x.status,x.sourceAt?fmt(x.sourceAt):'—',x.clockStatus]));
  injuryState.textContent=(rows.length?rows.length+' injury report entries':'No injury entries returned')+
   ' · ESPN checked '+fmt(packet.at)+' Pacific. Not an official active list. Omission does not mean healthy or active.';
 }catch{if(n===injuryRevision)injuryState.textContent='No trustworthy matchup report was returned. Player availability is unknown.';}
}
gamePick.addEventListener('change',matchReport);
const recent=new Map();
let revision=0;
async function refresh(){
 const generation=++revision,sport=select.value,day=toDay(Date.now(),datePick.value==='next'),key=sport+day;
 currentGames=[];gamePick.replaceChildren();gamePick.disabled=true;matchReport();
 render(table,[]);report.textContent='Checking the public scoreboard…';
 try{
  if(!Object.hasOwn(feeds,sport))throw Error();
  let v=recent.get(key);
  if(!v||Date.now()-v.at>=300000){
   const r=await root.fetch('https://site.api.espn.com/apis/site/v2/sports/'+feeds[sport]+'/scoreboard?dates='+day,
     {credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)});
   if(!r.ok)throw Error();
   v={at:Date.now(),rows:games(await r.json(),day)};recent.set(key,v);
  }
  if(generation!==revision)return;
  render(table,v.rows.map(g=>[g.away+' at '+g.home,fmt(g.startAt),g.state]));
  currentGames=v.rows.filter(g=>g.state==='Scheduled'&&ts(g.startAt)>Date.now());
  const blank=d.createElement('option');blank.textContent='Select scheduled matchup';blank.value='';gamePick.append(blank);
  for(const g of currentGames){const o=d.createElement('option');o.value=g.id;o.textContent=g.away+' at '+g.home+' · '+fmt(g.startAt);gamePick.append(o);}
  gamePick.disabled=!currentGames.length;
  report.textContent=(v.rows.length?v.rows.length+' events reported':'No events returned for this Pacific date. This is not an offseason determination.')+
   ' · ESPN scoreboard checked '+fmt(v.at)+' Pacific. Event status only. Player availability is not confirmed.';
 }catch{if(generation===revision)report.textContent='Current scoreboard unavailable. Event and player status are unknown.';}
}
select.addEventListener('change',refresh);
datePick.addEventListener('change',refresh);
get('[data-event-refresh]').addEventListener('click',refresh);
refresh();
const file=get('[data-lines-file]'),pick=get('[data-lines-offer]'),notice=get('[data-lines-status]'),lines=get('[data-lines-table]');
let scopes=[],token=0;
function show(){
 const s=scopes[Number(pick.value)];if(!s){render(lines,[]);return;}
 notice.textContent=s.last.platform+' · '+s.last.source+' · '+s.timeline.length+' observations · '+s.changes+
  ' threshold changes · last observed '+fmt(s.last.observedAt)+' Pacific. Local evidence only, not an official close or a live quote.';
 render(lines,s.timeline.map(x=>[fmt(x.observedAt),x.line,x.change??'First observed']));
}
file.addEventListener('change',async()=>{
 const n=++token;scopes=[];pick.replaceChildren();pick.disabled=true;render(lines,[]);
 try{
  const f=file.files[0];if(!f||f.size>2e6)throw Error('Choose a JSON file under 2 MB.');
  const parsed=history(JSON.parse(await f.text()));if(n!==token)return;
  scopes=parsed;
  scopes.forEach((x,i)=>{const r=x.last,o=d.createElement('option');o.value=String(i);o.textContent=[r.platform,r.source,r.sport,r.player,r.market,r.period,r.variant,r.side,r.eventId].join(' · ');pick.append(o);});
  pick.disabled=false;show();
 }catch(e){if(n===token)notice.textContent=e instanceof SyntaxError?'Line-history file is not valid JSON.':e.message;}
});
pick.addEventListener('change',show);
})(typeof window==='object'?window:null);
