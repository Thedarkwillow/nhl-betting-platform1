"use strict";
const {test}=require("node:test"),a=require("node:assert/strict"),{partition,collect,scan,urlFor}=require("../scripts/bdl-history-archive.cjs");
const trial={data:[{sport:"nba",tier:"paid_plus",status:"trialing",trial_conversion_status:"cancel_scheduled",trial_end:"2026-12-08T00:00:00Z"}]};
const clock=()=>Date.parse("2026-12-02T04:00:00Z");
function store(){const m=new Map();return {m,read:async(k)=>m.get(k)??null,putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,Buffer.from(v));return true;}};}
test("partition scope and historical lineup boundary",()=>{a.throws(()=>partition("lineups",2024,[1]));a.throws(()=>partition("shots",2026,[]));a.equal(urlFor(partition("shots",2026,[123]),null).searchParams.get("game_ids[]"),"123");});
test("resume from immutable cursor without fetching first page again",async()=>{const archive=store(),p=partition("games",2026),seen=[];const client=async u=>{if(u.pathname.includes("account"))return Response.json(trial);const c=u.searchParams.get("cursor");seen.push(c);return Response.json(c?{data:[{id:2,season:2026}],meta:{per_page:100}}:{data:[{id:1,season:2026}],meta:{next_cursor:1,per_page:100}});};
 const opts={key:"fixture",archive,clock,client,wait:async()=>{},partitions:[p],maxRequests:2};
 let r=await collect(opts);a.equal(r.results[0].complete,false);r=await collect(opts);a.equal(r.results[0].complete,true);a.deepEqual(seen,[null,"1"]);a.equal((await scan(archive,p)).rows,2);
 r=await collect(opts);a.equal(r.requests,1);a.equal(r.results[0].newPages,0);});
test("unconfirmed cancellation blocks data requests",async()=>{const archive=store();let calls=0;const r=await collect({key:"x",archive,clock,client:async()=>{calls++;return Response.json({data:[]});},wait:async()=>{}});a.equal(calls,1);a.equal(r.status,"trial_or_cancellation_unverified");a.equal(archive.m.size,1);});
test("endpoint denial holds the endpoint and no raw row is retained",async()=>{const archive=store();let calls=0;const r=await collect({key:"x",archive,clock,client:async()=>++calls===1?Response.json(trial):new Response("",{status:403}),wait:async()=>{}});a.equal(r.status,"archive_checkpoint_verified");a.equal(r.historySkipped[0].status,"source_http_403");a.equal(calls,2);a.equal(archive.m.size,2);});
test("tampered page refuses restore",async()=>{const archive=store(),p=partition("games",2026);await collect({key:"x",archive,clock,client:async u=>u.pathname.includes("account")?Response.json(trial):Response.json({data:[{id:1,season:2026}],meta:{}}),wait:async()=>{},partitions:[p],maxRequests:2});const k=[...archive.m.keys()].find(x=>x.includes('/page-'));const e=JSON.parse(archive.m.get(k));e.rawSha256="0".repeat(64);archive.m.set(k,Buffer.from(JSON.stringify(e)));await a.rejects(scan(archive,p),/archive_digest/);});

test("all-access scheduled cancellation uses actual trial_end, not billing period",async()=>{const r=await collect({key:"x",archive:store(),clock,wait:async()=>{},maxRequests:2,partitions:[partition("games",2026)],client:async u=>u.pathname.includes("account")?Response.json({data:[{sport:"all_access_v3",tier:"paid_plus",status:"active",trial_conversion_status:"cancel_scheduled",trial_end:"2026-12-08T00:00:00Z",current_period_end:"2027-01-08T00:00:00Z"}]}):Response.json({data:[],meta:{}})});a.equal(r.trial.endsAt,"2026-12-08T00:00:00Z");a.equal(r.status,"archive_checkpoint_verified");});

test("account evidence redacts unknown values and refuses cancellation conflicts",()=>{const {accountEvidence}=require("../scripts/bdl-history-archive.cjs");const v=accountEvidence({data:[{sport:"all_access_v3",tier:"paid_plus",status:"active",trial_conversion_status:"cancel_scheduled",cancel_at_period_end:false,trial_end:"2026-12-08T00:00:00Z",email:"private@example.com"},{sport:"SECRET",tier:"SECRET",status:"SECRET"}]},clock);a.equal(v.trial,null);a.equal(v.diagnostic.reason,"cancellation_unverified");a.ok(!JSON.stringify(v).includes("SECRET"));a.ok(!JSON.stringify(v).includes("private@example.com"));});

test("advanced partitions retain exact game scope and query type",()=>{const {validate}=require("../scripts/bdl-history-archive.cjs");const p=partition("tracking",2025,[1],"passing");a.equal(urlFor(p,null).pathname,"/nba/v1/stats/tracking");a.equal(urlFor(p,null).searchParams.get("type"),"passing");a.throws(()=>partition("shooting",2025,[1],"not_a_type"));a.throws(()=>validate(p,{data:[{id:1,game_id:1,player_id:2,type:"drives",stats:{}}],meta:{}},null),/advanced_scope/);a.equal(urlFor(partition("advanced",2025,[1]),null).searchParams.get("period"),"0");});

const ownerEntry={sport:"all_access_v3",tier:"paid_plus",status:"trialing",trial_conversion_status:null,cancel_at_period_end:false,trial_end:"2026-12-08T12:00:00Z"};
test("owner approval allows only explicit current all-access trial, not paid or ambiguous states",()=>{
 const {accountEvidence}=require("../scripts/bdl-history-archive.cjs");
 const read=(entries,opts={ownerTrialWindow:true},now=clock)=>accountEvidence({data:entries},now,opts).trial;
 a.equal(read([ownerEntry],{}),null);
 a.equal(read([ownerEntry]).ownerTrialWindow,true);
 a.equal(read([ownerEntry]).cancelScheduled,false);
 a.equal(read([ownerEntry]).stopAt,"2026-12-07T12:00:00.000Z");
 a.equal(read([{...ownerEntry,trial_end:"2026-12-09T03:21:00Z"}]).stopAt,"2026-12-08T03:00:00.000Z");
 a.equal(read([ownerEntry],{ownerTrialWindow:true},()=>Date.parse("2026-12-07T09:00:00Z")).stopAt,"2026-12-07T12:00:00.000Z");
 for(const changes of [{status:"active"},{status:"past_due"},{trial_conversion_status:"converted"},{trial_conversion_status:"payment_pending"},{trial_end:null},{trial_end:"2026-12-02T05:00:00Z"},{cancel_at_period_end:null}])a.equal(read([{...ownerEntry,...changes}]),null);
 a.equal(read([ownerEntry,ownerEntry]),null);
 a.equal(read([ownerEntry,{...ownerEntry,sport:"nba",status:"active"}]),null);
 a.equal(read([ownerEntry],{ownerTrialWindow:true},()=>Date.parse("2026-12-08T03:00:00Z")),null);
 a.equal(read([{...ownerEntry,trial_end:"2026-12-04T00:00:00Z"}]).stopAt,"2026-12-03T00:00:00.000Z");
});
test("approved trial stops before dispatch after crossing 24-hour cutoff and never calls after fixed stop",async()=>{
 const start=Date.parse("2026-12-02T04:00:00Z");let now=start,calls=0;
 const client=async()=>{calls++;return Response.json({data:[{...ownerEntry,trial_end:new Date(start+86400000+30000).toISOString()}]});};
 const r=await collect({key:"fixture",archive:store(),clock:()=>now,wait:async()=>{now+=16000;},client,ownerTrialWindow:true,maxRequests:2});
 a.equal(r.status,"trial_deadline");a.equal(calls,1);
 now=Date.parse("2026-12-08T03:00:00Z");calls=0;
 const stop=await collect({key:"fixture",archive:store(),clock:()=>now,client,ownerTrialWindow:true,maxRequests:2});
 a.equal(stop.status,"trial_deadline");a.equal(calls,0);
});
test("approved trial actually archives bounded data and keeps normal strict default",async()=>{
 let calls=0;const archive=store(),p=partition("games",2026);
 const client=async u=>{calls++;return u.pathname.includes("account")?Response.json({data:[ownerEntry]}):Response.json({data:[{id:1,season:2026}],meta:{}});};
 const options={key:"fixture",archive,clock,client,wait:async()=>{},maxRequests:2,partitions:[p]};
 a.equal((await collect(options)).status,"trial_or_cancellation_unverified");
 const r=await collect({...options,ownerTrialWindow:true});
 a.equal(r.status,"archive_checkpoint_verified");a.equal(r.requests,2);a.equal(calls,3);a.equal((await scan(archive,p)).rows,1);
});

test("scheduled batch requires real pilot, honors morning and absolute deadline, and stops on durable denial",async()=>{
 const {runWindow,protectedWindow}=require("../scripts/bdl-history-archive.cjs"), archive=store(),p=partition("games",2026);
 let calls=0;const opts={archive,key:"fixture",clock,wait:async()=>{},client:async()=>{calls++;return new Response("",{status:403});},scheduled:true,maxRequests:2};
 a.equal((await runWindow(opts)).status,"pilot_readback_required");a.equal(calls,0);
 a.equal((await runWindow({...opts,clock:()=>Date.parse("2026-12-02T14:00:00Z")})).status,"protected_morning_window");a.equal(calls,0);
 a.equal((await runWindow({...opts,clock:()=>Date.parse("2026-12-08T03:00:00Z")})).status,"trial_deadline");a.equal(calls,0);
 a.equal(protectedWindow(Date.parse("2026-12-02T19:00:00Z")),false);
 await collect({archive,key:"fixture",clock,wait:async()=>{},ownerTrialWindow:true,partitions:[p],maxRequests:2,client:async u=>u.pathname.includes("account")?Response.json({data:[ownerEntry]}):Response.json({data:[{id:1,season:2026}],meta:{next_cursor:1}})});
 a.equal((await runWindow(opts)).status,"source_http_403");a.equal(calls,1);
 const held=await runWindow(opts);a.equal(held.status,"prior_collection_hold");a.equal(held.holdReason,"source_http_403");a.equal(calls,1);
});
test("per-request boundary blocks a data request that would cross protected morning",async()=>{
 let now=Date.parse("2026-12-02T12:59:30Z"),calls=0;
 const r=await collect({archive:store(),key:"fixture",clock:()=>now,wait:async()=>{now+=16000},ownerTrialWindow:true,protectMorning:true,maxRequests:2,client:async()=>{calls++;return Response.json({data:[ownerEntry]});}});
 a.equal(r.status,"protected_morning_window");a.equal(calls,1);
});

test("NBA archive rotation favors the four research classes before the owner trial ends and never drops or reorders the rest",()=>{const {interleaveNba}=require("../scripts/bdl-history-archive.cjs");const kinds=["stats","advanced","defense","shots","matchups","shooting","tracking","lineups","lineupstats"];const parts=kinds.map(kind=>({kind}));const first=new Set();for(let i=0;i<2;i++){const o=interleaveNba(parts,i*1800000).map(x=>x.kind);first.add(o[3]);a.deepEqual(o.slice(0,3),["stats","advanced","lineups"]);a.deepEqual(o.slice(5),["matchups","shooting","tracking","lineupstats"]);a.equal(o.length,9);}a.deepEqual([...first].sort(),["defense","shots"]);a.equal(interleaveNba([{kind:"unknown"},{kind:"stats"}],0)[0].kind,"stats");a.deepEqual(parts.map(x=>x.kind),kinds);});

test("denied historical endpoint is held across seasons and never blocks independent entitled endpoints",async()=>{const archive=store(),nba=partition("games",2026),next=partition("games",2025),nhl=require("../src/bdl-multisport-history.cjs").scope("NHL","games",2026),seen=[];const client=async u=>{seen.push(u.pathname);if(u.pathname.includes("account"))return Response.json({data:[ownerEntry]});if(u.pathname.includes("/nba/"))return new Response("",{status:403});return Response.json({data:[{id:1,season:2026}],meta:{}});};const opts={key:"fixture",archive,clock,wait:async()=>{},client,ownerTrialWindow:true,maxRequests:4,partitions:[nba,next,nhl]};const r=await collect(opts);a.equal(r.status,"archive_checkpoint_verified");a.equal(r.historySkipped.length,1);a.equal((await scan(archive,nhl)).rows,1);a.equal(seen.filter(x=>x.includes("/nba/")).length,1);seen.length=0;await collect(opts);a.deepEqual(seen,["/account/v1/subscriptions"]);});

test("scheduled and trusted fallback share one actual half-hour claim without relabeling the trigger",async()=>{
 const {claimBulkWindow}=require("../scripts/bdl-history-archive.cjs"),archive=store(),runId="12345",upstreamRun="98765";
 const x=await claimBulkWindow(archive,{clock,trigger:"workflow_run",runId,upstreamRun});
 a.equal(x.claimed,true);
 const row=JSON.parse([...archive.m.values()][0]);a.equal(row.trigger,"workflow_run");a.equal(row.upstreamRun,upstreamRun);
 a.equal((await claimBulkWindow(archive,{clock,trigger:"schedule",runId:"12346"})).claimed,false);
 a.equal((await claimBulkWindow(archive,{clock:()=>clock()+1800000,trigger:"schedule",runId:"12347"})).claimed,true);
 await a.rejects(claimBulkWindow(archive,{clock,trigger:"workflow_run",runId}),/untrusted_bulk_trigger/);
 await a.rejects(claimBulkWindow(archive,{clock,trigger:"pull_request",runId}),/untrusted_bulk_trigger/);
});

test("bounded shot priority uses only exact complete box partner, retains other lanes and rotation",async()=>{
 const {prioritizeNbaShotPair}=require("../scripts/bdl-history-archive.cjs");
 const p=partition("shots",2026,[1,2]),b=partition("stats",2026,[1,2]),q=partition("shots",2026,[3,4]),c=partition("stats",2026,[3,4]),old=partition("shots",2025,[1,2]),other=partition("advanced",2026,[1,2]);
 const parts=[other,old,p,b,q,c],seen=[];
 const read=async x=>{seen.push(x.id);return {complete:x.id===c.id};};
 const result=await prioritizeNbaShotPair(parts,0,read);
 a.deepEqual(result,[q,other,old,p,b,c]);a.deepEqual(seen,[b.id,p.id,c.id,q.id]);
 seen.length=0;a.equal(await prioritizeNbaShotPair(parts,1800000,read),parts);a.deepEqual(seen,[]);
 const schedule=[partition("games",2023),...parts];a.equal(await prioritizeNbaShotPair(schedule,0,read),schedule);
 const complete=async()=>({complete:true});a.equal(await prioritizeNbaShotPair(parts,0,complete),parts);
 a.equal(await prioritizeNbaShotPair([p,c],0,read).then(x=>x[0]),p);
});

test("when no complete shot partner exists, resume a partial box with retained shots rather than starting an unrelated partition",async()=>{
 const {prioritizeNbaShotPair}=require("../scripts/bdl-history-archive.cjs");const p=partition("shots",2026,[1,2]),b=partition("stats",2026,[1,2]),other=partition("advanced",2026,[1,2]);
 const r=await prioritizeNbaShotPair([other,p,b],0,async x=>({complete:false,rows:x.id===p.id||x.id===b.id?100:0}));a.deepEqual(r,[b,p,other]);
});

test("retained shot pages prioritize their missing exact box partner even with zero box pages",async()=>{
 const {prioritizeNbaShotPair}=require("../scripts/bdl-history-archive.cjs");
 const p=partition("shots",2026,[1,2]),b=partition("stats",2026,[1,2]),q=partition("shots",2026,[3,4]),c=partition("stats",2026,[3,4]),other=partition("advanced",2026,[1,2]);
 const parts=[other,q,c,p,b];
 const states=new Map([[p.id,{rows:100,complete:false}],[b.id,{rows:0,complete:false}],[c.id,{rows:200,complete:true}],[q.id,{rows:0,complete:false}]]);
 const result=await prioritizeNbaShotPair(parts,0,async x=>states.get(x.id));a.deepEqual(result,[b,p,other,q,c]);a.equal(new Set(result.map(x=>x.id)).size,parts.length);
 states.set(p.id,{rows:200,complete:true});a.deepEqual(await prioritizeNbaShotPair(parts,0,async x=>states.get(x.id)),[b,other,q,c,p]);
});
test("a transient 5xx hold gets one bounded recovery; a repeat failure ends it; 4xx holds never reopen",async()=>{
 const {runWindow}=require("../scripts/bdl-history-archive.cjs"),archive=store(),p=partition("games",2026);
 await collect({archive,key:"fixture",clock,wait:async()=>{},ownerTrialWindow:true,partitions:[p],maxRequests:2,client:async u=>u.pathname.includes("account")?Response.json({data:[ownerEntry]}):Response.json({data:[{id:1,season:2026}],meta:{next_cursor:1}})});
 let calls=0;const fail=async u=>{calls++;return u.pathname.includes("account")?Response.json({data:[ownerEntry]}):new Response("",{status:502});};
 const opts={archive,key:"fixture",clock,wait:async()=>{},scheduled:true,maxRequests:60};
 a.equal((await runWindow({...opts,client:fail})).status,"source_http_502");
 const holdKeys=[...archive.m.keys()].filter(k=>k.endsWith("owner-trial-dec2026-hold.json"));a.equal(holdKeys.length,1);
 calls=0;const rec=await runWindow({...opts,client:fail});
 a.equal(rec.status,"source_http_502");a.equal(rec.recovery.ok,false);a.ok(calls<=8);
 calls=0;const after=await runWindow({...opts,client:fail});
 a.equal(after.status,"prior_collection_hold");a.equal(after.recovery,"exhausted");a.equal(calls,0);
});
test("a successful 5xx recovery needs readback-verified new pages and then lets collection continue",async()=>{
 const {runWindow}=require("../scripts/bdl-history-archive.cjs"),archive=store(),p=partition("games",2026);
 const ok=async u=>u.pathname.includes("account")?Response.json({data:[ownerEntry]}):Response.json({data:[{id:Math.floor(Math.random()*1e9),season:2026}],meta:{next_cursor:1}});
 await collect({archive,key:"fixture",clock,wait:async()=>{},ownerTrialWindow:true,partitions:[p],maxRequests:2,client:ok});
 const opts={archive,key:"fixture",clock,wait:async()=>{},scheduled:true,maxRequests:60};
 await runWindow({...opts,client:async u=>u.pathname.includes("account")?Response.json({data:[ownerEntry]}):new Response("",{status:503})});
 const rec=await runWindow({...opts,client:ok});
 a.equal(rec.status,"archive_checkpoint_verified");a.equal(rec.recovery.ok,true);a.ok(rec.recovery.newPages>0);
 const next=await runWindow({...opts,clock:()=>clock()+1800000,client:ok});
 a.equal(next.status,"archive_checkpoint_verified");a.equal(next.recovery,undefined);
});
