"use strict";
// Read-only preview (not a production job): opening-line vs later-line comparison for the early-line slice.
// Reads morning/early-line-v1 ledgers and forecasts, joins official finals from history(), logs counts and rates only.
// Excludes the 2026-12-14 (Pacific) event doc 0 (first poll after a ~23 h gap) and any afterGapMinutes event.
const W=require("../early-line-watch.cjs");
const {history}=require("../morning-paper-research.cjs");
const {archiveFrom}=require("../morning-board-identity-join.cjs");
const path=require("node:path"),dt=Date.parse;
const ROOT=path.join(__dirname,"..","..");
const START=process.env.EDGE_START||"2026-12-13";
const day=(d,n)=>new Date(dt(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
const out=(v,l)=>v>l?"higher":v<l?"lower":"push";
const r4=x=>Math.round(x*1e4)/1e4;
function wilson(k,n){if(!n)return null;const z=1.96,p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return [r4(c-h),r4(c+h)];}
async function main(){
 const a=archiveFrom(process.env),now=Date.now(),end=new Date(now).toISOString().slice(0,10);
 const excluded=new Set(),opening=new Map(),famLines=new Map();let docs=0,events=0;
 for(let d=START;d<=end;d=day(d,1)){
  const evs=await W.readEvents(a,d);
  evs.forEach((doc,i)=>{docs++;
   for(const e of doc.events??[]){events++;
    const gap=(d==="2026-12-14"&&i===0)||e.afterGapMinutes;
    const ok=JSON.stringify([e.platform,e.sport,e.offerId]);
    if(e.type==="new_offer"){
     if(gap){excluded.add(ok);continue;}
     if(e.newFamily)opening.set(ok,{family:e.family,line:e.line,at:e.at,startAt:e.startAt,tier:e.tier});
     // every line seen for the family, in time order (new IDs in a family are reposts or extra rungs)
     (famLines.get(e.family)??famLines.set(e.family,[]).get(e.family)).push({at:e.at,line:e.line,offerId:e.offerId});
    }else if(e.type==="line_change"||e.type==="reposted"){
     (famLines.get(e.family)??famLines.set(e.family,[]).get(e.family)).push({at:e.at,line:e.line,offerId:e.offerId});
    }
   }
  });
 }
 // forecasts (opening line) with identity
 const fc=new Map();
 for(let d=START;d<=end;d=day(d,1))for(let i=0;i<5000;i++){const x=await W.readJson(a,W.PREFIX+"/"+d+"/scores/index/"+i+".json");if(!x)break;
  const doc=await W.readJson(a,x.key);for(const r of doc?.rows??[])fc.set(JSON.stringify([r.platform,r.sport,r.offerId]),r);}
 const finals=history(ROOT,new Date(now).toISOString());
 const fin=new Map();for(const v of finals){const k=JSON.stringify([v.sport,v.market,v.playerId,v.eventId]);fin.set(k,fin.has(k)&&fin.get(k)!==v.value?null:v.value);}
 const agg={},add=(k,f)=>{const s=agg[k]??={n:0,moved:0,openHigherHits:0,decided:0,towardOpenHits:0,towardCloseHits:0,towardN:0,modelAgreesMove:0,modelN:0,brier:{},lean:{}};f(s);};
 let joined=0,graded=0;
 for(const [ok,o] of opening){
  const r=fc.get(ok);if(!r||!r.playerId)continue;joined++;
  const v=fin.get(JSON.stringify([r.sport,r.market,r.playerId,r.eventId]));if(v==null)continue;graded++;
  // standard tiers only for movement (alternate ladders add rungs rather than move one line)
  const std=["standard","balanced"].includes(String(o.tier).toLowerCase())||r.tier==="standard";
  const lines=(famLines.get(o.family)??[]).filter(x=>dt(x.at)<dt(o.startAt)).sort((x,y)=>dt(x.at)-dt(y.at));
  const close=std&&lines.length?lines[lines.length-1].line:o.line,moved=std&&close!==o.line;
  const key=[r.platform,r.sport,std?"standard":"alternate"].join("|");
  const res=out(v,o.line);
  add(key,s=>{s.n++;if(res!=="push"){s.decided++;if(res==="higher")s.openHigherHits++;}
   // Model lean side at the opening line (no hindsight): hit rate by lean strength, split by whether the line later moved.
   for(const m of ["v1","v4"]){const p=r.pHigher?.[m];if(!Number.isFinite(p)||p===0.5||res==="push")continue;
    const strength=Math.abs(p-0.5)>=0.1?"strong":"weak";
    for(const b of [m+"|all",m+"|"+strength,m+"|"+(moved?"moved":"unmoved")]){const x=s.lean[b]??={n:0,hits:0};x.n++;if((p>0.5)===(res==="higher"))x.hits++;}}
   for(const [m,p] of Object.entries(r.pHigher??{}))if(res!=="push"){const b=s.brier[m]??={sum:0,n:0};b.sum+=(p-(res==="higher"?1:0))**2;b.n++;}
   if(moved){s.moved++;const up=close>o.line,side=up?"higher":"lower";
    const ro=out(v,o.line),rc=out(v,close);
    if(ro!=="push"&&rc!=="push"){s.towardN++;if(ro===side)s.towardOpenHits++;if(rc===side)s.towardCloseHits++;}
    const p=r.pHigher?.v1;if(Number.isFinite(p)&&p!==0.5){s.modelN++;if((p>0.5)===up)s.modelAgreesMove++;}}});
 }
 const report={kind:"early_line_edge_preview_v1",at:new Date(now).toISOString(),from:START,to:end,eventDocs:docs,events,excludedGapOffers:excluded.size,
  openingLines:opening.size,joinedForecasts:joined,graded,slices:Object.fromEntries(Object.entries(agg).map(([k,s])=>[k,{n:s.n,decided:s.decided,
   openingHigherRate:s.decided?r4(s.openHigherHits/s.decided):null,openingHigherCi95:wilson(s.openHigherHits,s.decided),
   moved:s.moved,movedDecidedBoth:s.towardN,
   moveSideHitAtOpening:s.towardN?r4(s.towardOpenHits/s.towardN):null,moveSideHitAtOpeningCi95:wilson(s.towardOpenHits,s.towardN),
   moveSideHitAtClose:s.towardN?r4(s.towardCloseHits/s.towardN):null,
   v1LeanMatchesLaterMove:s.modelN?r4(s.modelAgreesMove/s.modelN):null,v1LeanN:s.modelN,
   leanHitAtOpening:Object.fromEntries(Object.entries(s.lean).map(([b,x])=>[b,{n:x.n,hit:r4(x.hits/x.n),ci95:wilson(x.hits,x.n)}])),
   brier:Object.fromEntries(Object.entries(s.brier).map(([m,b])=>[m,{n:b.n,brier:r4(b.sum/b.n)}]))}]))};
 console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(JSON.stringify({status:"early_line_edge_preview_failed",reason:String(e?.message??"").replace(/[^A-Za-z0-9 _.:-]/g,"").slice(0,160)}));process.exitCode=1;});
