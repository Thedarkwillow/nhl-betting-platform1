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
