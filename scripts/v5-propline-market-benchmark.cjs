"use strict";
// Separate prospective research comparator, not a fitted model. Market-only
// probabilities are retained alongside the exact archived V5 parent. Existing
// grade reporting recognizes v5_* as developmental and cannot promote them.
const fs=require("node:fs"),{createHash}=require("node:crypto"),C=require("../src/propline-consensus.cjs"),R=require("./read-propline-consensus.cjs"),L=require("./v5-role-workload-pregame.cjs");
const dt=Date.parse,M=60000,sha=b=>createHash("sha256").update(b).digest("hex"),bytes=x=>Buffer.from(JSON.stringify(x)+"\n");
const MODEL="v5_propline_market",CONTROL="v5_propline_parent",PREFIX="morning/challenger-pregame-v1";
const key=x=>JSON.stringify([x.platform,x.offerId,x.asOf,x.sport,x.market,x.tier,x.line,dt(x.startAt)]);
async function run(a,{clock=()=>Date.now()}={}){
 const S=require("./challenger-pregame-snapshot.cjs"),V=require("./v5-pregame-rescore.cjs"),{dayClock}=require("./public-morning-readiness.cjs"),{immutable}=require("./morning-board-identity-join.cjs");
 const start=clock(),at=new Date(start).toISOString(),date=dayClock(start).date;
 if(S.protectedWindow(start))return {status:"protected_window_skip"};
 const docs=await V.readRescores(a,date),parents=L.latestParents(docs,at),offers=L.uniqueOffers(await S.todaysRows(a,date));
 const seen=new Set(docs.filter(d=>d.kind==="restricted_propline_market_benchmark_v1"&&dt(d.readbackAt)<=start).flatMap(d=>d.rows.filter(r=>dt(d.readbackAt)<dt(r.startAt)-15*M).map(key)));
 const summary={},output=new Map();
 for(const sport of ["NBA","NHL","NFL"]){
  if(S.protectedWindow(clock()))break;
  const rows=await R.read(a,sport,at),s=summary[sport]={quotePairs:rows.length,selected:0,matched:0,different:0,maxAbsoluteDifference:0,archived:0};
  for(const p of parents.filter(p=>p.row.sport===sport&&!seen.has(key(p.row)))){
   const row=p.row,o=offers.get(key(row));if(!o||dt(row.startAt)<=clock()+15*M)continue;s.selected++;
   const market=C.forOffer(rows,o,at);if(!market)continue;s.matched++;
   const parent=row.pHigher.v5_pregame,pmarket=market.probabilityHigher,difference=Math.abs(pmarket-parent);
   s.different+=Number(difference>1e-9);s.maxAbsoluteDifference=Math.max(s.maxAbsoluteDifference,difference);
   const entry={platform:row.platform,sport,market:row.market,tier:row.tier,offerId:row.offerId,asOf:row.asOf,startAt:row.startAt,line:row.line,playerId:o.playerId,eventId:o.eventId,
    pHigher:{[MODEL]:pmarket,[CONTROL]:parent},sourceParent:p.doc.key,parentReadbackAt:p.doc.readbackAt,parentRevision:p.doc.revisions.v5_pregame,evidence:market,researchOnly:true,approved:false,calibrated:false};
   const group=output.get(entry.parentRevision)??[];group.push(entry);output.set(entry.parentRevision,group);
  }
 }
 const code=sha(Buffer.concat([__filename,require.resolve("../src/propline-consensus.cjs"),require.resolve("./read-propline-consensus.cjs")].map(f=>fs.readFileSync(f))));
 for(const [parentRevision,entries] of output){
  if(S.protectedWindow(clock()))break;const rows=entries.filter(r=>dt(r.startAt)>clock()+15*M);if(!rows.length)continue;
  const revision=sha(code+parentRevision).slice(0,16),doc=bytes({kind:"restricted_propline_market_benchmark_v1",date,clock:at,completedAt:new Date(clock()).toISOString(),revisions:{[MODEL]:revision,[CONTROL]:revision},researchOnly:true,approved:false,calibrated:false,fit:null,rows});
  const digest=sha(doc),archiveKey=PREFIX+"/"+date+"/propline-market/"+digest+".json";await immutable(a,archiveKey,doc);
  const readbackAt=new Date(clock()).toISOString();let indexed=false;
  for(let i=0;i<500;i++){const k=PREFIX+"/"+date+"/v5-pregame-index/"+i+".json",p=bytes({key:archiveKey,digest,readbackAt});if(await a.putIfAbsent(k,p)){const b=await a.read(k);if(!b||sha(b)!==sha(p))throw Error("market_index_readback");indexed=true;break;}}
  if(!indexed)throw Error("market_index_capacity");
  for(const r of rows)if(dt(readbackAt)<dt(r.startAt)-15*M)summary[r.sport].archived++;
 }
 return {status:"propline_market_benchmark_readback",date,summary,paidRequests:0,fit:null,researchOnly:true};
}
if(require.main===module)run(require("./morning-board-identity-join.cjs").archiveFrom(process.env)).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error("market benchmark failed",/^[a-z_0-9]+$/.test(e?.message??"")?e.message:"unclassified");process.exitCode=1;});
module.exports={run};
