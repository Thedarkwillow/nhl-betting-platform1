"use strict";
// Independent, bounded NFL source capture. Public news is kept in restricted
// R2; logs contain aggregate counts only. No provider board requests.
const S=require("../src/nfl-lineup-role-source.cjs");
const {createHash}=require("node:crypto"),{execFile}=require("node:child_process"),{promisify}=require("node:util");
const {archiveFrom,immutable}=require("./morning-board-identity-join.cjs");
const {parseCsv}=require("../src/nfl-position-snap-evidence.cjs");
const {asOfIdentity}=require("./current-independent-identity.cjs");
const dt=Date.parse,H=3600000,now=()=>new Date().toISOString();
const root="morning/nfl-lineup-role-evidence-v1/",scheduleUrl="https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";
const bytes=x=>Buffer.from(JSON.stringify(x)+"\n"),hash=b=>createHash("sha256").update(b).digest("hex");
const hour=at=>new Date(dt(at)).toISOString().slice(0,13).replace("T","/"),day=at=>new Date(dt(at)).toISOString().slice(0,10);
const roleKey=at=>root+"news/"+hour(at),scheduleKey=at=>root+"historical-qb/"+day(at);
const SEEDS=[
 // Actual first-party articles located during Dec 19 incident investigation.
 // Only their URLs are seeded; player identities, roles, times and claims
 // still require actual source fetch and verified event/roster binding.
 {until:"2026-12-20T18:00:00Z",from:"2026-12-19T00:00:00Z",url:"https://www.nfl.com/news/trevor-lawrence-concussion-out-vs-texans-quinn-ewers-to-start-for-jaguars"},
 {until:"2026-12-20T18:00:00Z",from:"2026-12-19T00:00:00Z",url:"https://www.jaguars.com/news/friday-news-lawrence-out-sunday"},
 {until:"2026-12-20T18:00:00Z",from:"2026-12-19T00:00:00Z",url:"https://www.buccaneers.com/news/collective-running-back-approach-week-15-facing-a-slippery-qb-in-spencer-rattler-more-bucs-blitz"}
];
async function source(url){
 if(url!==scheduleUrl&&!S.allowed(url)&&!S.allowed(url,{index:true}))throw Error("unapproved_source");
 const b=(await promisify(execFile)("curl",["-fsS","--proto","=https","--max-time","20","--max-filesize",url===scheduleUrl?"9000000":"5000000",url],{encoding:"buffer",maxBuffer:9100000})).stdout;
 if(!Buffer.isBuffer(b)||!b.length||b.length>(url===scheduleUrl?9e6:5e6))throw Error("source_size");
 return b;
}
async function readPacket(a,key,kind,at,maxAge){
 const rec=await a.read(key+"/receipt.json",{missingOk:true});if(!rec)return null;
 const r=JSON.parse(rec);
 if(r.kind!==kind+"_receipt"||!S.digest(r.digest)||!Number.isFinite(dt(r.readbackAt)))throw Error("role_receipt_contract");
 if(dt(r.readbackAt)>dt(at)||dt(at)-dt(r.readbackAt)>maxAge)return null;
 const b=await a.read(key+"/"+r.digest+".json");
 if(!Buffer.isBuffer(b)||hash(b)!==r.digest)throw Error("role_packet_digest");
 const d=JSON.parse(b);
 if(d.kind!==kind||!(dt(d.observedAt)<=dt(r.readbackAt))||!Array.isArray(d.rows))throw Error("role_packet_contract");
 return {doc:d,digest:r.digest,readbackAt:r.readbackAt};
}
async function writePacket(a,key,doc,clock){
 const b=bytes(doc),digest=hash(b);await immutable(a,key+"/"+digest+".json",b);
 const readbackAt=clock();if(!(dt(doc.observedAt)<=dt(readbackAt)))throw Error("role_readback_clock");
 await immutable(a,key+"/receipt.json",bytes({kind:doc.kind+"_receipt",digest,readbackAt}));
 return {digest,readbackAt};
}
const scheduleKind="restricted_nfl_historical_starting_qb_v1",roleKind="restricted_nfl_explicit_role_news_v1";
async function collectSchedule(a,{clock=now,sourceRead=source,parse=parseCsv}={}){
 const started=clock(),key=scheduleKey(started);
 const old=await readPacket(a,key,scheduleKind,started,48*H);
 if(old)return {status:"cached",games:old.doc.rows.length,requests:0};
 const raw=await sourceRead(scheduleUrl),observedAt=clock(),rows=S.scheduleRows(parse(raw.toString("utf8")),observedAt);
 if(!rows.length)throw Error("schedule_no_final_starting_qb_ids");
 const digest=hash(raw);await immutable(a,root+"raw/"+digest+".csv",raw);
 await writePacket(a,key,{kind:scheduleKind,observedAt,sourceUrl:scheduleUrl,sourceSha256:digest,rows,finalHistoryOnly:true},clock);
 return {status:"archived_readback",games:rows.length,requests:1};
}
const targets=S.targetTeams;
async function collectNews(a,{clock=now,sourceRead=source,identity=async at=>(await asOfIdentity(a,at)).events,seeds=SEEDS}={}){
 const started=clock(),key=roleKey(started);
 const old=await readPacket(a,key,roleKind,started,4*H);
 if(old)return {status:"cached",requests:0,claims:old.doc.rows.length};
 const events=S.exactEvents(await identity(started),started);
 if(!events.length)return {status:"no_exact_upcoming_events",requests:0,claims:0};
 const indexes=["https://www.nfl.com/news/",...targets(events,started).map(t=>"https://www."+S.clubs[t][1]+"/news/")],discovered=[],failures={},articleFailureReasons={},blocked=new Set();let requests=0;
 const fail=k=>failures[k]=(failures[k]??0)+1;
 const host=u=>new URL(u).hostname.replace(/^www\./,"");
 const rejected=(e,u)=>{if(/(?:401|403|429)/.test(String(e?.stderr??e?.message??"")))blocked.add(host(u));};
 for(const index of indexes){
  if(require("./challenger-pregame-snapshot.cjs").protectedWindow(dt(clock())))break;
  try{requests++;const raw=await sourceRead(index);discovered.push(S.prioritizeLinks(S.links(raw.toString("utf8"),index),events,started));}catch(e){rejected(e,index);fail("index_unavailable");}
 }
 // Round-robin one entry per index before revisiting it; the URL seeds
 // expire and never carry player/market data or foreknown outcomes.
 const candidates=seeds.filter(x=>dt(x.from)<=dt(started)&&dt(started)<dt(x.until)&&S.allowed(x.url)).map(x=>x.url);
 for(let j=0;j<4;j++)for(const list of discovered)if(list[j])candidates.push(list[j]);
 const urls=[...new Set(candidates)].slice(0,12),rows=[],articles=[];
 for(const url of urls){
  if(require("./challenger-pregame-snapshot.cjs").protectedWindow(dt(clock())))break;
  if(blocked.has(host(url)))continue;
  try{requests++;const raw=await sourceRead(url),capturedAt=clock(),article=S.article(raw.toString("utf8"),url,capturedAt,reason=>{articleFailureReasons[reason]=(articleFailureReasons[reason]??0)+1;});
   if(!article){fail("article_clock_or_body_unverified");continue;}
   const matched=S.claims(article,events);
   if(matched.length){
    // Retain the exact first-party source bytes in restricted storage, not
    // just an extracted sentence or an unverified later article.
    const rawKey=root+"raw/"+article.sourceSha256+".html";
    if(!S.verifyRawArticle(raw,article))throw Error("role_source_bytes");
    await immutable(a,rawKey,raw);
    if(!S.verifyRawArticle(await a.read(rawKey),article))throw Error("role_source_readback");
    rows.push(...matched);articles.push(article);
   }
   else fail("no_exact_current_role_claim");
  }catch(e){rejected(e,url);fail("article_source_unavailable");}
 }
 const observedAt=clock(),usable=rows.filter(x=>dt(observedAt)<dt(x.startAt)-900000);
 // Source excerpts, native IDs and restricted identities stay only in R2.
 await writePacket(a,key,{kind:roleKind,observedAt,rows:usable,articles,eligibleEvents:events.length,positiveParticipationByOmission:false,rawSourceReadback:true},clock);
 const byKind={};for(const r of usable)byKind[r.kind]=(byKind[r.kind]??0)+1;
 return {status:usable.length?"archived_readback":"no_exact_role_claim_archived",requests,sourceArticles:articles.length,claims:usable.length,byKind,matchedEvents:new Set(usable.map(x=>x.eventId)).size,eligibleEvents:events.length,failures,articleFailureReasons};
}
async function read(a,at){
 const days=[at,new Date(dt(at)-24*H).toISOString()],hours=Array.from({length:5},(_,i)=>new Date(dt(at)-i*H).toISOString());
 const sched=await Promise.all(days.map(x=>readPacket(a,scheduleKey(x),scheduleKind,at,48*H).catch(()=>null)));
 const packets=await Promise.all(hours.map(x=>readPacket(a,roleKey(x),roleKind,at,4*H).catch(()=>null)));
 let history=sched.find(x=>x&&x.doc.finalHistoryOnly===true&&x.doc.sourceUrl===scheduleUrl&&S.digest(x.doc.sourceSha256)&&x.doc.rows.length<=2500)??null;
 if(history){
  // Historical QB facts and first-party current news have independent
  // source receipts. A failed raw history read withholds that history only;
  // current claims still must pass their own exact article/clock checks.
  try{const raw=await a.read(root+"raw/"+history.doc.sourceSha256+".csv",{missingOk:true});if(!raw||hash(raw)!==history.doc.sourceSha256)history=null;}
  catch{history=null;console.warn("nfl_role_historical_qb_archive_read_failed");}
 }
 // Legacy packets remain labelled as research; new producers must re-read
 // and re-parse the exact source or the claim is withheld. No network calls.
 const checked=await Promise.all(packets.filter(Boolean).map(async p=>{
  if(p.doc.rawSourceReadback!==true)return {...p,sourceChecked:false,articles:p.doc.articles??[]};
  const articles=await Promise.all((p.doc.articles??[]).slice(0,12).map(async x=>{
   if(!S.digest(x.sourceSha256))return null;
   try{const raw=await a.read(root+"raw/"+x.sourceSha256+".html",{missingOk:true});return S.verifyRawArticle(raw,x)?x:null;}catch{return null;}
  }));
  return {...p,sourceChecked:true,articles:articles.filter(Boolean)};
 }));
 const claims=checked.flatMap(p=>p.doc.rows.filter(x=>p.articles.some(y=>y.url===x.sourceUrl&&y.sourceSha256===x.sourceSha256&&y.publishedAt===x.publishedAt&&y.observedAt===x.observedAt&&y.paragraphs?.some(z=>z.includes(x.statement)))&&S.allowed(x.sourceUrl)&&S.digest(x.sourceSha256)&&["announced_qb","announced_starter","reported_out","explicit_active","qualitative_workload_increase"].includes(x.kind)&&/^00-\d{7}$/.test(x.playerId)&&dt(x.publishedAt)<=dt(x.observedAt)&&dt(x.observedAt)<=dt(p.doc.observedAt)&&dt(p.readbackAt)<=dt(at)&&dt(at)<dt(x.startAt)-900000&&dt(at)-dt(x.observedAt)<=4*H).map(x=>({...x,retainedAt:p.readbackAt,packetDigest:p.digest,rawSourceReadback:p.sourceChecked})));
 return {history,claims};
}
async function run(a,opts={}){
 if(require("./challenger-pregame-snapshot.cjs").protectedWindow(dt((opts.clock??now)())))return {history:{status:"protected_window_skip"},news:{status:"protected_window_skip"},paidRequests:0};
 const [history,news]=await Promise.allSettled([collectSchedule(a,opts),collectNews(a,opts)]);
 return {history:history.status==="fulfilled"?history.value:{status:"historical_qb_source_unavailable"},news:news.status==="fulfilled"?news.value:{status:"role_news_source_unavailable"},paidRequests:0,rawRowsPublished:0,modelApproved:false};
}
if(require.main===module)run(archiveFrom(process.env)).then(r=>{console.log(JSON.stringify(r));if(r.history.status==="historical_qb_source_unavailable"||r.news.status==="role_news_source_unavailable")process.exitCode=1;}).catch(()=>{console.error("NFL role evidence collection failed");process.exitCode=1;});
module.exports={collectSchedule,collectNews,run,read,readPacket,targets};
