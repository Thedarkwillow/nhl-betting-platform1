"use strict";
// Read-only preview (not a production job): opening-line vs later-line comparison for the early-line slice.
// Reads morning/early-line-v1 ledgers and forecasts, joins official finals from history(), logs counts and rates only.
// Excludes the 2026-12-14 (Pacific) event doc 0 (first poll after a ~23 h gap) and any afterGapMinutes event.
// The tier is the scored row's tier, never Underdog's lineType: a "balanced" Underdog line can pay a reduced or raised
// multiplier per side, and the 2026-12-22 report counted those priced lines as Standard.
const path=require("node:path"),dt=Date.parse;
const ROOT=path.join(__dirname,"..","..");
const day=(d,n)=>new Date(dt(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
const ptDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
const out=(v,l)=>v>l?"higher":v<l?"lower":"push";
const r4=x=>Math.round(x*1e4)/1e4;
const STRONG=0.1,CARD=5,REPS=2000;

// Mean of f over rows with a 95% interval from resampling whole slates (rows of one night are not independent).
function clustered(rows,f,seed=20261226){
 if(!rows.length)return {n:0,slates:0,mean:null,ci95:null};
 const by=new Map();for(const r of rows){const c=by.get(r.slate)??by.set(r.slate,{s:0,n:0}).get(r.slate);c.s+=f(r);c.n++;}
 const cl=[...by.values()],mean=cl.reduce((t,c)=>t+c.s,0)/rows.length;
 if(cl.length<2)return {n:rows.length,slates:cl.length,mean:r4(mean),ci95:null};
 let st=seed>>>0;const rnd=()=>{st=(st*1664525+1013904223)>>>0;return st/4294967296;},d=[];
 for(let i=0;i<REPS;i++){let s=0,n=0;for(let j=0;j<cl.length;j++){const c=cl[Math.floor(rnd()*cl.length)];s+=c.s;n+=c.n;}d.push(s/n);}
 d.sort((a,b)=>a-b);
 return {n:rows.length,slates:cl.length,mean:r4(mean),ci95:[r4(d[Math.floor(REPS*0.025)]),r4(d[Math.floor(REPS*0.975)-1])]};
}
// The side a model leans to, if that side was offered. mult is the platform's payout multiplier for that side.
function pick(r,model){
 const p=r.p[model];if(!Number.isFinite(p)||p===0.5||r.result==="push")return null;
 const side=p>0.5?"higher":"lower",mult=r.sides[side];
 return Number.isFinite(mult)?{...r,side,mult,strength:Math.abs(p-0.5),hit:Number(side===r.result)}:null;
}
// Hit rate, and hit rate times the payout multiplier: a 0.75x pick must win more often to be worth a 1x pick.
const score=xs=>({hit:clustered(xs,x=>x.hit),payoutAdjusted:clustered(xs,x=>x.hit*x.mult).mean,meanMultiplier:xs.length?r4(xs.reduce((s,x)=>s+x.mult,0)/xs.length):null});
// {slate: [picks, hits]}
const bySlate=xs=>{const o={};for(const x of [...xs].sort((a,b)=>a.slate.localeCompare(b.slate))){const c=o[x.slate]??=[0,0];c[0]++;c[1]+=x.hit;}return o;};
// Up to CARD strongest leans per slate, one per player and one per game. Outcomes never choose a pick.
function card(picks){
 const by=new Map();for(const x of picks)(by.get(x.slate)??by.set(x.slate,[]).get(x.slate)).push(x);
 return [...by.values()].flatMap(xs=>{const games=new Set(),players=new Set(),sel=[];
  for(const x of [...xs].sort((a,b)=>b.strength-a.strength||a.id.localeCompare(b.id))){
   if(sel.length===CARD)break;if(games.has(x.game)||players.has(x.player))continue;games.add(x.game);players.add(x.player);sel.push(x);}
  return sel;});
}
function slice(rows){
 const decided=rows.filter(r=>r.result!=="push"),res={rows:rows.length,higher:clustered(decided,r=>Number(r.result==="higher"))};
 for(const m of ["v1","v4"]){const xs=rows.map(r=>pick(r,m)).filter(Boolean);
  const strong=xs.filter(x=>x.strength>=STRONG),top=card(xs);
  res[m]={all:score(xs),strong:score(strong),card:score(top),strongBySlate:bySlate(strong),cardBySlate:bySlate(top)};}
 // Same side, waited for: V1's opening lean judged at the last pregame line instead of the opening one.
 const both=rows.filter(r=>r.tier==="standard"&&r.moved).map(r=>pick(r,"v1")).filter(x=>x&&x.closeResult!=="push");
 res.v1OnMovedLines={opening:clustered(both,x=>x.hit),last:clustered(both,x=>Number(x.side===x.closeResult)),movedWithLean:clustered(both,x=>Number((x.close>x.line)===(x.side==="higher")))};
 return res;
}
// Slates before `split` were used by the first report; later ones are new data for the same fixed rules.
function report(rows,{split}){
 const groups=new Map(),add=(k,r)=>(groups.get(k)??groups.set(k,[]).get(k)).push(r);
 for(const r of rows){add([r.platform,r.sport,r.tier].join("|"),r);if(r.tier==="standard")add(r.platform+"|all|standard",r);}
 return Object.fromEntries([...groups].sort((a,b)=>a[0].localeCompare(b[0])).map(([k,xs])=>[k,{
  all:slice(xs),first:slice(xs.filter(r=>r.slate<split)),later:slice(xs.filter(r=>r.slate>=split))}]));
}
async function load({start,now}){
 const W=require("../early-line-watch.cjs"),{history}=require("../morning-paper-research.cjs");
 const a=require("../morning-board-identity-join.cjs").archiveFrom(process.env),end=new Date(now).toISOString().slice(0,10);
 const opening=new Map(),famLines=new Map(),line=e=>(famLines.get(e.family)??famLines.set(e.family,[]).get(e.family)).push({at:e.at,line:e.line});
 const counts={eventDocs:0,events:0,excludedGapOffers:0,openingLines:0,joinedForecasts:0,graded:0,noSides:0};
 for(let d=start;d<=end;d=day(d,1))(await W.readEvents(a,d)).forEach((doc,i)=>{counts.eventDocs++;
  for(const e of doc.events??[]){counts.events++;
   if(e.type==="new_offer"){
    if((d==="2026-12-14"&&i===0)||e.afterGapMinutes){counts.excludedGapOffers++;continue;}
    if(e.newFamily)opening.set(JSON.stringify([e.platform,e.sport,e.offerId]),{family:e.family,line:e.line,startAt:e.startAt,
     native:e.platform==="Underdog"?(e.source?.native?.sides??[]).map(s=>[s.side,s.payoutMultiplier]):null});
    line(e);
   }else if(e.type==="line_change"||e.type==="reposted")line(e);
  }});
 counts.openingLines=opening.size;
 const forecasts=new Map();
 for(let d=start;d<=end;d=day(d,1))for(let i=0;i<5000;i++){const x=await W.readJson(a,W.PREFIX+"/"+d+"/scores/index/"+i+".json");if(!x)break;
  for(const r of (await W.readJson(a,x.key))?.rows??[]){const k=JSON.stringify([r.platform,r.sport,r.offerId]);if(opening.has(k)&&r.playerId&&!forecasts.has(k))forecasts.set(k,r);}}
 counts.joinedForecasts=forecasts.size;
 const finals=new Map();
 for(const sport of ["NBA","NHL","NFL"])for(const v of history(ROOT,new Date(now).toISOString(),{sport})){
  const k=JSON.stringify([v.sport,v.market,v.playerId,v.eventId]);finals.set(k,finals.has(k)&&finals.get(k)!==v.value?null:v.value);}
 const rows=[];
 for(const [k,r] of forecasts){const o=opening.get(k),v=finals.get(JSON.stringify([r.sport,r.market,r.playerId,r.eventId]));if(v==null)continue;counts.graded++;
  // PrizePicks alternates are left out: the forecast row does not say which side was offered.
  if(r.platform==="PrizePicks"&&r.tier!=="standard")continue;
  const sides=o.native?Object.fromEntries(o.native.filter(([,m])=>Number.isFinite(m)&&m>0)):{higher:1,lower:1};
  if(!Object.keys(sides).length){counts.noSides++;continue;}
  const last=(famLines.get(o.family)??[]).filter(x=>dt(x.at)<dt(o.startAt)).sort((x,y)=>dt(x.at)-dt(y.at)).at(-1)?.line??o.line;
  rows.push({id:k,platform:r.platform,sport:r.sport,tier:r.tier,market:r.market,player:String(r.playerId),game:String(r.eventId),slate:ptDay.format(new Date(o.startAt)),
   line:o.line,close:last,moved:last!==o.line,result:out(v,o.line),closeResult:out(v,last),p:r.pHigher??{},sides});
 }
 return {rows,counts};
}
async function main(){
 const now=Date.now(),start=process.env.EDGE_START||"2026-12-13",split=process.env.EDGE_SPLIT||"2026-12-22";
 const {rows,counts}=await load({start,now});
 console.log(JSON.stringify({kind:"early_line_edge_preview_v2",at:new Date(now).toISOString(),start,split,counts}));
 for(const [k,v] of Object.entries(report(rows,{split})))console.log(JSON.stringify({slice:k,...v}));
}
module.exports={clustered,pick,card,slice,report};
if(require.main===module)main().catch(e=>{console.error(JSON.stringify({status:"early_line_edge_preview_failed",reason:String(e?.message??"").replace(/[^A-Za-z0-9 _.:-]/g,"").slice(0,160)}));process.exitCode=1;});
