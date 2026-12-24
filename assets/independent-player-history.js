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
  if((x.role!=null||x.roleSource!=null)&&(!TEXT(x.role)||x.role==='All'||!TEXT(x.roleSource)||/pick\s*finder|\boutlier/i.test(x.roleSource)))throw Error('Invalid historical role metadata.');
  const key=JSON.stringify([x.sport,x.playerId,x.market,x.period,x.eventId,segment?.kind??null,segment?.id??null]);
  if(seen.has(key))throw Error('Duplicate event in the same player, market and period scope.');
  seen.add(key);
  return {...(segment?{segment}:{}),sport:x.sport,playerId:x.playerId,player:x.player,market:x.market,period:x.period,eventId:x.eventId,season:x.season,
   opponent:x.opponent,venue:x.venue,eventAt:x.eventAt,role:x.role??null,roleSource:x.roleSource??null,finalAt:x.finalAt??null,availableAt:x.availableAt??null,status:x.status,value:x.value};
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
const contextFields={
 NBA:{availability:['Availability',6],minutes:['Expected minutes',6],rotation:['Rotation or lineup role',6],defense:['Defensive matchup',24]},
 NHL:{availability:['Availability',6],line:['Line or linemates',6],powerPlay:['Power-play role',6],goalie:['Opposing starter',6],shotOpportunity:['Shot opportunity',24]},
 NFL:{availability:['Availability or inactives',6],routes:['Route workload',24],snaps:['Snap workload',24],targets:['Target workload',24],kicking:['Kicking workload',24],opponentTendency:['Opponent tendency',24]},
 esports:{roster:['Roster status',6],mapMode:['Map or mode evidence',6],role:['Role or assignment',24]}
};
const fieldsFor=sport=>contextFields[TRADITIONAL.includes(sport)?sport:'esports'];
function parseContext(doc){
 if(doc?.kind!=='independent_local_pregame_context_v1'||!Array.isArray(doc.rows)||!doc.rows.length||doc.rows.length>500)
  throw Error('Use a pregame context file in the documented format.');
 const seen=new Set();
 return doc.rows.map(x=>{
  if(!x||![...TRADITIONAL,...ESPORTS].includes(x.sport)||typeof x.playerId!=='string'||!ID.test(x.playerId)||
   typeof x.eventId!=='string'||!ID.test(x.eventId)||!TEXT(x.market)||!TEXT(x.period)||!TEXT(x.team)||!TEXT(x.opponent)||x.team===x.opponent||
   !Number.isFinite(at(x.startAt))||!Array.isArray(x.facts)||!x.facts.length||x.facts.length>20)throw Error('Invalid exact event or player scope.');
  const segment=parseSegment(x),scope=scopeKey({...x,segment}),key=JSON.stringify([scope,x.eventId,segment?.id]);
  if(seen.has(key))throw Error('Duplicate pregame event and player scope.');seen.add(key);
  const fields=fieldsFor(x.sport),factKeys=new Set();
  const facts=x.facts.map(f=>{
   if(!f||typeof f.key!=='string'||!Object.hasOwn(fields,f.key)||factKeys.has(f.key)||!TEXT(f.source)||
    /pick\s*finder|\boutlier(?:\.bet)?\b/i.test(f.source)||!TEXT(f.value)||!Number.isFinite(at(f.observedAt))||
    !Number.isFinite(at(f.availableAt))||at(f.observedAt)>at(f.availableAt)||at(f.availableAt)>=at(x.startAt))
    throw Error('Invalid pregame context field, source or evidence clock.');
   if(f.key==='minutes'&&(!/^\d{1,2}(?:\.\d{1,2})?$/.test(f.value)||Number(f.value)>70))
    throw Error('Expected minutes must be a numeric estimate between 0 and 70.');
   factKeys.add(f.key);return {key:f.key,source:f.source,value:f.value,observedAt:f.observedAt,availableAt:f.availableAt};
  });
  return {sport:x.sport,scope,eventId:x.eventId,segment,team:x.team,opponent:x.opponent,startAt:x.startAt,facts};
 });
}
function contextAt(event,sport,before,{frozen=false}={}){
 const asOf=at(before);
 const byKey=new Map((event?.facts??[]).map(f=>[f.key,f]));
 return Object.entries(fieldsFor(sport)).map(([key,[label,hours]])=>{
  const f=byKey.get(key),missing={label,status:'Missing',value:null};
  if(!f)return missing;
  if(!Number.isFinite(asOf))return {...missing,status:'Unknown cutoff'};
  if(asOf>=at(event.startAt))return {...missing,status:'Event started'};
  if(at(f.availableAt)>asOf||(frozen&&at(f.availableAt)===asOf))return {...missing,status:'Not available at cutoff'};
  if(asOf-at(f.observedAt)>hours*3600000)return {...missing,status:'Stale'};
  return {label,status:'Current at cutoff · unverified import',value:f.value,source:f.source,observedAt:f.observedAt};
 });
}
function matchup(rows,config,opponent){
 if(!opponent)return [];
 const sample=summarize(rows,{...config,opponent:'',venue:config.venue??''}).rows;
 const aggregate=(label,a)=>{
  const played=a.filter(x=>x.status==='played'),hit=a.filter(x=>x.result==='hit').length,miss=a.filter(x=>x.result==='miss').length;
  return {label,records:a.length,played:played.length,hit,miss,rate:hit+miss?hit/(hit+miss):null,
   average:played.length?played.reduce((n,x)=>n+x.value,0)/played.length:null};
 };
 return [aggregate('Against '+opponent,sample.filter(x=>x.opponent===opponent)),aggregate('Other known opponents',sample.filter(x=>x.opponent!==opponent&&!/^unknown$|^n\/a$|^—$/i.test(x.opponent)))];
}
const nflMarkets={passing:'Passing yards',receiving:'Receiving yards',rushing:'Rushing yards',kicking:'Kicking points'};
function nflHistoryPath(market,frozen){
 if(!Object.hasOwn(nflMarkets,market)||typeof frozen!=='boolean')throw Error('Unknown NFL history mode.');
 return './data/independent-nfl-'+market+(frozen?'':'-current')+'-history.json';
}
function verifyNflHistory(packet,market,{trial=null,now=new Date().toISOString()}={}){
 if(!Object.hasOwn(nflMarkets,market)||packet?.source!=='nflverse · 2026 archived games'||!/^[a-f0-9]{64}$/.test(packet.sourceDigest)||!Number.isFinite(at(packet.observedAt))||
    !Array.isArray(packet.rows)||!packet.rows.every(x=>x?.sport==='NFL'&&x.market===nflMarkets[market]&&x.period==='Full game'&&x.availableAt===packet.observedAt))
    throw Error('Published NFL history failed source validation.');
 if(trial){
   if(!Array.isArray(trial.sourceDigests)||!trial.sourceDigests.includes(packet.sourceDigest)||!Number.isFinite(at(trial.clock))||at(packet.observedAt)>=at(trial.clock)||packet.publicationMode==='current_archive')
    throw Error('Matching pregame archive unavailable.');
 }else{
   const elapsed=at(now)-at(packet.observedAt);
   if(packet.publicationMode!=='current_archive'||!Number.isFinite(elapsed)||elapsed<0||elapsed>48*3600000)
    throw Error('Current NFL history unavailable or stale.');
 }
 return parse(packet);
}
const api={parse,scopeKey,summarize,matchup,parseContext,contextAt,nflHistoryPath,verifyNflHistory};
if(typeof module==='object'&&module.exports)module.exports=api;
const d=root?.document,box=d?.getElementById('rp-player-history');
if(!box)return;
const get=x=>box.querySelector(x),notice=get('[data-history-status]'),form=get('form'),file=get('input[type=file]'),select=form.elements.scope;
const dossier=root.independentPropDetail,detailPanel=get("[data-prop-detail]");
const filters=['season','opponent','venue'];
let doc=null,frozenCutoff=null,contextRows=[],contextRequest=0;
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
const contextFile=get('[data-rp-context-file]'),contextStatus=get('[data-rp-context-status]'),contextPick=get('[data-rp-context-event]'),
 contextTable=get('[data-rp-context-table]'),matchupTable=get('[data-rp-opponent-table]');
function clearTables(){
 for(const table of [windows,games,contextTable,matchupTable,...(detailPanel?.querySelectorAll('table')??[])])setRows(table,[]);
 for(const k of ['caption','fair','support','defense-status','chart'])get('[data-prop-'+k+']')?.replaceChildren();
}
function matchupUI(config){
 const [sport]=JSON.parse(select.value),old=contextPick.value;
 const frozenOffer=frozenCutoff?trial?.rows[Number(offers.value)]:null;
 const found=contextRows.filter(x=>x.scope===select.value&&(!frozenOffer||
  (x.team===frozenOffer.team&&x.opponent===frozenOffer.opponent&&at(x.startAt)===at(frozenOffer.startAt))));
 const eligible=frozenOffer&&found.length!==1?[]:found;
 const key=x=>JSON.stringify([x.eventId,x.segment?.id??null]);
 options(contextPick,eligible.map(x=>[key(x),x.team+' vs '+x.opponent+' · '+x.startAt]),'No context event selected');
 if(eligible.some(x=>key(x)===old))contextPick.value=old;
 else if(eligible.length===1)contextPick.value=key(eligible[0]);
 contextPick.disabled=eligible.length===0;
 const ev=eligible.find(x=>key(x)===contextPick.value);
 const opp=frozenOffer?.opponent||ev?.opponent||config.opponent;
 setRows(matchupTable,matchup(doc.rows,config,opp).map(x=>[x.label,x.records,x.played,x.hit,x.miss,
  x.average==null?'—':x.average.toFixed(2),x.rate==null?'—':(100*x.rate).toFixed(1)+'%']));
 setRows(contextTable,contextAt(ev,sport,config.before,{frozen:config.strictBefore}).map(x=>[x.label,x.status,x.value??'—',x.source??'—',x.observedAt??'—']));
}
contextFile.addEventListener('change',async()=>{
 const token=++contextRequest;contextRows=[];
 try{
  const f=contextFile.files[0];if(!f||f.size>MAX_BYTES)throw Error('Choose a pregame context JSON file under 2 MB.');
  const data=parseContext(JSON.parse(await f.text()));
  if(token!==contextRequest)return;
  contextRows=data;contextStatus.textContent=data.length+' local event/player scopes loaded. Source labels are not independently verified.';
 }catch(e){if(token!==contextRequest)return;contextStatus.textContent=e.message;}
 render();
});
contextPick.addEventListener('change',render);
const when=new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeZone:'America/Los_Angeles'});
function render(){
 if(!doc)return;
 try{
  const line=form.elements.line.value.trim();
  if(!line)throw Error('Enter a threshold.');
  const config={scope:select.value,line:Number(line),side:form.elements.side.value,
   before:frozenCutoff||new Date().toISOString(),strictBefore:!!frozenCutoff,
   ...Object.fromEntries(filters.map(k=>[k,form.elements[k].value]))};
  const r=summarize(doc.rows,config);
  matchupUI(config);
  if(dossier&&detailPanel)renderPropDetail(config,r);
  setRows(windows,[...r.windows.map(x=>['L'+x.n,x,r.averages.find(a=>a.n===x.n)]),['All matching',r.all]].map(([n,x,avg])=>[n,x.records,x.hit,x.miss,x.push,x.dnp,x.missing,x.rate===null?'—':(x.rate*100).toFixed(1)+'%',avg?.mean==null?'—':avg.mean.toFixed(2)+' ('+avg.played+')',avg?.difference==null?'—':avg.difference.toFixed(2)]));
  setRows(games,r.rows.slice(0,30).map(x=>[when.format(new Date(x.eventAt)),x.opponent,x.venue,x.segment?.kind==='series'?'Series':x.segment?.mode?x.segment.name+' / '+x.segment.mode:x.segment?.name??'—',x.value??'—',x.result]));
  notice.textContent=((doc.hostedNflReceptions||doc.source==='nflverse · 2026 archived games')?'Historical source · ':'Local file · ')+doc.source+' · '+r.all.records+' matching records'+(r.streak?' · '+r.streak.count+' consecutive '+r.streak.kind+(r.streak.count===1?'':'s'):'')+(frozenCutoff?' · available before '+frozenCutoff:'')+'. '+(doc.scopeNote||'Historical counts, not a projection.');
 }catch(e){clearTables();notice.textContent=e.message;}
}
let nflPacket=null,nflBookRows=[],bookSequence=0;
const detailFmt=x=>typeof x==='number'&&Number.isFinite(x)?x.toFixed(2):'—';
const percent=x=>typeof x==='number'&&Number.isFinite(x)?(100*x).toFixed(1)+'%':'—';
const openNfl=get('[data-prop-load-nfl]'),nflPeriod=get('[data-prop-period]'),defRole=get('[data-prop-defense-role]');
const bookFile=get('[data-prop-book-file]'),bookName=get('[data-prop-book]'),bookVariant=get('[data-prop-variant]'),bookEvent=get('[data-prop-book-event]');
function renderPropDetail(config,r){
 const [sport,playerId,market,period,kind,name,mode]=JSON.parse(config.scope);
 const opp=trial?.rows?.[Number(offers.value)]?.opponent||get('[data-prop-defense-team]').value||config.opponent;
 const all=get('[data-prop-detail-caption]');
 const scope={sport,playerId,market,period,...(kind?{segment:{kind,name,mode,id:get('[data-prop-book-segment]').value}}:{})};
 const book=bookName.value.trim(),variant=bookVariant.value.trim();
 const b=dossier.bookView(nflBookRows,r.rows,scope,{before:config.before,side:config.side,book,variant,eventId:bookEvent.value.trim(),line:config.line});
 const sample=b.outcomes.slice(0,10),played=sample.filter(x=>x.status==='played'),vsClose=played.filter(x=>x.closeResult);
 const decisions=vsClose.filter(x=>x.closeResult!=='Push'),hits=decisions.filter(x=>x.closeResult==='Hit').length;
 all.textContent=sport+' · '+market+' · '+period+' · '+config.side+' '+config.line+' · L10 mean '+detailFmt(dossier.average(played.map(x=>x.value)))+
  ' · median '+detailFmt(dossier.median(played.map(x=>x.value)))+' · vs recorded close '+(decisions.length?hits+'/'+decisions.length:'unavailable')+
  ' · '+vsClose.length+'/'+played.length+' matched closes · avg matched close '+detailFmt(dossier.average(vsClose.map(x=>x.closeLine)));
 const splits=get('[data-prop-history-splits]');
 const rec=summarize(doc.rows,{...config,season:'',opponent:'',venue:''}).rows;
 const group=(label,a)=>{const played=a.filter(x=>x.status==='played'),dec=played.filter(x=>x.result==='hit'||x.result==='miss');
  const hits=dec.filter(x=>x.result==='hit').length;
  return [label,played.length,hits,dec.length,percent(dec.length?hits/dec.length:null)];
 };
 setRows(splits,[(opp?group('H2H · '+opp,rec.filter(x=>x.opponent===(opp==='JAC'?'JAX':opp))):null),
  ...[...new Set(rec.map(x=>x.season))].sort().reverse().slice(0,4).map(season=>group(season,rec.filter(x=>x.season===season)))].filter(Boolean));
 const summary=get('[data-prop-chart]');summary.replaceChildren();
 const cap=Math.max(1,Math.abs(config.line),...played.map(x=>Math.abs(x.value)));
 for(const x of [...played].reverse()){
  const row=d.createElement('li'),v=d.createElement('meter'),label=d.createElement('span');
  v.min=-cap;v.max=cap;v.value=x.value;
  label.textContent=when.format(new Date(x.eventAt))+' · '+x.value+' · '+dossier.grade(x.value,config.line,config.side)+
    (x.closeResult?' · vs close '+x.closeLine+' '+x.closeResult:'');
  v.setAttribute('aria-label',label.textContent);row.append(v,label);summary.append(row);
 }
 setRows(get('[data-prop-movement]'),b.movements.map(x=>[x.observedAt,x.book,x.line,x.odds]));
 const fair=get('[data-prop-fair]');
 fair.textContent=b.fair?'Local paired exact-line quote · proportional no-vig Higher '+percent(b.fair.higher)+
  ' · vig '+percent(b.fair.overround)+'. Not a model probability or pick’em payout.':'Fair price unavailable unless both sides share the exact scope, threshold, fresh clock and receipt. No public bet %, payout or Kelly estimate is inferred.';
 const note=get('[data-prop-defense-status]');
 const eligible=sport==='NFL'&&market==='Receptions'&&doc.hostedNflReceptions===true;
 const filters={opponent:opp,period,before:config.before,role:defRole.value};
 const refs=eligible&&opp?dossier.roles.map(role=>dossier.defense(nflPacket,{...filters,role})).filter(Boolean):[];
 const generic=!eligible&&opp?dossier.localRoleDefense(doc.rows,scope,{...filters,season:config.season}):[];
 const usage=eligible?dossier.receivingContext(nflPacket,{...filters,playerId}):null;
 note.textContent=generic.length?'Imported role comparisons per appearance. Target player excluded. No team-game rank inferred.':!eligible?'Defense-by-role source unavailable for this market in this view. No different period, position or map substituted.':
   !opp?'Choose a defense above to show overall and position splits.':'Compare fully classified game samples. Rank 1 allows the fewest. A rank requires five qualifying games per defense across all 32 teams.';
 setRows(get('[data-prop-defense]'),[...refs.map(x=>[x.role,x.period,x.games,detailFmt(x.average)+' / game',x.rank??'—',x.teamsRankable+'/32']),
  ...generic.map(x=>[x.role,x.period,x.games,detailFmt(x.target)+' / appearance','—',x.referenceGames+' other games · '+detailFmt(x.reference)+' / appearance'])]);
 setRows(get('[data-prop-allowed]'),usage?.results.filter(x=>defRole.value==='All'||x.role===defRole.value).slice(0,30)
  .map(x=>[x.player,x.role??'Unverified',x.team,when.format(new Date(x.at)),x.result,x.targets,'—','—'])??[]);
 const support=get('[data-prop-support]');
 support.textContent=usage?usage.team+(usage.role?' · historical '+usage.role:'')+' · last '+usage.games+' matched player games · '+detailFmt(usage.targetsPerGame)+' targets/game · '+detailFmt(usage.receptionsPerGame)+
   ' receptions/game · '+percent(usage.catchRate)+' catch rate · '+percent(usage.targetShare)+' target share · '+percent(usage.redZoneShare)+
   ' red-zone target share. In '+usage.seasonTeamGames+' matched team games: '+usage.pass+' dropbacks (incl. sacks and scrambles), '+usage.rush+
   ' designed runs, '+percent(usage.passRate)+' pass rate vs '+percent(usage.leaguePassRate)+' across matched league samples. Historic routes and injury-driven changes not verified.':
   'No connected supporting-stat feed for this scope. Use the game-day context panel for timestamped local reports.';
 setRows(get('[data-prop-distribution]'),usage?.distribution.map(x=>[x.name,x.t,percent(x.share),x.rz,percent(x.redZoneShare)])??[]);
 setRows(get('[data-prop-zones]'),usage&&opp?Object.entries(usage.playerZone).map(([z,[t,c]])=>{
  const [ot,oc]=usage.oppZone[z];return [z.replace('_',' '),t,percent(usage.targetCount>0?t/usage.targetCount:null),percent(t?c/t:null),ot,percent(ot?oc/ot:null)];
 }):[]);
}
async function openNflDetail(){
 clearTrial();const step=++selection,period=nflPeriod.value;
 doc=null;form.hidden=true;clearTables();notice.textContent='Loading independently reconciled NFL receptions…';
 try{
  if(!nflPacket){
   const response=await root.fetch('./data/independent-nfl-receptions-detail.json',{cache:'no-cache'});
   if(!response.ok)throw Error('The published NFL receptions packet is unavailable.');
   const raw=await response.text();
   if(raw.length>5e6)throw Error('NFL receptions packet exceeds the supported size.');
   nflPacket=JSON.parse(raw);
  }
  if(step!==selection)return;
  openPacket(dossier.nflRows(nflPacket,period),step,null,true);
 }catch(e){if(step===selection)notice.textContent=e.message;}
}
if(dossier&&detailPanel){
 openNfl.addEventListener('click',openNflDetail);
 nflPeriod.addEventListener('change',openNflDetail);
 for(const field of [defRole,get('[data-prop-defense-team]'),bookName,bookVariant,bookEvent,get('[data-prop-book-segment]')])field.addEventListener('change',render);
 bookFile.addEventListener('change',async()=>{
  const n=++bookSequence,status=get('[data-prop-book-status]');nflBookRows=[];
  try{
   const f=bookFile.files[0];if(!f||f.size>MAX_BYTES)throw Error('Choose a quote-archive JSON file under 2 MB.');
   const b=JSON.parse(await f.text());if(n!==bookSequence)return;
   if(b?.kind!=='independent_local_book_history_v1'||!Array.isArray(b.rows)||b.rows.length>5000)throw Error('Invalid quote archive.');
   nflBookRows=b.rows;status.textContent=b.rows.length+' imported rows. Local evidence only. The site does not authenticate historical close labels.';
  }catch(e){if(n!==bookSequence)return;status.textContent=e.message;}
  render();
 });
}
let selection=0;
function openPacket(packet,step,initialScope=null,hostedNflReceptions=false){
 const result=parse(packet);
 if(step!==selection)return;
 doc={...result,hostedNflReceptions};
 doc.scopeNote=packet.sourceDigest&&typeof packet.scope==='string'?packet.scope:'';
 if(packet.publicationMode==='current_archive')doc.scopeNote+=' Historical source observed '+packet.observedAt+'; not a current participation check.';
 const labels=new Map(doc.rows.map(x=>[scopeKey(x),x.sport+' · '+x.player+' ('+x.playerId+') · '+x.market+' · '+x.period+(x.segment?' · '+x.segment.kind+(x.segment.name?' '+x.segment.name:'')+(x.segment.mode?' / '+x.segment.mode:''):'')]));
 options(select,[...labels]);
 if(initialScope)select.value=initialScope;
 const defensePick=get('[data-prop-defense-team]');
 if(defensePick){
  const teams=(hostedNflReceptions?
   [...new Set(nflPacket.defenseRows.map(x=>x[1]))]:[...new Set(result.rows.map(x=>x.opponent))]).sort();
  const prev=defensePick.value;options(defensePick,teams.map(x=>[x,x]),'Use game filter or select a defense');
  if(prev&&teams.includes(prev))defensePick.value=prev;
 }
 select.disabled=!!initialScope;available();form.hidden=false;render();
}
const frozenFile=get('[data-frozen-file]'),picker=get('[data-frozen-picker]'),offers=get('[data-frozen-select]'),detail=get('[data-frozen-status]');
let trial=null;
function clearTrial(){trial=null;frozenCutoff=null;picker.hidden=true;detail.textContent='';frozenFile.value='';}
async function openMarket(market,offer=null){
 if(!Object.hasOwn(nflMarkets,market))return;
 const step=++selection;
 frozenCutoff=offer?trial.clock:null;
 doc=null;form.hidden=true;clearTables();
 notice.textContent='Loading the published NFL history…';
 try{
  const r=await root.fetch(nflHistoryPath(market,!!offer),{cache:'no-cache'});
  if(!r.ok)throw Error('Published NFL history unavailable.');
  const packet=await r.json();
  if(step!==selection)return;
  verifyNflHistory(packet,market,{trial:offer?trial:null});
  if(offer){
   const key=scopeKey({sport:'NFL',playerId:offer.playerId,market:nflMarkets[market],period:'Full game'});
   if(!packet.rows.some(x=>scopeKey(x)===key))throw Error('No qualifying game history for this player.');
   form.elements.line.value=String(offer.line);form.elements.side.value=offer.side.toLowerCase();
   openPacket(packet,step,key);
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
 doc=null;form.hidden=true;clearTables();notice.textContent='';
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
 doc=null;form.hidden=true;clearTables();
 try{
  const f=file.files[0];
  if(!f||f.size>MAX_BYTES)throw Error('Choose a JSON file under 2 MB.');
  openPacket(JSON.parse(await f.text()),step);
 }catch(e){if(step===selection)notice.textContent=e instanceof SyntaxError?'The selected file is not valid JSON.':e.message;}
});
select.addEventListener('change',()=>{available();render();});
form.addEventListener('submit',e=>{e.preventDefault();render();});
})(typeof window==='object'?window:null);

