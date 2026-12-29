"use strict";
// Price-edge evaluation (research only; never a qualification input): sportsbook consensus against DFS lines, line
// shopping, closing-line value and soft markets. No provider request and no paid usage. The log holds counts and rates,
// never a player, game, offer, book or price. With "archive" it also keeps the day's report, and the flags on games that
// have not started, in restricted storage: written once per Pacific day, so a flag can never be changed after its game.
const fs=require("node:fs"),path=require("node:path"),dt=Date.parse;
const X=require("../src/price-edge.cjs");
const ROOT=path.join(__dirname,".."),SPORTS=["NBA","NHL","NFL"],KIND="public_price_edge_research_v1",PREFIX="morning/price-edge-v1";
const LEDGER_START="2026-12-13",LEDGER_DAYS=30,LOOKBACK=21,MAX_INDEX=20000;
const day=(d,n)=>new Date(dt(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
const days=(a,b)=>{const out=[];for(let d=a;d<=b;d=day(d,1))out.push(d);return out;};
async function pool(xs,n,f){const out=new Array(xs.length);let i=0;await Promise.all(Array.from({length:Math.min(n,xs.length)},async()=>{while(i<xs.length){const j=i++;out[j]=await f(xs[j]);}}));return out;}
// Numbered archive documents from `first` until the first missing one, read a few at a time and returned in order.
async function series(read,first,{chunk=12}={}){const out=[];for(let i=first;i<MAX_INDEX;i+=chunk){const xs=await Promise.all(Array.from({length:chunk},(_,j)=>read(i+j))),end=xs.findIndex(x=>!x);out.push(...(end<0?xs:xs.slice(0,end)));if(end>=0)break;}return out;}
const pH=p=>{const h=Number(p?.higher),l=Number(p?.lower);return h+l>0?h/(h+l):null;};

// Ledger events trimmed to what the timelines read. The 2026-12-14 first poll followed an unlabelled ~23 h gap.
function ledger(base,docsByDay){
 const events=[],polls={},poll=(scope,at)=>(polls[scope]??=[]).push(dt(at));
 const seeded=(o,at)=>events.push({type:"new_offer",at,platform:o.platform,sport:o.sport,offerId:o.offerId,family:o.family,line:o.line,startAt:o.startAt,newFamily:false,excluded:true,multipliers:null});
 for(const o of Object.values(base?.state?.offers??{}))seeded(o,base.at);
 for(const [date,docs] of docsByDay)docs.forEach((d,i)=>{
  for(const s of d.okScopes??[])poll(s,d.at);
  for(const o of d.seededOffers??[])seeded(o,d.at);
  for(const e of d.events??[])events.push({type:e.type,at:e.at,platform:e.platform,sport:e.sport,offerId:e.offerId,line:e.line,...(e.type==="new_offer"?{family:e.family,newFamily:e.newFamily,
   afterGapMinutes:e.afterGapMinutes??null,excluded:date==="2026-12-14"&&i===0,startAt:e.startAt,multipliers:e.platform==="Underdog"?(e.source?.native?.sides??[]).map(s=>s.payoutMultiplier):null}:{})});
 });
 return {events,polls};
}
// The side a forecast takes, if the platform offered it.
function pick(r,p,model){
 if(!Number.isFinite(p)||p===0.5)return null;const side=p>0.5?"higher":"lower",paid=X.sidesOf(r);
 return Object.hasOwn(paid,side)?{model,platform:r.platform,sport:r.sport,market:r.market,tier:r.tier,offerId:r.offerId,eventId:r.eventId,playerId:r.playerId,period:r.period,asOf:r.asOf,startAt:r.startAt,line:r.line,side,p:side==="higher"?p:1-p,mult:paid[side],sidesPaid:paid,outcome:r.outcome}:null;
}
const offerClock=r=>JSON.stringify([r.platform,r.sport,String(r.offerId),dt(r.asOf)]);
// Every frozen pick once per model and offer, at its first freeze.
function firstPicks(xs){const by=new Map();for(const x of xs){if(!x)continue;const k=JSON.stringify([x.model,x.platform,x.sport,String(x.offerId)]),o=by.get(k);if(!o||dt(x.asOf)<dt(o.asOf))by.set(k,x);}return [...by.values()];}
// Earliest freeze of each offer and line, so a prop frozen at 6 and 9 AM is judged once.
function firstRows(rows){const by=new Map();for(const r of rows){const k=JSON.stringify([r.platform,r.sport,String(r.offerId),r.line]),o=by.get(k);if(!o||dt(r.asOf)<dt(o.asOf))by.set(k,r);}return [...by.values()];}

// Flags on offers whose games start at least 15 minutes from now. Book-checked and "no book check" flags stay apart.
function openFlags(rows,quotes,phi,now){
 const open=firstRows(rows.filter(r=>r.outcome==="pending"&&SPORTS.includes(r.sport)&&dt(r.startAt)>now+900000)),p=X.price(open,quotes,phi);
 const keep=(check,xs)=>xs.map(r=>({check,platform:r.platform,sport:r.sport,market:r.market,eventId:r.eventId,playerId:r.playerId,offerId:r.offerId,tier:r.tier,line:r.line,asOf:r.asOf,startAt:r.startAt,side:r.side,p:r.p,mult:r.mult,value:r.value,books:check==="sportsbooks"?r.book.books:0}));
 const other=X.noBookCheck(p.unchecked,open,phi,()=>null).filter(r=>r.other!==null).map(r=>({...r,book:{p:r.other}}));
 return {offers:open.length,flags:[...keep("sportsbooks",X.flags(p.rows)),...keep("no_book_check_other_platform",X.flags(other))]};
}
async function loadQuotes(a,dates,clocks){
 const P=require("./sportsbook-precapture-prices.cjs"),D=require("./report-sportsbook-discrepancy.cjs"),R=require("./read-propline-consensus.cjs"),docs=[],counts={preCaptureDocs:0,backupDocs:0,propLineClocks:clocks.length,propLineClocksWithRows:0};
 for(const d of dates){const x=await P.readDate(a,d).catch(()=>[]);counts.preCaptureDocs+=x.length;docs.push(...x);}
 // The SportsGameOdds backup archive (claim V5 REMAINING-CONTEXT-GAPS) has the same document shape. Read only.
 if(fs.existsSync(path.join(__dirname,"sportsbook-backup-prices.cjs"))){const B=require("./sportsbook-backup-prices.cjs");for(const d of dates){const x=await B.readDate(a,d).catch(()=>[]);counts.backupDocs+=x.length;docs.push(...x);}}
 const {quotes}=await D.resolve(a,docs);counts.resolvedQuotes=quotes.length;
 const prop=await pool(clocks,6,c=>R.read(a,c.sport,c.at).catch(()=>[]));
 for(const rows of prop){if(rows.length)counts.propLineClocksWithRows++;for(const q of rows)quotes.push({sport:q.sport,market:q.market,eventId:q.eventId,playerId:q.playerId,book:q.book,line:q.line,overPrice:q.higherDecimal,underPrice:q.lowerDecimal,observedAt:q.retainedAt});}
 counts.quotes=quotes.length;return {quotes,counts};
}
async function run(a,{now=Date.now(),log=()=>{}}={}){
 const W=require("./early-line-watch.cjs"),{load}=require("./publish-paper-grade-performance.cjs"),{readSnapshots}=require("./challenger-pregame-snapshot.cjs"),{history}=require("./morning-paper-research.cjs");
 const at=new Date(now).toISOString(),today=X.slateOf(now),from=day(today,-LOOKBACK),sources={};
 const finals=history(ROOT,at,{}),phi=X.dispersion(finals,from+"T08:00:00Z");sources.finals=finals.length;sources.dispersionMarkets=phi.size;log("finals");
 // Quotes before grades: their identity cache is released first.
 const clocks=new Map();
 const ledgerFrom=[LEDGER_START,day(today,-LEDGER_DAYS)].sort().at(-1),ledgerDays=days(ledgerFrom,today),base=await W.readJson(a,W.baseKey(ledgerFrom)),docsByDay=await pool(ledgerDays,6,async d=>[d,await W.readEvents(a,d)]);
 const {events,polls}=ledger(base,docsByDay),T=X.timelines(events,polls);sources.ledgerEvents=events.length;log("ledger");
 const {rows:grades}=await load(a,{lookbackDays:LOOKBACK,now:()=>new Date(now)});sources.grades=grades.length;log("grades");
 const done=grades.filter(r=>["higher","lower","push","tie"].includes(r.outcome)&&SPORTS.includes(r.sport));
 for(const r of done)if(r.asOf>="2026-12-20")clocks.set(r.sport+r.asOf,{sport:r.sport,at:r.asOf});
 const {quotes,counts}=await loadQuotes(a,days(from,today),[...clocks.values()]);sources.quotes=counts;log("quotes");
 const open=openFlags(grades,quotes,phi,now);sources.openOffers=open.offers;sources.openFlags=open.flags.length;
 // 1 and 2
 const first=firstRows(done),priced=X.price(first,quotes,phi);sources.priced=priced.counts;
 const noBook=X.noBookReport(X.noBookCheck(priced.unchecked,done,phi,r=>pH(r.probability)),priced.rows);
 const bySlot=X.price(done,quotes,phi).rows,scan=X.scanReport(priced.rows),shop=X.shopReport(X.shop(bySlot));log("scan");
 // 3. Baseline picks come from the settlement rows, V1-V5 from their own pregame snapshots, and drop-time forecasts from
 // the early-line lane. Outcomes come only from grades and official finals.
 const picks=done.map(r=>pick(r,pH(r.probability),"baseline")),graded=new Map(done.map(r=>[offerClock(r),r]));
 for(const d of days(from,today))for(const s of await readSnapshots(a,d))for(const x of s.rows??[]){const g=graded.get(offerClock(x));if(!g||x.secondarySource||!(dt(s.readbackAt)<dt(x.startAt)))continue;for(const m of ["v1","v2","v3","v4","v5"])picks.push(pick(g,x.pHigher?.[m],m));}
 const final=new Map();for(const h of finals)if(dt(h.startAt)>=dt(ledgerFrom)){const k=X.propKey(h);final.set(k,final.has(k)&&final.get(k)!==h.value?null:h.value);}
 for(const d of ledgerDays)for(const doc of await series(async i=>{const x=await W.readJson(a,W.PREFIX+"/"+d+"/scores/index/"+i+".json");return x&&(await W.readJson(a,x.key)??{rows:[]});},0)){
  for(const r of doc.rows??[]){const v=r.playerId?final.get(X.propKey(r)):null;if(v==null||!(dt(r.asOf)<dt(r.startAt)))continue;
   const o=T.offers.get(r.platform+"|"+r.offerId);if(!o)continue;const row={...r,outcome:v>r.line?"higher":v<r.line?"lower":"push"};
   for(const m of ["v1","v4"])picks.push(pick(row,r.pHigher?.[m],"drop_"+m));}}
 const frozen=firstPicks(picks),C=X.clv(frozen,T,phi),bookClosing=X.bookClose(frozen,quotes,phi);sources.clv=C.counts;log("clv");
 // 4
 const M=X.moves(T,now),esports=[];sources.moves=M.counts;
 const E=require("./esports-new-prop-watch.cjs"),L=require("./collect-partner-esports.cjs").LEAGUES;
 for(const l of L){const caps=await series(async i=>{const ix=await W.readJson(a,E.WATCH+l.title+"/index/"+i+".json");if(!ix)return null;const c=await W.readJson(a,ix.captureKey);
   return {at:ix.at,rows:(c?.rows??[]).map(({projectionId,line,tier,stat,maps,eventStartsAt})=>({projectionId,line,tier,stat,maps,eventStartsAt}))};},1);
  esports.push(...X.esportsMoves(l.title,caps,now));}
 const soft=X.softReport([...M.rows,...esports]);log("moves");
 return {open,report:{kind:KIND,generatedAt:at,researchOnly:true,modelApproved:false,paidRequests:0,rule:X.RULE,from,sources,scan,noBook,shop,closingLineValue:X.clvReport(C.rows),bookClosing,softMarkets:soft}};
}
function validatePublic(x){
 if(x?.kind!==KIND||x.modelApproved!==false||x.researchOnly!==true||x.paidRequests!==0||/"(playerId|eventId|offerId|player|team|opponent|overPrice|underPrice|book|providerPlayerId)"/.test(JSON.stringify(x)))throw Error("price_edge_contract");return true;
}
// Write once, then read back. A second run on the same day keeps the first document.
async function keep(a,key,doc){const b=Buffer.from(JSON.stringify(doc)+"\n");if(!await a.putIfAbsent(key,b))return "already_archived";const got=await a.read(key);if(!got||!b.equals(got))throw Error("price_edge_readback");return "archived";}
async function archive(a,{open,report},now=Date.now()){
 const base=PREFIX+"/"+X.slateOf(dt(report.generatedAt)),flags=open.flags.filter(f=>dt(f.startAt)>now+900000);
 return {flags:await keep(a,base+"/flags.json",{kind:"restricted_price_edge_flags_v1",generatedAt:report.generatedAt,writtenAt:new Date(now).toISOString(),rule:X.RULE,researchOnly:true,modelApproved:false,offers:open.offers,flags}),flagCount:flags.length,report:await keep(a,base+"/report.json",report)};
}
module.exports={run,ledger,pick,firstPicks,firstRows,openFlags,archive,series,validatePublic,KIND,PREFIX};
if(require.main===module)(async()=>{
 // GitHub can start a scheduled run hours late, so the capture windows are checked here too.
 const {protectedWindow}=require("./early-line-watch.cjs");
 if(protectedWindow(Date.now())){console.log(JSON.stringify({status:"protected_window_skip",paidRequests:0}));return;}
 const t0=Date.now(),a=require("./morning-board-identity-join.cjs").archiveFrom(process.env),x=await run(a,{log:s=>console.error(s,Math.round((Date.now()-t0)/1000)+"s",Math.round(process.memoryUsage().heapUsed/1e6)+"MB")});
 validatePublic(x.report);const {scan,noBook,shop,closingLineValue,bookClosing,softMarkets,...head}=x.report;console.log(JSON.stringify(head));
 for(const [name,o] of Object.entries({scan,noBook,shop,closingLineValue,bookClosing}))for(const [k,v] of Object.entries(o))console.log(JSON.stringify({[name]:k,...v}));
 for(const [k,xs] of Object.entries(softMarkets))for(const v of xs)console.log(JSON.stringify({soft:k,...v}));
 if(process.argv[2]==="archive")console.log(JSON.stringify(protectedWindow(Date.now())?{archive:"protected_window_skip"}:await archive(a,x)));
})().catch(e=>{console.error(JSON.stringify({status:"price_edge_failed",reason:String(e?.message??"").replace(/[^A-Za-z0-9 _.:-]/g,"").slice(0,160)}));process.exitCode=1;});
