# December 24 — exact Discord record membership reopening (handoff, not deployment)

Scope: RP-DISCORD-EXTERNAL-127-PRODUCTION / TEMP-WATCHLIST-RECORDS. Existing active owner is Claude Infrastructure. Base source blobs: scripts/goblin-watchlist-record.cjs `a29aebfcddb84fab1ae40f4173739ed509ad7bb2`; test/watchlist-rolling-record.test.cjs `83bd8259020c3acceaa4c04abbd015968ab4e8f5` verified against public main at 10:47 PT. No substantive files changed on GitHub by this handoff. No data access, Discord calls, paid requests or schedules added.

## Problem and acceptance

The record builder previously returned closed immediately for each tier with a confirmed final, even when a later exact confirmed original posting manifest appended an as-issued member absent from the final membership. It also treats final as sticky after a new complete update. Local tests on exact unmodified source: 28 existing passed, first new regression failed; the exact candidate now has 31/31 focused tests passing, including prior-final grade conflict and prior post-final update conflict. All fixture data is synthetic. This is not a claim that a particular live date has the reproduced defect.

Candidate reopens only for an uncovered member or already stored open plan, preserves immutable confirmed details/IDs, verifies prior final and subsequent update details before any new revision, resumes stored partial plans unchanged, emits a fixed hold reason when prior grade or display format cannot be safely reconciled. Prior formatting differences intentionally fail closed. No rewrite of past grades, no duplicate sends. Older dates outside existing bounded discovery are not covered by this candidate and need separate receipt-driven date discovery, not a blanket longer scan.

Last non-protected historical record evidence available: run 51627718420, Dec23 Goblin 28/60 confirmed parts, Standard 28/56. Dec22 revised final plans still outstanding. Later protected skips are not successful delivery. Verify actual dated receipts, no unchanged repost, no silent grade changes. Do not remove the roadmap hold until demonstrated in ordinary production.

## Candidate source and test patch for owner review

```diff
--- a/scripts/goblin-watchlist-record.cjs
+++ b/scripts/goblin-watchlist-record.cjs
@@ -215,7 +215,7 @@
 // (same IDs and content), so a grade that changes mid-delivery can never alter a half-sent revision.
 const planKey=(date,tier,n)=>REPORTS+date+"/"+tier+"/plan/"+n+".json",doneKey=(date,tier,n)=>REPORTS+date+"/"+tier+"/done/"+n+".json";
 async function readState(a,date,tier){
- const reported=new Set();let plans=0,done=0,open=null,final=false;
+ const reported=new Set();let plans=0,done=0,open=null,final=false,lastFinal=null,afterFinal=[];
  for(let n=0;n<1000;n++){
   const b=await a.read(planKey(date,tier,n),{missingOk:true});if(!b)break;
   const d=JSON.parse(b.toString("utf8"));
@@ -226,12 +226,14 @@
    let c;try{c=JSON.parse(receipt.toString("utf8"));}catch{throw Error("watchlist_report_done_invalid");}
    if(c?.kind!=="watchlist_report_done_v1"||c.date!==date||c.tier!==tier||c.n!==n||!(dt(c.confirmedAt)>=dt(d.plannedAt)))throw Error("watchlist_report_done_invalid");
    if(open)throw Error("watchlist_report_manifest_gap");
-   done++;for(const k of d.settled)reported.add(k);if(d.mode==="final")final=true;
+   done++;for(const k of d.settled)reported.add(k);final=d.mode==="final";
+   if(final){lastFinal={members:new Set(reported),items:d.items};afterFinal=[];}
+   else if(lastFinal)afterFinal.push({members:new Set(d.settled),items:d.items,mode:d.mode});
   }
   else if(open)throw Error("watchlist_report_manifest_gap");
   else open=d;
  }
- return {reported,plans,done,open,final};
+ return {reported,plans,done,open,final,lastFinal,afterFinal};
 }
 async function putOnce(a,k,obj){
  const bytes=Buffer.from(JSON.stringify(obj)+"\n");
@@ -302,6 +304,25 @@
  const id=hash(key(tier==="goblin"?["es_goblin_watchlist_record_v1",date,0]:["es_standard_watchlist_record_v1",date,0]));
  return await deps.legacyClaimed(tier+"Watchlist",id);
 }
+// Reopening a final record must not silently change any previously delivered grade.
+ // Reproduce the exact final item IDs and outputs from its original membership.
+ // Later confirmed partial updates may have had different pending totals; compare
+ // their immutable grade detail parts instead. Any legacy formatting or result
+ // conflict stays held for explicit reconciliation.
+function priorFinalMatches(state,date,tier,graded){
+ if(!state.lastFinal)return true;
+ const select=members=>graded.filter(g=>members.has(pickKey(g)));
+ const prior=select(state.lastFinal.members);
+ if(prior.length!==state.lastFinal.members.size||prior.some(g=>g.outcome==="pending"))return false;
+ const same=(a,b,ids)=>a.length===b.length&&a.every((x,i)=>x.content===b[i].content&&(!ids||x.id===b[i].id));
+ if(![false,true].some(revised=>same(recordItems(date,prior,tier,{mode:"final",revised}),state.lastFinal.items,true)))return false;
+ for(const d of state.afterFinal){
+  const fresh=select(d.members);
+  if(fresh.length!==d.members.size||fresh.some(g=>g.outcome==="pending"))return false;
+  if(!same(recordItems(date,graded,tier,{mode:d.mode,fresh}).slice(1),d.items.slice(1),false))return false;
+ }
+ return true;
+}
 // phase(name) records counts-only wall time per build phase; stop() true means the run's hard budget is spent, so
 // the date is deferred (kept in the checkpoint) before its next expensive phase instead of being cut off mid-way.
 async function build(a,date,now,deps,{phase=()=>{},stop=()=>false,identityStats=null}={}){
@@ -309,7 +330,11 @@
  if(!all.length)return [];
  // Closed dates (final confirmed for every tier that posted) cost no grading work.
  const tiers=[...new Set(all.map(p=>p.tier??"goblin"))];
- const states=new Map();for(const t of tiers)states.set(t,await readState(a,date,t));phase("read_state");
+ const states=new Map();for(const t of tiers){
+  const st=await readState(a,date,t);
+  const covered=all.filter(p=>(p.tier??"goblin")===t).every(p=>st.reported.has(pickKey(p)));
+  states.set(t,{...st,final:st.final&&!st.open&&covered});
+ }phase("read_state");
  if(tiers.every(t=>states.get(t).final))return tiers.map(tier=>({tier,date,picks:all.filter(p=>(p.tier??"goblin")===tier).length,closed:true,items:[]}));
  if(stop())return [{deferred:"resolve_identities",date}];
  const identities=await resolveIdentities(a,all,deps,date,now,stop,identityStats);phase("resolve_identities");
@@ -325,14 +350,16 @@
   const reasons={};for(const g of graded)if(g.reason&&g.outcome==="pending")reasons[g.reason]=(reasons[g.reason]??0)+1;
   const settledBy={};for(const g of graded){const b=g.outcome==="void"?"participation_void:"+g.reason:g.settledBy;if(b)settledBy[b]=(settledBy[b]??0)+1;}
   const kinds={};for(const g of graded)if(g.pendingKind)kinds[g.pendingKind]=(kinds[g.pendingKind]??0)+1;
-  const state=states.get(tier);let p=plan(date,graded,state,now);
+  const state=states.get(tier);
+  const priorFinalUnverified=!state.final&&!priorFinalMatches(state,date,tier,graded);
+  let p=priorFinalUnverified?{mode:null,fresh:[]}:plan(date,graded,state,now);
   // Before rolling reports, the original final IDs could already hold a partial (pending) record for this date.
   // Such a date gets no new provisional or update; only a labelled final revision once everything is graded.
   const legacy=state.done===0&&p.mode!==null&&await legacyPartial(a,date,tier,deps);
   if(legacy&&p.mode!=="final")p={mode:null,fresh:[],legacyPartial:true};
   const revised=p.mode==="final"&&(state.done>0||legacy);
   out.push({tier,date,picks:picks.length,counts,pendingReasons:reasons,settledBy,pendingKinds:kinds,mode:p.mode,fresh:p.fresh.length,ready:p.mode!==null,
-   state:{plans:state.plans,done:state.done,final:state.final},open:state.open,plan:p,
+   state:{plans:state.plans,done:state.done,final:state.final},open:state.open,plan:p,priorFinalUnverified,
    items:p.mode?recordItems(date,graded,tier,{mode:p.mode,fresh:p.fresh,revised}):[],graded});
  }
  return out;
@@ -402,7 +429,7 @@
   if(records.some(r=>!r.closed&&!r.state?.final))pendingDates.push(date);
   for(const r of records){
   if(r.closed){closedDates.add(date);continue;}
-  marketSideAdd(marketSide,date,r.tier,r.graded);gradedDates.add(date);
+  if(!r.priorFinalUnverified){marketSideAdd(marketSide,date,r.tier,r.graded);gradedDates.add(date);}
   const summary={tier:r.tier,date,picks:r.picks,counts:r.counts,pendingReasons:r.pendingReasons,settledBy:r.settledBy,pendingKinds:r.pendingKinds,mode:r.mode,newlySettled:r.fresh,ready:r.ready,reports:r.state,...(r.plan?.legacyPartial?{legacyPartial:true}:{})};
   // Preview: print the planned record (owner-authorized derived names) without posting anything.
   if(preview){emit({status:"record_preview",...summary,text:r.items.map(it=>it.content)});continue;}
@@ -410,6 +437,7 @@
   // Finish a stored, partly confirmed plan exactly as planned before planning anything new.
   if(r.open){const ok=await send(r,r.open.items,r.open.n);if(ok)await markDone(a,date,r.tier,r.open.n,now);emit({status:ok?"record_plan_resumed":"record_plan_incomplete",...summary,plan:r.open.n});continue;}
   // Fail closed: never publish while any posted pick can't be tied back to its original archived offer.
+  if(r.priorFinalUnverified){emit({status:"record_prior_final_reconciliation_required",...summary});continue;}
   if(r.pendingReasons.identity_unresolved){emit(({status:"record_identity_unresolved_suppressed",...summary}));continue;}
   if(!r.mode||!r.items.length){emit(({status:r.state?.final?"record_final_confirmed":r.plan?.legacyPartial?"record_legacy_partial_held":"record_not_ready",...summary}));continue;}
   const n=r.state.plans,stored=await savePlan(a,date,r.tier,n,r.plan,r.items,now);
--- a/test/watchlist-rolling-record.test.cjs
+++ b/test/watchlist-rolling-record.test.cjs
@@ -344,3 +344,66 @@
  const s=log.find(x=>x.status==="record_planned"&&x.tier==="goblin");a.ok(s);a.equal(s.mode,"final");a.deepEqual(s.settledBy,{"participation_void:did_not_play":1});
  a.equal(s.pendingReasons.did_not_play,undefined);
 });
+
+
+test("same-day final is reopened only for exact newly confirmed manifest members; final revision and partial retry remain deduplicated",async()=>{
+ const arch=memory(),date="2026-12-15",t1=Date.parse("2026-12-16T07:00:00Z"),t2=Date.parse("2026-12-16T07:30:00Z"),t3=Date.parse("2026-12-16T16:05:00Z");
+ const sent=new Set(),idMap=new Map([["1",ids.get("1")],["2",ids.get("2")],["3",ids.get("3")]]);let partial=false;
+ const send=async(r,items)=>{const it=partial?items.slice(0,1):items;for(const item of it)sent.add(item.id);return it.length===items.length;};
+ await R.recordPosts(arch,date,[m("1")],Date.parse(start)-3600000);
+ await runWith(arch,t1,idMap,[fin("p1",12)],send);
+ a.equal((await R.readState(arch,date,"goblin")).final,true);
+ const n=sent.size;
+ await runWith(arch,t1+1000,idMap,[fin("p1",12)],send);a.equal(sent.size,n);
+ // Another manifest is appended (recovery of earlier confirmed receipts); no original grade is changed.
+ await R.recordPosts(arch,date,[m("2"),m("3")],Date.parse(start)-3600000);
+ const pending=await runWith(arch,t2,idMap,[fin("p1",12)],send);
+ a.ok(pending.some(r=>r.date===date&&r.counts?.pending===2&&r.reports?.final===false));
+ a.equal(sent.size,n);
+ partial=true;
+ await runWith(arch,t3,idMap,[fin("p1",12),fin("p2",8)],send);
+ const updated=await R.readState(arch,date,"goblin");a.equal(updated.final,true);a.equal(updated.plans,2);a.ok(updated.open);const stored=updated.open.items.map(x=>x.id);
+ partial=false;
+ await runWith(arch,t3+3600000,idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);
+ const resumed=await R.readState(arch,date,"goblin");a.equal(resumed.final,false);a.equal(resumed.done,2);a.equal(resumed.open,null);a.ok(stored.every(x=>sent.has(x)));
+ await runWith(arch,t3+7200000,idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);
+ const st=await R.readState(arch,date,"goblin");a.equal(st.final,true);a.equal(st.reported.size,3);a.equal(st.plans,3);a.equal(st.done,3);a.equal(st.open,null);
+ const finalCount=sent.size;await runWith(arch,t3+10800000,idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);a.equal(sent.size,finalCount);
+});
+
+test("reopen does not revise old confirmed grades when changed or missing final evidence conflicts",async()=>{
+ const arch=memory(),date="2026-12-15",t1=Date.parse("2026-12-16T07:00:00Z"),t2=Date.parse("2026-12-16T16:05:00Z");
+ const sent=[],idMap=new Map([["1",ids.get("1")],["2",ids.get("2")]]);
+ const send=async(r,items)=>{sent.push(...items);return true;};
+ await R.recordPosts(arch,date,[m("1")],Date.parse(start)-3600000);
+ await runWith(arch,t1,idMap,[fin("p1",12)],send);
+ await R.recordPosts(arch,date,[m("2")],Date.parse(start)-3600000);
+ const n=sent.length;
+ for(const changed of [[fin("p1",9),fin("p2",8)],[fin("p2",8)]]){
+  const log=await runWith(arch,t2,idMap,changed,send);
+  a.ok(log.some(x=>x.date===date&&x.status==="record_prior_final_reconciliation_required"));
+  a.equal(sent.length,n);a.equal((await R.readState(arch,date,"goblin")).plans,1);
+ }
+ await runWith(arch,t2+3600000,idMap,[fin("p1",12),fin("p2",8)],send);
+ a.equal((await R.readState(arch,date,"goblin")).plans,2);
+ a.equal((await R.readState(arch,date,"goblin")).reported.size,2);
+ a.ok(sent.length>n);a.match(sent[n].content,/final record \(revision\)/);
+});
+
+test("a confirmed post-final update is also protected from changed outcome on the next recovered member",async()=>{
+ const arch=memory(),date="2026-12-15",t1=Date.parse("2026-12-16T07:00:00Z"),t2=Date.parse("2026-12-16T16:05:00Z");
+ const sent=[],idMap=new Map([["1",ids.get("1")],["2",ids.get("2")],["3",ids.get("3")]]);
+ const send=async(r,items)=>{sent.push(...items);return true;};
+ await R.recordPosts(arch,date,[m("1")],Date.parse(start)-3600000);
+ await runWith(arch,t1,idMap,[fin("p1",12)],send);
+ await R.recordPosts(arch,date,[m("2"),m("3")],Date.parse(start)-3600000);
+ await runWith(arch,t2,idMap,[fin("p1",12),fin("p2",8)],send);
+ const st=await R.readState(arch,date,"goblin");a.equal(st.final,false);a.equal(st.done,2);a.equal(st.afterFinal.length,1);
+ const n=sent.length;
+ const log=await runWith(arch,t2+3600000,idMap,[fin("p1",12),fin("p2",12),fin("p3",11)],send);
+ a.ok(log.some(x=>x.date===date&&x.status==="record_prior_final_reconciliation_required"));
+ a.equal(sent.length,n);
+ await runWith(arch,t2+7200000,idMap,[fin("p1",12),fin("p2",8),fin("p3",11)],send);
+ a.equal((await R.readState(arch,date,"goblin")).final,true);
+ a.equal((await R.readState(arch,date,"goblin")).reported.size,3);
+});
```

## Independent relevant findings

- #1537 now owns NHL off-day check and settlement parser fix, with strict existing noNhlGames helper (unique explicit date and games array); don't duplicate. No private workflows were triggered or modified here.
- #1534 merged. 51594357510 and 51624418870 actually pre-capture readiness; 51597992890 and 51646621624 are protected context skips, not evidence of NFL worker success. Acceptance: genuine ordinary full context phase receipts.
- 51639009338 stored 28,533 changed rows of 277,334 in one-base delta, 58,300,400 bytes, readback verified; no claim of downstream consumption yet. 51639838367 in progress. 
