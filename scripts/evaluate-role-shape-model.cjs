"use strict";
// Replays src/role-shape-model.cjs on graded Standard offers (restricted reads; logs counts and rates only, writes nothing).
// Every slate is scored by models fitted only on finals available at that slate's first forecast clock, and the anchor only
// on earlier slates. One row per player, game, market, platform and line, at its earliest archived clock.
const path=require("node:path"),dt=Date.parse,ROOT=path.join(__dirname,"..");
const M=require("../src/role-shape-model.cjs"),D=require("../src/full-context-distribution.cjs"),S=require("../src/model-challenger-evaluation.cjs");
const {clustered}=require("./preview/early-line-edge.cjs");
const ptDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"});
const r4=x=>Math.round(x*1e4)/1e4;
const log=x=>console.log(JSON.stringify(x));
// Earliest clock per prop and line; conflicting outcomes are dropped.
function unique(rows){
 const by=new Map();
 for(const r of rows){const k=JSON.stringify([r.platform,r.sport,r.eventId,r.playerId,r.market,r.line]),o=by.get(k);
  if(o===null)continue;if(o&&o.y!==r.y){by.set(k,null);continue;}if(!o||dt(r.asOf)<dt(o.asOf))by.set(k,r);}
 return [...by.values()].filter(Boolean);
}
function summary(rows,field){
 const xs=rows.filter(r=>Number.isFinite(r[field])),n=xs.length;if(!n)return {n:0};
 const lean=xs.filter(r=>Math.abs(r[field]-0.5)>1e-9),pick=ys=>clustered(ys,r=>Number((r[field]>0.5)===(r.y===1)));
 const conf=lean.length?lean.reduce((s,r)=>s+0.5+Math.abs(r[field]-0.5),0)/lean.length:null,top=[...lean].sort((a,b)=>Math.abs(b[field]-0.5)-Math.abs(a[field]-0.5)).slice(0,Math.ceil(lean.length/5));
 return {n,brier:r4(xs.reduce((s,r)=>s+(r[field]-r.y)**2,0)/n),meanP:r4(xs.reduce((s,r)=>s+r[field],0)/n),higher:r4(xs.reduce((s,r)=>s+r.y,0)/n),claimed:conf&&r4(conf),
  hit:pick(lean),strong:pick(lean.filter(r=>Math.abs(r[field]-0.5)>=0.1)),topFifth:pick(top)};
}
// rows carry {platform,sport,market,playerId,eventId,asOf,startAt,team,opponent,venue,line,y}. finalsAt(sport,iso) returns
// the official finals known at that clock.
function replay(rows,finalsAt){
 const out=[];
 for(const sport of [...new Set(rows.map(r=>r.sport))].sort()){
  const mine=rows.filter(r=>r.sport===sport),seen=[];
  for(const slate of [...new Set(mine.map(r=>r.slate))].sort()){
   const day=mine.filter(r=>r.slate===slate),cut=day.map(r=>r.asOf).sort()[0],finals=finalsAt(sport,cut),idx=S.indexHistory(finals),markets=[...new Set(day.map(r=>r.sport+"|"+r.market))];
   const model=M.fit(finals,{cutMs:dt(cut),markets}),old=D.trainingRows(finals,{cutMs:dt(cut),markets}),oldFit=new Map(markets.map(m=>[m,D.fitMarket(old.rows.get(m)??[])]));
   // The anchor sees only slates whose games were over by this cut.
   const a=M.anchorFit(seen.filter(r=>dt(r.startAt)+6*3600000<dt(cut)));
   const scored=[];
   for(const r0 of day){const r={...r0,asOf:cut},x=M.score(model,r,idx,S.opponentFactor);if(!x)continue;
    const m=oldFit.get(sport+"|"+r.market),f=m&&D.forecastFeatures(r,idx,{opponentFactor:S.opponentFactor(idx,r).factor,teamSeries:old.teamSeries,tKey:old.tKey});
    let v1=null;if(f){const mu=D.predictMean(m,f);v1=S.sides(mu,mu+m.alpha*mu*mu,r.line);}
    scored.push({...r0,p:x.p,mu:x.mu,v1,anchored:a.status==="fitted"?M.anchor(a,x.p):null});}
   seen.push(...scored);out.push(...scored);
   log({phase:"slate",sport,slate,rows:day.length,scored:scored.length,slope:r4(a.b)});
  }
 }
 return out;
}
function report(scored,source){
 const groups=new Map(),add=(k,r)=>(groups.get(k)??groups.set(k,[]).get(k)).push(r);
 for(const r of scored){add(r.sport+"|"+r.platform,r);add(r.sport+"|"+r.platform+"|"+r.market,r);}
 for(const [k,xs] of [...groups].sort((a,b)=>a[0].localeCompare(b[0])))log({source,slice:k,v1:summary(xs,"v1"),role:summary(xs,"p"),anchored:summary(xs,"anchored")});
}
async function main(){
 const now=new Date().toISOString(),sports=(process.env.ROLE_SPORTS||"NFL").split(","),{history}=require("./morning-paper-research.cjs");
 const memo=new Map(),finalsAt=(sport,at)=>{const k=sport+at;if(!memo.has(k)){memo.clear();memo.set(k,history(ROOT,at,{context:true,sport}));}return memo.get(k);};
 const identity=new Map();for(const sport of sports)for(const v of history(ROOT,now,{context:true,sport}))identity.set(JSON.stringify([sport,v.eventId,v.playerId]),{team:v.team,opponent:v.opponent,venue:v.venue??null});
 const withId=r=>({...r,...(identity.get(JSON.stringify([r.sport,String(r.eventId),String(r.playerId)]))??{}),slate:ptDay.format(new Date(r.startAt))});
 if(process.env.ROLE_SOURCE!=="opening"){
  const a=require("./morning-board-identity-join.cjs").archiveFrom(process.env),{rows,sources}=await require("./publish-paper-grade-performance.cjs").load(a,{lookbackDays:45});
  const mine=rows.filter(r=>sports.includes(r.sport)&&(r.tier??"standard")==="standard"&&["higher","lower"].includes(r.outcome)&&["PrizePicks","Underdog"].includes(r.platform)&&(r.period??"full_game")==="full_game")
   .map(r=>withId({platform:r.platform,sport:r.sport,market:r.market,playerId:String(r.playerId),eventId:String(r.eventId),asOf:r.asOf,startAt:r.startAt,line:r.line,y:r.outcome==="higher"?1:0}));
  const u=unique(mine);log({phase:"graded",rows:mine.length,unique:u.length,periods:[...new Set(rows.map(r=>r.period))].slice(0,8),documents:sources.settlementDocuments});
  report(replay(u,finalsAt),"board");
 }
 if(process.env.ROLE_SOURCE!=="board"){
  const E=require("./preview/early-line-edge.cjs");
  const {rows,counts}=await E.load({start:process.env.EDGE_START||"2026-12-13",now:Date.now(),sports});
  const mine=rows.filter(r=>r.tier==="standard"&&r.result!=="push"&&r.sides.higher===1&&r.sides.lower===1&&r.forecastLine===r.line&&dt(r.forecastAt)<dt(r.startAt))
   .map(r=>withId({platform:r.platform,sport:r.sport,market:r.market,playerId:r.player,eventId:r.game,asOf:r.forecastAt,startAt:r.startAt,line:r.line,y:r.result==="higher"?1:0,archivedV1:r.p.v1}));
  const u=unique(mine);log({phase:"opening",rows:mine.length,unique:u.length,counts});
  report(replay(u,finalsAt),"opening");
 }
}
module.exports={unique,summary,replay,report};
if(require.main===module)main().catch(e=>{console.error(JSON.stringify({status:"role_shape_evaluation_failed",reason:String(e?.message??"").replace(/[^A-Za-z0-9 _.:-]/g,"").slice(0,160)}));process.exitCode=1;});
