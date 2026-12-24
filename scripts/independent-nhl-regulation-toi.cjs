"use strict";
// Regulation-only ice time from complete official shift pages, reconciled to
// independently retained final box totals. No provider quotes or settlement.
const fs=require("node:fs"),path=require("node:path");
const {sha}=require("./morning-board-identity-join.cjs");
const {officialShiftsUrl,validateShiftPages,seconds}=require("../src/nhl-official-period-events.cjs");
const dt=Date.parse,clock=()=>new Date().toISOString(),hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const nativeDir="research/pickfinder-public-identity-v1/nhl-final-stat-facts",outDir="research/independent-traditional-history/nhl-regulation";
const skaters=new Set(["C","L","R","LW","RW","D"]);
function docs(root,rel){
 const dir=path.join(root,rel),out=[];if(!fs.existsSync(dir))return out;
 for(const f of fs.readdirSync(dir).sort()){if(!hash(f.slice(0,-5))||!f.endsWith(".json"))continue;
  const raw=fs.readFileSync(path.join(dir,f));if(sha(raw)!==f.slice(0,-5))throw Error("regulation_archive_digest");
  out.push({digest:f.slice(0,-5),doc:JSON.parse(raw)});
 }return out;
}
function nativeGames(root,at){
 const games=new Map(),bad=new Set();
 for(const {digest,doc:d} of docs(root,nativeDir)){
  if(d.kind!=="nhl_official_recent_final_stats_v1"||!(dt(d.observedAt)<=dt(at)))continue;
  for(const g of d.games??[]){const e=g.event,id=e?.eventId;
   if(!/^\d{4}02\d{4}$/.test(id??"")||e.namespace!=="nhl:official"||e.completed!==true||e.status!=="post"||!hash(g.sourceDigest)||!(dt(e.startAt)<dt(g.observedAt)&&dt(g.observedAt)<=dt(d.observedAt))||e.teams?.length!==2||e.teams[0].abbr===e.teams[1].abbr)continue;
   const old=games.get(id),scope=JSON.stringify([dt(e.startAt),e.teams.map(t=>t.abbr).sort()]);
   if(old&&old.scope!==scope){bad.add(id);continue;}
   const p={...g,nativeDigest:digest,scope};
   if(!old||g.rows.filter(x=>skaters.has(x.listedGamePosition)).length>old.rows.filter(x=>skaters.has(x.listedGamePosition)).length)games.set(id,p);
  }
 }
 return [...games].filter(([id])=>!bad.has(id)).map(([,g])=>g);
}
function reconcile(g,pages){
 const id=Number(g.event.eventId),all=validateShiftPages(pages,id),by=new Map(),bad=new Set(),seen=new Set();
 for(const row of all){
  if(row.typeCode!==517)continue;
  const k=String(row.playerId),start=seconds(row.startTime),end=seconds(row.endTime),d=seconds(row.duration);
  const bound=row.period<=3?1200:300;
  if(row.period>4||start===null||end===null||d===null||d<=0||end-start!==d||end>bound){bad.add(k);continue;}
  const token=JSON.stringify([k,row.period,start,end]);if(seen.has(token)){bad.add(k);continue;}seen.add(token);
  const list=by.get(k)??[];list.push({period:row.period,start,end,team:row.teamAbbrev});by.set(k,list);
 }
 const result=[],nativeIds=new Set();
 for(const p of g.rows??[]){
  if(p.appeared===true&&skaters.has(p.listedGamePosition)){
   const key=String(p.playerId);if(nativeIds.has(key))throw Error("native_duplicate_player");nativeIds.add(key);
  }
 }
 for(const p of g.rows??[]){
  if(p.appeared!==true||!skaters.has(p.listedGamePosition)||bad.has(p.playerId)||!g.event.teams.some(t=>t.abbr===p.team))continue;
  const rows=(by.get(p.playerId)??[]).sort((a,b)=>a.period-b.period||a.start-b.start),total=seconds(p.toi);
  if(!rows.length||rows.some((x,i)=>x.team!==p.team||i>0&&rows[i-1].period===x.period&&rows[i-1].end>x.start))continue;
  const periodSeconds=[1,2,3,4].map(period=>rows.filter(x=>x.period===period).reduce((n,x)=>n+x.end-x.start,0));
  if(!(total>0&&total<=3900)||periodSeconds.reduce((n,x)=>n+x,0)!==total)continue;
  const reg=periodSeconds.slice(0,3).reduce((n,x)=>n+x,0);
  if(reg<=0||reg>3600)continue;
  result.push({playerId:p.playerId,team:p.team,opponent:g.event.teams.find(t=>t.abbr!==p.team).abbr,totalSeconds:total,periodSeconds,regulationSeconds:reg,value:Math.round(reg*100/60)});
 }return result;
}
function save(root,doc){
 const b=Buffer.from(JSON.stringify(doc)+"\n"),h=sha(b),dir=path.join(root,outDir),f=path.join(dir,h+".json");fs.mkdirSync(dir,{recursive:true});
 if(!fs.existsSync(f))fs.writeFileSync(f,b,{flag:"wx"});else if(sha(fs.readFileSync(f))!==h)throw Error("regulation_archive_conflict");return h;
}
function select(games,receipts,at){
 const eligible=games.filter(g=>g.rows.some(p=>skaters.has(p.listedGamePosition))&&!receipts.some(x=>x.doc.eventId===g.event.eventId&&(x.doc.kind==="independent_nhl_regulation_toi_v1"||dt(at)-dt(x.doc.observedAt)<7*86400000)));
 const buckets=new Map();for(const g of eligible.sort((a,b)=>dt(b.event.startAt)-dt(a.event.startAt))){const y=g.event.eventId.slice(0,4),a=buckets.get(y)??[];a.push(g);buckets.set(y,a);}
 const q=[...buckets.values()],out=[];for(let i=0;out.length<8&&q.some(a=>a[i]);i++)for(const a of q)if(a[i]&&out.length<8)out.push(a[i]);return out;
}
async function run(root,{client=fetch,now=clock}={}){
 const at=now(),games=nativeGames(root,at),todo=select(games,docs(root,outDir),at),failures={},paginationDiagnostics={},reports=[];let requests=0,denied=false;
 for(const g of todo){if(denied||requests>=24)break;const id=Number(g.event.eventId),pages=[],sourceDigests=[];let expected=null,loaded=0,detail=null;
  const pagination=reason=>{detail=reason;throw Error("shift_pagination");};
  try{for(let i=0;i<8;i++){
   if(requests>=24)throw Error("request_budget");
   requests++;const res=await client(officialShiftsUrl(id,{start:loaded,limit:500}),{redirect:"error",signal:AbortSignal.timeout(15000)});
   if(!res.ok){if([401,403,429].includes(res.status))denied=true;throw Error("http_"+res.status);}
   const raw=Buffer.from(await res.arrayBuffer());if(raw.length>4000000)throw Error("source_size");
   const p=JSON.parse(raw);
   if(!Number.isSafeInteger(p?.total)||p.total<0||p.total>4000)pagination("source_total_invalid");
   if(!Array.isArray(p.data))pagination("source_data_invalid");
   if(expected!==null&&p.total!==expected)pagination("source_total_changed");
   if(p.total===0&&p.data.length===0)pagination("source_explicit_zero");
   if(!p.data.length)pagination("source_empty_page");
   expected=p.total;loaded+=p.data.length;
   if(loaded>expected)pagination("source_rows_over_total");
   pages.push(p);sourceDigests.push(sha(raw));if(loaded===expected)break;
  }
  if(loaded!==expected)pagination("source_page_cap_incomplete");
  const rows=reconcile(g,pages);if(!rows.length)throw Error("no_reconciled_skater");
  const h=save(root,{kind:"independent_nhl_regulation_toi_v1",eventId:g.event.eventId,startAt:g.event.startAt,observedAt:now(),nativeDigest:g.nativeDigest,boxSourceDigest:g.sourceDigest,sourceDigests,source:"official NHL Stats REST shifts",rows,modelApproved:false,platformSettlementVerified:false});
  reports.push({game:g.event.eventId,rows:rows.length,digest:h});
  }catch(e){const k=/^(http_\d+|shift_pagination|source_size|request_budget|no_reconciled_skater|native_duplicate_player)$/.test(e.message)?e.message:"shift_reconciliation";failures[k]=(failures[k]??0)+1;if(detail)paginationDiagnostics[detail]=(paginationDiagnostics[detail]??0)+1;save(root,{kind:"independent_nhl_regulation_toi_attempt_v1",eventId:g.event.eventId,observedAt:now(),reason:k,...(detail?{paginationReason:detail}:{})});}
 }
 return {kind:"independent_nhl_regulation_toi_report_v1",eligibleGames:games.length,retainedGames:games.length,selectedTargets:todo.length,attempted:reports.length+Object.values(failures).reduce((a,b)=>a+b,0),games:reports.length,rows:reports.reduce((n,x)=>n+x.rows,0),reports,failures,paginationDiagnostics,requests,paidRequests:0,rawSourceRowsPublished:0};
}
function load(root,at){
 const out=[];
 for(const {doc:d} of docs(root,outDir)){
  if(d.kind!=="independent_nhl_regulation_toi_v1"||d.source!=="official NHL Stats REST shifts"||!hash(d.nativeDigest)||!hash(d.boxSourceDigest)||!d.sourceDigests?.length||!d.sourceDigests.every(hash)||!/^\d{4}02\d{4}$/.test(d.eventId)||!(dt(d.startAt)<dt(d.observedAt)&&dt(d.observedAt)<=dt(at)))continue;
  const raw=fs.readFileSync(path.join(root,nativeDir,d.nativeDigest+".json"));if(sha(raw)!==d.nativeDigest)throw Error("regulation_native_digest");
  const n=JSON.parse(raw),g=n.games?.find(x=>x.event?.eventId===d.eventId&&x.event.startAt===d.startAt&&x.sourceDigest===d.boxSourceDigest&&x.event.completed===true&&x.event.status==="post");
  if(n.kind!=="nhl_official_recent_final_stats_v1"||!g||!(dt(g.observedAt)<=dt(n.observedAt)&&dt(n.observedAt)<=dt(d.observedAt)))continue;
  const ids=new Set();for(const p of d.rows??[]){
   if(ids.has(p.playerId))throw Error("regulation_duplicate_player");ids.add(p.playerId);
   const x=g.rows.filter(x=>x.playerId===p.playerId&&x.team===p.team&&x.appeared===true&&skaters.has(x.listedGamePosition));
   if(x.length!==1||!g.event.teams.some(t=>t.abbr===p.team)||g.event.teams.find(t=>t.abbr!==p.team)?.abbr!==p.opponent||!Array.isArray(p.periodSeconds)||p.periodSeconds.length!==4||!p.periodSeconds.every((n,i)=>Number.isSafeInteger(n)&&n>=0&&n<=(i===3?300:1200))||p.periodSeconds.reduce((n,x)=>n+x,0)!==seconds(x[0].toi)||p.totalSeconds!==seconds(x[0].toi)||p.regulationSeconds!==p.periodSeconds.slice(0,3).reduce((n,x)=>n+x,0)||p.regulationSeconds<=0||p.value!==Math.round(p.regulationSeconds*100/60))continue;
   out.push({sport:"NHL",market:"regulationToiHundredths",playerId:p.playerId,eventId:d.eventId,startAt:d.startAt,availableAt:d.observedAt,officialFinal:true,team:p.team,opponent:p.opponent,value:p.value,workload:{unit:"regulation_ice_seconds",value:p.regulationSeconds},period:"regulation",regulationSeconds:p.regulationSeconds});
  }
 }return out;
}
if(require.main===module)run(process.cwd()).then(r=>console.log(JSON.stringify(r))).catch(()=>{console.error("NHL regulation shift history unavailable");process.exitCode=1;});
module.exports={run,reconcile,select,load};
