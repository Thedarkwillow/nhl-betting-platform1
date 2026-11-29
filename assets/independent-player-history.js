(function(root){
'use strict';
const LIMIT=5000,MAX_BYTES=2e6;
const TRADITIONAL=['NBA','NHL','NFL'],ESPORTS=['CS2','VALORANT','DOTA2','LOL','COD'];
const ID=/^[A-Za-z0-9._:-]{1,100}$/,TEXT=x=>typeof x==='string'&&x.trim()===x&&x.length>0&&x.length<=100;
const TS=/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/;
const at=x=>{
 if(typeof x!=='string'||!TS.test(x))return NaN;
 const ms=Date.parse(x);
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,19)===x.slice(0,19)?ms:NaN;
};
const safeNumber=x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e6;
// The segment ID is local to an event. The exact map/mode label is the
// historical comparison scope, never an inferred operator map ordinal.
function parseSegment(x){
 const seg=x.segment;
 if(!ESPORTS.includes(x.sport)){
  if(seg!=null)throw Error('Traditional game rows must not carry esports segments.');
  return null;
 }
 if(!seg||!['map','mode','series'].includes(seg.kind)||typeof seg.id!=='string'||!ID.test(seg.id)||
    (seg.kind==='series'?seg.name!=null:!TEXT(seg.name))||
    (seg.kind==='map'&&x.sport==='COD'?!TEXT(seg.mode):seg.mode!=null))throw Error('Esports rows require an exact map, mode or series segment.');
 return {kind:seg.kind,id:seg.id,name:seg.name??null,...(seg.mode?{mode:seg.mode}:{})};
}
function parse(doc){
 if(doc?.kind!=='independent_local_player_game_log_v1'||!TEXT(doc.source)||/pick\s*finder|\boutlier(?:\.bet)?\b/i.test(doc.source)||!Array.isArray(doc.rows)||!doc.rows.length||doc.rows.length>LIMIT)
  throw Error('Use an independent player history JSON file in the documented format.');
 const seen=new Set();
 const rows=doc.rows.map(x=>{
  if(!x||(!TRADITIONAL.includes(x.sport)&&!ESPORTS.includes(x.sport))||!ID.test(x.playerId??'')||typeof x.playerId!=='string'||!TEXT(x.player)||!TEXT(x.market)||!TEXT(x.period)||
    typeof x.eventId!=='string'||!ID.test(x.eventId)||!TEXT(x.season)||!TEXT(x.opponent)||!['home','away','neutral','unknown'].includes(x.venue)||
    !['played','dnp','missing'].includes(x.status)||!Number.isFinite(at(x.eventAt))||!Number.isFinite(at(x.finalAt??x.availableAt))||at(x.finalAt??x.availableAt)<at(x.eventAt)||
    (x.finalAt!=null&&x.availableAt!=null)||
    (x.status==='played'?!safeNumber(x.value):x.value!==null))throw Error('A game row has an invalid scope, clock, result or participation state.');
  const segment=parseSegment(x);
  const key=JSON.stringify([x.sport,x.playerId,x.market,x.period,x.eventId,segment?.kind??null,segment?.id??null]);
  if(seen.has(key))throw Error('Duplicate event in the same player, market and period scope.');
  seen.add(key);
  return {...(segment?{segment}:{}),sport:x.sport,playerId:x.playerId,player:x.player,market:x.market,period:x.period,eventId:x.eventId,season:x.season,
   opponent:x.opponent,venue:x.venue,eventAt:x.eventAt,finalAt:x.finalAt??null,availableAt:x.availableAt??null,status:x.status,value:x.value};
 });
 return {source:doc.source,rows};
}
function scopeKey(x){
 const base=[x.sport,x.playerId,x.market,x.period];
 return JSON.stringify(x.segment?[...base,x.segment.kind,x.segment.name,x.segment.mode??null]:base);
}
function summarize(rows,{scope,line,side,season='',opponent='',venue='',before=new Date().toISOString(),strictBefore=false}){
 if(!safeNumber(line)||!['higher','lower'].includes(side)||!Number.isFinite(at(before)))throw Error('Enter a valid line, side and research clock.');
 const cutoff=at(before);
 const prior=x=>{const t=at(x.finalAt??x.availableAt);return strictBefore?t<cutoff:t<=cutoff;};
 const sorted=rows.filter(x=>scopeKey(x)===scope&&prior(x)&&(!season||x.season===season)&&
   (!opponent||x.opponent===opponent)&&(!venue||x.venue===venue)).sort((a,b)=>at(b.eventAt)-at(a.eventAt)||a.eventId.localeCompare(b.eventId));
 const labels=sorted.map(x=>x.status!=='played'?x.status:x.value===line?'push':(side==='higher'?x.value>line:x.value<line)?'hit':'miss');
 const aggregate=a=>{const box={hit:0,miss:0,push:0,dnp:0,missing:0};
  for(const x of a)box[x]++;
  const decided=box.hit+box.miss;
  return {...box,decided,rate:decided?box.hit/decided:null,records:a.length};
 };
 // Windows are the latest source game records, not the latest decided picks.
 // Keep missing and inactive records in each window so uncertainty is visible.
 let streak=0;
 if(['hit','miss'].includes(labels[0]))while(labels[streak]===labels[0])streak++;
 const averages=[5,10,15,20].map(n=>{
  const played=sorted.slice(0,n).filter(x=>x.status==='played');
  const mean=played.length?played.reduce((sum,x)=>sum+x.value,0)/played.length:null;
  return {n,played:played.length,mean,difference:mean===null?null:mean-line};
 });
 return {windows:[5,10,15,20].map(n=>({n,...aggregate(labels.slice(0,n))})),all:aggregate(labels),averages,
  streak:streak?{kind:labels[0],count:streak}:null,rows:sorted.map((x,i)=>({...x,result:labels[i]}))};
}
const api={parse,scopeKey,summarize};
if(typeof module==='object'&&module.exports)module.exports=api;
const d=root?.document,box=d?.getElementById('rp-player-history');
if(!box)return;
const get=x=>box.querySelector(x),notice=get('[data-history-status]'),form=get('form'),file=get('input[type=file]'),select=form.elements.scope;
const filters=['season','opponent','venue'];
let doc=null,frozenCutoff=null;
function options(element,entries,first){
 const opt=(value,label)=>{const x=d.createElement('option');x.value=value;x.textContent=label;return x;};
 element.replaceChildren(...(first?[opt('',first)]:[]),...entries.map(([v,l])=>opt(v,l)));
}
function available(){
 const rows=doc?.rows.filter(x=>scopeKey(x)===select.value)??[];
 for(const k of filters)options(form.elements[k],[...new Set(rows.map(x=>x[k]))].sort().map(x=>[x,x]),'All');
}
const windows=get('[data-history-windows]'),games=get('[data-history-games]');
const setRows=(table,values)=>{
 const body=table.tBodies[0];body.replaceChildren();
 for(const vals of values){
  const tr=d.createElement('tr');
  vals.forEach((v,i)=>{const cell=d.createElement(i?'td':'th');if(!i)cell.scope='row';cell.textContent=String(v);tr.append(cell);});
  body.append(tr);
 }
 table.hidden=values.length===0;
};
const when=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'America/Los_Angeles'});
function render(){
 if(!doc)return;
 try{
  const line=form.elements.line.value.trim();
  if(!line)throw Error('Enter a threshold.');
  const r=summarize(doc.rows,{scope:select.value,line:Number(line),side:form.elements.side.value,
   ...(frozenCutoff?{before:frozenCutoff,strictBefore:true}:{}),
   ...Object.fromEntries(filters.map(k=>[k,form.elements[k].value]))});
  setRows(windows,[...r.windows.map(x=>['L'+x.n,x,r.averages.find(a=>a.n===x.n)]),['All matching',r.all]].map(([n,x,avg])=>[n,x.records,x.hit,x.miss,x.push,x.dnp,x.missing,x.rate===null?'—':(x.rate*100).toFixed(1)+'%',avg?.mean==null?'—':avg.mean.toFixed(2)+' ('+avg.played+')',avg?.difference==null?'—':avg.difference.toFixed(2)]));
  setRows(games,r.rows.slice(0,30).map(x=>[when.format(new Date(x.eventAt)),x.opponent,x.venue,x.segment?.kind==='series'?'Series':x.segment?.mode?x.segment.name+' / '+x.segment.mode:x.segment?.name??'—',x.value??'—',x.result]));
  notice.textContent=(doc.source==='nflverse · 2026 archived games'?'Historical source · ':'Local file · ')+doc.source+' · '+r.all.records+' matching records'+(r.streak?' · '+r.streak.count+' consecutive '+r.streak.kind+(r.streak.count===1?'':'s'):'')+(frozenCutoff?' · available before '+frozenCutoff:'')+'. '+(doc.scopeNote||'Historical counts, not a projection.');
 }catch(e){setRows(windows,[]);setRows(games,[]);notice.textContent=e.message;}
}
let selection=0;
function openPacket(packet,step){
 const result=parse(packet);
 if(step!==selection)return;
 doc=result;
 doc.scopeNote=packet.sourceDigest&&typeof packet.scope==='string'?packet.scope:'';
 const labels=new Map(doc.rows.map(x=>[scopeKey(x),x.sport+' · '+x.player+' ('+x.playerId+') · '+x.market+' · '+x.period+(x.segment?' · '+x.segment.kind+(x.segment.name?' '+x.segment.name:'')+(x.segment.mode?' / '+x.segment.mode:''):'')]));
 options(select,[...labels]);available();form.hidden=false;render();
}
const nflMarkets={passing:'Passing yards',receiving:'Receiving yards',rushing:'Rushing yards',kicking:'Kicking points'};
const frozenFile=get('[data-frozen-file]'),picker=get('[data-frozen-picker]'),offers=get('[data-frozen-select]'),detail=get('[data-frozen-status]');
let trial=null;
function clearTrial(){trial=null;frozenCutoff=null;picker.hidden=true;detail.textContent='';frozenFile.value='';}
async function openMarket(market,offer=null){
 if(!Object.hasOwn(nflMarkets,market))return;
 const step=++selection;
 frozenCutoff=offer?trial.clock:null;
 doc=null;form.hidden=true;setRows(windows,[]);setRows(games,[]);
 notice.textContent='Loading the published NFL history…';
 try{
  const r=await root.fetch('./data/independent-nfl-'+market+'-history.json',{cache:'no-cache'});
  if(!r.ok)throw Error('Published NFL history unavailable.');
  const packet=await r.json();
  if(packet?.source!=='nflverse · 2026 archived games'||!/^[a-f0-9]{64}$/.test(packet.sourceDigest)||!Number.isFinite(at(packet.observedAt))||
   !Array.isArray(packet.rows)||!packet.rows.every(x=>x?.sport==='NFL'&&x.market===nflMarkets[market]&&x.period==='Full game'&&x.availableAt===packet.observedAt))
   throw Error('Published NFL history failed source validation.');
  if(step!==selection)return;
  if(offer){
   if(!trial.sourceDigests.includes(packet.sourceDigest)||at(packet.observedAt)>=at(trial.clock))throw Error('Matching pregame archive unavailable.');
   const key=scopeKey({sport:'NFL',playerId:offer.playerId,market:nflMarkets[market],period:'Full game'});
   if(!packet.rows.some(x=>scopeKey(x)===key))throw Error('No qualifying game history for this player.');
   form.elements.line.value=String(offer.line);form.elements.side.value=offer.side.toLowerCase();
   openPacket(packet,step);select.value=key;available();render();
  }else openPacket(packet,step);
 }catch(e){if(step===selection)notice.textContent=e.message;}
}
for(const button of box.querySelectorAll('[data-history-nfl]'))button.addEventListener('click',()=>{
 clearTrial();openMarket(button.dataset.historyNfl||'passing');
});
function showOffer(){
 const offer=trial.rows[Number(offers.value)];
 detail.textContent='User-observed offer frozen '+trial.clock+' · '+offer.team+' vs '+offer.opponent+' · kickoff '+offer.startAt+'. Injury, expected playing time and exact two-sided price are unverified.';
 openMarket(offer.market,offer);
}
offers.addEventListener('change',showOffer);
frozenFile.addEventListener('change',async()=>{
 const step=++selection;
 const chosen=frozenFile.files[0];picker.hidden=true;trial=null;frozenCutoff=null;detail.textContent='';
 doc=null;form.hidden=true;setRows(windows,[]);setRows(games,[]);notice.textContent='';
 try{
  if(!chosen||chosen.size>MAX_BYTES)throw Error('Choose a frozen file under 2 MB.');
  const x=JSON.parse(await chosen.text());
  if(step!==selection)return;
  if(x.kind!=='independent_nfl_screenshot_trial_v1'||!Number.isFinite(at(x.clock))||
   !Array.isArray(x.sourceDigests)||!x.sourceDigests.every(v=>/^[a-f0-9]{64}$/.test(v))||
   !Array.isArray(x.rows)||!x.rows.length||x.rows.length>500||
   !x.rows.every(o=>o&&Object.hasOwn(nflMarkets,o.market)&&TEXT(o.name)&&TEXT(o.team)&&TEXT(o.opponent)&&
   typeof o.playerId==='string'&&ID.test(o.playerId)&&at(o.startAt)>at(x.clock)&&safeNumber(o.line)&&['Higher','Lower'].includes(o.side)))throw Error('Invalid frozen NFL prop file.');
  trial=x;options(offers,x.rows.map((o,i)=>[String(i),o.name+' · '+o.side+' '+o.line+' '+nflMarkets[o.market]]));
  picker.hidden=false;showOffer();
 }catch(e){if(step===selection)notice.textContent=e.message;}
});
file.addEventListener('change',async()=>{
 clearTrial();
 const step=++selection;
 doc=null;form.hidden=true;setRows(windows,[]);setRows(games,[]);
 try{
  const f=file.files[0];
  if(!f||f.size>MAX_BYTES)throw Error('Choose a JSON file under 2 MB.');
  openPacket(JSON.parse(await f.text()),step);
 }catch(e){if(step===selection)notice.textContent=e instanceof SyntaxError?'The selected file is not valid JSON.':e.message;}
});
select.addEventListener('change',()=>{available();render();});
form.addEventListener('submit',e=>{e.preventDefault();render();});
})(typeof window==='object'?window:null);

