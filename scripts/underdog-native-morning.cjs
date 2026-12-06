"use strict";
const fs=require("node:fs");
const {sameSlot}=require("../src/public-morning-board-proof.cjs");
const {dayClock,actualMorningTrigger,externalRequested,externalMorningTrigger}=require("./public-morning-readiness.cjs");
const {archiveFrom,immutable,rosterJoin,stamp,token,sha}=require("./morning-board-identity-join.cjs");
const {ROOT}=require("./build-current-prop-nfl-rush-context.cjs");
const {build}=require("./build-current-prop-identity-context.cjs");
const {originalScope,approvedSports,variantStatus}=require("../src/underdog-original-market-scope.cjs");
const URL="https://api.underdogfantasy.com/v1/over_under_lines";
const sports={NBA:"NBA",NHL:"NHL",NFL:"NFL",CS:"CS2",VAL:"VALORANT",DOTA:"DOTA2",DOTA2:"DOTA2",LOL:"LOL",COD:"COD",CDL:"COD"};
const claimAt=(r,a)=>typeof r==="string"&&Number.isFinite(stamp(r))&&stamp(r)<=stamp(a)+2000;
const scalar=x=>typeof x==="string"&&/^-?\d{1,6}(?:\.\d{1,6})?$/.test(x)?Number(x):null;
const id=x=>Number.isSafeInteger(x)&&x>0?String(x):token(x)?x:null;
const usable=x=>typeof x==="string"&&x.trim()===x&&x.length>0&&x.length<=160;
function index(a){
 if(!Array.isArray(a)||a.length>30000)throw Error("native_schema_invalid");
 const out=new Map();
 for(const r of a){
  const k=id(r?.id);
  if(!k||out.has(k))throw Error("native_duplicate_id");
  out.set(k,r);
 }
 return out;
}
const ESPORTS=new Set(["CS2","VALORANT","DOTA2","LOL","COD"]);
// Research label only: names an offer's two sides as the operator wrote them. It is never identity, never an
// independent event proof, and never supplies series, map order, mode or roster evidence.
function matchupLabel(sport,title){
 if(!ESPORTS.has(sport)||typeof title!=="string")return null;
 const m=/^\s*(\S.{0,58}?\S)\s+(?:vs\.?|v)\s+(\S.{0,58}?\S)\s*$/i.exec(title)||/^\s*(\S.{0,58}?\S)\s+@\s+(\S.{0,58}?\S)\s*$/.exec(title);
 if(!m||m[1].toLowerCase()===m[2].toLowerCase())return null;
 return {sides:[m[1],m[2]],format:/@/.test(title)&&!/\bvs?\.?\b/i.test(title)?"at":"vs",researchLabelOnly:true,independentlyVerified:false};
}
function decode(doc,at){
 const g=index(doc?.games),a=index(doc?.appearances),p=index(doc?.players),offers=index(doc?.over_under_lines);
 const grouped={}, skipped={}, selections=new Set();
 const skip=k=>skipped[k]=(skipped[k]??0)+1;
 for(const [offerId,row] of offers){
  const stat=row.over_under?.appearance_stat, app=a.get(id(stat?.appearance_id)), player=p.get(id(app?.player_id)),
   game=g.get(id(app?.match_id)), sport=Object.hasOwn(sports,game?.sport_id)?sports[game.sport_id]:null;
  if(!sport){skip("unsupported_sport_or_listing");continue;}
  if(row.status!=="active"||row.live_event!==false||game.status!=="scheduled"||!(stamp(game.scheduled_at)>stamp(at))||
    (row.expires_at!=null&&!(stamp(row.expires_at)>stamp(at)))){skip("not_active_pregame");continue;}
  if(!app||app.type!=="Player"||stat.match_type!=="Game"||app.match_type!=="Game"||game.type!=="Game"||
   id(stat.match_id)!==id(game.id)||player?.sport_id!==game.sport_id||!usable(stat.stat)||!usable(stat.display_stat)||
   !id(row.over_under_id)||id(row.over_under.id)!==id(row.over_under_id)||
   !claimAt(row.updated_at,at)||scalar(row.stat_value)===null||!usable(row.line_type)){
   skip("incomplete_original_offer_fields");continue;
  }
  const nativeSides=Array.isArray(row.options)&&row.options.length<=8?row.options.filter(x=>x?.status==="active"):[];
  if(nativeSides.length<1||nativeSides.length>2||new Set(nativeSides.map(x=>x.choice)).size!==nativeSides.length||
   nativeSides.some(x=>!id(x.id)||id(x.over_under_line_id)!==offerId||!["higher","lower"].includes(x.choice)||
    !claimAt(x.updated_at,at)||!x.odds?.fantasy||selections.has(x.id))){
    skip("unverified_fantasy_side");continue;
  }
  for(const n of nativeSides)selections.add(n.id);
  const display=[player.first_name,player.last_name].filter(usable).join(" ");
  const pair=typeof game.title==="string"?game.title.split(" @ "):[];
  const own=id(app.team_id),home=id(game.home_team_id),away=id(game.away_team_id);
  const startAt=new Date(stamp(game.scheduled_at)).toISOString();
  const identity=display&&pair.length===2&&pair.every(t=>/^[A-Z]{2,4}$/.test(t))&&home&&away&&home!==away&&[home,away].includes(own)?
   {sport,player:display,team:own===home?pair[1]:pair[0],opponent:own===home?pair[0]:pair[1],startAt,
    observedAt:at,position:player.position_name??undefined,jersey:player.jersey_number??undefined}:null;
  const scope=originalScope(sport,stat.stat,stat.display_stat);
  const entry={offerId,providerPlayerId:id(player.id),providerEventId:id(game.id),identity,
   scope,
   native:{sourceMarket:stat.stat,displayMarket:stat.display_stat,player:display||null,eventLabel:usable(game.title)?game.title:null,matchup:matchupLabel(sport,game.title),
    startAt,threshold:scalar(row.stat_value),lineType:row.line_type,updatedAt:row.updated_at,expiresAt:row.expires_at??null,
    sides:nativeSides.map(x=>({id:x.id,side:x.choice,payoutMultiplier:scalar(x.payout_multiplier)}))}};
  (grouped[sport]??=[]).push(entry);
 }
 return {sourceRows:offers.size,groups:grouped,skipped};
}
async function readSource(client=fetch,clock=()=>new Date().toISOString()){
 const r=await client(URL,{redirect:"error",headers:{Accept:"application/json"},signal:AbortSignal.timeout(35000)});
 if(!r.ok||!/application\/json/i.test(r.headers.get("content-type")??""))throw Error("native_source_unavailable");
 const server=Date.parse(r.headers.get("date")),age=r.headers.get("age");
 if(!r.body||!Number.isFinite(server)||(age!==null&&(!/^\d+$/.test(age)||Number(age)>120)))throw Error("native_source_clock_unverified");
 const rd=r.body.getReader(),parts=[];
 let n=0;
 try{for(;;){const x=await rd.read();if(x.done)break;n+=x.value.length;if(n>38e6){await rd.cancel();throw Error("native_response_too_large");}parts.push(Buffer.from(x.value));}}
 finally{rd.releaseLock();}
 const at=clock();
 if(!Number.isFinite(stamp(at))||Math.abs(stamp(at)-server)>120000)throw Error("native_source_clock_unverified");
 const b=Buffer.concat(parts);
 return {decoded:decode(JSON.parse(b),at),at,httpDate:new Date(server).toISOString(),sourceDigest:sha(b)};
}
async function lateNativeProof(a,date,slot,at){
 const base="morning/"+date+"/"+slot+"/underdog-native/scheduled",raw=await a.read(base+"/complete-counts.json",{missingOk:true});
 if(!raw)return null;const x=JSON.parse(raw);
 if(x.kind!=="underdog_scheduled_slot_complete_v1"||x.date!==date||x.slot!==slot||!sameSlot(x.at,date,slot)||!(stamp(x.at)<=stamp(at))||!Number.isSafeInteger(x.groups)||x.groups<1||x.groups>8)return null;
 const {nativeScheduled}=require("./multisport-board-model-intake.cjs"),groups=[];
 for(const sport of [...new Set(Object.values(sports))]){
  const q=await nativeScheduled(a,date,slot,sport,at);if(!q)continue;
  if(q.r.observedAt!==x.at)return null;
  groups.push({sport,priorDigest:q.r.sha256,priorRows:q.r.count});
 }
 if(groups.length!==x.groups)return null;
 // At least one in-window claim must precede this complete snapshot. No assertion of native trigger identity.
 let claimed=false;
 for(const n of ["7","27"]){
  const b=await a.read(base+"/attempt-"+n+".json",{missingOk:true});if(!b)continue;
  const c=JSON.parse(b);
  if(/^\d+$/.test(c.runId??"")&&sameSlot(c.at,date,slot)&&stamp(c.at)<=stamp(x.at))claimed=true;
 }
 return claimed?{priorVerifiedGroups:groups.length,priorReceiptDigest:sha(raw),groups}:null;
}
async function run(env,{clock=()=>new Date().toISOString(),client=fetch,archiveFactory=archiveFrom,
 context=null}={}){
 const started=clock(), trigger=env.GITHUB_EVENT_NAME, external=externalRequested(env), schedule=external?externalMorningTrigger(env,stamp(started),[7,27]):actualMorningTrigger(env.GITHUB_EVENT_SCHEDULE,stamp(started),[7,27],{recover:env.ACTUAL_HOUR_RECOVERY==="true"});
 const isScheduled=trigger==="schedule"||external, isManual=!external&&(trigger==="push"||trigger==="workflow_dispatch");
 const result={kind:"underdog_native_morning_verification_v1",source:URL,trigger,requestedSlot:isScheduled?schedule.slot:null,triggerIdentification:isScheduled?schedule.mode:"manual",cron:isScheduled?schedule.cron:null,
  sourceRequests:0,paidRequests:0,rawRowsPublished:0,completeAppBoardVerified:false,appAvailabilityVerified:false};
 if(env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_RUN_ATTEMPT!=="1"||
   (isScheduled&&!sameSlot(started,dayClock(stamp(started)).date,schedule.slot))||(!isScheduled&&!isManual)){
  const m=/^(7|27) (6|9) \* \* \*$/.exec(env.GITHUB_EVENT_SCHEDULE??""),planned=m?.[2].padStart(2,"0"),{date,hour}=dayClock(stamp(started));
  if(trigger==="schedule"&&!external&&env.GITHUB_REF==="refs/heads/main"&&env.GITHUB_RUN_ATTEMPT==="1"&&/^\d+$/.test(env.GITHUB_RUN_ID??"")&&planned&&Number(hour)>Number(planned)&&!["06","09"].includes(hour)){
   try{const proof=await lateNativeProof(archiveFactory(env),date,planned,started);if(proof)return {...result,date,priorSlot:planned,...proof,status:"late_schedule_existing_verified_capture",scheduledCaptureVerified:false};}catch{}
  }
  return {...result,status:"outside_original_trigger"};
 }
 const {hour,date}=dayClock(stamp(started)),slot=schedule.slot??hour;
 const done=["morning",date,slot,"underdog-native","scheduled","complete-counts.json"].join("/");
 let scheduledArchive=null;
 if(isScheduled){
  scheduledArchive=archiveFactory(env);
  const saved=await scheduledArchive.read(done,{missingOk:true});
  if(saved){
   const x=JSON.parse(saved);
   if(x.kind==="underdog_scheduled_slot_complete_v1"&&x.date===date&&x.slot===slot&&
      sameSlot(x.at,date,slot)&&Number.isSafeInteger(x.groups)&&x.groups>0)
    return {...result,date,slot,status:"scheduled_slot_already_archived",previouslyArchivedGroups:x.groups,scheduledCaptureVerified:false};
   throw Error("native_completion_marker_unverified");
  }
  const claim=done.replace(/complete-counts\.json$/,"attempt-"+(external?schedule.attempt:env.GITHUB_EVENT_SCHEDULE.split(" ")[0])+".json");
  if(!await scheduledArchive.putIfAbsent(claim,Buffer.from(JSON.stringify({at:started,runId:env.GITHUB_RUN_ID??null,cron:schedule.cron})+"\n")))return {...result,date,slot,status:"scheduled_attempt_already_claimed"};
 }
 const snapshot=await readSource(client,clock);
 const {at,sourceDigest,httpDate,decoded}=snapshot;
 const inSlot=["06","09"].includes(slot)&&sameSlot(at,date,slot);
 const groups=[];
 let archive=scheduledArchive;
 if(inSlot&&!archive)try{archive=archiveFactory(env);}catch{}
 let identity=[],identityContext={localStatus:"unavailable",archiveStatus:"unavailable"};
 try{
  if(context)identity=await context(at);
  else if(archive){const q=await require("./current-independent-identity.cjs").asOfIdentity(archive,at);identity=q.events;identityContext=q.diagnostics;}
  else identity=build(ROOT,at).events;
 }catch{}
 for(const [sport,rows] of Object.entries(decoded.groups)){
  const {resolved,...summary}=rosterJoin(sport,rows,identity,at);
  const nativeOfferShapes={};
  for(const r of rows){const k=variantStatus(r.native);nativeOfferShapes[k]=(nativeOfferShapes[k]??0)+1;}
  const base={...summary,nativeOfferShapes,exactOfferScopes:rows.filter(r=>r.scope).length,
   esportsMapLabels:rows.filter(r=>r.scope?.offerScopeOnly).length,activePregameNativeLines:rows.length,activeFantasySides:rows.reduce((n,r)=>n+r.native.sides.length,0),
   appAvailabilityVerified:false};
  if(!archive||!sameSlot(clock(),date,slot)){groups.push({...base,archiveReadbackVerified:false});continue;}
  const doc={kind:"restricted_underdog_native_research_v1",source:URL,at,httpDate,sourceDigest,
   platform:"Underdog",date,slot,trigger,triggerIdentification:result.triggerIdentification,sport,researchOnly:true,appAvailabilityVerified:false,
   rows,identityResearch:resolved};
  const b=Buffer.from(JSON.stringify(doc)+"\n");
  const key=["morning",date,slot,"underdog-native",isScheduled?"scheduled":"manual",sport+"-"+sha(b)+".json"].join("/");
  try{const archiveDigest=await immutable(archive,key,b),readbackAt=clock();
   const inTime=sameSlot(readbackAt,date,slot);
   if(isScheduled&&inTime&&(approvedSports.has(sport)||["CS2","VALORANT","DOTA2","LOL","COD"].includes(sport))){
    const receipt=Buffer.from(JSON.stringify({kind:approvedSports.has(sport)?"underdog_scheduled_paper_input_v1":"underdog_scheduled_esports_observation_v1",date,slot,sport,
     at,readbackAt,archiveDigest,sourceDigest,rows:rows.length,trigger,triggerIdentification:result.triggerIdentification})+"\n");
    await immutable(archive,key.replace(/\/[^/]+$/,"/"+sport+"-receipt.json"),receipt);
   }
   groups.push({...base,archiveDigest,archiveReadbackVerified:inTime});
  }catch{groups.push({...base,archiveReadbackVerified:false});}
 }
 const complete=isScheduled&&inSlot&&sameSlot(clock(),date,slot)&&groups.length>0&&groups.every(g=>g.archiveReadbackVerified);
 if(complete&&!await archive.read(done,{missingOk:true}))await immutable(archive,done,Buffer.from(JSON.stringify({
  kind:"underdog_scheduled_slot_complete_v1",date,slot,at,groups:groups.length
 })+"\n"));
 return {...result,status:groups.length?"live_original_source_lines_observed":"no_accepted_lines",
  sourceRequests:1,at,httpDate,sourceDigest,date,slot:inSlot?slot:null,
  scheduledCaptureVerified:complete,
  sourceRows:decoded.sourceRows,excluded:decoded.skipped,identityContext,groups};
}
if(require.main===module)(async()=>{
 let result;
 try{result=await run(process.env);}catch(e){result={kind:"underdog_native_morning_verification_v1",
  status:/^native_[a-z_]+$/.test(e.message)?e.message:"native_verification_unavailable",
  paidRequests:0,rawRowsPublished:0,appAvailabilityVerified:false};}
 fs.writeFileSync(process.argv[2],JSON.stringify(result)+"\n",{flag:"wx",mode:0o600});
 console.log(JSON.stringify(result));
 if((process.env.GITHUB_EVENT_NAME==="schedule"||externalRequested(process.env))&&!result.scheduledCaptureVerified&&!["scheduled_slot_already_archived","late_schedule_existing_verified_capture"].includes(result.status))process.exitCode=1;
})().catch(()=>{console.error("Underdog native receipt failed");process.exitCode=1;});
module.exports={matchupLabel,decode,run,readSource};
