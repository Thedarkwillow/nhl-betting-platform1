"use strict";
// NBA line-move challenger (research): from an opening Standard line, will the line move before tip-off, and which way?
// Pure functions only (no network, no archive). Never a qualification input; frozen models and forecasts are not touched.
//
// Every input is read as of a decision clock T: ledger events with at<=T and official finals with availableAt<=T.
// Two small ridge logistic models are fitted on games that had already started before T:
//   move       P(line moves before the game)      unsigned inputs (sizes, market, time to the game)
//   direction  P(it moves up | it moves)           signed inputs (positive = the line looks too low)
// signal = P(move) * (2*P(up|move)-1). One more coefficient turns the signal into P(Higher at the opening line).
const dt=Date.parse,HOUR=3600000;
const MARKETS=["points","rebounds","assists","threePointersMade","blocks","steals","turnovers","pra","pr","pa","ra"];
const PARTS={pra:["points","rebounds","assists"],pr:["points","rebounds"],pa:["points","assists"],ra:["rebounds","assists"]};
// Per-pick break-even hit rates at full payout (docs/development-reports/2026-12-26-sellable-hit-rate-plan.md).
const BREAK_EVEN={PrizePicks:{power2:0.577,power3:0.55,power4:0.562,power5:0.549,power6:0.547,flex2:0.618,flex3:0.577,flex4:0.55,flex5:0.543,flex6:0.542},
 Underdog:{standard2:0.535,standard3:0.536,standard4:0.537,standard5:0.549,standard6:0.553,flex3:0.554,flex4:0.556,flex5:0.547,flex6:0.538}};
const RULE={minHit:0.543,topShare:0.2,minTrainSlates:3,minTrainRows:300,ridge:10};
const sigmoid=x=>1/(1+Math.exp(-x)),logit=p=>Math.log(p/(1-p)),clip=(x,a,b)=>Math.min(b,Math.max(a,x));
const mean=xs=>xs.length?xs.reduce((s,x)=>s+x,0)/xs.length:null;
const ptDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
const slateOf=at=>ptDay.format(new Date(at));
const scaleOf=line=>Math.sqrt(Math.max(line,0)+0.5);

// Ledger events (oldest first) -> one timeline per offer. Offers seen after a polling gap are kept as context but are
// never opening lines, because nobody knows when they really appeared.
function offersFrom(events){
 const offers=new Map();
 for(const e of events){
  const k=e.platform+"|"+e.offerId;
  if(e.type==="new_offer"){
   if(offers.has(k))continue;
   const [,,player,game,raw]=JSON.parse(e.family);
   offers.set(k,{key:k,platform:e.platform,offerId:e.offerId,family:e.family,group:JSON.stringify([e.platform,player,game,raw]),player:String(player),game:String(game),raw,tier:e.tier,
    startAt:e.startAt,firstAt:e.at,opening:e.newFamily===true&&!e.afterGapMinutes&&!e.excluded,sides:e.sides??null,line:[{t:dt(e.at),line:e.line,on:true}]});
   continue;
  }
  const o=offers.get(k);if(!o)continue;
  const prev=o.line.at(-1);
  if(e.type==="line_change")o.line.push({t:dt(e.at),line:e.line,on:true});
  else if(e.type==="reposted")o.line.push({t:dt(e.at),line:e.line,on:true});
  else if(e.type==="removed")o.line.push({t:dt(e.at),line:prev.line,on:false});
 }
 return offers;
}
// The offer's state at T, or null when it was not listed yet.
function stateAt(o,t){let s=null;for(const x of o.line){if(x.t>t)break;s=x;}return s;}
// Last line of a family before the game starts (a replacement offer continues its family).
function closing(family,startAt){
 let best=null;const end=dt(startAt);
 for(const o of family)for(const x of o.line)if(x.t<end&&(!best||x.t>=best.t)&&x.on)best=x;
 return best?.line??null;
}
const group=(xs,f)=>{const m=new Map();for(const x of xs){const k=f(x);if(k==null)continue;(m.get(k)??m.set(k,[]).get(k)).push(x);}return m;};

// Official finals index: newest first, one value per game, conflicting values dropped.
function historyIndex(finals){
 const by=new Map();
 for(const h of finals){
  const k=h.market+"|"+h.playerId,m=by.get(k)??by.set(k,new Map()).get(k),old=m.get(h.eventId);
  if(old===undefined)m.set(h.eventId,{...h,s:dt(h.startAt),a:dt(h.availableAt)});
  else if(old&&old.value!==h.value)m.set(h.eventId,null);
  else if(old&&dt(h.availableAt)<old.a)old.a=dt(h.availableAt);
 }
 const out=new Map();for(const [k,m] of by)out.set(k,[...m.values()].filter(Boolean).sort((x,y)=>y.s-x.s));
 return {list:out,value:(market,player,event)=>{const v=by.get(market+"|"+player)?.get(event);return v?v.value:null;}};
}
const prior=(H,market,player,event,t,n)=>{const out=[];for(const h of H.list.get(market+"|"+player)??[]){if(h.eventId===event||h.a>t||h.s>=t)continue;out.push(h);if(out.length===n)break;}return out;};

// identities: "platform|offerId" -> {playerId,eventId,market,tier,v1,v4,readyAt}. mode "drop" decides when the offer is
// first seen; mode "scored" decides when the frozen forecasts were archived, and only if the opening line still stood.
function buildRows({events,identities,finals,mode="drop"}){
 const offers=offersFrom(events),H=historyIndex(finals),families=group(offers.values(),o=>o.family),counts={opening:0,noIdentity:0,notStandard:0,lineGone:0,shortHistory:0,rows:0};
 const idOf=new Map();for(const o of offers.values()){const id=identities.get(o.key);if(id){o.id=id;idOf.set(o.group,id);}}
 for(const o of offers.values())o.id??=idOf.get(o.group)??null;
 const byProp=group(offers.values(),o=>o.id&&[o.platform,o.id.playerId,o.id.eventId,o.id.market].join("|"));
 const byGroup=group(offers.values(),o=>o.group),byEvent=group(offers.values(),o=>o.id?.eventId);
 const teams=new Map(),teamAt=(p,t)=>{const k=p+"|"+slateOf(t);if(!teams.has(k))teams.set(k,prior(H,"points",p,null,t,1)[0]?.team??null);return teams.get(k);};
 const standard=o=>o.tier==="standard"||o.platform==="Underdog";
 // The most central active line of a prop at T: Standard first, then the Underdog line whose two payouts are closest.
 const lineOf=(platform,player,event,market,t)=>{let best=null;
  for(const o of byProp.get([platform,player,event,market].join("|"))??[]){if(!standard(o))continue;const s=stateAt(o,t);if(!s?.on)continue;
   const h=o.sides?.higher,l=o.sides?.lower,skew=h>0&&l>0?logit((1/h)/(1/h+1/l)):o.platform==="PrizePicks"?0:null;if(skew===null)continue;
   if(!best||Math.abs(skew)<Math.abs(best.skew))best={line:s.line,skew};}
  return best;};
 // Closing lines of this player's earlier games, newest first.
 const closes=group([...families.values()].filter(f=>f[0].id&&standard(f[0])).map(f=>({f,o:f[0],line:closing(f,f[0].startAt),t:dt(f[0].startAt)})),x=>[x.o.platform,x.o.id.playerId,x.o.id.market].join("|"));
 const moves=new Map();for(const [ev,os] of byEvent)moves.set(ev,os.filter(standard).flatMap(o=>o.line.flatMap((x,i)=>i&&x.line!==o.line[i-1].line?[{t:x.t,up:x.line>o.line[i-1].line,player:o.id.playerId,family:o.family}]:[])));
 const rows=[];
 for(const o of offers.values()){
  if(!o.opening)continue;counts.opening++;
  const id=identities.get(o.key);if(!id){counts.noIdentity++;continue;}
  if(id.tier!=="standard"||!MARKETS.includes(id.market)||(o.platform==="Underdog"&&!(o.sides?.higher===1&&o.sides?.lower===1))){counts.notStandard++;continue;}
  const t=mode==="drop"?dt(o.firstAt):dt(id.readyAt),line=o.line[0].line,now=stateAt(o,t),start=dt(o.startAt);
  if(!(t<start)||!now?.on||now.line!==line){counts.lineGone++;continue;}
  const last=prior(H,id.market,id.playerId,id.eventId,t,20);if(last.length<7){counts.shortHistory++;continue;}
  const sc=scaleOf(line),z=x=>x==null?0:clip((x-line)/sc,-3,3),v=last.map(h=>h.value);
  const other=lineOf(o.platform==="PrizePicks"?"Underdog":"PrizePicks",id.playerId,id.eventId,id.market,t);
  let below=null,above=null;
  for(const x of byGroup.get(o.group)??[]){if(x.tier!=="goblin"&&x.tier!=="demon")continue;const s=stateAt(x,t);if(!s?.on)continue;
   if(s.line<line&&(below===null||s.line>below))below=s.line;if(s.line>line&&(above===null||s.line<above))above=s.line;}
  const own=m=>lineOf(o.platform,id.playerId,id.eventId,m,t)?.line??null,implied=[];
  if(PARTS[id.market]){const p=PARTS[id.market].map(own);if(p.every(x=>x!==null))implied.push(p.reduce((s,x)=>s+x,0));}
  for(const [c,parts] of Object.entries(PARTS)){if(!parts.includes(id.market))continue;const total=own(c),rest=parts.filter(p=>p!==id.market).map(own);
   if(total!==null&&rest.every(x=>x!==null))implied.push(total-rest.reduce((s,x)=>s+x,0));}
  const prev=(closes.get([o.platform,id.playerId,id.market].join("|"))??[]).filter(x=>x.t<t&&x.line!==null).sort((a,b)=>b.t-a.t)[0]?.line??null;
  const team=teamAt(id.playerId,t),recent=(moves.get(id.eventId)??[]).filter(x=>x.t<=t&&x.family!==o.family);
  const net=xs=>{const up=xs.filter(x=>x.up).length;return (2*up-xs.length)/(xs.length+2);};
  const mine=recent.filter(x=>x.player===id.playerId),mates=team?recent.filter(x=>x.player!==id.playerId&&teamAt(x.player,t)===team):[];
  const mins=last.map(h=>h.workload?.value).filter(Number.isFinite);
  const signed={otherLine:z(other?.line),otherSkew:clip(other?.skew??0,-1.5,1.5),ladder:below!==null&&above!==null?z((below+above)/2):0,combo:z(mean(implied)),
   mean10:z(mean(v.slice(0,10))),median20:z([...v].sort((a,b)=>a-b)[Math.floor(v.length/2)]),form:clip((mean(v.slice(0,5))-mean(v))/sc,-3,3),
   minutes:mins.length>=7?clip((mean(mins.slice(0,3))-mean(mins))/6,-3,3):0,prevClose:z(prev),playerMoves:net(mine),mateMoves:net(mates)};
  if(mode==="scored"){signed.v1=Number.isFinite(id.v1)?logit(clip(id.v1,0.02,0.98)):0;signed.v4=Number.isFinite(id.v4)?logit(clip(id.v4,0.02,0.98)):0;}
  const unsigned={...Object.fromEntries(Object.entries(signed).map(([k,x])=>["abs_"+k,Math.abs(x)])),hours:Math.log(1+(start-t)/HOUR),scale:sc,
   hasOther:Number(!!other),hasPrev:Number(prev!==null),hasCombo:Number(implied.length>0),playerActivity:Math.log(1+mine.length),mateActivity:Math.log(1+mates.length),
   underdog:Number(o.platform==="Underdog"),...Object.fromEntries(MARKETS.slice(1).map(m=>["m_"+m,Number(id.market===m)]))};
  const close=closing(families.get(o.family),o.startAt),final=H.value(id.market,id.playerId,id.eventId);
  rows.push({key:o.key,platform:o.platform,prop:[id.playerId,id.eventId,id.market].join("|"),market:id.market,event:id.eventId,slate:slateOf(o.startAt),t,start,line,close,
   move:Math.sign(close-line),result:final===null?null:Math.sign(final-line),v1:id.v1??null,signed,unsigned});
 }
 counts.rows=rows.length;return {rows,counts};
}

// Ridge logistic regression by Newton steps on standardized inputs. signed models have no centring and no intercept, so
// mirroring every input mirrors the forecast.
function fitLogistic(X,y,{ridge=RULE.ridge,signed=false}={}){
 const n=X.length,k=X[0].length,mu=[],sd=[];
 for(let j=0;j<k;j++){const m=signed?0:X.reduce((s,x)=>s+x[j],0)/n;mu.push(m);const v=X.reduce((s,x)=>s+(x[j]-m)**2,0)/n;sd.push(v>1e-12?Math.sqrt(v):0);}
 const Z=X.map(x=>{const z=x.map((v,j)=>sd[j]?(v-mu[j])/sd[j]:0);if(!signed)z.push(1);return z;}),d=k+(signed?0:1);let b=Array(d).fill(0);
 for(let it=0;it<30;it++){
  const g=Array(d).fill(0),h=Array.from({length:d},()=>Array(d).fill(0));
  for(let i=0;i<n;i++){const z=Z[i];let s=0;for(let j=0;j<d;j++)s+=b[j]*z[j];const p=sigmoid(s),w=Math.max(p*(1-p),1e-6),e=y[i]-p;
   for(let j=0;j<d;j++){g[j]+=e*z[j];for(let l=0;l<=j;l++)h[j][l]+=w*z[j]*z[l];}}
  for(let j=0;j<d;j++){for(let l=0;l<j;l++)h[l][j]=h[j][l];const r=j<k?ridge:1e-6;h[j][j]+=r;g[j]-=r*b[j];}
  const step=solve(h,g);b=b.map((v,j)=>v+step[j]);if(Math.max(...step.map(Math.abs))<1e-7)break;
 }
 const eta=x=>{let s=signed?0:b[k];for(let j=0;j<k;j++)if(sd[j])s+=b[j]*(x[j]-mu[j])/sd[j];return s;};
 return {b,eta,p:x=>sigmoid(eta(x))};
}
function solve(A,b){
 const n=b.length,M=A.map((r,i)=>[...r,b[i]]);
 for(let i=0;i<n;i++){let p=i;for(let r=i+1;r<n;r++)if(Math.abs(M[r][i])>Math.abs(M[p][i]))p=r;[M[i],M[p]]=[M[p],M[i]];
  for(let r=i+1;r<n;r++){const f=M[r][i]/M[i][i];if(f)for(let c=i;c<=n;c++)M[r][c]-=f*M[i][c];}}
 const x=Array(n);for(let i=n-1;i>=0;i--){let s=M[i][n];for(let c=i+1;c<n;c++)s-=M[i][c]*x[c];x[i]=s/M[i][i];}return x;
}
const vec=o=>Object.values(o);
function fitSignal(train){
 const moved=train.filter(r=>r.move!==0);if(moved.length<50||moved.length===train.length)return null;
 const move=fitLogistic(train.map(r=>vec(r.unsigned)),train.map(r=>Number(r.move!==0))),up=fitLogistic(moved.map(r=>vec(r.signed)),moved.map(r=>Number(r.move>0)),{signed:true});
 return {move,up,predict:r=>{const pm=move.p(vec(r.unsigned)),pu=up.p(vec(r.signed));return {pMove:pm,pUp:pu,signal:pm*(2*pu-1)};}};
}
// The payout step is fitted on signals from slates the signal model did not see (leave one slate out inside training).
function fit(train){
 const model=fitSignal(train);if(!model)return null;
 const cross=[];for(const s of new Set(train.map(r=>r.slate))){const m=fitSignal(train.filter(r=>r.slate!==s));if(m)for(const r of train)if(r.slate===s)cross.push({r,signal:m.predict(r).signal});}
 const done=cross.filter(x=>x.r.result);if(done.length<100)return null;
 const h=fitLogistic(done.map(x=>[x.signal]),done.map(x=>Number(x.r.result>0)),{signed:true,ridge:1}),abs=cross.map(x=>Math.abs(x.signal)).sort((a,b)=>a-b);
 const cut=abs[Math.floor(abs.length*(1-RULE.topShare))];
 return {...model,cut,predict:r=>{const s=model.predict(r);return {...s,pHigher:h.p([s.signal])};}};
}
// Each slate is forecast by models fitted only on games that started before that decision day's first decision.
function walkForward(rows,{from=null,to=null}={}){
 const out=[],fits=[];
 for(const [k,test] of [...group(rows,r=>r.slate+"|"+slateOf(r.t))].sort((a,b)=>a[0].localeCompare(b[0]))){
  const slate=k.slice(0,10);if((from&&slate<from)||(to&&slate>to))continue;
  const first=Math.min(...test.map(r=>r.t)),train=rows.filter(r=>r.start<first&&r.slate<slate);
  if(new Set(train.map(r=>r.slate)).size<RULE.minTrainSlates||train.length<RULE.minTrainRows)continue;
  // Results become usable only once official finals could be out; games that started under 12 hours earlier have none.
  const m=fit(train.map(r=>first-r.start<12*HOUR?{...r,result:null}:r));if(!m)continue;
  for(const r of test)out.push({...r,...m.predict(r),cut:m.cut});fits.push({slate,trained:train.length,tested:test.length,model:m});
 }
 return {rows:out,fits};
}

function clustered(rows,f,{reps=2000,seed=20261226}={}){
 if(!rows.length)return {n:0,slates:0,mean:null,ci95:null};
 const by=new Map();for(const r of rows){const c=by.get(r.slate)??by.set(r.slate,{s:0,n:0}).get(r.slate);c.s+=f(r);c.n++;}
 const cl=[...by.values()],r4=x=>Math.round(x*1e4)/1e4,m=cl.reduce((t,c)=>t+c.s,0)/rows.length;
 if(cl.length<2)return {n:rows.length,slates:cl.length,mean:r4(m),ci95:null};
 let st=seed>>>0;const rnd=()=>{st=(st*1664525+1013904223)>>>0;return st/4294967296;},d=[];
 for(let i=0;i<reps;i++){let s=0,n=0;for(let j=0;j<cl.length;j++){const c=cl[Math.floor(rnd()*cl.length)];s+=c.s;n+=c.n;}d.push(s/n);}
 d.sort((a,b)=>a-b);return {n:rows.length,slates:cl.length,mean:r4(m),ci95:[r4(d[Math.floor(reps*0.025)]),r4(d[Math.floor(reps*0.975)-1])]};
}
function auc(rows,score,label){
 const xs=rows.map(r=>[score(r),label(r)]).sort((a,b)=>a[0]-b[0]);let pos=0,neg=0,sum=0;
 for(let i=0;i<xs.length;){let j=i;while(j<xs.length&&xs[j][0]===xs[i][0])j++;const rank=(i+j+1)/2;for(;i<j;i++)if(xs[i][1]){pos++;sum+=rank;}else neg++;}
 return pos&&neg?Math.round((sum-pos*(pos+1)/2)/(pos*neg)*1e4)/1e4:null;
}
const sideHit=(xs,side)=>clustered(xs.filter(r=>r.result&&side(r)),r=>Number(Math.sign(side(r))===r.result));
function breakEven(hit,platform){
 return Object.fromEntries(Object.entries(BREAK_EVEN[platform]).map(([k,b])=>[k,{need:b,margin:hit.mean===null?null:Math.round((hit.mean-b)*1e4)/1e4,proven:!!hit.ci95&&hit.ci95[0]>b}]));
}
function evaluate(rows,platform){
 const moved=rows.filter(r=>r.move),decided=rows.filter(r=>r.result),y=r=>Number(r.result>0),lean=r=>Math.sign(r.signal);
 const rule=rows.filter(r=>Math.max(r.pHigher,1-r.pHigher)>=RULE.minHit),top=rows.filter(r=>Math.abs(r.signal)>=r.cut),v1=decided.filter(r=>Number.isFinite(r.v1));
 const brier=(xs,p)=>clustered(xs,r=>(p(r)-y(r))**2).mean;
 const pickSet=xs=>{const hit=sideHit(xs,lean);return {picks:xs.length,hit,moved:clustered(xs,r=>Number(r.move!==0)).mean,movedOurWay:clustered(xs.filter(r=>r.move),r=>Number(r.move===lean(r))).mean,
  breakEven:platform?breakEven(hit,platform):undefined};};
 return {rows:rows.length,slates:new Set(rows.map(r=>r.slate)).size,
  move:{share:clustered(rows,r=>Number(r.move!==0)).mean,auc:auc(rows,r=>r.pMove,r=>r.move!==0)},
  direction:{upShare:clustered(moved,r=>Number(r.move>0)).mean,auc:auc(moved,r=>r.pUp,r=>r.move>0),model:clustered(moved,r=>Number(r.move===lean(r))),
   v1:clustered(moved.filter(r=>Number.isFinite(r.v1)&&r.v1!==0.5),r=>Number(Math.sign(r.v1-0.5)===r.move))},
  // Hindsight only: what a perfect direction forecast would have hit on lines that moved.
  ceiling:sideHit(moved,r=>r.move),
  // The same hindsight figure, split by whether the model had called the move: is the value in the moves it can see?
  ceilingCalled:sideHit(moved.filter(r=>r.move===lean(r)),r=>r.move),ceilingMissed:sideHit(moved.filter(r=>r.move!==lean(r)),r=>r.move),
  hit:{all:sideHit(rows,lean),alwaysLower:sideHit(rows,()=>-1),v1:sideHit(rows,r=>Number.isFinite(r.v1)?r.v1-0.5:0),rule:pickSet(rule),top:pickSet(top)},
  brier:{model:brier(v1,r=>r.pHigher),neutral:brier(v1,()=>0.5),v1:brier(v1,r=>r.v1),modelMinusNeutral:clustered(v1,r=>(r.pHigher-y(r))**2-0.25),modelMinusV1:clustered(v1,r=>(r.pHigher-y(r))**2-(r.v1-y(r))**2)}};
}
// The same prop on both platforms counts once, using PrizePicks.
function dedupe(rows){const pp=new Set(rows.filter(r=>r.platform==="PrizePicks").map(r=>r.prop));return rows.filter(r=>r.platform==="PrizePicks"||!pp.has(r.prop));}
module.exports={MARKETS,BREAK_EVEN,RULE,slateOf,offersFrom,stateAt,closing,historyIndex,buildRows,fitLogistic,fit,walkForward,clustered,auc,evaluate,dedupe};
