"use strict";
const t=require("node:test"),a=require("node:assert/strict");
const {run}=require("../scripts/scheduled-direct-prizepicks-morning.cjs");
const {build}=require("../scripts/report-nfl-live-prop-readiness.cjs");
const fixed="2026-11-30T17:05:00Z",env={GITHUB_EVENT_NAME:"schedule",GITHUB_EVENT_SCHEDULE:"3 9 * * *",
 GITHUB_RUN_ATTEMPT:"1",GITHUB_REF:"refs/heads/main",GITHUB_RUN_ID:"12345"};
const vault=(m=new Map())=>({putIfAbsent:async(k,v)=>{if(m.has(k))return false;m.set(k,v);return true;},read:async k=>m.get(k)??null});
t("NFL no-source reports retain all strict negative release fields",()=>{
 const x=build({now:fixed});
 for(const [k,v] of Object.entries({rowsAudited:0,researchOnly:true,probabilitiesNotCalibrated:true,
  automaticWagersPlaced:0,payoutExpectedValue:null,bookableApproved:0,bettingEligible:false}))a.equal(x[k],v,k);
});
t("scheduled zero-paid direct capture records an in-hour digest and fallback verifies without another pull",async()=>{
 const a0=vault();let calls=0;
 const opts={clock:()=>fixed,make:()=>a0,pull:async l=>{calls++;return {rows:Array(l.minimumRows).fill(["restricted"]),receivedAt:fixed};}};
 const r=await run(env,opts);a.equal(r.status,"scheduled_partner_scopes_verified");a.equal(calls,3);
 a.equal(r.paidRequests,0);a.equal(r.scopes.length,3);a.deepEqual(r.scopes.map(x=>x.sport),["NHL","NFL","NBA"]);a.ok(!JSON.stringify(r).includes('["restricted"]'));
 const s=await run({...env,GITHUB_RUN_ID:"54321",GITHUB_EVENT_SCHEDULE:"13 9 * * *"},opts);
 a.equal(s.status,"scheduled_partner_scopes_verified");a.equal(calls,3);
 for(const override of [{GITHUB_EVENT_NAME:"workflow_dispatch"},{GITHUB_EVENT_SCHEDULE:"3 6 * * *"},{GITHUB_RUN_ATTEMPT:"2"}])
  a.equal((await run({...env,...override},opts)).status,"outside_original_scheduled_window");
});
t("a manual archive cannot satisfy the scheduled receipt",async()=>{
 const v=vault(new Map([["morning/2026-11-30/09/partner-prizepicks/NBA.json",Buffer.from("{}")]]));
 const r=await run(env,{clock:()=>fixed,make:()=>v,pull:async()=>{throw Error("unavailable");}});
 a.equal(r.status,"scheduled_partner_scopes_incomplete");const nba=r.scopes.find(x=>x.sport==="NBA");a.equal(nba.status,"existing_board_without_scheduled_receipt");a.equal(nba.scheduledCaptureVerified,false);
});
t("an NHL board is not required on a day the official schedule lists no games, and only then",async()=>{
 const {COLUMNS}=require("../src/partner-prizepicks-board.cjs");
 const {noNhlGames}=require("../scripts/scheduled-direct-prizepicks-morning.cjs");
 const week=(games,over={})=>({gameWeek:Array.from({length:7},(_,i)=>{const n=i?3:games,date=new Date(Date.UTC(2026,10,30+i)).toISOString().slice(0,10);
  return {date,numberOfGames:n,games:Array(n).fill({id:1})};}),...over});
 a.equal(noNhlGames(week(0),"2026-11-30"),true);
 for(const bad of [week(5),week(0,{gameWeek:[]}),{},null,{gameWeek:week(0).gameWeek.slice(1)}])a.equal(noNhlGames(bad,"2026-11-30"),false);
 const short=message=>async l=>{if(l.sport==="NHL")throw Error(message);return {rows:Array.from({length:l.minimumRows},(_,i)=>COLUMNS.map(k=>k==="projectionId"?String(i+1):null)),receivedAt:fixed};};
 const go=(v,message,schedule)=>run(env,{clock:()=>fixed,make:()=>v,pull:short(message),schedule});
 const incomplete="Incomplete NHL partner response or unexpected pagination",nhl=r=>r.scopes.find(x=>x.sport==="NHL");
 const v=vault(),r=await go(v,incomplete,async()=>week(0));
 a.equal(r.status,"scheduled_partner_scopes_verified");a.equal(nhl(r).status,"no_official_games_today");a.equal(nhl(r).scheduledCaptureVerified,false);
 // A game day, an unreachable schedule and a refused request all stay failures.
 for(const [message,schedule] of [[incomplete,async()=>week(5)],[incomplete,async()=>{throw Error("offline");}],["NHL partner endpoint HTTP 403 after 1 attempts",async()=>week(0)],["NHL partner endpoint HTTP 429 after 1 attempts",async()=>week(0)]]){
  const x=await go(vault(),message,schedule);a.equal(x.status,"scheduled_partner_scopes_incomplete");a.notEqual(nhl(x).status,"no_official_games_today");
 }
 // A late schedule fire accepts the stored no-game receipt, but still needs the NFL capture.
 const late={clock:()=>"2026-11-30T20:05:00Z",make:()=>v,pull:async()=>{throw Error("no request expected");}};
 const l=await run(env,late);a.equal(l.status,"late_schedule_existing_verified_capture");a.equal(nhl(l).status,"no_official_games_today");
 a.equal((await run(env,{...late,make:()=>vault()})).status,"outside_original_scheduled_window");
});
t("esports archive absence is reported distinctly and a tampered batch cannot enter the exact join audit",async()=>{
 const {load}=require("../scripts/materialize-esports-authorized-finals.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs");
 const fs=require("node:fs"),path=require("node:path"),os=require("node:os");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"esports-finals-"));
 try{
  const m=new Map(),v=vault(m),base="esports/authorized-finals/v1/";
  a.deepEqual(await load(v,dir),{status:"no_authorized_final_batches",batches:0});
  const doc=Buffer.from(JSON.stringify({kind:"authorized_esports_final_result_batch_v1",sourceAuthorized:true,offers:[],finals:[]}));
  const digest=sha(doc);
  m.set(base+"latest.json",Buffer.from(JSON.stringify({kind:"restricted_esports_authorized_final_index_v1",sha256:[digest]})));
  m.set(base+"batches/"+digest+".json",Buffer.from("{}"));
  await a.rejects(load(v,dir),/batch_readback_unverified/);
  m.set(base+"batches/"+digest+".json",doc);
  a.equal((await load(v,dir)).batches,1);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
t("concurrent NFL card writes keep the remote winner instead of forcing stale data",()=>{
 const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),cp=require("node:child_process");
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"nfl-publish-race-"));
 const git=(cwd,...args)=>cp.execFileSync("git",args,{cwd,stdio:["ignore","pipe","pipe"]}).toString();
 try{
  git(tmp,"init","--bare","remote");
  git(tmp,"clone","remote","a"); const one=path.join(tmp,"a");
  git(one,"switch","-c","main"); git(one,"config","user.name","test"); git(one,"config","user.email","test@example.test");
  const f="data/nfl-research-cards.json";
  const write=(root,v)=>{fs.mkdirSync(path.join(root,"data"),{recursive:true});fs.writeFileSync(path.join(root,f),v+"\n");git(root,"add",f);git(root,"commit","-m",v);};
  write(one,"base");git(one,"push","origin","HEAD:main");
  git(tmp,"clone","-b","main","remote","b"); const two=path.join(tmp,"b");
  git(two,"config","user.name","test");git(two,"config","user.email","test@example.test");
  write(one,"new winner");git(one,"push","origin","HEAD:main");write(two,"stale");
  const result=cp.execFileSync("bash",[path.resolve(__dirname,"../scripts/push-safe-nfl-cards.sh")],{cwd:two,stdio:["ignore","pipe","pipe"]}).toString();
  a.match(result,/superseded_by_concurrent_card_publish/);
  a.equal(git(two,"show","origin/main:"+f).trim(),"new winner");
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
t("UTC schedules handle both Pacific offsets, reject the inactive offset and cannot borrow another slot",async()=>{
 const {morningCronSlot}=require("../scripts/public-morning-readiness.cjs"),clock=s=>Date.parse(s);
 a.equal(morningCronSlot("3 17 * * *",clock("2026-11-30T17:04:00Z"),[3]),"09");
 a.equal(morningCronSlot("3 16 * * *",clock("2026-11-30T17:04:00Z"),[3]),null);
 a.equal(morningCronSlot("3 16 * * *",clock("2026-07-01T16:04:00Z"),[3]),"09");
 a.equal(morningCronSlot("3 17 * * *",clock("2026-07-01T17:04:00Z"),[3]),null);
 const r=await run({...env,GITHUB_EVENT_SCHEDULE:"3 16 * * *"},{clock:()=>fixed,
  make:()=>{throw Error("should not open storage for the inactive offset");}});
 a.equal(r.status,"outside_original_scheduled_window");
});

t("mismatched known scheduled cron recovers actual Pacific hour, never another hour",async()=>{const {actualMorningTrigger}=require("../scripts/public-morning-readiness.cjs");const at="2026-12-02T14:06:13Z";a.equal(actualMorningTrigger("33 16 * * *",Date.parse(at),[33],{recover:true}).slot,"06");a.equal(actualMorningTrigger("33 16 * * *",Date.parse(at),[33]).slot,null);a.equal(actualMorningTrigger("33 16 * * *",Date.parse("2026-12-02T15:06:13Z"),[33],{recover:true}).slot,null);a.equal(actualMorningTrigger("50 10 * * *",Date.parse(at),[19],{recover:true}).slot,null);const v=vault();let calls=0;const opt={clock:()=>at,make:()=>v,pull:async l=>{calls++;return {rows:Array(l.minimumRows).fill(["restricted"]),receivedAt:at};}};const r=await run({...env,GITHUB_EVENT_SCHEDULE:"33 16 * * *",ACTUAL_HOUR_RECOVERY:"true"},opt);a.equal(r.slot,"06");a.equal(r.triggerIdentification,"actual_hour_schedule_recovery");a.equal(r.status,"scheduled_partner_scopes_verified");a.equal(calls,3);await run({...env,GITHUB_EVENT_SCHEDULE:"3 14 * * *",ACTUAL_HOUR_RECOVERY:"true"},opt);a.equal(calls,3);});

t("external collector trigger binds actual Pacific date and slot, never an ordinary manual or late run",async()=>{const {externalMorningTrigger}=require("../scripts/public-morning-readiness.cjs");const x={...env,GITHUB_EVENT_NAME:"workflow_dispatch",EXTERNAL_MORNING_DATE:"2026-11-30",EXTERNAL_MORNING_SLOT:"09",EXTERNAL_MORNING_ATTEMPT:"3"};a.equal(externalMorningTrigger(x,Date.parse(fixed),[3,13,33]).mode,"external_in_hour_dispatch");for(const bad of [{EXTERNAL_MORNING_DATE:"2026-11-29"},{EXTERNAL_MORNING_SLOT:"06"},{EXTERNAL_MORNING_ATTEMPT:"99"},{GITHUB_RUN_ATTEMPT:"2"}])a.equal(externalMorningTrigger({...x,...bad},Date.parse(fixed),[3,13,33]).slot,null);a.equal(externalMorningTrigger(x,Date.parse("2026-11-30T18:00:00Z"),[3,13,33]).slot,null);});

t("late local partner cron is a zero-call no-op only when all original same-slot claims and board digests verify",async()=>{
 const m=new Map(),v=vault(m),{COLUMNS}=require("../src/partner-prizepicks-board.cjs");
 const opt={clock:()=>fixed,make:()=>v,pull:async l=>({rows:Array.from({length:l.minimumRows},(_,i)=>COLUMNS.map(k=>k==="projectionId"?String(i+1):null)),receivedAt:fixed})};
 const original=await run(env,opt);a.equal(original.status,"scheduled_partner_scopes_verified");
 let calls=0;const late={...opt,clock:()=>"2026-11-30T21:55:00Z",pull:async()=>{calls++;throw Error("late call");}};
 const r=await run(env,late);a.equal(r.status,"late_schedule_existing_verified_capture");a.equal(r.scheduledCaptureVerified,false);a.equal(calls,0);
 m.set("morning/2026-11-30/09/partner-prizepicks/NFL.json",Buffer.from("{}"));
 a.equal((await run(env,late)).status,"outside_original_scheduled_window");a.equal(calls,0);
});
t("late Underdog cron requires full matching native slot receipts and a claim; corruption still fails",async()=>{
 const {run:ud}=require("../scripts/underdog-native-morning.cjs"),{sha}=require("../scripts/morning-board-identity-join.cjs");
 const m=new Map(),v=vault(m),base="morning/2026-11-30/09/underdog-native/scheduled",sourceDigest="a".repeat(64),slot="09",date="2026-11-30",sport="NFL";
 const body=Buffer.from(JSON.stringify({kind:"restricted_underdog_native_research_v1",source:"https://api.underdogfantasy.com/v1/over_under_lines",at:fixed,httpDate:fixed,sourceDigest,platform:"Underdog",date,slot,trigger:"workflow_dispatch",triggerIdentification:"external_in_hour_dispatch",sport,researchOnly:true,appAvailabilityVerified:false,rows:[{offerId:"one"}]})+"\n"),digest=sha(body);
 const set=(key,x)=>m.set(base+"/"+key,Buffer.from(JSON.stringify(x)+"\n"));
 set("complete-counts.json",{kind:"underdog_scheduled_slot_complete_v1",date,slot,at:fixed,groups:1});
 set("attempt-7.json",{at:"2026-11-30T17:04:00Z",runId:"12345",cron:null});
 set("NFL-receipt.json",{kind:"underdog_scheduled_paper_input_v1",date,slot,sport,at:fixed,readbackAt:fixed,archiveDigest:digest,sourceDigest,rows:1,trigger:"workflow_dispatch",triggerIdentification:"external_in_hour_dispatch"});
 m.set(base+"/NFL-"+digest+".json",body);let calls=0;
 const opts={clock:()=>"2026-11-30T21:55:00Z",archiveFactory:()=>v,client:async()=>{calls++;throw Error("late call");}};
 const e={...env,GITHUB_EVENT_SCHEDULE:"7 9 * * *"};
 const r=await ud(e,opts);a.equal(r.status,"late_schedule_existing_verified_capture");a.equal(r.scheduledCaptureVerified,false);a.equal(r.priorVerifiedGroups,1);
 m.delete(base+"/NFL-"+digest+".json");a.equal((await ud(e,opts)).status,"outside_original_trigger");a.equal(calls,0);
});

t("optional NBA partner scope is pulled once per slot but never blocks NHL/NFL acceptance",async()=>{
 const v=vault();let nba=0;
 const opt={clock:()=>fixed,make:()=>v,pull:async l=>{if(l.sport==="NBA"){nba++;throw Error("NBA partner endpoint HTTP 503");}return {rows:Array(l.minimumRows).fill(["restricted"]),receivedAt:fixed};}};
 const r=await run(env,opt);
 a.equal(r.status,"scheduled_partner_scopes_verified");a.equal(nba,1);
 const x=r.scopes.find(s=>s.sport==="NBA");a.equal(x.scheduledCaptureVerified,false);a.equal(x.status,"source_or_archive_unverified");
 a.ok(r.scopes.filter(s=>s.sport!=="NBA").every(s=>s.scheduledCaptureVerified));
 // A second attempt in the same slot reuses the claim and never re-pulls NBA.
 await run({...env,GITHUB_RUN_ID:"54321"},opt);a.equal(nba,1);
});
