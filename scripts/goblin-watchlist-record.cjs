"use strict";
// Daily Goblin and Standard watchlist record (owner request, Dec 13 PT). Grades exactly the picks the watchlist
// posted on a Pacific day, from official finals only, and posts research-only records to the same channel.
// Not platform settlement, not model qualification and never a recommendation. Pending results stay pending.
// Rolling reporting (owner request, Dec 16 PT): from 08:00 PT the next day, post a provisional record with every
// settled pick and the pending ones classified; afterwards post an update only for newly settled picks; post the
// final record once nothing is pending. Each update is content-addressed, so reruns never duplicate a post.
const {createHash}=require("node:crypto");
const PREFIX="morning/goblin-watchlist-posts/";
const REPORTS="morning/goblin-watchlist-reports/";
const PROVISIONAL_HOUR=8;// 9 AM falls inside the 08:50-10:40 PT protected window, so provisional posts start at 08:00.
const AWAIT_FINAL_MS=8*3600000;
const LOOKBACK_DAYS=7;// recent discovery window; older unresolved dates carry forward via immutable checkpoints
const PENDING_INDEX=REPORTS+"pending-dates-v1/",MIGRATION_START="2026-12-13";// first watchlist manifest writer (#1134)
const MAX_CATCHUP_DAYS=31,MAX_PENDING_DATES=128;
const MANIFEST_READ_WINDOW=16;// bounded parallel archive reads per date (read_posts took up to 300 s one-by-one)
const dt=Date.parse,hash=x=>createHash("sha256").update(x).digest("hex");
const day=t=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(t));
const pacificHour=t=>Number(new Intl.DateTimeFormat("en-US",{timeZone:"America/Los_Angeles",hour:"2-digit",hourCycle:"h23"}).format(new Date(t)));
const key=x=>JSON.stringify(x);
const candidateId=m=>typeof m.candidateId==="string"&&/^[a-f0-9]{64}$/.test(m.candidateId)&&(m.researchContext==="incomplete"||m.researchContext==="complete");
const pickKey=m=>candidateId(m)?key(["exact_context_v1",m.candidateId]):key([m.sport,m.offerId,m.line,m.side]);
const identityKey=m=>candidateId(m)?pickKey(m):m.offerId;
const validDay=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d);

// Append-only manifests. Cache the verified contiguous append cursor within a
// single archive client, not across executions. Existing objects are immutable;
// collisions are still read and verified. Recovery of an exact original post
// returns its existing manifest, including when the original writer crashed.
const cursors=new WeakMap();
function cursorMap(a){let m=cursors.get(a);if(!m){m=new Map();cursors.set(a,m);}return m;}
function decodeManifest(b,date){
 const d=JSON.parse(b.toString("utf8"));
 if(d?.kind!=="goblin_watchlist_posts_v1"||d.date!==date||!Array.isArray(d.members))throw Error("watchlist_manifest_invalid");
 return d;
}
async function recordPosts(a,date,members,at){
 if(!validDay(date)||!Array.isArray(members)||!members.length)return null;
 const bytes=Buffer.from(JSON.stringify({kind:"goblin_watchlist_posts_v1",date,postedAt:new Date(at).toISOString(),members})+"\n");
 const repeat=members.every(m=>m.researchContext==="incomplete"&&candidateId(m)),digest=hash(bytes);
 const map=cursorMap(a);if(!map.has(date))await readManifests(a,date);
 const cur=map.get(date);
 if(repeat&&cur.digests.has(digest)){
  const n=cur.digests.get(digest),got=await a.read(PREFIX+date+"/"+n+".json");
  if(!Buffer.isBuffer(got)||!bytes.equals(got))throw Error("watchlist_manifest_readback_failed");
  return n;
 }
 for(let n=cur.next;;n++){
  const k=PREFIX+date+"/"+n+".json";
  if(await a.putIfAbsent(k,bytes)){
   const got=await a.read(k);if(!Buffer.isBuffer(got)||!bytes.equals(got))throw Error("watchlist_manifest_readback_failed");
   cur.next=n+1;cur.digests.set(digest,n);return n;
  }
  const got=await a.read(k);if(!Buffer.isBuffer(got))throw Error("watchlist_manifest_readback_failed");
  decodeManifest(got,date);cur.next=n+1;cur.digests.set(hash(got),n);
  if(repeat&&bytes.equals(got))return n;
 }
}
// Every confirmed manifest for a date, in order, uncollapsed. Throws on any unreadable or invalid manifest.
async function readManifests(a,date){
 const out=[],digests=new Map();
 // Reads a window of indices at once; the result is still the contiguous prefix up to the first missing index,
 // validated in order, so it matches a one-by-one read (extra reads past the end are discarded).
 for(let n=0,end=false;!end;n+=MANIFEST_READ_WINDOW){
  const got=await Promise.all(Array.from({length:MANIFEST_READ_WINDOW},(_,i)=>a.read(PREFIX+date+"/"+(n+i)+".json",{missingOk:true})));
  for(let i=0;i<got.length;i++){
   const b=got[i];if(!b){end=true;break;}
   const d=decodeManifest(b,date);
   out.push({n:n+i,postedAt:d.postedAt,members:d.members});digests.set(hash(b),n+i);
  }
 }
 cursorMap(a).set(date,{next:out.length,digests});
 return out;
}
async function readPosts(a,date){
 const picks=new Map();
 for(const d of await readManifests(a,date))for(const m of d.members){const k=pickKey(m);if(!picks.has(k))picks.set(k,m);}
 return [...picks.values()];
}
// Participation settlements (handoff cm-20261224-watchlist-record-dnp-voids): the same immutable chain the daily
// paper grade reads (scripts/resolve-pending-participation.cjs readParticipation). A void is a player-game fact
// (sport, eventId, playerId, exact start) with positive non-participation evidence; a verified zero applies only to
// the same full-game market. Anything else stays pending. Early records carry the reason only in evidence.source.
const VOID_REASONS=new Set(["did_not_play","did_not_dress","officially_inactive","active_no_snap","not_on_game_day_roster_no_snap"]);
const voidReason=r=>r.settlement?.reason??({espn_box_did_not_play_reconciled_to_official_box:"did_not_play",nhl_official_boxscore_complete_dressed_list:"did_not_dress"})[r.settlement?.source]??null;
const startOf=r=>r.startAt??r.identity?.startAt;
function participationIndex(rows,now){
 const voids=new Map(),zeros=new Map(),{ZERO_VERIFIED}=require("./resolve-pending-participation.cjs");
 const put=(m,k,v)=>{const u=m.get(k);if(!m.has(k))m.set(k,v);else if(u&&dt(u.startAt)!==dt(v.startAt))m.set(k,null);};
 for(const r of rows??[]){
  if(!r?.settlement?.rule||!r.sport||r.playerId==null||r.eventId==null||!Number.isFinite(dt(startOf(r))))continue;
  if(r.settlement.resolvedAt&&!(dt(r.settlement.resolvedAt)<=now))continue;
  if(r.outcome==="void"){const why=voidReason(r);if(VOID_REASONS.has(why))put(voids,key([r.sport,String(r.playerId),String(r.eventId)]),{startAt:startOf(r),reason:why});continue;}
  if(["higher","lower","push"].includes(r.outcome)&&r.actual===0&&r.settlement.reason==="participated_no_stat_recorded"&&ZERO_VERIFIED.has(r.settlement.verification)&&
   (r.period??"full_game")==="full_game"&&(r.settlement.period??"full_game")==="full_game"&&r.market)
   put(zeros,key([r.sport,r.market,String(r.playerId),String(r.eventId)]),{startAt:startOf(r)});
 }
 return {voids,zeros};
}
// identities: Map offerId -> {playerId,eventId,startAt}; finals: history() rows (official finals only);
// participation: participation settlement rows (optional).
function gradePicks(picks,identities,finals,now,participation=[]){
 const by=new Map(),appeared=new Set();
 for(const v of finals){
  if(v?.officialFinal!==true||!Number.isSafeInteger(v.value)||!(dt(v.availableAt)<=now))continue;
  appeared.add(key([v.sport,String(v.playerId),String(v.eventId)]));
  const k=key([v.sport,v.market,String(v.playerId),String(v.eventId)]),u=by.get(k);
  if(!by.has(k))by.set(k,v);else if(u&&(u.value!==v.value||dt(u.startAt)!==dt(v.startAt)))by.set(k,null);
 }
 const {voids,zeros}=participationIndex(participation,now);
 const grade=(p,value,extra={})=>{const higher=value>p.line,lower=value<p.line;
  return {...p,outcome:!higher&&!lower?"push":(p.side==="Higher"?higher:lower)?"hit":"miss",actual:value,...extra};};
 return picks.map(p=>{
  const id=identities.get(identityKey(p));
  const notStarted=!(dt(p.gameStartAt)<=now);
  if(!id||dt(id.startAt)!==dt(p.gameStartAt))return {...p,outcome:"pending",reason:"identity_unresolved",pendingKind:"grading_error"};
  const game=key([p.sport,String(id.playerId),String(id.eventId)]),v=voids.get(game);
  const dnp=v&&dt(v.startAt)===dt(p.gameStartAt)?v:null;
  // An official final for the same player and game contradicts a did-not-play record: hold it for review.
  if(dnp&&appeared.has(game))return {...p,outcome:"pending",reason:"participation_conflict",pendingKind:"grading_error"};
  if(dnp)return {...p,outcome:"void",reason:dnp.reason};
  const f=by.get(key([p.sport,p.market,String(id.playerId),String(id.eventId)]));
  if(f===null)return {...p,outcome:"pending",reason:"conflicting_finals",pendingKind:"grading_error"};
  if(!f||dt(f.startAt)!==dt(p.gameStartAt)||!(dt(f.availableAt)>dt(f.startAt))){
   const z=!f&&Number.isFinite(p.line)?zeros.get(key([p.sport,p.market,String(id.playerId),String(id.eventId)])):null;
   if(z&&dt(z.startAt)===dt(p.gameStartAt))return grade(p,0,{settledBy:"verified_zero"});
   // finalStage (counts-only diagnostic, handoffs cg-20261230-watchlist-pending-source-stages and
   // cm-20261230-watchlist-five-overdue): why no exact final could be used. Never changes the outcome.
   const finalStage=f?(dt(f.startAt)!==dt(p.gameStartAt)?"final_start_mismatch":"final_not_after_start")
    :appeared.has(game)?"other_market_final_only":"no_player_game_final";
   return {...p,outcome:"pending",reason:"final_missing",finalStage,
   pendingKind:notStarted?"not_started":now-dt(p.gameStartAt)<AWAIT_FINAL_MS?"awaiting_final":"final_overdue"};}
  return grade(p,f.value);
 });
}
// Counts only, for started picks that are still pending: sport, market, side, kind, reason and finalStage.
// No player names, IDs, lines, values or archive keys.
function pendingDetail(graded){
 const out={};
 for(const g of graded){
  if(g.outcome!=="pending"||g.pendingKind==="not_started")continue;
  const k=[g.sport??"unknown",g.market??"unknown",g.side??"unknown",g.pendingKind??"grading_error",g.reason??"unknown",g.finalStage??"-"].join("|");
  out[k]=(out[k]??0)+1;
 }
 return out;
}
// Owner request (PR #1387 comment 7947987804, handoff cg-20261222-nhl-market-side-record): counts only for NHL
// full-game power play points, assists and power play assists, by posted tier, market, exact line and posted side,
// from the picks this record already graded. No raw rows, names, probabilities or new archive reads.
const NHL_MARKET_SIDE=Object.freeze(["powerPlayPoints","assists","powerPlayAssists"]);
function wilson(h,n,z=1.96){if(!n)return null;const p=h/n,d=1+z*z/n,c=p+z*z/(2*n),r=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n));
 return [Number(((c-r)/d).toFixed(4)),Number(((c+r)/d).toFixed(4))];}
function marketSideAdd(acc,date,tier,graded){
 for(const g of graded){
  if(g.sport!=="NHL"||!NHL_MARKET_SIDE.includes(g.market))continue;
  const k=key([tier,g.market,g.line,g.side]);let b=acc.get(k);
  if(!b)acc.set(k,b={tier,market:g.market,line:g.line,side:g.side,hit:0,miss:0,push:0,pending:0,pendingKinds:{},games:new Set(),slates:new Set()});
  b[g.outcome]=(b[g.outcome]??0)+1;if(g.outcome==="pending"){const pk=g.pendingKind??"grading_error";b.pendingKinds[pk]=(b.pendingKinds[pk]??0)+1;}
  b.games.add(key([g.gameStartAt,[g.team,g.opponent].sort()]));b.slates.add(date);
 }
}
function marketSideSummary(acc,dates){
 const rows=[...acc.values()].map(b=>({tier:b.tier,market:b.market,line:b.line,side:b.side,decided:b.hit+b.miss,hit:b.hit,miss:b.miss,push:b.push,...(b.void?{void:b.void}:{}),pending:b.pending,
  pendingKinds:b.pendingKinds,games:b.games.size,slates:b.slates.size,hitRateWilson95:wilson(b.hit,b.hit+b.miss)})).sort((x,y)=>key([x.tier,x.market,x.line,x.side])<key([y.tier,y.market,y.line,y.side])?-1:1);
 const present=new Set(rows.map(r=>r.market));
 return {status:"nhl_market_side_counts",countsOnly:true,datesGraded:[...dates].sort(),absent:NHL_MARKET_SIDE.filter(m=>!present.has(m)),rows};
}
const label=x=>String(x).replace(/[_*~|\\]/g," ").replace(/^sog$/,"shots on goal").replace(/^powerPlayPoints$/,"power play points");
// final_overdue only says no official final has arrived 8+ hours after start; it does not claim the stats are missing.
const PENDING_LABEL=Object.freeze({not_started:"not started",awaiting_final:"awaiting official final",final_overdue:"official final overdue",grading_error:"grading errors"});
function pendingLine(graded){
 const c={};for(const g of graded)if(g.outcome==="pending"){const k=g.pendingKind??"grading_error";c[k]=(c[k]??0)+1;}
 const parts=Object.keys(PENDING_LABEL).filter(k=>c[k]).map(k=>c[k]+" "+PENDING_LABEL[k]);
 return parts.length?"⏳ Pending: "+parts.join(" · "):"";
}
// mode "final" keeps the original record IDs unless revised; "provisional" and "update" list only newly settled picks.
// A provisional record may have no settled picks yet (counts only). Updates need at least one newly settled pick.
function recordItems(date,graded,tier="goblin",{mode="final",fresh=null,revised=false}={}){
 const TIER=tier==="goblin"?"Goblin":"Standard";
 if(!graded.length)return [];
 if(mode==="update"&&(!Array.isArray(fresh)||!fresh.length))return [];
 if(mode!=="final"&&!Array.isArray(fresh))return [];
 const c=o=>graded.filter(g=>g.outcome===o).length,hits=c("hit"),misses=c("miss"),pushes=c("push"),voids=c("void"),pending=c("pending");
 const rate=(h,m)=>h+m?(100*h/(h+m)).toFixed(1)+"%":"n/a";
 const sports=[...new Set(graded.map(g=>g.sport))].sort().map(s=>{const x=graded.filter(g=>g.sport===s),h=x.filter(g=>g.outcome==="hit").length,m=x.filter(g=>g.outcome==="miss").length;return s+" "+h+"/"+(h+m)+" ("+rate(h,m)+")";});
 const games=new Map();for(const g of graded){const k=key([g.sport,g.gameStartAt,[g.team,g.opponent].sort()]);if(!games.has(k))games.set(k,[]);games.get(k).push(g);}
 const topLine=(x,label)=>{const buckets=new Map();for(const g of x){const k=key([g.sport,g.gameStartAt,[g.team,g.opponent].sort()]),v=buckets.get(k)??[];v.push(g);buckets.set(k,v);}
  const tops=[...buckets.values()].map(v=>v.sort((a,b)=>(b.score??0)-(a.score??0))[0]),h=tops.filter(g=>g.outcome==="hit").length,m=tops.filter(g=>g.outcome==="miss").length;return label+h+"/"+(h+m)+" ("+rate(h,m)+")";};
 const incomplete=graded.filter(g=>g.researchContext==="incomplete"),other=graded.filter(g=>g.researchContext!=="incomplete");
 const contexts=incomplete.length?["Incomplete-context research: "+incomplete.length+" posted · "+incomplete.filter(g=>g.outcome==="hit").length+" hits · "+incomplete.filter(g=>g.outcome==="miss").length+" misses · "+incomplete.filter(g=>g.outcome==="push").length+" pushes · "+(incomplete.some(g=>g.outcome==="void")?incomplete.filter(g=>g.outcome==="void").length+" void (did not play) · ":"")+incomplete.filter(g=>g.outcome==="pending").length+" pending",topLine(incomplete,"Incomplete-context top per game: "),...(other.length?[topLine(other,"Other research top per game: ")]:[])].join("\n"):topLine(graded,"Top-ranked pick per game: ");
 const pretty=new Intl.DateTimeFormat("en-US",{timeZone:"UTC",weekday:"short",month:"short",day:"numeric"}).format(new Date(date+"T12:00:00Z"));
 const summary="📊 **"+TIER+" Watchlist record — "+pretty+"** · research only\n"+
  "Posted picks: "+graded.length+" · ✅ "+hits+" hits · ❌ "+misses+" misses · ➖ "+pushes+" pushes"+(voids?" · 🚫 "+voids+" void (did not play)":"")+(pending?" · ⏳ "+pending+" pending":"")+"\n"+
  "Hit rate (pushes excluded): "+rate(hits,misses)+"\n"+sports.join(" · ")+"\n"+
  contexts+"\n"+
  (voids?"Void: positive evidence the player did not play; excluded from hits and misses.\n":"")+
  "Graded from official finals, not platform settlement. Research scores are uncalibrated; past results are not probabilities.";
 const pend=pendingLine(graded);
 const head=mode==="final"?summary.replace("record — "+pretty+"**","final record — "+pretty+"**"):
  summary.replace("**"+TIER+" Watchlist record — "+pretty+"**","**"+TIER+" Watchlist "+(mode==="provisional"?"provisional record":"update")+" — "+pretty+"**")+
  (pend?"\n"+pend:"")+"\n"+(mode==="provisional"?"Provisional: listing the "+fresh.length+" settled picks; pending picks are reported as they settle.":"Newly settled since the last post: "+fresh.length+".");
 const finalHead=revised?summary.replace("**"+TIER+" Watchlist record — "+pretty+"**","**"+TIER+" Watchlist final record (revision) — "+pretty+"**")+"\nSupersedes the earlier partial record for this date; earlier grades are unchanged.":summary;
 const icon={hit:"✅",miss:"❌",push:"➖",void:"🚫",pending:"⏳"};
 const lines=[];
 for(const x of [...games.values()].sort((a,b)=>dt(a[0].gameStartAt)-dt(b[0].gameStartAt)||a[0].sport.localeCompare(b[0].sport))){
  if(mode!=="final"&&!x.some(g=>fresh.includes(g)))continue;
  lines.push("**"+x[0].sport+" · "+[x[0].team,x[0].opponent].sort().join(" vs ")+"**");
  for(const g of [...x].sort((a,b)=>(b.score??0)-(a.score??0)).filter(g=>mode==="final"||fresh.includes(g)))lines.push(icon[g.outcome]+" "+label(g.player)+" "+g.side+" "+g.line+" "+label(g.market)+(g.researchContext==="incomplete"?" [incomplete context]":"")+(g.outcome==="void"?" — did not play":Number.isFinite(g.actual)?" — "+g.actual:""));
 }
 const chunks=[];let cur="";
 for(const l of lines){if(cur&&(cur+"\n"+l).length>1800){chunks.push(cur);cur="";}cur=cur?cur+"\n"+l:l;}
 if(cur)chunks.push(cur);
 const title=mode==="final"?(revised?"final record (revision)":"record"):mode==="provisional"?"provisional record":"update";
 const parts=[mode==="final"?finalHead:head,...chunks.map((t,i)=>"**"+TIER+" Watchlist "+title+" — "+pretty+" (details "+(i+1)+"/"+chunks.length+")**\n"+t)];
 // Final records keep their original stable IDs. Provisional/update IDs are derived from the exact set of newly
 // settled picks, so a rerun with the same state reuses the same IDs and the ledger suppresses duplicates.
 // Revision identity covers the verified outcomes and the whole content, so a changed grade can never reuse an ID.
 const rev=hash(key([(mode==="final"?graded:fresh).map(g=>[pickKey(g),g.outcome,g.actual??null]).sort((x,y)=>x[0].localeCompare(y[0])),parts]));
 const original=mode==="final"&&!revised;
 return parts.map((content,i)=>({id:hash(key(original?(tier==="goblin"?["es_goblin_watchlist_record_v1",date,i]:["es_standard_watchlist_record_v1",date,i]):["es_watchlist_rolling_record_v1",tier,date,mode,rev,i])),dest:tier+"Watchlist",platform:"PrizePicks",deliveryType:"watchlistRecord",content}));
}
// Final once every pick is graded. Provisional reporting from 08:00 Pacific on the following day.
function ready(date,graded,now){
 if(!graded.length)return false;
 if(graded.every(g=>g.outcome!=="pending"))return true;
 return day(now)>date&&pacificHour(now)>=PROVISIONAL_HOUR;
}
// Per date and tier, append-only: plan/<n>.json is written before delivery with the exact items; done/<n>.json is
// written only once every item of plan n is confirmed. A run first finishes an unconfirmed plan exactly as stored
// (same IDs and content), so a grade that changes mid-delivery can never alter a half-sent revision.
const planKey=(date,tier,n)=>REPORTS+date+"/"+tier+"/plan/"+n+".json",doneKey=(date,tier,n)=>REPORTS+date+"/"+tier+"/done/"+n+".json";
async function readState(a,date,tier){
 const reported=new Set();let plans=0,done=0,open=null,final=false,lastFinal=null,afterFinal=[];
 for(let n=0;n<1000;n++){
  const b=await a.read(planKey(date,tier,n),{missingOk:true});if(!b)break;
  const d=JSON.parse(b.toString("utf8"));
  if(d?.kind!=="watchlist_report_plan_v1"||d.date!==date||d.tier!==tier||d.n!==n||!Array.isArray(d.settled)||!Array.isArray(d.items))throw Error("watchlist_report_manifest_invalid");
  plans++;
  const receipt=await a.read(doneKey(date,tier,n),{missingOk:true});
  if(receipt){
   let c;try{c=JSON.parse(receipt.toString("utf8"));}catch{throw Error("watchlist_report_done_invalid");}
   if(c?.kind!=="watchlist_report_done_v1"||c.date!==date||c.tier!==tier||c.n!==n||!(dt(c.confirmedAt)>=dt(d.plannedAt)))throw Error("watchlist_report_done_invalid");
   if(open)throw Error("watchlist_report_manifest_gap");
   done++;for(const k of d.settled)reported.add(k);final=d.mode==="final";
   if(final){lastFinal={members:new Set(reported),items:d.items};afterFinal=[];}
   else if(lastFinal)afterFinal.push({members:new Set(d.settled),items:d.items,mode:d.mode});
  }
  else if(open)throw Error("watchlist_report_manifest_gap");
  else open=d;
 }
 return {reported,plans,done,open,final,lastFinal,afterFinal};
}
async function putOnce(a,k,obj){
 const bytes=Buffer.from(JSON.stringify(obj)+"\n");
 if(!await a.putIfAbsent(k,bytes)){const got=await a.read(k);if(!Buffer.isBuffer(got)||!bytes.equals(got))throw Error("watchlist_report_conflict");return false;}
 const got=await a.read(k);if(!Buffer.isBuffer(got)||!bytes.equals(got))throw Error("watchlist_report_readback_failed");return true;
}
async function savePlan(a,date,tier,n,p,items,at){
 const obj={kind:"watchlist_report_plan_v1",date,tier,n,mode:p.mode,plannedAt:new Date(at).toISOString(),settled:p.fresh.map(pickKey).sort(),items:items.map(({id,dest,platform,deliveryType,content})=>({id,dest,platform,deliveryType,content}))};
 await putOnce(a,planKey(date,tier,n),obj);
 return JSON.parse((await a.read(planKey(date,tier,n))).toString("utf8"));
}
const markDone=(a,date,tier,n,at)=>putOnce(a,doneKey(date,tier,n),{kind:"watchlist_report_done_v1",date,tier,n,confirmedAt:new Date(at).toISOString()});
// Final once every pick is graded (posted immediately). Provisional reporting from 08:00 Pacific the next day.
function ready(date,graded,now){
 if(!graded.length)return false;
 if(graded.every(g=>g.outcome!=="pending"))return true;
 return day(now)>date&&pacificHour(now)>=PROVISIONAL_HOUR;
}
// state: {reported:Set of settled pick keys already confirmed, done:number of confirmed posts, final:boolean}
function plan(date,graded,state,now){
 const st=state instanceof Set?{reported:state,done:state.size?1:0,final:false}:state;
 if(!graded.length||st.final)return {mode:null,fresh:[]};
 const fresh=graded.filter(g=>g.outcome!=="pending"&&!st.reported.has(pickKey(g)));
 if(graded.every(g=>g.outcome!=="pending"))return {mode:"final",fresh};
 if(st.done)return fresh.length?{mode:"update",fresh}:{mode:null,fresh:[]};
 return ready(date,graded,now)?{mode:"provisional",fresh}:{mode:null,fresh:[]};
}
// stop() true (hard budget spent) between archived capture groups returns null: the caller defers the whole date,
// so a partly resolved identity map is never graded.
// stats (optional) collects counts-only wall time per sub-step; it never changes the result.
async function resolveIdentities(a,picks,{discover,convert,asOfIdentity,exactOffers},date,now,stop=()=>false,stats=null){
 const out=new Map(),groups=new Map();
 const S=stats??{},add=(k,v)=>{S[k]=(S[k]??0)+v;},tick=()=>Date.now();
 for(const p of picks){const k=key([p.sport,p.sourceDigest,p.observedAt]);if(!groups.has(k))groups.set(k,p);}
 // Archived captures are only readable with a clock on the same Pacific date as the capture, so a record built
 // the next day reads them as of the end of that date (never later than now).
 const latest=Math.max(...[...groups.values()].map(p=>dt(p.observedAt)));
 let at=now;
 if(day(at)!==date){at=latest;for(const step of [12*3600000,6*3600000,3600000,600000,60000])while(at+step<now&&day(at+step)===date)at+=step;}
 add("groups",groups.size);let t=tick();
 const inputs=groups.size?await discover(a,date,new Date(at).toISOString(),null,[]):[];add("discoverMs",tick()-t);
 // Same observation clock gives the same as-of identity within one call (several sports share a capture clock).
 // fileCache lets the local identity build read and verify each committed archive file once per call, not once per
 // clock (it was ~6 s per clock); clock filters still run per clock, so the identity map is unchanged.
 const asOf=new Map(),fileCache=new Map(),identityAt=t=>{if(!asOf.has(t)){add("identityReads",1);asOf.set(t,asOfIdentity(a,t,{fileCache}));}return asOf.get(t);};
 for(const p of groups.values()){
  if(stop())return null;
  let x=inputs.find(i=>i.platform==="PrizePicks"&&i.sport===p.sport&&i.r?.sha256===p.sourceDigest&&i.r.observedAt===p.observedAt&&Array.isArray(i.d?.rows));
  if(x)add("discoverHits",1);
  else{t=tick();x=await require("./fresh-watchlist-board.cjs").findArchived(a,p,now);add("findArchivedMs",tick()-t);add("findArchivedCalls",1);}
  if(!x){add("archiveMissing",1);continue;}
  t=tick();const ctx=await identityAt(p.observedAt);add("identityMs",tick()-t);
  t=tick();const matched=exactOffers(convert(p.sport,x.d.rows,p.observedAt,{allTiers:true}),p.sport,ctx.events,p.observedAt,"PrizePicks");add("matchMs",tick()-t);
  for(const m of matched)out.set(m.offerId,{playerId:m.playerId,eventId:m.eventId,startAt:m.startAt});
  // New context-research posts retain exact immutable source identity. Do not
  // let a later reused offer ID substitute a different grade identity.
  const by=new Map();for(const m of matched)by.set(m.offerId,by.has(m.offerId)?null:m);
  for(const q of picks.filter(q=>candidateId(q)&&q.sport===p.sport&&q.sourceDigest===p.sourceDigest&&q.observedAt===p.observedAt)){
   const m=by.get(q.offerId);if(!m||m.playerId!==q.playerId||m.eventId!==q.eventId||m.providerPlayerId!==q.providerPlayerId||m.providerEventId!==q.providerEventId||m.market!==q.market||m.line!==q.line||dt(m.startAt)!==dt(q.gameStartAt)||m.period!=="full_game"||!m.sides?.includes(q.side)||(m.sideTiers?.[q.side]??m.tier)!==(q.tier??"goblin"))continue;
   out.set(identityKey(q),{playerId:m.playerId,eventId:m.eventId,startAt:m.startAt});
  }
 }
 return out;
}
// True when the original record's first part already has a delivery claim (confirmed or reserved) on any channel.
async function legacyPartial(a,date,tier,deps){
 if(typeof deps.legacyClaimed!=="function")return false;
 const id=hash(key(tier==="goblin"?["es_goblin_watchlist_record_v1",date,0]:["es_standard_watchlist_record_v1",date,0]));
 return await deps.legacyClaimed(tier+"Watchlist",id);
}
// Reopening a final record must not silently change any previously delivered grade.
 // Reproduce the exact final item IDs and outputs from its original membership.
 // Later confirmed partial updates may have had different pending totals; compare
 // their immutable grade detail parts instead. Any legacy formatting or result
 // conflict stays held for explicit reconciliation.
function priorFinalMatches(state,date,tier,graded){
 if(!state.lastFinal)return true;
 const select=members=>graded.filter(g=>members.has(pickKey(g)));
 const prior=select(state.lastFinal.members);
 if(prior.length!==state.lastFinal.members.size||prior.some(g=>g.outcome==="pending"))return false;
 const same=(a,b,ids)=>a.length===b.length&&a.every((x,i)=>x.content===b[i].content&&(!ids||x.id===b[i].id));
 if(![false,true].some(revised=>same(recordItems(date,prior,tier,{mode:"final",revised}),state.lastFinal.items,true)))return false;
 for(const d of state.afterFinal){
  const fresh=select(d.members);
  if(fresh.length!==d.members.size||fresh.some(g=>g.outcome==="pending"))return false;
  if(!same(recordItems(date,graded,tier,{mode:d.mode,fresh}).slice(1),d.items.slice(1),false))return false;
 }
 return true;
}
// phase(name) records counts-only wall time per build phase; stop() true means the run's hard budget is spent, so
// the date is deferred (kept in the checkpoint) before its next expensive phase instead of being cut off mid-way.
async function build(a,date,now,deps,{phase=()=>{},stop=()=>false,identityStats=null}={}){
 const all=await readPosts(a,date);phase("read_posts");
 if(!all.length)return [];
 // Closed dates (final confirmed for every tier that posted) cost no grading work.
 const tiers=[...new Set(all.map(p=>p.tier??"goblin"))];
 const states=new Map();for(const t of tiers){
  const st=await readState(a,date,t);
  const covered=all.filter(p=>(p.tier??"goblin")===t).every(p=>st.reported.has(pickKey(p)));
  states.set(t,{...st,final:st.final&&!st.open&&covered});
 }phase("read_state");
 if(tiers.every(t=>states.get(t).final))return tiers.map(tier=>({tier,date,picks:all.filter(p=>(p.tier??"goblin")===tier).length,closed:true,items:[]}));
 if(stop())return [{deferred:"resolve_identities",date}];
 const identities=await resolveIdentities(a,all,deps,date,now,stop,identityStats);phase("resolve_identities");
 if(identities===null)return [{deferred:"resolve_identities",date}];
 if(stop())return [{deferred:"history",date}];
 const finals=[...new Set(all.map(p=>p.sport))].flatMap(sport=>deps.history(deps.root,new Date(now).toISOString(),{sport}));phase("history");
 let participation=[];if(typeof deps.participation==="function"){participation=await deps.participation(a,now);phase("participation");}
 const out=[];
 for(const tier of ["goblin","standard"]){
  const picks=all.filter(p=>(p.tier??"goblin")===tier);if(!picks.length)continue;
  const graded=gradePicks(picks,identities,finals,now,participation);
  const counts={};for(const g of graded)counts[g.outcome]=(counts[g.outcome]??0)+1;
  const reasons={};for(const g of graded)if(g.reason&&g.outcome==="pending")reasons[g.reason]=(reasons[g.reason]??0)+1;
  const settledBy={};for(const g of graded){const b=g.outcome==="void"?"participation_void:"+g.reason:g.settledBy;if(b)settledBy[b]=(settledBy[b]??0)+1;}
  const kinds={};for(const g of graded)if(g.pendingKind)kinds[g.pendingKind]=(kinds[g.pendingKind]??0)+1;
  const state=states.get(tier);
  const priorFinalUnverified=!state.final&&!priorFinalMatches(state,date,tier,graded);
  let p=priorFinalUnverified?{mode:null,fresh:[]}:plan(date,graded,state,now);
  // Before rolling reports, the original final IDs could already hold a partial (pending) record for this date.
  // Such a date gets no new provisional or update; only a labelled final revision once everything is graded.
  const legacy=state.done===0&&p.mode!==null&&await legacyPartial(a,date,tier,deps);
  if(legacy&&p.mode!=="final")p={mode:null,fresh:[],legacyPartial:true};
  const revised=p.mode==="final"&&(state.done>0||legacy);
  out.push({tier,date,picks:picks.length,counts,pendingReasons:reasons,settledBy,pendingKinds:kinds,pendingDetail:pendingDetail(graded),mode:p.mode,fresh:p.fresh.length,ready:p.mode!==null,
   state:{plans:state.plans,done:state.done,final:state.final},open:state.open,plan:p,priorFinalUnverified,
   items:p.mode?recordItems(date,graded,tier,{mode:p.mode,fresh:p.fresh,revised}):[],graded});
 }
 return out;
}
// The short discovery window is supplemented by a single immutable checkpoint per Pacific day.
// Only dates with actual posted manifests and a non-final tier are retained. A checkpoint may
// conservatively retain dates that close later that day; the following day prunes them. If a run
// was missed, scan the bounded gap from the latest checkpoint, not an arbitrary historical window.
const shiftDay=(d,n)=>new Date(dt(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
const validCalendarDay=d=>validDay(d)&&Number.isFinite(dt(d+"T12:00:00Z"))&&shiftDay(d,0)===d;
function openDates(now){const today=day(now),out=[];for(let i=LOOKBACK_DAYS;i>=0;i--)out.push(shiftDay(today,-i));return out;}
const pendingKey=d=>PENDING_INDEX+d+".json";
async function readPendingIndex(a,date){
 const b=await a.read(pendingKey(date),{missingOk:true});if(!b)return null;
 const x=JSON.parse(b.toString("utf8")),ds=x?.pendingDates;
 if(x?.kind!=="watchlist_pending_dates_v1"||x.date!==date||!Array.isArray(ds)||ds.length>MAX_PENDING_DATES||
  ds.some((d,i)=>!validCalendarDay(d)||d<MIGRATION_START||d>date||(i>0&&ds[i-1]>=d)))throw Error("watchlist_pending_index_invalid");
 return x;
}
async function pendingScope(a,now){
 const today=day(now),dates=new Set(openDates(now));
 let checkpoint=null;
 for(let i=0;i<=MAX_CATCHUP_DAYS;i++){
  const d=shiftDay(today,-i);if(d<MIGRATION_START)break;
  checkpoint=await readPendingIndex(a,d);if(checkpoint)break;
 }
 const start=checkpoint?.date??MIGRATION_START;
 if(start<shiftDay(today,-MAX_CATCHUP_DAYS))throw Error("watchlist_pending_index_gap");
 for(const d of checkpoint?.pendingDates??[])dates.add(d);
 for(let d=start;d<=today;d=shiftDay(d,1))dates.add(d);
 return {today,existing:checkpoint?.date===today,dates:[...dates].filter(d=>d>=MIGRATION_START).sort()};
}
// Processing order only (each date and tier is independent and append-only): the most recent completed day first,
// because its record is the one readers wait for, then older open dates newest first, and today last (it can only
// close early when every pick is already graded). The written checkpoint stays sorted.
function priorityOrder(dates,today){
 const past=dates.filter(d=>d!==today).sort().reverse();
 return dates.includes(today)?[...past,today]:past;
}
// Exact delivery label for one plan: never report a capped or partly confirmed plan as delivered.
function deliveryStatus(out,total){
 const confirmed=out.sent+out.alreadyClaimed;
 if(out.failed||out.unconfirmedClaims)return "record_delivery_unconfirmed";
 if(confirmed<total)return out.protectedWindow?"record_delivery_deferred_protected_window":"record_delivery_partial";
 return out.sent?"record_delivered":"record_already_delivered";
}
// One pass over every open date. send(r,items,label) delivers and returns true only when every item is confirmed.
// deadline/clock bound the wall time: dates not started before the deadline are kept in the checkpoint, never dropped.
// onLog receives each line as soon as it exists, so a cancelled job still shows how far it got.
// hardDeadline: no new expensive phase of an already started date begins after it (sends are never cut short).
// Sport history depends only on (root, clock, sport), which are fixed for the run, so it is read once per sport.
async function run(a,now,deps,{send,verified=()=>true,preview=false,deadline=Infinity,hardDeadline=Infinity,clock=Date.now,onLog=()=>{}}){
 const log=[],scope=await pendingScope(a,now),pendingDates=[],marketSide=new Map(),gradedDates=new Set(),closedDates=new Set();
 const emit=x=>{onLog(x);log.push(x);};
 const histories=new Map(),runDeps={...deps,history:(root,at,opts)=>{const k=JSON.stringify([root,at,opts?.sport??null,!!opts?.context]);
  if(!histories.has(k))histories.set(k,deps.history(root,at,opts));return histories.get(k);}};
 // Participation settlements are read once per run, back to the oldest open date (they are written on the day they
 // resolve, which can be days after the game).
 if(typeof deps.participation==="function"){const oldest=scope.dates[0]??scope.today,back=Math.min(MAX_CATCHUP_DAYS+1,Math.max(LOOKBACK_DAYS,Math.round((dt(scope.today+"T12:00:00Z")-dt(oldest+"T12:00:00Z"))/86400000)+1));
  let memo=null;runDeps.participation=(a,at)=>memo??=deps.participation(a,at,back);}
 for(const date of priorityOrder(scope.dates,scope.today)){
  if(clock()>=deadline){pendingDates.push(date);emit({status:"record_deferred_time_budget",date});continue;}
  const ms={},identityStats={};let t0=clock();const started=t0;
  const records=await build(a,date,now,runDeps,{phase:n=>{const t=clock();ms[n]=t-t0;t0=t;},stop:()=>clock()>=hardDeadline,identityStats});
  if(records.length)emit({status:"record_date_timing",date,ms,totalMs:clock()-started,tiers:records.length,...(Object.keys(identityStats).length?{identityStats}:{})});
  if(records.some(r=>r.deferred)){pendingDates.push(date);emit({status:"record_deferred_time_budget",date,phase:records[0].deferred});continue;}
  if(records.some(r=>!r.closed&&!r.state?.final))pendingDates.push(date);
  for(const r of records){
  if(r.closed){closedDates.add(date);continue;}
  if(!r.priorFinalUnverified){marketSideAdd(marketSide,date,r.tier,r.graded);gradedDates.add(date);}
  const summary={tier:r.tier,date,picks:r.picks,counts:r.counts,pendingReasons:r.pendingReasons,settledBy:r.settledBy,pendingKinds:r.pendingKinds,...(r.pendingDetail&&Object.keys(r.pendingDetail).length?{pendingDetail:r.pendingDetail}:{}),mode:r.mode,newlySettled:r.fresh,ready:r.ready,reports:r.state,...(r.plan?.legacyPartial?{legacyPartial:true}:{})};
  // Preview: print the planned record (owner-authorized derived names) without posting anything.
  if(preview){emit({status:"record_preview",...summary,text:r.items.map(it=>it.content)});continue;}
  if(!verified(r.tier)){emit(({status:"record_channel_unverified",...summary}));continue;}
  // Finish a stored, partly confirmed plan exactly as planned before planning anything new.
  if(r.open){const ok=await send(r,r.open.items,r.open.n);if(ok)await markDone(a,date,r.tier,r.open.n,now);emit({status:ok?"record_plan_resumed":"record_plan_incomplete",...summary,plan:r.open.n});continue;}
  // Fail closed: never publish while any posted pick can't be tied back to its original archived offer.
  if(r.priorFinalUnverified){emit({status:"record_prior_final_reconciliation_required",...summary});continue;}
  if(r.pendingReasons.identity_unresolved){emit(({status:"record_identity_unresolved_suppressed",...summary}));continue;}
  if(!r.mode||!r.items.length){emit(({status:r.state?.final?"record_final_confirmed":r.plan?.legacyPartial?"record_legacy_partial_held":"record_not_ready",...summary}));continue;}
  const n=r.state.plans,stored=await savePlan(a,date,r.tier,n,r.plan,r.items,now);
  emit(({status:"record_planned",...summary,plan:n,messages:stored.items.length}));
  if(await send(r,stored.items,n)){await markDone(a,date,r.tier,n,now);emit({status:"record_plan_confirmed",tier:r.tier,date,plan:n});}
  }
 }
 // Closed (final-confirmed) dates are not regraded, so they are listed rather than counted.
 if(gradedDates.size)emit({...marketSideSummary(marketSide,gradedDates),datesClosedNotCounted:[...closedDates].filter(d=>!gradedDates.has(d)).sort()});
 // Preview must remain read-only. Never overwrite the day's first checkpoint or silently
 // drop an unresolved date when the bounded index is full. The next run can retry safely.
 if(!preview&&!scope.existing){
  if(pendingDates.length>MAX_PENDING_DATES)throw Error("watchlist_pending_index_full");
  pendingDates.sort();
  await putOnce(a,pendingKey(scope.today),{kind:"watchlist_pending_dates_v1",date:scope.today,pendingDates});
  emit({status:"pending_dates_checkpoint_verified",date:scope.today,dates:pendingDates.length});
 }
 return log;
}
module.exports={participationIndex,pendingDetail,readManifests,run,marketSideAdd,marketSideSummary,wilson,priorityOrder,deliveryStatus,recordPosts,readPosts,gradePicks,recordItems,ready,plan,readState,savePlan,markDone,pickKey,build,resolveIdentities,openDates,PREFIX,REPORTS};
if(require.main===module)(async()=>{
 const D=require("./discord-bot-destinations.cjs"),{protectedWindow}=require("./elite-strikers-discord-outbound.cjs");
 const now=Date.now();
 if(protectedWindow(now)){console.log(JSON.stringify({status:"protected_window_skip"}));return;}
 const cfg=D.config(process.env);
 if(cfg.status!=="enabled"||!cfg.watchlist&&!cfg.standardWatchlist){console.log(JSON.stringify({status:"watchlist_not_enabled"}));return;}
 const {archiveFrom}=require("./morning-board-identity-join.cjs"),a=archiveFrom(process.env);
 const deps={discover:require("./multisport-board-model-intake.cjs").discover,convert:require("./morning-paper-research.cjs").fromPartner,exactOffers:require("./morning-paper-research.cjs").exactOffers,
  history:require("./morning-paper-research.cjs").history,participation:(a,at,back=LOOKBACK_DAYS)=>require("./resolve-pending-participation.cjs").readParticipation(a,at,back),asOfIdentity:(a,at,{fileCache=null}={})=>require("./current-independent-identity.cjs").asOfIdentity(a,at,{local:()=>require("./build-current-prop-identity-context.cjs").build(require("./build-current-prop-nfl-rush-context.cjs").ROOT,at,{cache:fileCache}).events}),root:require("node:path").resolve(__dirname,"..")};
 const v=await D.verify(process.env,cfg);
 // Report Standard configuration failure without starving verified Goblin records or failing a preview.
 if(v.status==="standard_destination_unverified"&&process.env.RECORD_PREVIEW!=="1")process.exitCode=1;
 if(![v.destinations?.goblinWatchlist,v.destinations?.standardWatchlist].includes("verified")){console.log(JSON.stringify({status:"watchlist_unverified"}));process.exitCode=1;return;}
 // Claims made under the original record IDs (before rolling reports) on the watchlist ledger paths.
 deps.legacyClaimed=async(dest,id)=>{for(const ch of [cfg.watchlist,cfg.standardWatchlist].filter(Boolean))for(const sfx of ["-confirmed.json","-reserved.json"])
  if(await a.read("morning/discord-bot-ledger/"+cfg.guildId+"/"+ch+"/"+dest+"/"+id+sfx,{missingOk:true}))return true;return false;};
 const send=async(r,items,label)=>{
  const out=await D.deliver(a,process.env,cfg,items,fetch,{botId:v.botId,production:true});
  console.log(JSON.stringify({status:deliveryStatus(out,items.length),plan:label,tier:r.tier,date:r.date,messages:items.length,remaining:Math.max(0,items.length-out.sent-out.alreadyClaimed),byRoute:out.byRoute,sent:out.sent,alreadyClaimed:out.alreadyClaimed,failed:out.failed,unconfirmedClaims:out.unconfirmedClaims}));
  if(out.failed||out.unconfirmedClaims)process.exitCode=1;
  return !out.failed&&!out.unconfirmedClaims&&out.sent+out.alreadyClaimed===items.length;
 };
 // The job has 20 minutes, including checkout and the 3-minute archive-only step: stop starting new dates after 12,
 // and stop starting new phases of a started date after 15. Lines are printed as they happen.
 await run(a,now,deps,{send,verified:t=>v.destinations?.[t+"Watchlist"]==="verified",preview:process.env.RECORD_PREVIEW==="1",
  deadline:now+12*60000,hardDeadline:now+15*60000,onLog:line=>{
  console.log(JSON.stringify(line.status?line:{status:"record_preview_text"}));if(line.text)for(const t of line.text)console.log(t);
  if(line.status==="record_identity_unresolved_suppressed")process.exitCode=1;}});
})().catch(e=>{console.error(JSON.stringify({status:"goblin_watchlist_record_failed",reason:String(e?.message||"error").replace(/[^a-z_ ]/gi,"").slice(0,60)}));process.exitCode=1;});


