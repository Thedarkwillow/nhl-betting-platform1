"use strict";
// NBA line-move challenger, date-held-out evaluation (research only; never a qualification input).
// Reads the restricted early-line archive and official finals; writes nothing. Logs counts, rates and weights only.
// LINE_MOVE_TO limits the tested slates, so later ones stay unseen while the inputs are being chosen.
const path=require("node:path"),dt=Date.parse;
const M=require("../src/nba-line-move.cjs");
const ROOT=path.join(__dirname,"..");
const day=(d,n)=>new Date(dt(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);

// NBA ledger events, trimmed to the fields the model reads. The 2026-12-14 first poll followed an unlabelled ~23 h gap.
function trim(e,excluded){
 return {type:e.type,at:e.at,platform:e.platform,offerId:e.offerId,line:e.line,...(e.type==="new_offer"?{family:e.family,newFamily:e.newFamily,afterGapMinutes:e.afterGapMinutes??null,excluded,tier:e.tier,startAt:e.startAt,
  sides:e.platform==="Underdog"?Object.fromEntries((e.source?.native?.sides??[]).filter(s=>s.payoutMultiplier>0).map(s=>[s.side,s.payoutMultiplier])):null}:{})};
}
async function load(a,{start,now}){
 const W=require("./early-line-watch.cjs"),end=new Date(now).toISOString().slice(0,10),events=[],identities=new Map(),dates=[];
 for(let d=start;d<=end;d=day(d,1))dates.push(d);
 // Days are read in parallel and joined in date order, so the result does not depend on which read finishes first.
 const scores=async d=>{const out=[];for(let i=0;i<5000;i++){const x=await W.readJson(a,W.PREFIX+"/"+d+"/scores/index/"+i+".json");if(!x)return out;
  out.push({readyAt:x.readbackAt,rows:((await W.readJson(a,x.key))?.rows??[]).filter(r=>r.sport==="NBA"&&r.playerId)});}return out;};
 const ledger=async d=>(await W.readEvents(a,d)).flatMap((doc,i)=>(doc.events??[]).filter(e=>e.sport==="NBA").map(e=>trim(e,d==="2026-12-14"&&i===0)));
 const [days,scored]=await Promise.all([Promise.all(dates.map(ledger)),Promise.all(dates.map(scores))]);
 for(const xs of days)for(const e of xs)events.push(e);
 for(const {readyAt,rows} of scored.flat())for(const r of rows){const k=r.platform+"|"+r.offerId;
  if(!identities.has(k))identities.set(k,{playerId:String(r.playerId),eventId:String(r.eventId),market:r.market,tier:r.tier,v1:r.pHigher?.v1??null,v4:r.pHigher?.v4??null,readyAt});}
 return {events,identities};
}
const weights=(model,names)=>Object.fromEntries(names.map((n,i)=>[n,Math.round(model.b[i]*1e3)/1e3]));
function report(input,{from=null,to=null}={}){
 const out=[];
 for(const mode of ["drop","scored"]){
  const {rows,counts}=M.buildRows({...input,mode}),usable=rows.filter(r=>r.close!==null&&r.start<input.now),w=M.walkForward(usable,{from,to}),last=w.fits.at(-1);
  out.push({mode,counts,usable:usable.length,slates:[...new Set(usable.map(r=>r.slate))].sort(),tested:w.fits.map(f=>[f.slate,f.trained,f.tested]),
   ...(last?{moveWeights:weights(last.model.move,Object.keys(usable[0].unsigned)),directionWeights:weights(last.model.up,Object.keys(usable[0].signed))}:{})});
  for(const p of ["PrizePicks","Underdog"])out.push({mode,slice:p,...M.evaluate(w.rows.filter(r=>r.platform===p),p)});
  out.push({mode,slice:"both, one per prop",...M.evaluate(M.dedupe(w.rows),null)});
 }
 return out;
}
async function main(){
 const now=Date.now();
 // GitHub can start a scheduled run hours late, so the capture windows are checked here too.
 if(require("./early-line-watch.cjs").protectedWindow(now)){console.log(JSON.stringify({status:"protected_window_skip",paidRequests:0}));return;}
 const a=require("./morning-board-identity-join.cjs").archiveFrom(process.env);
 const {events,identities}=await load(a,{start:"2026-12-13",now});
 const finals=require("./morning-paper-research.cjs").history(ROOT,new Date(now).toISOString(),{context:true,sport:"NBA"});
 console.log(JSON.stringify({kind:"nba_line_move_evaluation_v1",at:new Date(now).toISOString(),rule:M.RULE,from:process.env.LINE_MOVE_FROM||null,to:process.env.LINE_MOVE_TO||null,events:events.length,identities:identities.size,paidRequests:0}));
 for(const x of report({events,identities,finals,now},{from:process.env.LINE_MOVE_FROM||null,to:process.env.LINE_MOVE_TO||null}))console.log(JSON.stringify(x));
}
module.exports={trim,load,report};
if(require.main===module)main().catch(e=>{console.error(JSON.stringify({status:"nba_line_move_evaluation_failed",errorClass:e?.name??null,reason:String(e?.message??"").replace(/[^A-Za-z0-9 _.:-]/g,"").slice(0,160)}));process.exitCode=1;});
