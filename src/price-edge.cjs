"use strict";
// Price-edge research (owner request 2026-12-26): sportsbook consensus against DFS lines, line shopping between
// PrizePicks and Underdog, closing-line value of frozen picks, and which markets move least after opening.
// Pure functions only (no network, no archive). Research: never a qualification input, and no frozen model, forecast or
// gate is read back into scoring. Every price used for a pick was observed at or before the pick's own clock.
const dt=Date.parse,HOUR=3600000;
const r4=x=>x==null||!Number.isFinite(x)?null:Math.round(x*1e4)/1e4;
const median=xs=>{if(!xs.length)return null;const s=[...xs].sort((a,b)=>a-b),i=s.length>>1;return s.length%2?s[i]:(s[i-1]+s[i])/2;};
const group=(xs,f)=>{const m=new Map();for(const x of xs){const k=f(x);if(k==null)continue;(m.get(k)??m.set(k,[]).get(k)).push(x);}return m;};
const ptDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
const slateOf=at=>ptDay.format(new Date(at));
// Fixed before looking at any result. BREAK_EVEN is the 5-pick PrizePicks Flex figure used by the sellable-hit-rate plan.
const RULE={breakEven:0.543,flagAt:0.56,bars:[0.543,0.56,0.58],quoteMaxAgeHours:4,minBooks:2,closeMaxGapMinutes:120,bookCloseMinutes:45,strongLean:0.1};

// --- Turning a price at one line into a price at another -------------------------------------------------------------
// Negative binomial counts with variance = phi * mean. phi comes from official box scores, not from prop results.
const PHI_MIN=1.02;
function share(mean,phi,line){
 // P(over) excluding a push.
 const f=Math.max(phi,PHI_MIN),r=mean/(f-1),q=1-1/f;let p=Math.exp(-r*Math.log(f)),below=0,at=0;
 for(let k=0;k<=line;k++){if(k===line)at=p;else below+=p;p*=(k+r)/(k+1)*q;}
 const over=Math.max(0,1-below-at);return over+below>0?over/(over+below):0.5;
}
const meanMemo=new Map();
function impliedMean(line,p,phi){
 if(!(line>=0)||!(p>0.01&&p<0.99)||!(phi>0))return null;
 const key=line+"|"+Math.round(p*1e4)+"|"+phi;if(meanMemo.has(key))return meanMemo.get(key);
 let lo=0.001,hi=Math.max(4,line*4+4);for(let i=0;i<40;i++){const m=(lo+hi)/2;if(share(m,phi,line)<p)lo=m;else hi=m;}
 const v=(lo+hi)/2;meanMemo.set(key,v);return v;
}
// Pooled within-player-season variance over mean, per sport and market, from games that started before `before`.
const seasonOf=at=>{const d=new Date(at);return d.getUTCFullYear()-(d.getUTCMonth()<6?1:0);};
function dispersion(finals,before,{minGames=10,minPlayers=20}={}){
 const cut=dt(before),out=new Map(),players=new Map(),acc=new Map();
 for(const h of finals){if(!(dt(h.startAt)<cut)||!(h.value>=0))continue;const k=JSON.stringify([h.sport,h.market,h.playerId,seasonOf(h.startAt)]);(players.get(k)??players.set(k,new Map()).get(k)).set(h.eventId,h.value);}
 for(const [k,games] of players){const n=games.size;if(n<minGames)continue;const [s,m]=JSON.parse(k),xs=[...games.values()],mean=xs.reduce((t,x)=>t+x,0)/n;if(!(mean>0))continue;
  const c=acc.get(s+"|"+m)??acc.set(s+"|"+m,{v:0,m:0,n:0}).get(s+"|"+m);c.v+=xs.reduce((t,x)=>t+(x-mean)**2,0)/(n-1);c.m+=mean;c.n++;}
 for(const [k,c] of acc)if(c.n>=minPlayers)out.set(k,Math.max(PHI_MIN,Math.round(c.v/c.m*1e3)/1e3));
 return out;
}

// --- Sportsbook consensus --------------------------------------------------------------------------------------------
const noVig=(o,u)=>{const a=1/o,b=1/u;return a/(a+b);};
// quotes: [{book,line,overPrice,underPrice,observedAt}] of one player, game and market. Per book: the newest read, and in
// it the line closest to the offer. The consensus is the median book, so one odd price cannot make a flag on its own.
function consensus(quotes,line,at,phi,maxAge=RULE.quoteMaxAgeHours*HOUR){
 const t=dt(at),usable=quotes.filter(q=>dt(q.observedAt)<=t&&t-dt(q.observedAt)<=maxAge&&q.overPrice>1&&q.underPrice>1),means=[],lines=[];
 for(const [,qs] of group(usable,q=>q.book)){const newest=Math.max(...qs.map(q=>dt(q.observedAt))),q=qs.filter(x=>dt(x.observedAt)===newest).sort((a,b)=>Math.abs(a.line-line)-Math.abs(b.line-line)||a.line-b.line)[0];
  const m=impliedMean(q.line,noVig(q.overPrice,q.underPrice),phi);if(m!==null){means.push(m);lines.push(q.line);}}
 if(!means.length)return null;
 const ps=means.map(m=>share(m,phi,line)).sort((a,b)=>a-b);
 return {books:means.length,p:median(ps),low:ps[0],high:ps.at(-1),exact:lines.filter(l=>l===line).length,bookLine:median(lines)};
}

// --- One offer, its sides and what each side pays --------------------------------------------------------------------
// Payout multiplier per offered side. PrizePicks Goblins and Demons have no published payout feed, so theirs is null.
function sidesOf(r){
 const sel=r.nativeOffer?.selections;
 if(r.platform==="Underdog")return Array.isArray(sel)?Object.fromEntries(sel.filter(s=>s.payoutMultiplier>0).map(s=>[s.side,s.payoutMultiplier])):{};
 const offered=(r.sides??["Higher","Lower"]).map(s=>String(s).toLowerCase()).filter(s=>s==="higher"||s==="lower");
 return Object.fromEntries(offered.map(s=>[s,r.tier==="standard"?1:null]));
}
const sideP=(p,side)=>side==="higher"?p:1-p;
// Best priced side: win chance times payout multiplier.
function bestSide(p,sides){
 let best=null;for(const [side,mult] of Object.entries(sides)){if(!(mult>0))continue;const v=sideP(p,side)*mult;if(!best||v>best.value)best={side,mult,value:v,p:sideP(p,side)};}
 return best;
}

// --- Rates with slate-clustered intervals ----------------------------------------------------------------------------
function clustered(rows,f,{reps=2000,seed=20261226}={}){
 if(!rows.length)return {n:0,slates:0,mean:null,ci95:null};
 const cl=[...group(rows,r=>r.slate).values()].map(xs=>({s:xs.reduce((t,x)=>t+f(x),0),n:xs.length})),mean=cl.reduce((t,c)=>t+c.s,0)/rows.length;
 if(cl.length<2)return {n:rows.length,slates:cl.length,mean:r4(mean),ci95:null};
 let st=seed>>>0;const rnd=()=>{st=(Math.imul(st,1664525)+1013904223)>>>0;return st/4294967296;},d=[];
 for(let i=0;i<reps;i++){let s=0,n=0;for(let j=0;j<cl.length;j++){const c=cl[Math.floor(rnd()*cl.length)];s+=c.s;n+=c.n;}d.push(s/n);}
 d.sort((a,b)=>a-b);return {n:rows.length,slates:cl.length,mean:r4(mean),ci95:[r4(d[Math.floor(reps*0.025)]),r4(d[Math.floor(reps*0.975)-1])]};
}
// Hit rate always travels with its payout. A pushed pick is left out of both.
function score(picks){
 const xs=picks.filter(x=>x.outcome==="higher"||x.outcome==="lower").map(x=>({...x,hit:Number(x.outcome===x.side)}));
 return {hit:clustered(xs,x=>x.hit),predicted:xs.length?r4(xs.reduce((s,x)=>s+x.p,0)/xs.length):null,
  meanMultiplier:xs.length&&xs.every(x=>x.mult>0)?r4(xs.reduce((s,x)=>s+x.mult,0)/xs.length):null,
  payoutAdjusted:xs.length&&xs.every(x=>x.mult>0)?clustered(xs,x=>x.hit*x.mult):null};
}
const propKey=r=>JSON.stringify([r.sport,r.market,String(r.eventId),String(r.playerId)]);
// Period props share a market name with nothing in the book feeds, so only full-game rows are compared.
const comparable=r=>(!r.period||r.period==="full_game")&&!["fantasyTenths","sacksHalfUnits"].includes(r.market);

// --- 1. Scanner: DFS offers priced against the book consensus --------------------------------------------------------
function price(rows,quotes,phi){
 const q=group(quotes,propKey),counts={offers:0,noQuote:0,noDispersion:0,oneBook:0,priced:0},out=[],unchecked=[];
 for(const r of rows){if(!comparable(r))continue;counts.offers++;
  const f=phi.get(r.sport+"|"+r.market);if(!f){counts.noDispersion++;continue;}
  const c=consensus(q.get(propKey(r))??[],r.line,r.asOf,f);
  if(!c||c.books<RULE.minBooks){counts[c?"oneBook":"noQuote"]++;unchecked.push({...r,slate:slateOf(r.startAt),sidesPaid:sidesOf(r)});continue;}
  counts.priced++;out.push({...r,slate:slateOf(r.startAt),book:c,sidesPaid:sidesOf(r)});}
 return {rows:out,unchecked,counts};
}
// One flag per player, game and market on each platform: the best-valued side of the best-valued line.
function flags(priced,bar=RULE.flagAt){
 const best=new Map();
 for(const r of priced){const b=bestSide(r.book.p,r.sidesPaid);if(!b||b.value<bar)continue;
  const k=r.platform+propKey(r),o=best.get(k);if(!o||b.value>o.value)best.set(k,{...r,...b});}
 return [...best.values()];
}
const tierOf=r=>r.platform==="Underdog"?(Object.values(r.sidesPaid??sidesOf(r)).every(m=>m===1)?"standard":"priced"):r.tier;
function scanReport(priced){
 const out={},cells=[["all",()=>true]];
 for(const p of ["PrizePicks","Underdog"]){cells.push([p,r=>r.platform===p]);for(const s of ["NBA","NHL","NFL"])cells.push([p+"|"+s,r=>r.platform===p&&r.sport===s]);}
 for(const t of ["standard","priced"])cells.push(["Underdog|"+t,r=>r.platform==="Underdog"&&tierOf(r)===t]);
 for(const [k,f] of cells){const xs=priced.filter(f);if(!xs.length)continue;
  out[k]={offers:xs.length,...Object.fromEntries(RULE.bars.map(b=>["value>="+b,score(flags(xs,b))])),
   lineDiffers:score(flags(xs.filter(r=>tierOf(r)==="standard"&&r.book.bookLine!==r.line),0))};}
 // Goblins and Demons: is the consensus price right? Payouts are unknown, so there is no value figure.
 for(const t of ["goblin","demon"]){const xs=priced.filter(r=>r.platform==="PrizePicks"&&r.tier===t&&(r.outcome==="higher"||r.outcome==="lower"));if(!xs.length)continue;
  const bins=group(xs,r=>Math.min(9,Math.floor(r.book.p*10))/10);
  out["PrizePicks|"+t]={offers:xs.length,payout:"unknown",higherByPredicted:[...bins].sort((a,b)=>a[0]-b[0]).map(([b,ys])=>({from:b,predicted:r4(ys.reduce((s,y)=>s+y.book.p,0)/ys.length),...clustered(ys,y=>Number(y.outcome==="higher"))}))};}
 return out;
}

// Offers no sportsbook prices (fewer than two books). Never mixed with book-checked flags. Two weaker estimates:
//   otherPlatform  the other DFS platform's line in the same slot, with Underdog's payout multipliers as its price
//   model          the frozen forecast archived with the offer
// `pool` holds every comparable offer of the same slots, including book-checked ones.
function noBookCheck(unchecked,pool,phi,modelP){
 const by=group(pool,r=>JSON.stringify([slateOf(r.startAt),r.slot,propKey(r)])),out=[];
 for(const r of unchecked){const f=phi.get(r.sport+"|"+r.market);if(!f)continue;let best=null;
  for(const o of by.get(JSON.stringify([slateOf(r.startAt),r.slot,propKey(r)]))??[]){
   if(o.platform===r.platform||Math.abs(dt(o.asOf)-dt(r.asOf))>30*60000)continue;const s=sidesOf(o);if(!(s.higher>0&&s.lower>0))continue;
   const d=Math.abs(o.line-r.line);if(!best||d<best.d)best={d,line:o.line,p:(1/s.higher)/(1/s.higher+1/s.lower)};}
  const m=best?impliedMean(best.line,best.p,f):null,model=modelP(r);
  out.push({...r,other:m===null?null:share(m,f,r.line),model:Number.isFinite(model)?model:null});}
 return out;
}
function noBookReport(rows,priced){
 const as=(xs,k)=>xs.filter(r=>r[k]!==null).map(r=>({...r,book:{p:r[k]}})),out={};
 for(const [k,f] of [["all",()=>true],...["PrizePicks","Underdog"].flatMap(p=>[[p,r=>r.platform===p],...["NBA","NHL","NFL"].map(s=>[p+"|"+s,r=>r.platform===p&&r.sport===s])])]){
  const xs=rows.filter(f),n=priced.filter(f).length;if(!xs.length)continue;
  const both=xs.filter(r=>{const a=r.other===null?null:bestSide(r.other,r.sidesPaid),b=r.model===null?null:bestSide(r.model,r.sidesPaid);return a&&b&&a.side===b.side&&b.value>=RULE.flagAt;});
  out[k]={label:"no book check",offers:xs.length,shareOfOffers:r4(xs.length/(xs.length+n)),withOtherPlatform:xs.filter(r=>r.other!==null).length,
   otherPlatform:score(flags(as(xs,"other"))),modelOnly:score(flags(as(xs,"model"))),bothAgree:score(flags(as(both,"other")))};}
 return out;
}

// --- 2. Line shopping: the same pick on both platforms ---------------------------------------------------------------
// Rows are priced offers from the same morning slot. For each prop and side, compare the best Underdog line with the
// PrizePicks Standard line. Higher wants a lower line, Lower wants a higher one, and Underdog's multiplier counts too.
function shop(rows){
 const out=[];
 for(const [,xs] of group(rows,r=>JSON.stringify([slateOf(r.startAt),r.slot,propKey(r)]))){
  const pp=xs.filter(r=>r.platform==="PrizePicks"&&r.tier==="standard"),ud=xs.filter(r=>r.platform==="Underdog");
  if(pp.length!==1||!ud.length)continue;
  for(const side of ["higher","lower"]){
   const offer=r=>{const mult=(r.sidesPaid??sidesOf(r))[side];return mult>0?{platform:r.platform,line:r.line,mult,side,outcome:r.outcome,slate:slateOf(r.startAt),p:sideP(r.book.p,side),value:sideP(r.book.p,side)*mult}:null;};
   const a=offer(pp[0]),us=ud.map(offer).filter(Boolean).sort((x,y)=>y.value-x.value);if(!a||!us.length)continue;
   const standard=us.find(x=>x.mult===1)??null;
   out.push({sport:pp[0].sport,market:pp[0].market,side,slate:a.slate,prizePicks:a,underdog:us[0],underdogStandard:standard,best:us[0].value>a.value+1e-9?us[0]:a,modelSide:pp[0].modelSide??null});}}
 return out;
}
function shopReport(pairs){
 const cell=xs=>({pickSides:xs.length,sameStandardLine:xs.filter(x=>x.underdogStandard?.line===x.prizePicks.line).length,
  sameValue:xs.filter(x=>Math.abs(x.underdog.value-x.prizePicks.value)<=1e-9).length,betterOnPrizePicks:xs.filter(x=>x.prizePicks.value>x.underdog.value+1e-9).length,betterOnUnderdog:xs.filter(x=>x.best.platform==="Underdog").length,
  prizePicksOnly:score(xs.map(x=>x.prizePicks)).payoutAdjusted,underdogOnly:score(xs.map(x=>x.underdog)).payoutAdjusted,shopped:score(xs.map(x=>x.best)).payoutAdjusted});
 // Both sides of every prop are in here, so an average pick returns about 50% whichever platform it uses. The gain is the
 // difference between the columns, not their level.
 const standardLinesDiffer=x=>x.underdogStandard&&x.underdogStandard.line!==x.prizePicks.line;
 return Object.fromEntries([["all",()=>true],["standardLinesDiffer",standardLinesDiffer],...["NBA","NHL","NFL"].map(s=>[s,x=>x.sport===s])].map(([k,f])=>[k,cell(pairs.filter(f))]).filter(([,c])=>c.pickSides));
}

// --- Line timelines from the early-line ledger -----------------------------------------------------------------------
// events: ledger events oldest first. polls: {"Platform|Sport":[ms,...]} successful reads, ascending.
function timelines(events,polls){
 const offers=new Map();
 for(const e of events){const k=e.platform+"|"+e.offerId,o=offers.get(k);
  if(e.type==="new_offer"){if(o)continue;const [,,player,game,raw,tier]=JSON.parse(e.family);
   offers.set(k,{key:k,platform:e.platform,sport:e.sport,offerId:e.offerId,prop:JSON.stringify([e.platform,e.sport,player,game,raw]),raw,tier,startAt:e.startAt,
    main:e.platform==="PrizePicks"?tier==="standard":tier==="balanced"&&(e.multipliers??[]).length===2&&e.multipliers.every(m=>m===1),
    opening:e.newFamily===true&&!e.afterGapMinutes&&!e.excluded,at:[{t:dt(e.at),line:e.line,on:true}]});continue;}
  if(!o)continue;
  if(e.type==="removed")o.at.push({t:dt(e.at),line:o.at.at(-1).line,on:false});else o.at.push({t:dt(e.at),line:e.line,on:true});}
 const byProp=group([...offers.values()].filter(o=>o.main),o=>o.prop);
 const state=(o,t)=>{let s=null;for(const x of o.at){if(x.t>t)break;s=x;}return s;};
 // Main line of a prop at T. When a line is replaced by a new offer, the newest listed one counts.
 const mainAt=(prop,t)=>{let best=null;for(const o of byProp.get(prop)??[]){const s=state(o,t);if(s?.on&&(!best||s.t>best.t))best=s;}return best?.line??null;};
 // The last successful poll before the start. No close is claimed when the board was not read near the start.
 const lastPoll=(scope,start)=>{const xs=polls[scope]??[];let lo=0,hi=xs.length;while(lo<hi){const m=(lo+hi)>>1;if(xs[m]<start)lo=m+1;else hi=m;}return lo?xs[lo-1]:null;};
 const close=(o,startAt)=>{const start=dt(startAt),t=lastPoll(o.platform+"|"+o.sport,start);
  if(t===null||start-t>RULE.closeMaxGapMinutes*60000)return {status:"no_poll_near_start"};
  const line=mainAt(o.prop,t);if(line===null)return {status:"not_listed_at_close"};return {status:"ok",line,at:t};};
 return {offers,byProp,state,mainAt,close};
}
const SCALE={fantasyTenths:10,sacksHalfUnits:2};

// --- 3. Closing-line value -------------------------------------------------------------------------------------------
// The main line is the platform's middle estimate. A pick has positive value when that estimate moves toward its side
// between the freeze and the last board before the game. clv is the change in the pick's own win chance.
function clv(picks,T,phi){
 const counts={picks:0,notInLedger:0,lineMismatch:0,noMainLine:0,no_poll_near_start:0,not_listed_at_close:0,noDispersion:0,measured:0},out=[];
 for(const r of picks){counts.picks++;
  const o=T.offers.get(r.platform+"|"+r.offerId);if(!o){counts.notInLedger++;continue;}
  const scale=SCALE[r.market]??1,s=T.state(o,dt(r.asOf));if(!s||Math.abs(s.line*scale-r.line)>1e-6){counts.lineMismatch++;continue;}
  const f=phi.get(r.sport+"|"+r.market);if(!f){counts.noDispersion++;continue;}
  const open=o.main?s.line:T.mainAt(o.prop,dt(r.asOf));if(open===null){counts.noMainLine++;continue;}
  const c=T.close(o,r.startAt);if(c.status!=="ok"){counts[c.status]++;continue;}
  const p0=share(impliedMean(open*scale,0.5,f),f,r.line),p1=share(impliedMean(c.line*scale,0.5,f),f,r.line),dir=r.side==="higher"?1:-1;
  counts.measured++;out.push({...r,slate:slateOf(r.startAt),clv:(p1-p0)*dir,move:Math.sign((c.line-open)*dir),closeP:sideP(p1,r.side)});}
 return {rows:out,counts};
}
const rate=(xs,f)=>xs.length?r4(xs.filter(f).length/xs.length):null;
function clvCell(xs){
 const hit=ys=>{const {hit,meanMultiplier,payoutAdjusted}=score(ys);return {hit,meanMultiplier,payoutAdjusted};};
 return {picks:xs.length,movedToward:rate(xs,x=>x.move>0),unchanged:rate(xs,x=>x.move===0),movedAgainst:rate(xs,x=>x.move<0),
  meanClv:clustered(xs,x=>x.clv),all:hit(xs),hitWhenToward:hit(xs.filter(x=>x.move>0)),hitWhenUnchanged:hit(xs.filter(x=>x.move===0)),hitWhenAgainst:hit(xs.filter(x=>x.move<0))};
}
function clvReport(rows){
 const out={};for(const [k,xs] of group(rows.flatMap(r=>[[r.model,r.platform,r.sport,"standard"===tierOf(r)?"standard":"alternate"].join("|")].map(k=>({k,r}))),x=>x.k)){
  const ys=xs.map(x=>x.r),strong=ys.filter(r=>Math.abs(r.p-0.5)>=RULE.strongLean);out[k]={all:clvCell(ys),...(strong.length?{strongLean:clvCell(strong)}:{})};}
 return Object.fromEntries(Object.entries(out).sort((a,b)=>a[0].localeCompare(b[0])));
}

// The stricter check: the pick against sportsbook prices read in the last minutes before the game, when a pick's price is
// hardest to beat. closeValue is the closing win chance times the payout, so it can be read against the break-even rate.
function bookClose(picks,quotes,phi){
 const q=group(quotes,propKey),rows=[];
 for(const r of picks){if(!comparable(r)||!(r.mult>0)||!r.eventId)continue;const qs=q.get(propKey(r)),f=phi.get(r.sport+"|"+r.market);if(!qs||!f)continue;
  const c=consensus(qs,r.line,r.startAt,f,RULE.bookCloseMinutes*60000);if(!c||c.books<RULE.minBooks)continue;
  rows.push({...r,slate:slateOf(r.startAt),closeValue:sideP(c.p,r.side)*r.mult});}
 const out={};for(const [k,xs] of group(rows,r=>[r.model,r.platform,r.sport].join("|")))out[k]={picks:xs.length,closeValue:clustered(xs,x=>x.closeValue),beatBreakEven:rate(xs,x=>x.closeValue>RULE.breakEven),result:score(xs)};
 return out;
}

// --- 4. Soft markets: how much a main line moves between opening and the game ----------------------------------------
function moves(T,now){
 const out=[],counts={openings:0,no_poll_near_start:0,not_listed_at_close:0,measured:0};
 for(const [,os] of T.byProp){const o=os.filter(x=>x.opening).sort((a,b)=>a.at[0].t-b.at[0].t)[0];if(!o||os.some(x=>x.at[0].t<o.at[0].t)||!(dt(o.startAt)<now))continue;counts.openings++;
  const c=T.close(o,o.startAt);if(c.status!=="ok"){counts[c.status]++;continue;}counts.measured++;
  const open=o.at[0],later=os.flatMap(x=>x.at).filter(x=>x.on&&x.t>open.t&&x.t<=c.at&&x.line!==open.line).sort((a,b)=>a.t-b.t)[0];
  out.push({platform:o.platform,sport:o.sport,market:o.raw,slate:slateOf(o.startAt),line:open.line,close:c.line,leadHours:(dt(o.startAt)-open.t)/HOUR,hoursToFirstMove:later?(later.t-open.t)/HOUR:null});}
 return {rows:out,counts};
}
function softReport(rows,{minProps=50}={}){
 const cell=xs=>{const moved=xs.filter(x=>x.close!==x.line),first=moved.map(x=>x.hoursToFirstMove).filter(Number.isFinite);
  return {props:xs.length,slates:new Set(xs.map(x=>x.slate)).size,moved:clustered(xs,x=>Number(x.close!==x.line)),
   medianMoveShareOfLine:r4(median(moved.filter(x=>x.line>0).map(x=>Math.abs(x.close-x.line)/x.line))),movedUp:rate(moved,x=>x.close>x.line),
   medianHoursListed:r4(median(xs.map(x=>x.leadHours))),medianHoursToFirstMove:r4(median(first)),movedWithinOneHour:rate(xs,x=>x.hoursToFirstMove!==null&&x.hoursToFirstMove<=1)};};
 const make=f=>[...group(rows,f)].filter(([,xs])=>xs.length>=minProps).map(([k,xs])=>({slice:k,...cell(xs)})).sort((a,b)=>a.moved.mean-b.moved.mean);
 return {sports:make(x=>x.platform+"|"+x.sport),markets:make(x=>[x.platform,x.sport,x.market].join("|"))};
}
// Esports watch captures ([{at,rows}] of one title, oldest first) -> the same move rows. Captures exist only when a board
// changed, so a prop's last sight before its start is its closing line. The first capture is a baseline, not an opening.
function esportsMoves(title,captures,now){
 const seen=new Map(),base=new Set((captures[0]?.rows??[]).map(r=>r.projectionId)),out=[];
 for(const c of captures)for(const r of c.rows){if((r.tier??"standard")!=="standard"||!Number.isFinite(r.line)||!(dt(c.at)<dt(r.eventStartsAt)))continue;
  const o=seen.get(r.projectionId)??seen.set(r.projectionId,{first:dt(c.at),line:r.line,start:r.eventStartsAt,market:(r.stat??"unknown")+((r.maps??[]).length?" maps "+r.maps.join("-"):""),firstMove:null}).get(r.projectionId);
  if(o.firstMove===null&&r.line!==o.line)o.firstMove=dt(c.at);o.close=r.line;o.start=r.eventStartsAt;}
 for(const [id,o] of seen){if(base.has(id)||!(dt(o.start)<now))continue;
  out.push({platform:"PrizePicks",sport:title,market:o.market,slate:slateOf(o.start),line:o.line,close:o.close,leadHours:(dt(o.start)-o.first)/HOUR,hoursToFirstMove:o.firstMove===null?null:(o.firstMove-o.first)/HOUR});}
 return out;
}
module.exports={RULE,share,impliedMean,dispersion,consensus,sidesOf,bestSide,clustered,score,propKey,tierOf,price,flags,noBookCheck,noBookReport,scanReport,shop,shopReport,timelines,clv,clvReport,bookClose,moves,softReport,esportsMoves,slateOf,group,median};
