"use strict";
const {test}=require("node:test"),a=require("node:assert/strict");
const {joinReport,sha}=require("../scripts/morning-board-identity-join.cjs");
const {decode,readSource,run}=require("../scripts/underdog-native-morning.cjs");
const {stage}=require("../scripts/stage-underdog-native-coverage.cjs");
const {sanitize}=require("../src/current-prop-morning-coverage.cjs");
const date="2026-11-29",slot="06",at=date+"T14:07:05.000Z",read=date+"T14:07:10.000Z",start=date+"T18:00:00.000Z";
const row={source_projection_id:"private-offer",player:{name:"Research Sample",id:"private-athlete",team:"CIN",position:"RB"},
 event:{id:"private-game",starts_at:start,home_team:{code:"CIN"},away_team:{code:"NO"}},
 observed_at:at,market:{stat:"Rush Yards",period:"Full"}};
const ctx=[{sport:"NFL",source:"Independent sample roster",observedAt:date+"T14:00:00.000Z",startAt:start,eventId:"official-event",
 teams:[{code:"CIN"},{code:"NO"}],roster:[{playerId:"official-player",team:"CIN",name:"Research Sample",position:"HB"}]}];
const body={kind:"public_morning_restricted_board_v1",platform:"PrizePicks",league:"NFL",date,slot,sourceObservedAt:at,firstReadAt:read,lastReadAt:read,rows:[row]};
const source=Buffer.from(JSON.stringify(body)),sourceKey="morning/"+date+"/"+slot+"/prizepicks/NFL.json";
function report(){
 const receipt={kind:"public_morning_archive_readback_v1",platform:"PrizePicks",league:"NFL",date,slot,sourceObservedAt:at,
  firstReadAt:read,lastReadAt:read,offers:1,archiveReadbackAt:read,sha256:sha(source),archiveReadbackVerified:true,rawRowsPublished:0};
 return {kind:"public_morning_readiness_v1",timing:{status:"started_in_slot",date,slot,sameWindow:true},
  capture:{platforms:[{platform:"PrizePicks",archiveReceipts:[receipt]}]}};
}
function store(input={}){
 const cache=new Map(Object.entries(input));
 return {cache,read:async k=>cache.get(k),putIfAbsent:async(k,v)=>{if(cache.has(k))return false;cache.set(k,v);return true;}};
}
const uf={id:"native-line",over_under_id:"underlying",live_event:false,expires_at:null,updated_at:at,
 stat_value:"41.5",status:"active",line_type:"balanced",over_under:{id:"underlying",
  appearance_stat:{appearance_id:"appearance",match_id:1,match_type:"Game",display_stat:"Rush Yards",stat:"rushing_yds"}},
 options:[{id:"side-1",over_under_line_id:"native-line",status:"active",choice:"higher",updated_at:at,payout_multiplier:"1.0",odds:{fantasy:{type:"precision"}}}]};
const feed=()=>({over_under_lines:[uf],games:[{id:1,type:"Game",sport_id:"NFL",status:"scheduled",scheduled_at:start,
 title:"NO @ CIN",home_team_id:"home",away_team_id:"away"}],
 players:[{id:"athlete",sport_id:"NFL",first_name:"Research",last_name:"Sample",position_name:"RB"}],
 appearances:[{id:"appearance",match_id:1,match_type:"Game",type:"Player",player_id:"athlete",team_id:"home"}]});
const response=d=>new Response(JSON.stringify(d),{headers:{"Content-Type":"application/json",Date:new Date(at).toUTCString()}});
test("scheduled join binds board digest to immutable restricted mapping and publishes only counts",async()=>{
 const r=report(),s=store({[sourceKey]:source});
 const result=await joinReport(r,s,()=>ctx);
 a.equal(result.results[0].matchedRows,1);
 a.doesNotMatch(JSON.stringify(result),/official-player|private-offer|Research Sample/);
 a.match([...s.cache.values()][1].toString(),/official-player/);
 a.deepEqual(await joinReport(r,s,()=>ctx),result);
 const publicRow=sanitize({...r,researchJoins:result},"42").results.find(x=>x.platform==="PrizePicks"&&x.sport==="NFL");
 a.deepEqual(publicRow.researchJoin,{matchedRows:1,sourceRows:1});
 a.equal((await joinReport(r,store({[sourceKey]:Buffer.from("changed")}),()=>ctx)).results[0].status,"research_join_unverified");
 a.equal((await joinReport({...r,timing:{...r.timing,sameWindow:false}},s,()=>ctx)).results.length,0);
});
test("Underdog original-source contract keeps active fantasy side and rejects stale, cross-linked and expired rows",async()=>{
 const d=feed(),dec=decode(d,at);
 a.equal(dec.groups.NFL[0].native.threshold,41.5);
 a.deepEqual(dec.groups.NFL[0].native.sides,[{id:"side-1",side:"higher",payoutMultiplier:1}]);
 for(const change of [{expires_at:at},{status:"inactive"},{live_event:true},{options:[{...uf.options[0],over_under_line_id:"wrong"}]},
   {options:[{...uf.options[0],odds:{sportsbook:{}}}]}]){
  a.equal(decode({...d,over_under_lines:[{...uf,...change}]},at).groups.NFL,undefined);
 }
 await a.rejects(readSource(async()=>response(d),()=>date+"T14:15:00.000Z"),/clock_unverified/);
});
test("manual source and scheduled archived source stay separate and no rows leak",async()=>{
 const env={GITHUB_EVENT_NAME:"schedule",GITHUB_EVENT_SCHEDULE:"7 6 * * *",GITHUB_REF:"refs/heads/main",GITHUB_RUN_ATTEMPT:"1"};
 const s=store();let calls=0;
 const args={clock:()=>at,client:async()=>{calls++;return response(feed());},archiveFactory:()=>s,context:()=>ctx};
 const ran=await run(env,args);
 a.equal(ran.groups[0].matchedRows,1);a.equal(ran.scheduledCaptureVerified,true);
 a.equal(ran.groups[0].archiveReadbackVerified,true);
 a.doesNotMatch(JSON.stringify(ran),/native-line|official-player|Research Sample/);
 const pm=await run({...env,GITHUB_EVENT_NAME:"workflow_dispatch"},args);
 a.equal(pm.scheduledCaptureVerified,false);
 a.equal(pm.groups[0].archiveReadbackVerified,true);
 a.equal((await run({...env,GITHUB_EVENT_SCHEDULE:"7 9 * * *"},args)).status,"outside_original_trigger");
 a.equal((await run({...env,GITHUB_EVENT_SCHEDULE:"27 6 * * *"},args)).status,"scheduled_slot_already_archived");
 a.equal(calls,2);
 const data=stage([{id:"40",data:ran},{id:"41",data:pm}]);
 a.equal(data.runs[0].scheduledArchive,true);a.equal(data.runs[1].scheduledArchive,false);
 a.throws(()=>decode({...feed(),players:[...feed().players,...feed().players]},at),/duplicate_id/);
});
test("specific public NBA and NFL position labels can match their generic roster family, not incompatible positions",()=>{
 const {prepareIdentities}=require("../assets/current-prop-research.js");
 const pair=(sport,source,roster)=>prepareIdentities({identityEvents:[{...ctx[0],sport,
  roster:[{...ctx[0].roster[0],position:roster}]}],
  offers:[{sport,player:"Research Sample",team:"CIN",opponent:"NO",startAt:start,observedAt:at,position:source}]},at)[0];
 for(const [sport,x,y] of [["NBA","PG","G"],["NBA","SF","F"],["NFL","PK","K"],["NFL","SAF","S"],["NFL","DT","DL"],["NFL","CB","DB"]])
  a.equal(pair(sport,x,y).evidence.positionMatched,true);
 for(const [sport,x,y] of [["NBA","SF","G"],["NFL","DE","LB"],["NFL","CB","S"]])
  a.equal(pair(sport,x,y).status,"identity_roster_fields_conflict");
});
test("Underdog exact-line paper handoff needs its own immutable scheduled receipt, two neutral sides and cutoff",async()=>{
 const {readUnderdogPaper,offers}=require("../scripts/morning-underdog-paper-input.cjs");
 const {exactOffers,storeFrame,verifyRead}=require("../scripts/morning-paper-research.cjs");
 const {frame,MODEL}=require("../src/morning-paper-calibration.cjs");
 const s=store(),env={GITHUB_EVENT_NAME:"schedule",GITHUB_EVENT_SCHEDULE:"7 6 * * *",GITHUB_REF:"refs/heads/main",GITHUB_RUN_ATTEMPT:"1"};
 const f=feed(),x=f.over_under_lines[0];x.options.push({...x.options[0],id:"side-2",choice:"lower"});x.line_type="balanced";
 const args={clock:()=>at,client:async()=>response(f),archiveFactory:()=>s,context:()=>ctx};
 await run({...env,GITHUB_EVENT_NAME:"workflow_dispatch"},args);
 a.equal(await readUnderdogPaper(s,date,"06",at),null);
 await run(env,args);
 const b=await readUnderdogPaper(s,date,"06",at);
 a.equal(b.requests,0);a.equal(b.rows.length,1);a.equal(b.rows[0].line,41.5);
 const [o]=exactOffers(b.rows,"NFL",ctx,at,"Underdog");
 a.equal(o.platform,"Underdog");a.equal(o.nativeOffer.selections[1].id,"side-2");
 const past=Array.from({length:7},(_,i)=>({sport:"NFL",market:o.market,eventId:"prior"+i,officialFinal:true,
  playerId:o.playerId,startAt:new Date(Date.parse(at)-(i+2)*86400000).toISOString(),
  availableAt:new Date(Date.parse(at)-(i+1)*86400000).toISOString(),value:42+i}));
 const frozen=frame([o],past,{clock:at,obs:at,sourceDigest:b.sourceDigest,source:b.source,slot:"06",date,trigger:"schedule",revision:"a".repeat(40)});
 a.equal((await storeFrame(s,"test/ud",frozen,()=>at)).frozenRows,1);
 a.ok(verifyRead(frozen,{kind:"morning_paper_freeze_receipt_v1",rows:1,readbackAt:at}));
 a.equal(verifyRead({...frozen,model:MODEL,rows:[{...frozen.rows[0],nativeOffer:{...o.nativeOffer,expiresAt:at}}]},
  {kind:"morning_paper_freeze_receipt_v1",rows:1,readbackAt:at}),false);
 const d=decode(f,at).groups.NFL[0];
 for(const native of [{...d.native,lineType:"alternate"},{...d.native,expiresAt:at},{...d.native,sides:[{...d.native.sides[0],payoutMultiplier:1.1},d.native.sides[1]]}]){
  a.equal(offers({at,rows:[{...d,native}]},at).length,0);
 }
 const body=[...s.cache.keys()].find(k=>k.endsWith(b.sourceDigest+".json"));s.cache.set(body,Buffer.from("{}"));
 await a.rejects(readUnderdogPaper(s,date,"06",at),/digest/);
});
test("pin NBA/NHL source code and label, retain esports map scope without joining results, isolate variants",()=>{
 const {originalScope,variantStatus}=require("../src/underdog-original-market-scope.cjs");
 a.deepEqual(originalScope("NBA","pts_rebs_asts","Pts + Rebs + Asts"),{market:"pra",period:"full_game"});
 a.deepEqual(originalScope("NHL","shots","Shots on Goal"),{market:"sog",period:"full_game"});
 a.equal(originalScope("NBA","period_1_points","Points"),null);
 a.equal(originalScope("NBA","points","1Q Points"),null);
 a.equal(originalScope("NHL","goals","Anytime Goalscorer"),null);
 a.equal(originalScope("NHL","shots","1st Period Shots on Goal"),null);
 a.deepEqual(originalScope("CS2","kills_on_maps_1_2","Kills on Maps 1+2"),{market:"kills",period:"1+2",maps:[1,2],offerScopeOnly:true});
 a.equal(originalScope("CS2","kills_on_maps_1_2","Kills on Maps 1+3"),null);
 a.equal(originalScope("COD","kills_on_maps_1_2","Kills on Maps 1+2"),null);
 const n={lineType:"balanced",sides:[{payoutMultiplier:1},{payoutMultiplier:1}]};
 a.equal(variantStatus(n),"neutral_two_sided");
 a.equal(variantStatus({...n,lineType:"alternate"}),"unqualified_native_line_type");
 a.equal(variantStatus({...n,sides:[{payoutMultiplier:1.25}]}),"non_neutral_or_one_sided");
});
test("NBA and NHL use separate scheduled input receipts and reject cross-sport reads",async()=>{
 const {readUnderdogPaper}=require("../scripts/morning-underdog-paper-input.cjs");
 const s=store(),env={GITHUB_EVENT_NAME:"schedule",GITHUB_EVENT_SCHEDULE:"7 6 * * *",GITHUB_REF:"refs/heads/main",GITHUB_RUN_ATTEMPT:"1"};
 for(const [sport,code,display,market] of [["NBA","points","Points","points"],["NHL","shots","Shots on Goal","sog"]]){
  const f=feed();f.games[0].sport_id=sport;f.players[0].sport_id=sport;
  const x=f.over_under_lines[0];x.over_under={...x.over_under,appearance_stat:{...x.over_under.appearance_stat,stat:code,display_stat:display}};
  x.options=[x.options[0],{...x.options[0],id:"side-2",choice:"lower"}];x.line_type="balanced";
  // Each synthetic feed is independently captured; combine only its immutable sport artifacts to test cross-sport reads.
  const fixtureStore=store();
  const res=await run(env,{clock:()=>at,client:async()=>response(f),archiveFactory:()=>fixtureStore,context:()=>[]});
  for(const [k,v] of fixtureStore.cache)if(k.includes("/"+sport+"-"))s.cache.set(k,v);
  a.equal(res.scheduledCaptureVerified,true);a.equal(res.groups[0].exactOfferScopes,1);
  const got=await readUnderdogPaper(s,date,"06",at,sport);
  a.equal(got.rows[0].market,market);
 }
 a.equal(await readUnderdogPaper(s,date,"06",at,"NFL"),null);
 const base="morning/"+date+"/06/underdog-native/scheduled/";
 s.cache.set(base+"NBA-receipt.json",s.cache.get(base+"NHL-receipt.json"));
 await a.rejects(readUnderdogPaper(s,date,"06",at,"NBA"),/receipt/);
});

test("archive wake accepts only trusted scheduled main collectors; missing archive never calls a provider",async()=>{
 const {archiveWake,pullOrRead}=require("../scripts/morning-paper-research.cjs");
 const env={GITHUB_EVENT_NAME:"workflow_run",PAPER_UPSTREAM_BRANCH:"main",PAPER_UPSTREAM_EVENT:"schedule",PAPER_UPSTREAM_NAME:"Native Underdog morning roster research"};
 a.equal(archiveWake(env),true);for(const change of [{PAPER_UPSTREAM_BRANCH:"fork"},{PAPER_UPSTREAM_EVENT:"pull_request"},{PAPER_UPSTREAM_NAME:"untrusted"}])a.equal(archiveWake({...env,...change}),false);
 let calls=0;await a.rejects(pullOrRead(store(),date,"06","NFL",{archiveOnly:true,clock:()=>at,fetcher:async()=>{calls++;}}),/scheduled_partner_archive_pending/);a.equal(calls,0);
});

test("external archive wake may only read verified boards, and native receipt keeps actual event",async()=>{const {archiveWake}=require("../scripts/morning-paper-research.cjs");const {readUnderdogPaper}=require("../scripts/morning-underdog-paper-input.cjs");a.equal(archiveWake({GITHUB_EVENT_NAME:"workflow_run",PAPER_UPSTREAM_BRANCH:"main",PAPER_UPSTREAM_EVENT:"workflow_dispatch",PAPER_UPSTREAM_NAME:"Native Underdog morning roster research"}),true);const s=store(),env={GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/main",GITHUB_RUN_ATTEMPT:"1",GITHUB_RUN_ID:"321",EXTERNAL_MORNING_DATE:date,EXTERNAL_MORNING_SLOT:"06",EXTERNAL_MORNING_ATTEMPT:"7"};const f=feed();f.over_under_lines[0].options=[f.over_under_lines[0].options[0],{...f.over_under_lines[0].options[0],id:"side-2",choice:"lower"}];f.over_under_lines[0].line_type="balanced";const res=await run(env,{clock:()=>at,client:async()=>response(f),archiveFactory:()=>s,context:()=>[]});a.equal(res.scheduledCaptureVerified,true);a.equal(res.trigger,"workflow_dispatch");a.equal(res.triggerIdentification,"external_in_hour_dispatch");a.ok(await readUnderdogPaper(s,date,"06",at));});
